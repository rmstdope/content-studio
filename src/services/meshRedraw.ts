import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, rename, rm } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { resolveInRoot } from '../core/paths'
import { CACHE_DIR } from '../core/project'
import { takeHasLongClothes } from './meshClothes'
import { OLD_POSE_SHEETS, OLD_SHEETS, STEP_FILES, type MeshDrawing, type MeshJobs } from './meshJob'
import type { PosedTake } from './meshPoses'

/** Where a sheet is drawn before it is moved into its take's folder. */
export const MESH_REDRAW_DIR = `${CACHE_DIR}/mesh-redraw`

/** A sheet a take is shown with. */
export interface Sheet {
  file: string
  /** It was drawn as sheets were before, in another light or with fewer sides (§8.15). */
  old: boolean
}

const first = (folder: string, files: [path: string, old: boolean][]): Sheet | null => {
  const found = files.find(([path]) => existsSync(join(folder, path)))
  return found ? { file: join(folder, found[0]), old: found[1] } : null
}

/**
 * The sheet of views of the mesh take in `folder`, with the GLB it is of: the clean mesh, or for a
 * refused take the uncoloured one. Null when it is not on this computer.
 */
export function viewsSheet(folder: string): (Sheet & { model: string }) | null {
  const clean = first(folder, [
    [STEP_FILES.views.views!, false],
    [OLD_SHEETS.views, true],
  ])
  const sheet =
    clean ??
    first(folder, [
      [STEP_FILES.views.meshViews!, false],
      [OLD_SHEETS.meshViews, true],
    ])
  if (!sheet) return null
  return { ...sheet, model: join(folder, clean ? STEP_FILES.clean.clean! : STEP_FILES.mesh.mesh!) }
}

/** The sheet of the poses of the mesh take in `folder`; null when there is none. */
export const posesViews = (folder: string): Sheet | null =>
  first(folder, [
    [STEP_FILES.poses.poseViews!, false],
    ...OLD_POSE_SHEETS.map((sheet): [string, boolean] => [sheet, true]),
  ])

/** Whether a take has a sheet drawn as before. */
export const isOld = (folder: string) => Boolean(viewsSheet(folder)?.old || posesViews(folder)?.old)

/** A mesh take to draw again, in the project at `root`. */
export type RedrawnTake = PosedTake & { root: string }

/** The takes of one mesh being drawn again, and those that could not be. */
export interface RedrawState {
  /** A take is being drawn or waits for it. */
  drawing: boolean
  /** The numbers of the takes that could not be, which keep their old sheets. */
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
 * Draws again the sheets of mesh takes that were drawn as before (§8.15): one take at a time,
 * apart from the takes being made. A take's old sheets stay until the new ones are whole.
 * What waits and what failed is kept in memory.
 */
export function createMeshRedraw(jobs: MeshJobs) {
  const shared = globalThis as unknown as { contentStudioMeshRedraws?: Redraws }
  const all = (shared.contentStudioMeshRedraws ??= {
    waiting: [],
    current: null,
    failed: new Map(),
  })

  /**
   * Draws files of `take` and puts them in its folder once all are whole, so that none stands
   * without the others; throws why it cannot. A step whose model is a file of an earlier step
   * draws from the new one.
   */
  async function files(
    take: RedrawnTake,
    steps: [drawing: MeshDrawing, model: string, file: string][],
    signal: AbortSignal,
  ) {
    const scratch = resolveInRoot(take.root, `${MESH_REDRAW_DIR}/${randomUUID()}`)
    // Where each file drawn so far is to be, and where it is meanwhile.
    const drawn = new Map<string, string>()
    try {
      await mkdir(scratch, { recursive: true })
      for (const [drawing, model, file] of steps) {
        const from = drawn.get(model) ?? model
        if (!existsSync(from)) throw new Error('its mesh file is not there')
        const to = join(scratch, basename(file))
        const result = await jobs.draw(drawing, from, to, signal)
        if (signal.aborted) return
        if (!result.ok) throw new Error(result.reason)
        drawn.set(join(take.folder, file), to)
      }
      // Moved only into a folder that is still there: a take dropped meanwhile gets nothing.
      for (const [to, from] of drawn) await rename(from, to)
    } finally {
      await rm(scratch, { recursive: true, force: true })
    }
  }

  async function draw(take: RedrawnTake, signal: AbortSignal) {
    const views = viewsSheet(take.folder)
    if (views?.old) {
      const clean = views.file.endsWith(OLD_SHEETS.views)
      const target = clean ? STEP_FILES.views.views! : STEP_FILES.views.meshViews!
      await files(take, [['views', views.model, target]], signal)
    }
    if (!signal.aborted && posesViews(take.folder)?.old) {
      const rigged = join(take.folder, STEP_FILES.rig.rigged!)
      const clean = join(take.folder, STEP_FILES.clean.clean!)
      // A robe's poses are of a skeleton that holds it together, which the old one did not. What
      // is in the game is a copy, which stays until the take is chosen again.
      await files(
        take,
        [
          ...(takeHasLongClothes(take.folder)
            ? [['held-rig', clean, STEP_FILES.rig.rigged!] as [MeshDrawing, string, string]]
            : []),
          ['poses', rigged, STEP_FILES.poses.poseViews!],
        ],
        signal,
      )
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
      const failed = [...all.failed.values()]
        .filter(of)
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
