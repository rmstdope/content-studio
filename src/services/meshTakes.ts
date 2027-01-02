import { createHash, randomInt } from 'node:crypto'
import { existsSync } from 'node:fs'
import { copyFile, mkdir, readdir, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { imageModel } from '../core/imageModels'
import { meshName, type MeshEntry, type MeshLockEntry, type MeshLock } from '../core/meshes'
import {
  meshFailure,
  LIKE_STRENGTH,
  meshPrompt,
  PaintReportSchema,
  partOfStep,
  partStates,
  takeSecondsLeft,
  type MakeMeshTakes,
  type MeshActivity,
  type MeshBoard,
  type MeshFrom,
  type MeshPageView,
  type PosesState,
  type RedrawMeshTakes,
  type MeshStageView,
  type TurningTake,
  type TurnMeshTake,
  type MeshTake,
  type MeshTakeMade,
  type MeshTakeStage,
  type PictureTake,
} from '../core/meshTakes'
import {
  FACING_TURN,
  hasTexture,
  meshSettings,
  type MeshColour,
  type MeshSettings,
} from '../core/meshSettings'
import { meshWords } from '../core/meshWords'
import { goneWhy } from '../core/moreLike'
import { resolveInRoot } from '../core/paths'
import { MESH_PICTURES_DIR, type MeshesConfig, type Problem } from '../core/project'
import type { Figures, TimeKey } from '../core/takeTimes'
import { assertFolderReadable, unread, writeOrRefuse } from './files'
import type { ImageGenerator } from './images'
import { drawMeshChange } from './meshChange'
import { readMeshEdits, saveMeshSettings, saveMeshWords, type WordsChange } from './meshEdits'
import {
  paintsMesh,
  STAGE_STEPS,
  STEP_FILES,
  type MeshJobs,
  type MeshRequest,
  type MeshStep,
} from './meshJob'
import {
  boardFile,
  chosenState,
  gameFile,
  isInGame,
  MESH_TAKES_DIR,
  readMeshBoard as readBoard,
  takeDir,
  waitingChoice,
} from './meshBoards'
import { takeHasLongClothes } from './meshClothes'
import { createMeshPoses, riggedFile, type PosedTake } from './meshPoses'
import { createMeshRedraw, isOld, posesViews, viewsSheet } from './meshRedraw'
import { readMeshList, readMeshRecords, writeMeshRecords } from './meshRecords'
import type { CommitResult } from './musicClips'
import { createSerial } from './serial'
import { createTakeEngine, type TakeEntry } from './takeEngine'
import { recordTakeTime, takeFigures } from './takeTimes'
import { openProject, type ProjectFailure } from './workspace'

const chosenPictureFile = (id: string) => `${MESH_PICTURES_DIR}/${id}.png`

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
const ELSEWHERE = 'Its take is not on this computer, so nothing can be made from it.'
const SOURCE = 'source.png'
const REFUSED = 'This take does not match its picture.'
const BEING_TURNED = 'It is being turned already.'

/** The files of a mesh take its shape is, from which another take is made with other settings. */
const SHAPE_FILES = [
  STEP_FILES.cutout.cutout!,
  STEP_FILES.mesh.mesh!,
  STEP_FILES.colour.coloured!,
  STEP_FILES.solid.solid!,
]
/** The steps an adjusted take has from the take it came from. */
const SHAPE_STEPS: readonly MeshStep[] = ['mesh', 'colour', 'solid']

/** What a take says of the painter's report; nothing of one that cannot be read. */
async function unpaintedIn(report: string): Promise<Pick<MeshTake, 'unpainted'>> {
  const read = PaintReportSchema.safeParse(
    await Bun.file(report)
      .json()
      .catch(() => null),
  )
  const unpainted = read.data?.unpainted
  return unpainted === 'all' || unpainted?.length ? { unpainted } : {}
}

/** What a step is timed as: cleaning that paints the mesh is timed apart from cleaning that does not. */
function timeKeyOfStep(
  step: Exclude<MeshStep, 'rig' | 'poses'>,
  kind: MeshEntry['kind'],
  colour?: MeshColour,
): TimeKey {
  return step === 'clean' && paintsMesh(kind, colour) ? 'mesh-clean-painted' : `mesh-${step}`
}

/**
 * Records how long a step took, but for a cleaning that was to paint the mesh and painted nothing:
 * it drew no sides, so its time says nothing of the next one that does.
 */
async function recordStepTime(
  projectFile: string,
  key: TimeKey,
  seconds: number,
  folder: string,
): Promise<void> {
  const report = join(folder, STEP_FILES.clean.paint!)
  if (key === 'mesh-clean-painted' && (await unpaintedIn(report)).unpainted === 'all') return
  await recordTakeTime(projectFile, key, seconds)
}

/** The seconds each step of a mesh of this kind and colour is said to take. */
const stepFigures =
  (figures: Figures, kind: MeshEntry['kind'], colour?: MeshColour) =>
  (step: string): number =>
    figures[timeKeyOfStep(step as Exclude<MeshStep, 'rig' | 'poses'>, kind, colour)].seconds

/** How a mesh take is to be made. */
type Shape = Pick<
  MeshTake,
  'kind' | 'height' | 'detail' | 'texture' | 'colour' | 'turn' | 'turned'
> & {
  /** The game's height it was asked for against. */
  gameHeight: number
}

/** A take waiting, being made or failed, with what it is made from. */
interface Entry extends TakeEntry {
  stage: MeshTakeStage
  /** The game's entry when the take was asked for. */
  mesh: MeshEntry
  seed: number
  /** For a mesh: the picture it is made from, and its words. */
  picture?: { take: number; sha: string; words: string }
  /** For a mesh: how it is made. */
  shape?: Shape
  /** For a picture: the words it is made from, and the game's words they were written over. */
  words?: string
  gameWords?: string
  /** For a take made from another. */
  from?: MeshFrom
  /**
   * For a turn asked for on Poses: the way the front pointed. Made, the take is chosen and posed,
   * if the take it is turned from is still the chosen one.
   */
  turning?: TurnMeshTake['facing']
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

/** The mesh takes of the studio's Meshes pages. */
export type MeshTakes = ReturnType<typeof createMeshTakes>

/**
 * Makes, lists, chooses and drops the takes of meshes (§8.15). The jobs run one after another;
 * the takes waiting, being made and failed are kept in memory, the rest on each mesh's board.
 */
export function createMeshTakes({
  jobs,
  painter,
  ready,
  now = () => Date.now(),
  seed = () => randomInt(2 ** 31),
}: {
  jobs: MeshJobs
  /** Paints a change of part of a picture. */
  painter: ImageGenerator
  /** Whether this computer has what making a take needs. */
  ready: (projectFile: string) => Promise<boolean>
  now?: () => number
  seed?: () => number
}) {
  const boards = createSerial()
  /** The turns asked for and not yet listed as takes, so two presses at once make one. */
  const asking = new Set<string>()
  const posing = createMeshPoses(jobs)
  const redrawing = createMeshRedraw(jobs)
  /** What each project's computer last answered, for the reads made while views are drawn. */
  const lastReady = new Map<string, boolean>()
  const askReady = async (projectFile: string) => {
    const answer = await ready(projectFile)
    lastReady.set(projectFile, answer)
    return answer
  }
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

  /** A mesh take as its poses know it. */
  const posed = (projectFile: string, root: string, id: string, n: number): PosedTake => ({
    projectFile,
    id,
    n,
    folder: resolveInRoot(root, takeDir(id, 'mesh', n)),
  })

  const bytesAt = async (file: string) => new Uint8Array(await Bun.file(file).bytes())

  /** What the lock says of a take put in the game as `sha`, without or with a skeleton. */
  const lockedMesh = (take: MeshTake, sha: string, takeSha?: string, longClothes = false) => ({
    take: take.n,
    seed: take.seed,
    picture: take.picture,
    words: take.words,
    gameWords: take.gameWords,
    kind: take.kind,
    height: take.height,
    ...(take.gameHeight !== undefined && { gameHeight: take.gameHeight }),
    ...(take.detail && { detail: take.detail }),
    ...(take.texture && { texture: take.texture }),
    ...(take.colour && { colour: take.colour }),
    ...(take.turn && { turn: take.turn }),
    models: take.models,
    sha,
    ...(takeSha !== undefined && { takeSha }),
    ...(longClothes && { longClothes: true as const }),
    at: new Date(now()).toISOString(),
  })

  /**
   * The picture a mesh take was made from, as choosing it writes it; undefined when it cannot be
   * chosen any more: its take is dropped, or its file is not on this computer.
   */
  async function pictureChoice(
    root: string,
    id: string,
    board: MeshBoard,
    { take: n, sha }: MeshTake['picture'],
  ) {
    const take = board.pictures.find((t) => t.n === n && t.sha === sha)
    const file = resolveInRoot(root, `${takeDir(id, 'picture', n)}/${STEP_FILES.cutout.cutout!}`)
    if (!take || !existsSync(file)) return undefined
    const bytes = await bytesAt(file)
    if (shaOf(bytes) !== sha) return undefined
    const { height: _h, seen: _s, at: _a, n: _n, from: _f, ...made } = take
    return {
      lock: { ...made, take: n, at: new Date(now()).toISOString() },
      file: { path: chosenPictureFile(id), bytes },
    }
  }

  /**
   * `entry`, the lock's, with a mesh's own picture chosen beside it, and the picture file to write
   * with it, which puts a missing one back. An entry that names that picture already is left as it
   * is, and so is all of it when the picture cannot be chosen.
   */
  const withPicture = (
    entry: MeshLockEntry | undefined,
    picture: Awaited<ReturnType<typeof pictureChoice>>,
  ) =>
    picture
      ? {
          lock:
            entry?.picture?.sha === picture.lock.sha ? entry : { ...entry, picture: picture.lock },
          also: picture.file,
        }
      : { lock: entry }

  /** Takes a humanoid's waiting choice off the board; a failure when the board cannot be used. */
  async function forgetChoice(projectFile: string, root: string, id: string, only?: number) {
    const changed = await engines.mesh.changeBoard(
      projectFile,
      id,
      access(root, id, 'mesh'),
      ({ board }) => {
        if (only === undefined || board.chosenMesh === only) delete board.chosenMesh
      },
    )
    return changed && 'ok' in changed ? changed : null
  }

  /** Puts a take with its skeleton in the game, from the files its poses left. */
  async function putRigged(
    projectFile: string,
    { root, meshes, mesh }: { root: string; meshes: MeshesConfig; mesh: MeshEntry },
    take: MeshTake,
  ): Promise<MeshAnswer> {
    const of = posed(projectFile, root, mesh.id, take.n)
    if (posing.stateOf(of).state !== 'made') return refused('Its poses are not made yet.')
    const bytes = await bytesAt(riggedFile(of.folder))
    // Only poses drawn as now are of a skeleton that holds long clothes together.
    const holds = !posesViews(of.folder)?.old && takeHasLongClothes(of.folder)
    const board = await readBoard(root, mesh.id)
    if ('ok' in board) return board
    const kept = await noteChosen(projectFile, { root, meshes, mesh }, mesh.id, board)
    if (kept) return kept
    const noted = await noteSeen(projectFile, root, mesh.id, 'mesh', take.n)
    if (noted && 'ok' in noted) return noted
    const picture = await pictureChoice(root, mesh.id, board, take.picture)
    const written = await writeMeshRecords({
      root,
      projectFile,
      meshes,
      id: mesh.id,
      file: { path: gameFile(meshes, mesh.id), bytes },
      change: (was) => {
        const { lock, also } = withPicture(was.lock, picture)
        return {
          manifest: { file: `${mesh.id}.glb`, kind: mesh.kind, height: take.height },
          lock: { ...lock, mesh: lockedMesh(take, shaOf(bytes), take.sha, holds) },
          also,
        }
      },
    })
    if (!written.ok) return written
    return (await forgetChoice(projectFile, root, mesh.id, take.n)) ?? written
  }

  /** The take `n` of a humanoid that has a mesh, to try in its poses, or what to answer instead. */
  async function humanoidTake(
    projectFile: string,
    id: string,
    n: number,
  ): Promise<
    | { answer: MeshAnswer }
    | {
        answer?: undefined
        at: { root: string; meshes: MeshesConfig; mesh: MeshEntry }
        take: MeshTake
        of: PosedTake
      }
  > {
    const at = await open(projectFile, id)
    if (!at?.ok) return { answer: at }
    if (at.mesh.kind !== 'humanoid') return { answer: refused('Only a humanoid has poses.') }
    const board = await readBoard(at.root, id)
    if ('ok' in board) return { answer: board }
    const take = board.meshes.find((t) => t.n === n)
    if (!take?.sha) return { answer: refused(take ? REFUSED : GONE) }
    return { at, take, of: posed(projectFile, at.root, id, n) }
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
        const adjusted = entry.from?.how === 'adjust'
        const from = entry.failedStep ?? (adjusted ? 'clean' : undefined)
        const takeFolder = takeDir(mesh.id, stage, n)
        const origin = entry.from
        const words = entry.words ?? mesh.text
        const { gameHeight, turned, ...shape } = entry.shape ?? {
          kind: mesh.kind,
          height: mesh.height,
          gameHeight: mesh.height,
        }
        const request: MeshRequest = {
          id: mesh.id,
          kind: shape.kind,
          height: shape.height,
          folder,
          seed: entry.seed,
          ...(from && { from }),
          ...(stage === 'picture'
            ? {
                stage,
                prompt: meshPrompt(words, mesh.kind),
                ...(origin?.how === 'like' && {
                  start: { file: join(folder, SOURCE), strength: LIKE_STRENGTH[origin.closeness] },
                }),
                ...(origin?.how === 'change' && {
                  draw: async (stop?: AbortSignal) => {
                    const { nothing } = await drawMeshChange(
                      painter,
                      {
                        root,
                        folder: takeFolder,
                        instruction: origin.instruction,
                        ...(origin.area && { area: origin.area }),
                        seed: entry.seed,
                      },
                      stop,
                    )
                    entry.from = { ...origin, nothing }
                  },
                }),
              }
            : {
                stage,
                picture: join(folder, STEP_FILES.cutout.cutout!),
                ...(shape.detail && { detail: shape.detail }),
                ...(shape.texture && { texture: shape.texture }),
                ...(shape.colour && { colour: shape.colour }),
                turn: shape.turn ?? 0,
              }),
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
              // A take made from another takes another time than one made from words. The
              // steps of the poses, which are not timed, are never a take's.
              const { step } = progress
              if (
                step !== 'rig' &&
                step !== 'poses' &&
                !jobs.standIn &&
                (!entry.from || adjusted)
              ) {
                const key = timeKeyOfStep(step, shape.kind, shape.colour)
                void recordStepTime(projectFile, key, progress.seconds, request.folder)
              }
            }
          },
        })
        if (result.status === 'cancelled' || signal.aborted) return remove()
        if (result.status === 'failed') {
          entry.failedStep = result.step
          entry.step = null
          const why = meshFailure(stage, result.step, result.reason)
          // A turn is one step to the person who asked for it.
          throw new Error(entry.turning ? why.replace(/^.*? stopped:/, 'Turning it stopped:') : why)
        }
        const file = result.status === 'refused' ? undefined : result.files
        const bytes = async (path: string) => new Uint8Array(await Bun.file(path).bytes())
        const take = {
          n,
          words: entry.picture?.words ?? words,
          gameWords: entry.gameWords ?? mesh.text,
          ...shape,
          ...(gameHeight !== shape.height && { gameHeight }),
          ...(turned && { turned }),
          seed: entry.seed,
          at: new Date(now()).toISOString(),
          seen: false,
        }
        const add: (board: MeshBoard) => void =
          stage === 'picture'
            ? await (async () => {
                const picture: PictureTake = {
                  ...take,
                  prompt:
                    entry.from?.how === 'change'
                      ? entry.from.instruction
                      : meshPrompt(words, mesh.kind),
                  models: PICTURE_MODELS,
                  ...(entry.from && entry.from.how !== 'adjust' && { from: entry.from }),
                  sha: shaOf(await bytes(file!.cutout!)),
                }
                return (board: MeshBoard) => void board.pictures.push(picture)
              })()
            : await (async () => {
                const model: MeshTake = {
                  ...take,
                  ...(entry.from?.how === 'adjust' && { from: entry.from }),
                  ...(file?.paint && (await unpaintedIn(file.paint))),
                  models: MESH_MODELS,
                  picture: { take: entry.picture!.take, sha: entry.picture!.sha },
                  ...(result.status === 'refused'
                    ? { refused: result.reason }
                    : { sha: shaOf(await bytes(file!.clean!)) }),
                }
                return (board: MeshBoard) => void board.meshes.push(model)
              })()
        // What is in the game, which a turn goes by; read before the board's turn.
        const config = entry.turning ? await open(projectFile, mesh.id) : null
        const lock = config?.ok ? await lockOf(root, config.meshes, []) : null
        let listed = false
        let posesAfter: number | undefined
        const saved = await engine.changeBoard(
          projectFile,
          mesh.id,
          made,
          ({ board }) => {
            if (signal.aborted) return
            add(board)
            const source = entry.from?.how === 'adjust' ? entry.from.take : undefined
            if (entry.turning && lock && source === chosenTake(board, lock[mesh.id])) {
              board.chosenMesh = n
              if (result.status === 'done') posesAfter = source
            }
            const takes: { n: number }[] = stage === 'picture' ? board.pictures : board.meshes
            takes.sort((a, b) => a.n - b.n)
            entry.decided = true
            listed = true
          },
          undefined,
          // Once the board is saved, and still in its turn, so that no read sees the take chosen
          // without its poses under way.
          async () => {
            if (posesAfter === undefined) return
            const now = config!.ok ? config!.mesh : mesh
            posing.start(posed(projectFile, root, mesh.id, n), now, posesAfter)
          },
        )
        if (saved && 'ok' in saved) throw new Error(`${saved.file} cannot be used`)
        if (!listed) await remove()
      },
    })
  }

  /** The humanoid take that is chosen: the one waiting on the board, else the one in the game. */
  const chosenTake = (board: MeshBoard, entry: MeshLockEntry | undefined) =>
    board.chosenMesh ?? board.meshes.find((take) => isInGame(take, entry))?.n

  /** The turn of the chosen take `of` under way, or else the last that failed. */
  function turnView(
    entries: Entry[],
    of: number,
    takes: MeshTake[],
    figures: Figures,
  ): TurningTake | undefined {
    const turns = entries.filter(
      (entry) =>
        entry.turning &&
        entry.from?.how === 'adjust' &&
        entry.from.take === of &&
        !takes.some((take) => take.n === entry.n),
    )
    const turn = turns.find((entry) => entry.state !== 'failed') ?? turns.at(-1)
    if (!turn) return undefined
    const elapsed = turn.step ? (now() - turn.stepStartedAt) / 1000 : 0
    return {
      of,
      n: turn.n,
      facing: turn.turning!,
      state: turn.state === 'making' ? 'turning' : turn.state,
      ...(turn.state === 'failed' && { reason: turn.message }),
      secondsLeft: takeSecondsLeft(
        'mesh',
        stepFigures(figures, turn.shape?.kind ?? turn.mesh.kind, turn.shape?.colour),
        turn.done,
        turn.step,
        elapsed,
      ),
    }
  }

  const newEntry = (
    stage: MeshTakeStage,
    mesh: MeshEntry,
    n: number,
    of: Partial<
      Pick<Entry, 'picture' | 'words' | 'gameWords' | 'from' | 'shape' | 'seed' | 'turning'>
    > = {},
  ): Entry => ({
    n,
    stage,
    mesh,
    seed: seed(),
    ...of,
    state: 'waiting',
    startedAt: now(),
    message: '',
    hash: '',
    done: new Set<MeshStep>(of.from?.how === 'adjust' ? SHAPE_STEPS : []),
    step: null,
    stepStartedAt: now(),
  })

  const underWay = (projectFile: string, id: string, stage: MeshTakeStage) =>
    engines[stage].entriesOf(projectFile, id).some((entry) => entry.state !== 'failed')

  /** Whether the files of a mesh take's shape are on this computer. */
  const hasShape = (root: string, id: string, n: number) =>
    SHAPE_FILES.every((name) =>
      existsSync(resolveInRoot(root, `${takeDir(id, 'mesh', n)}/${name}`)),
    )

  /**
   * What an adjusted take is made of: the shape of `asked.take`, with these settings. A refusal when
   * that take cannot be adjusted.
   */
  async function adjustment(
    root: string,
    mesh: MeshEntry,
    asked: NonNullable<MakeMeshTakes['adjust']>,
  ) {
    const board = await readBoard(root, mesh.id)
    if ('ok' in board) return board
    const source = board.meshes.find((t) => t.n === asked.take)
    if (!source) return refused(GONE)
    if (source.sha === undefined) return refused(REFUSED)
    if (!hasShape(root, mesh.id, source.n)) return refused(ELSEWHERE)
    const turn = ((source.turn ?? 0) + FACING_TURN[asked.facing]) % 360
    const shape: Shape = {
      kind: source.kind,
      height: asked.height,
      // A height left as it was is still measured against what the game said then.
      gameHeight:
        asked.height === source.height ? (source.gameHeight ?? source.height) : mesh.height,
      ...(asked.detail !== 'normal' && { detail: asked.detail }),
      ...(asked.texture === 1024 && hasTexture(source.kind) && { texture: asked.texture }),
      ...(asked.colour === 'own' && { colour: asked.colour }),
      ...(turn !== 0 && { turn: turn as Shape['turn'] }),
      ...(asked.facing !== 'towards' && { turned: true }),
    }
    return {
      ok: true as const,
      folder: takeDir(mesh.id, 'mesh', source.n),
      of: {
        shape,
        seed: source.seed,
        picture: { ...source.picture, words: source.words },
        gameWords: source.gameWords,
        from: { how: 'adjust' as const, take: source.n },
      },
    }
  }

  /** How a mesh take was made, as the page says it. */
  const madeView = (root: string, id: string, take: MeshTake): MeshTakeMade => ({
    kind: take.kind,
    height: take.height,
    detail: take.detail ?? 'normal',
    texture: take.texture ?? 512,
    colour: take.colour ?? 'picture',
    ...(take.turned && { turned: take.turned }),
    picture: take.picture.take,
    here: hasShape(root, id, take.n),
  })

  /** A stage as the page shows it. */
  function stageView(
    stage: MeshTakeStage,
    board: MeshBoard,
    entries: Entry[],
    figures: Figures,
    mesh: MeshEntry,
    colour: MeshColour,
    words: string,
    made: (take: MeshTake) => MeshTakeMade,
    old: (n: number) => { old?: true; oldPoses?: true },
  ): MeshStageView {
    const takes: (PictureTake | MeshTake)[] = stage === 'picture' ? board.pictures : board.meshes
    const { pending, failed } = engines[stage].split(entries, takes)
    const current = pending.find((entry) => entry.state === 'making')
    const left = (entry: Entry) =>
      takeSecondsLeft(
        stage,
        stepFigures(figures, entry.shape?.kind ?? entry.mesh.kind, entry.shape?.colour),
        entry.done,
        entry.step,
        entry.step ? (now() - entry.stepStartedAt) / 1000 : 0,
      )
    return {
      takes: takes.map((take) => ({
        n: take.n,
        seen: take.seen,
        ...('refused' in take && take.refused !== undefined && { refused: take.refused }),
        ...('unpainted' in take && take.unpainted && { unpainted: take.unpainted }),
        ...(stage === 'picture' && take.words !== words && { words: take.words }),
        ...('from' in take && take.from && { from: take.from }),
        ...('picture' in take && { made: made(take), ...old(take.n) }),
      })),
      making: pending.length
        ? {
            current: current
              ? {
                  n: current.n,
                  ...(current.picture && !current.from && { picture: current.picture.take }),
                  ...(current.from && { from: current.from }),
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
        ...(entry.from && { from: entry.from }),
        // An adjusted take has its shape already.
        ...(entry.from &&
          entry.from.how !== 'adjust' &&
          !takes.some((take) => take.n === entry.from!.take) && { gone: true }),
      })),
      secondsPerTake: takeSecondsLeft(
        stage,
        stepFigures(figures, mesh.kind, colour),
        new Set(),
        null,
        0,
      ),
    }
  }

  /** Notes on the board that a take has been looked at; choosing it counts. */
  const noteSeen = (
    projectFile: string,
    root: string,
    id: string,
    stage: MeshTakeStage,
    n: number,
  ) =>
    engines[stage].changeBoard(projectFile, id, access(root, id, stage), ({ board }) => {
      const takes = stage === 'picture' ? board.pictures : board.meshes
      const take = takes.find((t) => t.n === n)
      if (take) take.seen = true
    })

  /** A stage with its chosen takes no longer new, whether or not the board noted them. */
  const chosenSeen = (stage: MeshStageView, chosen: number[]): MeshStageView => ({
    ...stage,
    takes: stage.takes.map((take) => (chosen.includes(take.n) ? { ...take, seen: true } : take)),
  })

  /** The numbers of the chosen takes that are this computer's, by stage. */
  const chosenHere = (
    standing: ReturnType<typeof chosenState> | undefined,
  ): Record<MeshTakeStage, number[]> => ({
    picture: standing?.picture?.here ? [standing.picture.n] : [],
    mesh: [standing?.mesh, standing?.mesh?.behind].flatMap((take) => (take?.here ? [take.n] : [])),
  })

  /**
   * Notes the takes chosen now as looked at, before the choice changes: one chosen by an earlier
   * version of the studio was never noted, and would turn new.
   */
  const noteChosen = async (
    projectFile: string,
    { root, meshes, mesh }: { root: string; meshes: MeshesConfig; mesh: MeshEntry },
    id: string,
    board: MeshBoard,
  ) => {
    const lock = await lockOf(root, meshes, [])
    if (!lock) return null
    const chosen = chosenHere(chosenState(root, meshes, mesh, board, lock[id]))
    for (const stage of ['picture', 'mesh'] as const) {
      for (const n of chosen[stage]) {
        const noted = await noteSeen(projectFile, root, id, stage, n)
        if (noted && 'ok' in noted) return noted
      }
    }
    return null
  }

  async function view(
    projectFile: string,
    id: string,
  ): Promise<MeshPageView | ProjectFailure | null> {
    const at = await open(projectFile, id)
    if (!at?.ok) return at
    const { root, meshes, mesh } = at
    await assertFolderReadable(resolveInRoot(root, `${MESH_TAKES_DIR}/${id}`))
    const read = await engines.picture.read(projectFile, id, access(root, id, 'picture'), () =>
      engines.mesh.entriesOf(projectFile, id).map((entry) => ({ ...entry })),
    )
    if ('ok' in read) return read
    const { board } = read.board
    const problems: Problem[] = []
    const lock = await lockOf(root, meshes, problems)
    const wordsProblems: Problem[] = []
    const edits = await readMeshEdits(root, wordsProblems)
    const words = meshWords(edits?.[id], mesh.text)
    const figures = await takeFigures(projectFile)
    const settings = meshSettings(edits?.[id], mesh.kind)
    const adjustSeconds = (colour: MeshColour) =>
      takeSecondsLeft(
        'mesh',
        stepFigures(figures, mesh.kind, colour),
        new Set(SHAPE_STEPS),
        null,
        0,
      )
    const made = (take: MeshTake) => madeView(root, id, take)
    const old = (n: number) => {
      const { folder } = posed(projectFile, root, id, n)
      return {
        ...(viewsSheet(folder)?.old && { old: true as const }),
        ...(posesViews(folder)?.old && { oldPoses: true as const }),
        ...(mesh.kind === 'humanoid' &&
          takeHasLongClothes(folder) && { longClothes: true as const }),
      }
    }
    const picture = stageView(
      'picture',
      board,
      read.entries,
      figures,
      mesh,
      settings.colour,
      words.text,
      made,
      old,
    )
    const model = stageView(
      'mesh',
      board,
      read.also,
      figures,
      mesh,
      settings.colour,
      words.text,
      made,
      old,
    )
    const redraw = redrawing.stateOf(projectFile, id)
    const standing = lock && chosenState(root, meshes, mesh, board, lock[id])
    const lockWords = lock?.[id]?.picture?.words
    if (standing?.picture && lockWords !== words.text) standing.picture.words = lockWords
    let poses: Record<number, PosesState> | undefined
    if (mesh.kind === 'humanoid') {
      const shown = [standing?.mesh?.n, standing?.mesh?.behind?.n].filter((n) => n !== undefined)
      poses = Object.fromEntries(
        shown.map((n) => [n, posing.stateOf(posed(projectFile, root, id, n))]),
      )
    }
    const turning =
      mesh.kind === 'humanoid' && standing?.mesh
        ? turnView(read.also, standing.mesh.n, board.meshes, figures)
        : undefined
    const tried = Object.values(poses ?? {}).some((p) => p.state === 'making')
    const busy = Boolean(picture.making || model.making) || tried
    return {
      id,
      name: meshName(mesh),
      kind: mesh.kind,
      height: mesh.height,
      words,
      settings,
      secondsPerAdjust: { picture: adjustSeconds('picture'), own: adjustSeconds('own') },
      ...(!edits && { wordsProblems }),
      picture: chosenSeen(picture, chosenHere(standing ?? undefined).picture),
      mesh: chosenSeen(model, chosenHere(standing ?? undefined).mesh),
      ...(poses && { poses }),
      ...(turning && { turning }),
      ...(redraw && { redraw }),
      chosen: standing ? { ok: true, ...standing } : { ok: false, problems },
      // Not asked while takes are being made or drawn again, which is when the page asks again
      // each second: the answer starts programs. Drawing leaves the page usable, so it says what
      // was answered last.
      ready:
        busy ||
        ((redraw?.drawing ? lastReady.get(projectFile) : undefined) ??
          (await askReady(projectFile))),
      busy,
    }
  }

  /** Copies what an adjusted take starts with into its folder, and starts the jobs reserved. */
  async function begin(
    projectFile: string,
    root: string,
    id: string,
    stage: MeshTakeStage,
    reserved: Entry[],
    copies: [from: string, to: string][],
  ): Promise<void> {
    if (copies.length) {
      try {
        for (const entry of reserved) {
          // Copied now, so choosing or dropping meanwhile does not change what it is made from.
          for (const [from, name] of copies) {
            const to = resolveInRoot(root, `${takeDir(id, stage, entry.n)}/${name}`)
            await mkdir(dirname(to), { recursive: true })
            await copyFile(resolveInRoot(root, from), to)
          }
        }
      } catch (error) {
        // No job has begun: nothing may be left waiting for one, or on disk.
        for (const entry of reserved) {
          engines[stage].discard(projectFile, id, entry.n)
          const folder = resolveInRoot(root, takeDir(id, stage, entry.n))
          await rm(folder, { recursive: true, force: true }).catch(() => {})
        }
        throw error
      }
    }
    for (const entry of reserved) run(projectFile, root, entry)
  }

  return {
    view,

    /**
     * Turns a humanoid's take `n` so that the front that pointed `facing` faces the viewer: a new
     * take from its shape, which is chosen and posed once made. It waits for any other take.
     */
    async turn(projectFile: string, id: string, { n, facing }: TurnMeshTake): Promise<MeshAnswer> {
      const at = await open(projectFile, id)
      if (!at?.ok) return at
      const { root, meshes, mesh } = at
      if (mesh.kind !== 'humanoid') return refused('Only a humanoid has poses.')
      if (!(await ready(projectFile))) return refused(MISSING)
      const lock = await lockOf(root, meshes, [])
      if (!lock) return refused('The meshes lock could not be read.')
      const board = await readBoard(root, id)
      if ('ok' in board) return board
      const source = board.meshes.find((take) => take.n === n)
      if (!source) return refused(GONE)
      if (n !== chosenTake(board, lock[id]))
        return refused('Only the chosen mesh take can be turned.')
      const from = await adjustment(root, mesh, {
        take: n,
        height: source.height,
        detail: source.detail ?? 'normal',
        texture: source.texture ?? 512,
        colour: source.colour ?? 'picture',
        facing,
      })
      if (!from.ok) return from
      const key = `${projectFile}\0${id}\0${n}`
      const running = engines.mesh
        .entriesOf(projectFile, id)
        .some(
          (e) => e.turning && e.state !== 'failed' && e.from?.how === 'adjust' && e.from.take === n,
        )
      // Looked at and noted with nothing awaited between.
      if (running || asking.has(key)) return refused(BEING_TURNED)
      asking.add(key)
      try {
        const reserved = await engines.mesh.reserve(
          projectFile,
          id,
          access(root, id, 'mesh', lock[id]?.mesh?.take),
          1,
          (number) => newEntry('mesh', mesh, number, { ...from.of, turning: facing }),
        )
        if (!Array.isArray(reserved)) return reserved
        const copies = SHAPE_FILES.map((name): [string, string] => [`${from.folder}/${name}`, name])
        await begin(projectFile, root, id, 'mesh', reserved, copies)
      } finally {
        asking.delete(key)
      }
      return { ok: true }
    },

    /** Asks for `count` more takes of one stage. */
    async make(
      projectFile: string,
      id: string,
      { stage, count, like, change, adjust }: MakeMeshTakes,
    ): Promise<MeshAnswer> {
      const at = await open(projectFile, id)
      if (!at?.ok) return at
      const { root, meshes, mesh } = at
      if (!(await ready(projectFile))) return refused(MISSING)
      const problems: Problem[] = []
      const lock: MeshLock | null = await lockOf(root, meshes, problems)
      let of: Parameters<typeof newEntry>[3] = {}
      // The files a new take's folder starts with: from where, and as what.
      let copies: [from: string, to: string][] = []
      const editProblems: Problem[] = []
      const edits = adjust ? {} : await readMeshEdits(root, editProblems)
      if (!edits) return refused(unread('The meshes edits could not be read.', editProblems))
      if (stage === 'mesh') {
        if (!lock) return refused(unread('The meshes lock could not be read.', problems))
        if (adjust) {
          const from = await adjustment(root, mesh, adjust)
          if (!from.ok) return from
          of = from.of
          copies = SHAPE_FILES.map((name) => [`${from.folder}/${name}`, name])
        } else {
          const chosen = lock[id]?.picture
          if (!chosen || !existsSync(resolveInRoot(root, chosenPictureFile(id)))) {
            return refused(NO_PICTURE)
          }
          const settings = meshSettings(edits[id], mesh.kind)
          of = {
            picture: { take: chosen.take, sha: chosen.sha, words: chosen.words },
            shape: {
              kind: mesh.kind,
              height: settings.height ?? mesh.height,
              gameHeight: mesh.height,
              ...(settings.detail !== 'normal' && { detail: settings.detail }),
              ...(settings.texture === 1024 && { texture: settings.texture }),
              ...(settings.colour === 'own' && { colour: settings.colour }),
            },
          }
          copies = [[chosenPictureFile(id), STEP_FILES.cutout.cutout!]]
        }
      } else {
        of = { words: meshWords(edits[id], mesh.text).text }
        const asked = like ?? change
        if (asked) {
          const board = await readBoard(root, id)
          if ('ok' in board) return board
          const take = board.pictures.find((t) => t.n === asked.take)
          const source = `${takeDir(id, stage, asked.take)}/${STEP_FILES.concept.concept}`
          copies = [[source, SOURCE]]
          if (!take || !existsSync(resolveInRoot(root, source))) return refused(ELSEWHERE)
          // A change keeps the picture, so it keeps the words the picture was made from.
          of = like
            ? { words: of.words, from: { how: 'like', ...like } }
            : { words: take.words, gameWords: take.gameWords, from: { how: 'change', ...change! } }
        }
      }
      if (underWay(projectFile, id, stage)) return refused(BEING_MADE)
      const taken = (stage === 'picture' ? lock?.[id]?.picture : lock?.[id]?.mesh)?.take
      const reserved = await engines[stage].reserve(
        projectFile,
        id,
        access(root, id, stage, taken),
        count,
        (n) => newEntry(stage, mesh, n, of),
      )
      if (!Array.isArray(reserved)) return reserved
      await begin(projectFile, root, id, stage, reserved, copies)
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
      const failed = engines[stage].entriesOf(projectFile, id).find((e) => e.n === n)
      // A turn waits behind the takes under way, as it did the first time.
      if (!failed?.turning && underWay(projectFile, id, stage)) return refused(BEING_MADE)
      const from = failed?.from
      if (from && from.how !== 'adjust') {
        const board = await readBoard(at.root, id)
        if ('ok' in board) return board
        if (!board.pictures.some((take) => take.n === from.take)) {
          return refused(goneWhy(from.take))
        }
      }
      const entry = engines[stage].retry(projectFile, id, n, '')
      if (!entry) return refused(GONE)
      const steps = STAGE_STEPS[stage]
      entry.done = new Set(steps.slice(0, steps.indexOf(entry.failedStep ?? steps[0]!)))
      entry.step = null
      run(projectFile, at.root, entry)
      return { ok: true }
    },

    /**
     * Draws again the takes of a mesh whose views are in the light of before: those asked for
     * first, then the chosen one and the one in the game, then the newest.
     */
    async redraw(
      projectFile: string,
      id: string,
      { first, retry }: RedrawMeshTakes,
    ): Promise<MeshAnswer> {
      const at = await open(projectFile, id)
      if (!at?.ok) return at
      const { root, meshes } = at
      const board = await readBoard(root, id)
      if ('ok' in board) return board
      const lock = await lockOf(root, meshes, [])
      const inGame = board.meshes.find((take) => isInGame(take, lock?.[id]))
      const newest = board.meshes.map((take) => take.n).reverse()
      const order = [...first, board.chosenMesh, inGame?.n, ...newest]
      const takes = [...new Set(order)]
        .filter((n) => n !== undefined && newest.includes(n))
        .map((n) => ({ ...posed(projectFile, root, id, n!), root }))
        .filter((take) => isOld(take.folder))
      redrawing.add(takes, retry)
      return { ok: true }
    },

    /** Saves the person's words for a mesh, or keeps them over the game's new ones. */
    async words(projectFile: string, id: string, change: WordsChange): Promise<MeshAnswer> {
      const at = await open(projectFile, id)
      if (!at?.ok) return at
      return saveMeshWords(at.root, id, at.mesh.text, change)
    },

    /** Saves how new shapes of a mesh are made. */
    async settings(projectFile: string, id: string, settings: MeshSettings): Promise<MeshAnswer> {
      const at = await open(projectFile, id)
      if (!at?.ok) return at
      return saveMeshSettings(at.root, id, at.mesh, settings)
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
      const { root, meshes, mesh } = at
      const problems: Problem[] = []
      const lock = await lockOf(root, meshes, problems)
      if (!lock) return refused(unread('The meshes lock could not be read.', problems))
      const chosen = lock[id]?.picture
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
            (stage === 'mesh'
              ? isInGame(takes[index]!, lock[id])
              : chosen?.take === n && chosen.sha === takes[index]!.sha) ||
            (stage === 'mesh' && waitingChoice(mesh, board, lock[id])?.n === n)
          if (kept) return
          takes.splice(index, 1)
          if (stage === 'mesh' && board.chosenMesh === n) delete board.chosenMesh
        },
      )
      if (changed && 'ok' in changed) return changed
      if (kept) return refused('A chosen take cannot be dropped.')
      engines[stage].discard(projectFile, id, n)
      if (stage === 'mesh') {
        posing.discard(posed(projectFile, root, id, n))
        redrawing.discard(posed(projectFile, root, id, n))
      }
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
      const changed = await noteSeen(projectFile, at.root, id, stage, n)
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
      const { root, meshes, mesh } = at
      const board = await readBoard(root, id)
      if ('ok' in board) return board
      const kept = await noteChosen(projectFile, at, id, board)
      if (kept) return kept
      const bytesOf = async (name: string, sha: string | undefined) => {
        const file = resolveInRoot(root, `${takeDir(id, stage, n)}/${name}`)
        if (!existsSync(file)) return null
        const bytes = new Uint8Array(await Bun.file(file).bytes())
        return shaOf(bytes) === sha ? bytes : null
      }

      if (stage === 'picture') {
        const take = board.pictures.find((t) => t.n === n)
        const picture = take && (await pictureChoice(root, id, board, { take: n, sha: take.sha }))
        if (!picture) return refused(GONE)
        const noted = await noteSeen(projectFile, root, id, stage, n)
        if (noted && 'ok' in noted) return noted
        return writeMeshRecords({
          root,
          projectFile,
          meshes,
          id,
          file: picture.file,
          change: (was) => ({
            manifest: was.manifest,
            lock: { ...was.lock, picture: picture.lock },
          }),
        })
      }

      const take = board.meshes.find((t) => t.n === n)
      if (!take) return refused(GONE)
      if (take.sha === undefined) return refused(REFUSED)
      const bytes = await bytesOf(STEP_FILES.clean.clean!, take.sha)
      if (!bytes) return refused('Its file is not on this computer.')
      const noted = await noteSeen(projectFile, root, id, stage, n)
      if (noted && 'ok' in noted) return noted
      // The record names the picture the mesh in the game was made from, so choosing the mesh
      // chooses it too.
      const picture = await pictureChoice(root, id, board, take.picture)
      // What the game says the mesh is now decides, not what it was when the take was made. A
      // humanoid goes to its poses; one already in the game without a skeleton falls through,
      // which puts a missing file back.
      let inGame = false
      if (mesh.kind === 'humanoid') {
        const problems: Problem[] = []
        const lock = await lockOf(root, meshes, problems)
        if (!lock) return refused(unread('The meshes lock could not be read.', problems))
        inGame = isInGame(take, lock[id])
        const of = posed(projectFile, root, id, n)
        const tryPoses = async () => {
          if (await ready(projectFile)) posing.start(of, mesh)
        }
        if (!inGame) {
          const changed = await engines.mesh.changeBoard(
            projectFile,
            id,
            access(root, id, stage),
            ({ board }) => void (board.chosenMesh = n),
          )
          if (changed && 'ok' in changed) return changed
          // A try that failed is kept as it was, for its own Try again.
          if (posing.stateOf(of).state === 'none') await tryPoses()
          return { ok: true }
        }
        if (lock[id]!.mesh!.takeSha !== undefined) {
          const stuck = await forgetChoice(projectFile, root, id)
          if (stuck) return stuck
          if (existsSync(resolveInRoot(root, gameFile(meshes, id)))) {
            return writeMeshRecords({
              root,
              projectFile,
              meshes,
              id,
              change: (was) => ({ manifest: was.manifest, ...withPicture(was.lock, picture) }),
            })
          }
          if (posing.stateOf(of).state === 'made') return putRigged(projectFile, at, take)
          await tryPoses()
          return { ok: true }
        }
      }
      const sha = take.sha
      if (board.chosenMesh !== undefined) {
        const stuck = await forgetChoice(projectFile, root, id)
        if (stuck) return stuck
      }
      return writeMeshRecords({
        root,
        projectFile,
        meshes,
        id,
        file: { path: gameFile(meshes, id), bytes },
        change: (was) => {
          const { lock, also } = withPicture(was.lock, picture)
          return {
            manifest: {
              file: `${id}.glb`,
              // A humanoid gets here only to put back what is in the game, which has no skeleton:
              // the game keeps being told what it was told before.
              kind: inGame ? (was.manifest?.kind ?? take.kind) : mesh.kind,
              height: take.height,
            },
            lock: { ...lock, mesh: lockedMesh(take, sha) },
            also,
          }
        },
      })
    },

    /** Makes a humanoid take's poses, or tries again from the part that failed. */
    async poses(projectFile: string, id: string, { n }: { n: number }): Promise<MeshAnswer> {
      const found = await humanoidTake(projectFile, id, n)
      if (found.answer !== undefined) return found.answer
      if (!(await ready(projectFile))) return refused(MISSING)
      posing.start(found.of, found.at.mesh)
      return { ok: true }
    },

    /** Cancels a take's poses being made. */
    async cancelPoses(projectFile: string, id: string, { n }: { n: number }): Promise<MeshAnswer> {
      const at = await open(projectFile, id)
      if (!at?.ok) return at
      await posing.cancel(posed(projectFile, at.root, id, n))
      return { ok: true }
    },

    /** Puts a humanoid take in the game with its skeleton. */
    async choosePoses(projectFile: string, id: string, { n }: { n: number }): Promise<MeshAnswer> {
      const found = await humanoidTake(projectFile, id, n)
      if (found.answer !== undefined) return found.answer
      return putRigged(projectFile, found.at, found.take)
    },

    /** Takes a humanoid's mesh out of the game; it stays chosen, unless another is chosen. */
    async unchoosePoses(projectFile: string, id: string): Promise<MeshAnswer> {
      const at = await open(projectFile, id)
      if (!at?.ok) return at
      const { root, meshes } = at
      const problems: Problem[] = []
      const lock = await lockOf(root, meshes, problems)
      if (!lock) return refused(unread('The meshes lock could not be read.', problems))
      const entry = lock[id]
      if (!entry?.mesh) return { ok: true }
      const board = await readBoard(root, id)
      if ('ok' in board) return board
      const kept = await noteChosen(projectFile, at, id, board)
      if (kept) return kept
      const changed = await engines.mesh.changeBoard(
        projectFile,
        id,
        access(root, id, 'mesh'),
        ({ board }) => {
          if (board.chosenMesh !== undefined) return
          const take = board.meshes.find((t) => isInGame(t, entry))
          if (take) board.chosenMesh = take.n
        },
      )
      if (changed && 'ok' in changed) return changed
      return writeMeshRecords({
        root,
        projectFile,
        meshes,
        id,
        file: { path: gameFile(meshes, id), bytes: null },
        change: (was) => ({
          ...(was.lock?.picture && { lock: { picture: was.lock.picture } }),
        }),
      })
    },

    /** The sheet of a mesh take's poses; null when there is none. */
    async posesFile(projectFile: string, id: string, n: number): Promise<string | null> {
      const at = await open(projectFile, id)
      if (!at?.ok) return null
      return posesViews(posed(projectFile, at.root, id, n).folder)?.file ?? null
    },

    /** A mesh take with its skeleton, as its poses were drawn from; null when there is none. */
    async posedModelFile(projectFile: string, id: string, n: number): Promise<string | null> {
      const at = await open(projectFile, id)
      if (!at?.ok) return null
      const file = riggedFile(posed(projectFile, at.root, id, n).folder)
      return existsSync(file) ? file : null
    },

    /** Takes a chosen take back; the take is kept. */
    async unchoose(
      projectFile: string,
      id: string,
      { stage }: { stage: MeshTakeStage },
    ): Promise<MeshAnswer> {
      const at = await open(projectFile, id)
      if (!at?.ok) return at
      const { root, meshes, mesh } = at
      const problems: Problem[] = []
      const lock = await lockOf(root, meshes, problems)
      if (!lock) return refused(unread('The meshes lock could not be read.', problems))
      const entry = lock[id]
      const board = await readBoard(root, id)
      if ('ok' in board) return board
      const kept = await noteChosen(projectFile, at, id, board)
      if (kept) return kept
      // A humanoid's waiting choice is only on the board; what is in the game stays.
      const waiting = waitingChoice(mesh, board, entry) !== undefined
      if (stage === 'mesh' && (waiting || !entry?.mesh)) {
        const changed = await engines.mesh.changeBoard(
          projectFile,
          id,
          access(root, id, stage),
          ({ board }) => void delete board.chosenMesh,
        )
        return changed && 'ok' in changed ? changed : { ok: true }
      }
      if (stage === 'mesh' && board.chosenMesh !== undefined) {
        const changed = await engines.mesh.changeBoard(
          projectFile,
          id,
          access(root, id, stage),
          ({ board }) => void delete board.chosenMesh,
        )
        if (changed && 'ok' in changed) return changed
      }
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
                ...(was.lock?.mesh && { lock: { mesh: was.lock.mesh } }),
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
      if (stage === 'mesh') return viewsSheet(folder)?.file ?? null
      const cutout = join(folder, STEP_FILES.cutout.cutout!)
      return existsSync(cutout) ? cutout : null
    },

    /**
     * The GLB of a mesh take, the one its sheet of views is of: the clean mesh, or for a refused
     * take the uncoloured one; null when it is not there.
     */
    async modelFile(projectFile: string, id: string, n: number): Promise<string | null> {
      const at = await open(projectFile, id)
      if (!at?.ok) return null
      const folder = resolveInRoot(at.root, takeDir(id, 'mesh', n))
      const model = viewsSheet(folder)?.model ?? join(folder, STEP_FILES.mesh.mesh!)
      return existsSync(model) ? model : null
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
        const dir = resolveInRoot(root, `${MESH_TAKES_DIR}/${id}`)
        // Listed first, then the board and the takes under way in one turn: a take that finishes
        // meanwhile is in one of the two.
        const names = await readdir(dir).catch(() => [])
        const read = await engines.picture.read(projectFile, id, access(root, id, 'picture'), () =>
          engines.mesh.entriesOf(projectFile, id).map((entry) => ({ ...entry })),
        )
        if ('ok' in read) continue
        const { board } = read.board
        for (const name of names) {
          const [, stage, n] = /^(picture|mesh)-(\d+)$/.exec(name) ?? []
          if (!stage) continue
          const takes: { n: number }[] = stage === 'picture' ? board.pictures : board.meshes
          const held = stage === 'picture' ? read.entries : read.also
          if ([...takes, ...held].some((take) => take.n === Number(n))) continue
          await rm(join(dir, name), { recursive: true, force: true })
        }
      }
    },
  }
}
