import { createHash, randomInt } from 'node:crypto'
import { existsSync } from 'node:fs'
import { copyFile, mkdir, readdir, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { imageModel } from '../core/imageModels'
import type { MeshEntry, MeshLock, MeshLockEntry } from '../core/meshes'
import {
  MeshBoardSchema,
  emptyMeshBoard,
  meshFailure,
  meshPrompt,
  partOfStep,
  partStates,
  takeSecondsLeft,
  type ChosenMeshState,
  type ChosenPictureState,
  type MeshActivity,
  type MeshBoard,
  type MeshPageView,
  type MeshStageView,
  type MeshTake,
  type MeshTakeStage,
  type PictureTake,
} from '../core/meshTakes'
import { resolveInRoot } from '../core/paths'
import {
  CACHE_DIR,
  MESH_PICTURES_DIR,
  MESHES_LOCK_FILE,
  type MeshesConfig,
  type Problem,
} from '../core/project'
import type { TimeKey } from '../core/takeTimes'
import { assertFolderReadable, readResource, unread, writeOrRefuse } from './files'
import { STAGE_STEPS, STEP_FILES, type MeshJobs, type MeshRequest, type MeshStep } from './meshJob'
import { readMeshList, readMeshRecords, writeMeshRecords } from './meshRecords'
import type { CommitResult } from './musicClips'
import { createSerial } from './serial'
import { createTakeEngine, type TakeEntry } from './takeEngine'
import { recordTakeTime, takeFigures } from './takeTimes'
import { openProject, type ProjectFailure } from './workspace'

/** Where a mesh's takes are cached, one folder per mesh and in it one per take. */
export const MESH_TAKES_DIR = `${CACHE_DIR}/mesh-takes`

/** Where a mesh's board is saved. */
export const MESH_BOARD_DIR = `${CACHE_DIR}/mesh-boards`

const boardFile = (id: string) => `${MESH_BOARD_DIR}/${id}.json`
const takeDir = (id: string, stage: MeshTakeStage, n: number) =>
  `${MESH_TAKES_DIR}/${id}/${stage}-${n}`
const chosenPictureFile = (id: string) => `${MESH_PICTURES_DIR}/${id}.png`
const gameFile = (meshes: MeshesConfig, id: string) => join(meshes.clips, `${id}.glb`)

/** The models a picture and a mesh are made with, with the licences their output is under. */
const PICTURE_MODELS = [{ name: imageModel('klein').name, licence: 'Apache-2.0' }]
const MESH_MODELS = [
  { name: 'TRELLIS.2', licence: 'MIT' },
  { name: 'DINOv3', licence: 'DINOv3 License' },
]

const BEING_MADE = 'Takes are being made for this mesh.'
const MISSING = 'Something needed to make meshes is missing. See Setup.'
const NO_PICTURE = 'Choose a picture first'
const GONE = 'That take is not there any more.'

/** A take waiting, being made or failed, with what it is made from. */
interface Entry extends TakeEntry {
  stage: MeshTakeStage
  /** The game's entry when the take was asked for. */
  mesh: MeshEntry
  seed: number
  /** For a mesh: the picture it is made from, and its words. */
  picture?: { take: number; sha: string; words: string }
  done: Set<MeshStep>
  step: MeshStep | null
  stepStartedAt: number
  /** The step that failed, which Try again starts at. */
  failedStep?: MeshStep
}

/** What a mesh action answered; null for a mesh the project does not list. */
export type MeshAnswer = CommitResult | null

/** A board as the take engine numbers it: the next number of one stage. */
interface StageBoard {
  next: number
  board: MeshBoard
}

/** The checksum of bytes, as hexadecimal. */
const shaOf = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')

/** Whether the game has changed what a take was made from. */
const changedSince = (
  take: { gameWords: string; kind: string; height: number },
  now: MeshEntry,
  /** A picture does not go by the height. */
  height = true,
) => take.gameWords !== now.text || take.kind !== now.kind || (height && take.height !== now.height)

/** The mesh takes of the studio's Meshes pages. */
export type MeshTakes = ReturnType<typeof createMeshTakes>

/**
 * Makes, lists, chooses and drops the takes of meshes (§8.15). The jobs run one after another;
 * the takes waiting, being made and failed are kept in memory, the rest on each mesh's board.
 */
export function createMeshTakes({
  jobs,
  ready,
  now = () => Date.now(),
  seed = () => randomInt(2 ** 31),
}: {
  jobs: MeshJobs
  /** Whether this computer has what making a take needs. */
  ready: (projectFile: string) => Promise<boolean>
  now?: () => number
  seed?: () => number
}) {
  const boards = createSerial()
  const engines = {
    picture: createTakeEngine<Entry, StageBoard>({
      slot: 'contentStudioMeshPictures',
      boards,
      now,
    }),
    mesh: createTakeEngine<Entry, StageBoard>({ slot: 'contentStudioMeshModels', boards, now }),
  }

  /** The mesh `id` of the project, or why it cannot be worked on; null when the game lists none. */
  async function open(projectFile: string, id: string) {
    const opened = await openProject(projectFile)
    if (!opened.ok) return opened
    const { meshes } = opened.project
    if (!meshes) return null
    const root = dirname(projectFile)
    const list = await readMeshList(root, meshes.from.shared)
    if (list.status === 'invalid') {
      return { ok: false as const, file: meshes.from.shared, problems: list.problems }
    }
    const mesh = list.status === 'ok' ? list.meshes.find((m) => m.id === id) : undefined
    return mesh ? { ok: true as const, root, meshes, mesh } : null
  }

  async function readBoard(root: string, id: string): Promise<MeshBoard | ProjectFailure> {
    const problems: Problem[] = []
    const path = boardFile(id)
    const board = await readResource(root, path, MeshBoardSchema, problems)
    if (board === 'missing') return emptyMeshBoard()
    return board === 'invalid' ? { ok: false, file: path, problems } : board
  }

  const writeBoard = (root: string, id: string, board: MeshBoard) =>
    writeOrRefuse(root, boardFile(id), `${JSON.stringify(board, null, 2)}\n`)

  /** One stage of a board, numbered past what the lock names, which may be another computer's. */
  const access = (root: string, id: string, stage: MeshTakeStage, taken = 0) => ({
    async read(): Promise<StageBoard | ProjectFailure> {
      const board = await readBoard(root, id)
      if ('ok' in board) return board
      return { next: Math.max(board.next[stage], taken + 1), board }
    },
    async write(text: string): Promise<void> {
      const { next, board } = JSON.parse(text) as StageBoard
      board.next[stage] = next
      await writeBoard(root, id, board)
    },
  })

  /** The lock as it is now; null, with what is wrong added to `problems`, when it cannot be read. */
  const lockOf = async (root: string, meshes: MeshesConfig, problems: Problem[]) =>
    (await readMeshRecords(root, meshes, problems))?.lock ?? null

  const refused = (message: string) => ({ ok: false as const, message })

  /** What is chosen of a mesh, from the lock and, for a humanoid, its board. */
  function chosenState(
    root: string,
    meshes: MeshesConfig,
    mesh: MeshEntry,
    board: MeshBoard,
    entry: MeshLockEntry | undefined,
  ): { picture: ChosenPictureState | null; mesh: ChosenMeshState | null } {
    const picture = entry?.picture
    const here = (takes: { n: number; sha?: string }[], take: number, sha: string) =>
      takes.some((t) => t.n === take && t.sha === sha)
    const another = (madeFrom: string) =>
      picture && picture.sha !== madeFrom ? picture.take : null
    let model: ChosenMeshState | null = null
    if (entry?.mesh) {
      const chosen = entry.mesh
      model = {
        n: chosen.take,
        here: here(board.meshes, chosen.take, chosen.sha),
        inGame: true,
        fileExists: existsSync(resolveInRoot(root, gameFile(meshes, mesh.id))),
        changed: changedSince(chosen, mesh),
        anotherPicture: another(chosen.picture.sha),
        madeFrom: chosen.picture.take,
      }
    } else if (mesh.kind === 'humanoid' && board.chosenMesh !== undefined) {
      const take = board.meshes.find((t) => t.n === board.chosenMesh)
      if (take) {
        model = {
          n: take.n,
          here: true,
          inGame: false,
          fileExists: true,
          changed: changedSince(take, mesh),
          anotherPicture: another(take.picture.sha),
          madeFrom: take.picture.take,
        }
      }
    }
    return {
      picture: picture
        ? { n: picture.take, here: here(board.pictures, picture.take, picture.sha) }
        : null,
      mesh: model,
    }
  }

  /** Makes a waiting take, and puts it on the board when it is made. */
  function run(projectFile: string, root: string, entry: Entry): void {
    const { stage, mesh, n } = entry
    const engine = engines[stage]
    const folder = resolveInRoot(root, takeDir(mesh.id, stage, n))
    const made = access(root, mesh.id, stage)
    const remove = () => rm(folder, { recursive: true, force: true })
    void engine.run(projectFile, mesh.id, entry, {
      queued: true,
      job: async (signal, began) => {
        const from = entry.failedStep
        const request: MeshRequest = {
          id: mesh.id,
          kind: mesh.kind,
          height: mesh.height,
          folder,
          seed: entry.seed,
          ...(from && { from }),
          ...(stage === 'picture'
            ? { stage, prompt: meshPrompt(mesh.text, mesh.kind) }
            : { stage, picture: join(folder, STEP_FILES.cutout.cutout!) }),
        }
        const result = await jobs.run(request, {
          signal,
          onProgress: (progress) => {
            if (entry.state === 'waiting') began()
            if (progress.state === 'started') {
              entry.step = progress.step
              entry.stepStartedAt = now()
            } else {
              entry.done.add(progress.step)
              entry.step = null
              void recordTakeTime(projectFile, `mesh-${progress.step}`, progress.seconds)
            }
          },
        })
        if (result.status === 'cancelled' || signal.aborted) return remove()
        if (result.status === 'failed') {
          entry.failedStep = result.step
          entry.step = null
          throw new Error(meshFailure(stage, result.step, result.reason))
        }
        const file = result.status === 'refused' ? undefined : result.files
        const bytes = async (path: string) => new Uint8Array(await Bun.file(path).bytes())
        const take = {
          n,
          words: entry.picture?.words ?? mesh.text,
          gameWords: mesh.text,
          kind: mesh.kind,
          height: mesh.height,
          seed: entry.seed,
          at: new Date(now()).toISOString(),
          seen: false,
        }
        const add: (board: MeshBoard) => void =
          stage === 'picture'
            ? await (async () => {
                const picture: PictureTake = {
                  ...take,
                  prompt: meshPrompt(mesh.text, mesh.kind),
                  models: PICTURE_MODELS,
                  sha: shaOf(await bytes(file!.cutout!)),
                }
                return (board: MeshBoard) => void board.pictures.push(picture)
              })()
            : await (async () => {
                const model: MeshTake = {
                  ...take,
                  models: MESH_MODELS,
                  picture: { take: entry.picture!.take, sha: entry.picture!.sha },
                  ...(result.status === 'refused'
                    ? { refused: result.reason }
                    : { sha: shaOf(await bytes(file!.clean!)) }),
                }
                return (board: MeshBoard) => void board.meshes.push(model)
              })()
        let listed = false
        const saved = await engine.changeBoard(projectFile, mesh.id, made, ({ board }) => {
          if (signal.aborted) return
          add(board)
          const takes: { n: number }[] = stage === 'picture' ? board.pictures : board.meshes
          takes.sort((a, b) => a.n - b.n)
          entry.decided = true
          listed = true
        })
        if (saved && 'ok' in saved) throw new Error(`${saved.file} cannot be used`)
        if (!listed) await remove()
      },
    })
  }

  const newEntry = (
    stage: MeshTakeStage,
    mesh: MeshEntry,
    n: number,
    picture?: Entry['picture'],
  ): Entry => ({
    n,
    stage,
    mesh,
    seed: seed(),
    ...(picture && { picture }),
    state: 'waiting',
    startedAt: now(),
    message: '',
    hash: '',
    done: new Set<MeshStep>(),
    step: null,
    stepStartedAt: now(),
  })

  const underWay = (projectFile: string, id: string, stage: MeshTakeStage) =>
    engines[stage].entriesOf(projectFile, id).some((entry) => entry.state !== 'failed')

  /** A stage as the page shows it. */
  function stageView(
    stage: MeshTakeStage,
    board: MeshBoard,
    entries: Entry[],
    figure: (step: string) => number,
  ): MeshStageView {
    const takes: (PictureTake | MeshTake)[] = stage === 'picture' ? board.pictures : board.meshes
    const { pending, failed } = engines[stage].split(entries, takes)
    const current = pending.find((entry) => entry.state === 'making')
    const left = (entry: Entry) =>
      takeSecondsLeft(
        stage,
        figure,
        entry.done,
        entry.step,
        entry.step ? (now() - entry.stepStartedAt) / 1000 : 0,
      )
    return {
      takes: takes.map((take) => ({
        n: take.n,
        seen: take.seen,
        ...('refused' in take && take.refused !== undefined && { refused: take.refused }),
      })),
      making: pending.length
        ? {
            current: current
              ? {
                  n: current.n,
                  ...(current.picture && { picture: current.picture.take }),
                  parts: partStates(stage, current.done, current.step),
                }
              : null,
            waiting: pending.filter((entry) => entry !== current).map((entry) => entry.n),
            secondsLeft: pending.reduce((sum, entry) => sum + left(entry), 0),
          }
        : null,
      failed: failed.map((entry) => ({
        n: entry.n,
        reason: entry.message,
        part: partOfStep(stage, entry.failedStep ?? STAGE_STEPS[stage][0]!),
        parts: partStates(stage, entry.done, null),
      })),
      secondsPerTake: takeSecondsLeft(stage, figure, new Set(), null, 0),
    }
  }

  async function view(
    projectFile: string,
    id: string,
  ): Promise<MeshPageView | ProjectFailure | null> {
    const at = await open(projectFile, id)
    if (!at?.ok) return at
    const { root, meshes, mesh } = at
    await assertFolderReadable(root, `${MESH_TAKES_DIR}/${id}`)
    const read = await engines.picture.read(projectFile, id, access(root, id, 'picture'), () =>
      engines.mesh.entriesOf(projectFile, id).map((entry) => ({ ...entry })),
    )
    if ('ok' in read) return read
    const { board } = read.board
    const problems: Problem[] = []
    const lock = await lockOf(root, meshes, problems)
    const figures = await takeFigures(projectFile)
    const figure = (step: string) => figures[`mesh-${step}` as TimeKey].seconds
    const picture = stageView('picture', board, read.entries, figure)
    const model = stageView('mesh', board, read.also, figure)
    return {
      id,
      name: mesh.title ?? nameOf(id),
      kind: mesh.kind,
      height: mesh.height,
      words: mesh.text,
      picture,
      mesh: model,
      chosen: lock
        ? { ok: true, ...chosenState(root, meshes, mesh, board, lock[id]) }
        : { ok: false, problems },
      ready: await ready(projectFile),
      busy: Boolean(picture.making || model.making),
    }
  }

  return {
    view,

    /** Asks for `count` more takes of one stage. */
    async make(
      projectFile: string,
      id: string,
      { stage, count }: { stage: MeshTakeStage; count: number },
    ): Promise<MeshAnswer> {
      const at = await open(projectFile, id)
      if (!at?.ok) return at
      const { root, meshes, mesh } = at
      if (!(await ready(projectFile))) return refused(MISSING)
      const problems: Problem[] = []
      const lock: MeshLock | null = await lockOf(root, meshes, problems)
      let picture: Entry['picture']
      if (stage === 'mesh') {
        if (!lock) return refused(unread('The meshes lock could not be read.', problems))
        const chosen = lock[id]?.picture
        if (!chosen || !existsSync(resolveInRoot(root, chosenPictureFile(id)))) {
          return refused(NO_PICTURE)
        }
        picture = { take: chosen.take, sha: chosen.sha, words: chosen.words }
      }
      if (underWay(projectFile, id, stage)) return refused(BEING_MADE)
      const taken = (stage === 'picture' ? lock?.[id]?.picture : lock?.[id]?.mesh)?.take
      const reserved = await engines[stage].reserve(
        projectFile,
        id,
        access(root, id, stage, taken),
        count,
        (n) => newEntry(stage, mesh, n, picture),
      )
      if (!Array.isArray(reserved)) return reserved
      for (const entry of reserved) {
        if (stage === 'mesh') {
          // Copied now, so choosing another picture meanwhile does not change what it is made from.
          const cutout = resolveInRoot(
            root,
            `${takeDir(id, stage, entry.n)}/${STEP_FILES.cutout.cutout}`,
          )
          await mkdir(dirname(cutout), { recursive: true })
          await copyFile(resolveInRoot(root, chosenPictureFile(id)), cutout)
        }
        run(projectFile, root, entry)
      }
      return { ok: true }
    },

    /** Makes a failed take again, from the part that failed. */
    async retry(
      projectFile: string,
      id: string,
      { stage, n }: { stage: MeshTakeStage; n: number },
    ): Promise<MeshAnswer> {
      const at = await open(projectFile, id)
      if (!at?.ok) return at
      if (!(await ready(projectFile))) return refused(MISSING)
      if (underWay(projectFile, id, stage)) return refused(BEING_MADE)
      const entry = engines[stage].retry(projectFile, id, n, '')
      if (!entry) return refused(GONE)
      const steps = STAGE_STEPS[stage]
      entry.done = new Set(steps.slice(0, steps.indexOf(entry.failedStep ?? steps[0]!)))
      entry.step = null
      run(projectFile, at.root, entry)
      return { ok: true }
    },

    /** Cancels takes waiting or being made; the takes already made stay. */
    async cancel(
      projectFile: string,
      id: string,
      { stage, ns }: { stage: MeshTakeStage; ns: number[] },
    ): Promise<MeshAnswer> {
      const at = await open(projectFile, id)
      if (!at?.ok) return at
      engines[stage].stopTakes(projectFile, id, ns)
      return { ok: true }
    },

    /** Throws a take away at once, made or failed; a chosen one is kept. */
    async drop(
      projectFile: string,
      id: string,
      { stage, n }: { stage: MeshTakeStage; n: number },
    ): Promise<MeshAnswer> {
      const at = await open(projectFile, id)
      if (!at?.ok) return at
      const { root, meshes } = at
      const problems: Problem[] = []
      const lock = await lockOf(root, meshes, problems)
      if (!lock) return refused(unread('The meshes lock could not be read.', problems))
      const chosen = stage === 'picture' ? lock[id]?.picture : lock[id]?.mesh
      let kept = false
      const changed = await engines[stage].changeBoard(
        projectFile,
        id,
        access(root, id, stage),
        ({ board }) => {
          const takes: { n: number; sha?: string }[] =
            stage === 'picture' ? board.pictures : board.meshes
          const index = takes.findIndex((take) => take.n === n)
          if (index < 0) return
          kept =
            (chosen?.take === n && chosen.sha === takes[index]!.sha) ||
            (stage === 'mesh' && board.chosenMesh === n)
          if (!kept) takes.splice(index, 1)
        },
      )
      if (changed && 'ok' in changed) return changed
      if (kept) return refused('A chosen take cannot be dropped.')
      engines[stage].discard(projectFile, id, n)
      await rm(resolveInRoot(root, takeDir(id, stage, n)), { recursive: true, force: true })
      return { ok: true }
    },

    /** Notes that a take has been looked at. */
    async seen(
      projectFile: string,
      id: string,
      { stage, n }: { stage: MeshTakeStage; n: number },
    ): Promise<MeshAnswer> {
      const at = await open(projectFile, id)
      if (!at?.ok) return at
      const changed = await engines[stage].changeBoard(
        projectFile,
        id,
        access(at.root, id, stage),
        ({ board }) => {
          const takes = stage === 'picture' ? board.pictures : board.meshes
          const take = takes.find((t) => t.n === n)
          if (take) take.seen = true
        },
      )
      return changed && 'ok' in changed ? changed : { ok: true }
    },

    /** Chooses a take: a picture is what meshes are made from, a prop's mesh goes in the game. */
    async choose(
      projectFile: string,
      id: string,
      { stage, n }: { stage: MeshTakeStage; n: number },
    ): Promise<MeshAnswer> {
      const at = await open(projectFile, id)
      if (!at?.ok) return at
      const { root, meshes } = at
      const board = await readBoard(root, id)
      if ('ok' in board) return board
      const couldNot = `Take ${n} could not be put in the game.`
      const chosenAt = new Date(now()).toISOString()
      const bytesOf = async (name: string, sha: string | undefined) => {
        const file = resolveInRoot(root, `${takeDir(id, stage, n)}/${name}`)
        if (!existsSync(file)) return null
        const bytes = new Uint8Array(await Bun.file(file).bytes())
        return shaOf(bytes) === sha ? bytes : null
      }

      if (stage === 'picture') {
        const take = board.pictures.find((t) => t.n === n)
        const bytes = take && (await bytesOf(STEP_FILES.cutout.cutout!, take.sha))
        if (!take || !bytes) return refused(GONE)
        const { height: _h, seen: _s, at: _a, n: _n, ...made } = take
        return writeMeshRecords({
          root,
          projectFile,
          meshes,
          id,
          file: { path: chosenPictureFile(id), bytes },
          change: (was) => ({
            manifest: was.manifest,
            lock: { ...was.lock, picture: { ...made, take: n, at: chosenAt } },
          }),
        })
      }

      const take = board.meshes.find((t) => t.n === n)
      if (!take) return refused(GONE)
      if (take.sha === undefined) return refused('This take does not match its picture.')
      const bytes = await bytesOf(STEP_FILES.clean.clean!, take.sha)
      if (!bytes) return refused(`${couldNot} Its file is not on this computer.`)
      if (take.kind === 'humanoid') {
        const problems: Problem[] = []
        if (!(await lockOf(root, meshes, problems))) {
          return refused(unread('The meshes lock could not be read.', problems))
        }
        const changed = await engines.mesh.changeBoard(
          projectFile,
          id,
          access(root, id, stage),
          ({ board }) => void (board.chosenMesh = n),
        )
        return changed && 'ok' in changed ? changed : { ok: true }
      }
      const sha = take.sha
      return writeMeshRecords({
        root,
        projectFile,
        meshes,
        id,
        file: { path: gameFile(meshes, id), bytes },
        change: (was) => ({
          manifest: { file: `${id}.glb`, kind: take.kind, height: take.height },
          lock: {
            ...was.lock,
            mesh: {
              take: n,
              seed: take.seed,
              picture: take.picture,
              words: take.words,
              gameWords: take.gameWords,
              kind: take.kind,
              height: take.height,
              models: take.models,
              sha,
              at: chosenAt,
            },
          },
        }),
      })
    },

    /** Takes a chosen take back; the take is kept. */
    async unchoose(
      projectFile: string,
      id: string,
      { stage }: { stage: MeshTakeStage },
    ): Promise<MeshAnswer> {
      const at = await open(projectFile, id)
      if (!at?.ok) return at
      const { root, meshes } = at
      const problems: Problem[] = []
      const lock = await lockOf(root, meshes, problems)
      if (!lock) return refused(unread('The meshes lock could not be read.', problems))
      const entry = lock[id]
      if (stage === 'mesh' && !entry?.mesh) {
        const changed = await engines.mesh.changeBoard(
          projectFile,
          id,
          access(root, id, stage),
          ({ board }) => void delete board.chosenMesh,
        )
        return changed && 'ok' in changed ? changed : { ok: true }
      }
      const kept = stage === 'picture' ? entry?.mesh && { mesh: entry.mesh } : entry?.picture
      return writeMeshRecords({
        root,
        projectFile,
        meshes,
        id,
        file: {
          path: stage === 'picture' ? chosenPictureFile(id) : gameFile(meshes, id),
          bytes: null,
        },
        change: (was) =>
          stage === 'picture'
            ? {
                manifest: was.manifest,
                ...(kept && { lock: kept as MeshLockEntry }),
              }
            : { ...(was.lock?.picture && { lock: { picture: was.lock.picture } }) },
      })
    },

    /** The file a take is shown with: its cut-out, or its sheet of views; null when it is not there. */
    async takeFile(
      projectFile: string,
      id: string,
      stage: MeshTakeStage,
      n: number,
    ): Promise<string | null> {
      const at = await open(projectFile, id)
      if (!at?.ok) return null
      const folder = resolveInRoot(at.root, takeDir(id, stage, n))
      const names =
        stage === 'picture'
          ? [STEP_FILES.cutout.cutout!]
          : [STEP_FILES.views.views!, STEP_FILES.views.meshViews!]
      return names.map((name) => join(folder, name)).find((file) => existsSync(file)) ?? null
    },

    /** The chosen picture's file; null when there is none. */
    async pictureFile(projectFile: string, id: string): Promise<string | null> {
      const at = await open(projectFile, id)
      if (!at?.ok) return null
      const file = resolveInRoot(at.root, chosenPictureFile(id))
      return existsSync(file) ? file : null
    },

    /** What is being made and what failed, by mesh. */
    making(projectFile: string): Record<string, MeshActivity> {
      const all: Record<string, MeshActivity> = {}
      for (const engine of [engines.picture, engines.mesh]) {
        const said = engine.making(projectFile, (entries) => ({
          making: entries.filter((entry) => entry.state !== 'failed').length,
          failed: entries.some((entry) => entry.state === 'failed'),
        }))
        for (const [id, activity] of Object.entries(said)) {
          if (!activity.making && !activity.failed) continue
          const before = all[id] ?? { making: 0, failed: false }
          all[id] = {
            making: before.making + activity.making,
            failed: before.failed || activity.failed,
          }
        }
      }
      return all
    },

    /**
     * Removes the take folders no board lists and no take in memory holds: what a job left when
     * the studio was stopped in it.
     */
    async sweep(projectFile: string): Promise<void> {
      const root = dirname(projectFile)
      const folders = await readdir(resolveInRoot(root, MESH_TAKES_DIR)).catch(() => [])
      for (const id of folders) {
        const board = await readBoard(root, id)
        if ('ok' in board) continue
        const dir = resolveInRoot(root, `${MESH_TAKES_DIR}/${id}`)
        for (const name of await readdir(dir).catch(() => [])) {
          const [, stage, n] = /^(picture|mesh)-(\d+)$/.exec(name) ?? []
          if (!stage) continue
          const of = stage as MeshTakeStage
          const takes: { n: number }[] = of === 'picture' ? board.pictures : board.meshes
          if (takes.some((take) => take.n === Number(n))) continue
          if (engines[of].entry(projectFile, id, Number(n))) continue
          await rm(join(dir, name), { recursive: true, force: true })
        }
      }
    },
  }
}

/** The name the studio shows for a mesh the game gave no title: its id as words. */
function nameOf(id: string): string {
  const words = id.replaceAll('-', ' ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}
