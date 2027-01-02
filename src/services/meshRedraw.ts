import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { resolveInRoot } from '../core/paths'
import { CACHE_DIR } from '../core/project'
import { DARK_SHEETS, OLD_SHEETS, STEP_FILES, type MeshDrawing, type MeshJobs } from './meshJob'
import type { PosedTake } from './meshPoses'

/** Where a sheet is drawn before it is moved into its take's folder. */
export const MESH_REDRAW_DIR = `${CACHE_DIR}/mesh-redraw`

/** A sheet a take is shown with. */
export interface Sheet {
  file: string
  /** It was drawn another way than sheets are now (§8.15). */
  old: boolean
  /** It was drawn before the daylight. */
  dark: boolean
}

/** The sheet in `folder` drawn as now, or else the newest drawn before. */
const newest = (folder: string, now: string, before: readonly string[]): Sheet | null => {
  const path = [now, ...before].find((each) => existsSync(join(folder, each)))
  if (!path) return null
  const dark = (Object.values(DARK_SHEETS) as string[]).includes(path)
  return { file: join(folder, path), old: path !== now, dark }
}

/**
 * The sheet of views of the mesh take in `folder`, with the GLB it is of: the clean mesh, or for a
 * refused take the uncoloured one. Null when it is not on this computer.
 */
export function viewsSheet(folder: string): (Sheet & { model: string; clean: boolean }) | null {
  const clean = newest(folder, STEP_FILES.views.views!, OLD_SHEETS.views)
  const sheet = clean ?? newest(folder, STEP_FILES.views.meshViews!, OLD_SHEETS.meshViews)
  if (!sheet) return null
  return {
    ...sheet,
    clean: Boolean(clean),
    model: join(folder, clean ? STEP_FILES.clean.clean! : STEP_FILES.mesh.mesh!),
  }
}

/** The sheet of the poses of the mesh take in `folder`; null when there is none. */
export const posesViews = (folder: string): Sheet | null =>
  newest(folder, STEP_FILES.poses.poseViews!, OLD_SHEETS.poseViews)

/** Whether a take has a sheet drawn another way than now. */
export const isOld = (folder: string) => Boolean(viewsSheet(folder)?.old || posesViews(folder)?.old)

/** Whether a take has a sheet from before the daylight. */
const isDark = (folder: string) => Boolean(viewsSheet(folder)?.dark || posesViews(folder)?.dark)

/** A mesh take to draw again, in the project at `root`. */
export type RedrawnTake = PosedTake & { root: string }

/** The takes of one mesh being drawn again, and those that could not be. */
export interface RedrawState {
  /** A take is being drawn or waits for it. */
  drawing: boolean
  /** The numbers of the takes that could not be, which keep their sheets from before the daylight. */
  failed: number[]
}

interface Redraws {
  waiting: RedrawnTake[]
  current: { take: RedrawnTake; stop: AbortController } | null
  failed: Map<string, RedrawnTake>
}

const keyOf = ({ projectFile, id, n }: PosedTake) => `${projectFile}\0${id}\0${n}`
const ofMesh = (take: PosedTake, projectFile: string, id: string) =>
  take.projectFile === projectFile && take.id === id

/**
 * Draws again the sheets of mesh takes that were drawn another way (§8.15): one take at a
 * time, apart from the takes being made. A take's old sheets stay until the new ones are whole.
 * What waits and what failed is kept in memory.
 */
export function createMeshRedraw(jobs: MeshJobs) {
  const shared = globalThis as unknown as { contentStudioMeshRedraws?: Redraws }
  const all = (shared.contentStudioMeshRedraws ??= {
    waiting: [],
    current: null,
    failed: new Map(),
  })

  /** Draws one sheet of `take` from `model` and puts it in its folder; throws why it cannot. */
  async function sheet(
    take: RedrawnTake,
    drawing: MeshDrawing,
    model: string,
    file: string,
    signal: AbortSignal,
  ) {
    if (!existsSync(model)) throw new Error('its mesh file is not there')
    const scratch = resolveInRoot(take.root, `${MESH_REDRAW_DIR}/${randomUUID()}`)
    try {
      await mkdir(scratch, { recursive: true })
      const drawn = join(scratch, 'sheet.png')
      const result = await jobs.draw(drawing, model, drawn, signal)
      if (signal.aborted) return
      if (!result.ok) throw new Error(result.reason)
      // Moved only into a folder that is still there: a take dropped meanwhile gets nothing.
      await rename(drawn, join(take.folder, file))
    } finally {
      await rm(scratch, { recursive: true, force: true })
    }
  }

  async function draw(take: RedrawnTake, signal: AbortSignal) {
    const views = viewsSheet(take.folder)
    if (views?.old) {
      const target = views.clean ? STEP_FILES.views.views! : STEP_FILES.views.meshViews!
      await sheet(take, 'views', views.model, target, signal)
    }
    if (!signal.aborted && posesViews(take.folder)?.old) {
      const rigged = join(take.folder, STEP_FILES.rig.rigged!)
      await sheet(take, 'poses', rigged, STEP_FILES.poses.poseViews!, signal)
    }
  }

  /** Draws the takes waiting, unless one is being drawn already. */
  async function work(): Promise<void> {
    if (all.current) return
    const take = all.waiting.shift()
    if (!take) return
    const stop = new AbortController()
    all.current = { take, stop }
    try {
      await draw(take, stop.signal)
    } catch (error) {
      if (!stop.signal.aborted && existsSync(take.folder)) {
        all.failed.set(keyOf(take), take)
        // The page says only which take; why is said here, for whoever runs the studio.
        console.error(`Could not draw the views in ${take.folder}:`, error)
      }
    }
    all.current = null
    void work()
  }

  return {
    /**
     * Draws these takes of one mesh, in this order, before any other mesh's. One that failed is
     * left, unless `retry`.
     */
    add(takes: RedrawnTake[], retry: boolean): void {
      if (retry) for (const take of takes) all.failed.delete(keyOf(take))
      const drawing = all.current && keyOf(all.current.take)
      const added = takes.filter((take) => keyOf(take) !== drawing && !all.failed.has(keyOf(take)))
      const keys = new Set(added.map(keyOf))
      all.waiting = [...added, ...all.waiting.filter((take) => !keys.has(keyOf(take)))]
      void work()
    },

    /** Where the drawing of one mesh stands; undefined when nothing is waiting or failed. */
    stateOf(projectFile: string, id: string): RedrawState | undefined {
      const of = (take: RedrawnTake) => ofMesh(take, projectFile, id)
      const drawing = Boolean(
        (all.current && of(all.current.take)) || all.waiting.some((take) => of(take)),
      )
      // The page says of these that they are darker than in the game, which only those drawn before
      // the daylight are. The others are left as they are until the mesh is opened again.
      const failed = [...all.failed.values()]
        .filter((take) => of(take) && isDark(take.folder))
        .map((take) => take.n)
        .sort((a, b) => a - b)
      return drawing || failed.length ? { drawing, failed } : undefined
    },

    /** Forgets a take, ending its drawing. */
    discard(take: PosedTake): void {
      const key = keyOf(take)
      if (all.current && keyOf(all.current.take) === key) all.current.stop.abort()
      all.waiting = all.waiting.filter((other) => keyOf(other) !== key)
      all.failed.delete(key)
    },
  }
}
