import { createHash, randomUUID } from 'node:crypto'
import { rm, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import {
  MUSIC_MODEL,
  SEAM_SECONDS,
  generatedSeconds,
  peaks,
  shapeTake,
  wavSeconds,
  MusicBoardSchema,
  type BoardTake,
  type FailedView,
  type MusicMakingSummary,
  type MakingView,
  type MusicBoard,
  type MusicTakesView,
  type TakeInputs,
  type TakeView,
} from '../core/musicTake'
import { chosenOf } from '../core/lockRead'
import { changedStyle } from '../core/musicChoose'
import {
  LOOP_START_SECONDS,
  DEFAULT_MUSIC_MODEL,
  MUSIC_MODELS,
  modelLine,
  modelOfRecipe,
  musicModel,
  onThisComputer,
  perMinuteWords,
  takePrice,
  takeSeconds,
  tooLongOnTrack,
  type MusicModelId,
  type TakeTime,
  type TrackLength,
} from '../core/musicModels'
import { needsCard, pcPageCardLine, standInModel } from '../core/pcMusic'
import { CardError } from './images'
import type { MusicSpend } from '../core/spending'
import type { SpendCheck } from '../core/spendCheck'
import { trackFor, type TrackRow } from '../core/music'
import type { Problem } from '../core/project'
import { resolveInRoot } from '../core/paths'
import { movedBoardTake } from '../core/musicMove'
import { goneWhy, likeOf, likeSource, likeStrength, noSoundWhy, type Like } from '../core/moreLike'
import { TAKES_EACH, planMakeAll } from '../core/musicMakeAll'
import { applyFades, fadesProblem, hasFades, type Fades } from '../core/fades'
import {
  NOTHING_LINE,
  SILENT_LINE,
  findTrim,
  trimWav,
  trimmedSeconds,
  type Trim,
} from '../core/musicTrim'
import { readWav, writeWav } from '../core/wav'
import {
  arcDbOf,
  judge,
  measureView,
  measureWav,
  type Measure,
  type MeasureView,
} from '../core/musicMeasure'
import { createTakeChecks } from './takeChecks'
import type { MusicMeter } from './musicMeter'
import { ffmpegEncoder, type Encoder } from './audio'
import {
  createTakeEngine,
  noneMade,
  takePath,
  type BoardAccess,
  type TakeEntry,
} from './takeEngine'
import {
  readResource,
  refusalAnswer,
  refuseWrite,
  refusalSentence,
  refuseUnwritable,
  writeOrRefuse,
  writeTogether,
  assertFolderReadable,
  assertReadable,
  unread,
} from './files'
import { gpuQueue, holdGpu, GPU } from './gpu'
import type { MusicGenerator } from './music'
import {
  acceptChange,
  commitChoice,
  keepMusicChoice,
  readChosen,
  uncommitChoice,
  type CommitResult,
} from './musicClips'
import { readMusic } from './musicLists'
import { isRefreshing, isRefreshingShared } from './refresh'
import { createSerial, type Serial } from './serial'
import { openProject, type ProjectFailure } from './workspace'
import { CACHE_DIR, MUSIC_LOCK_FILE } from '../core/project'
import { errorText } from '../core/failure'

/** The queue's key for takes made in the cloud: one at a time, beside the GPU's. */
const CLOUD = 'music-cloud'

/** Where a project's music takes are cached, one folder per track. */
export const MUSIC_TAKES_DIR = `${CACHE_DIR}/music-takes`

/** Where a track's board is saved: one file per track (a track id is a safe file name). */
export const MUSIC_BOARD_DIR = `${CACHE_DIR}/music`

/** A track id that is safe as a file and folder name (the game's list is validated too; this guards the board's path on its own). */
const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/

/** How many bars a take's waveform has. */
const WAVEFORM_BARS = 120

/** A take's file name: the hash of its inputs, its number, `.wav`. */
const TAKE_FILE = /^([0-9a-f]{16})\.(\d+)\.wav$/

/** What to make: this many new takes, or the failed take with this number again. */
export type MakeRequest =
  | { count: number; model?: MusicModelId; like?: { file: string; closeness: Like['closeness'] } }
  | { retry: number }

/** What asking for takes answered; null for a track the project does not list. */
export type MakeResult = { ok: true } | { ok: false; message: string } | ProjectFailure | null

/** What making takes for a whole list answered: how many tracks and takes were queued; null for an unknown list. */
export type MakeAllResult =
  { ok: true; tracks: number; takes: number } | { ok: false; message: string } | ProjectFailure

/** What a call to `make` or `makeAll` would cost, or the refusal it would give. */
export type MakeCostResult = SpendCheck | Exclude<MakeResult, { ok: true }>

/** The project's music model, and whether takes can be made with it now (`message` says what is missing). */
export type ModelStateResult =
  | {
      ok: true
      model: MusicModelId
      ready: boolean
      message: string | null
      /** The line a PC's list page shows while its card is missing and Eleven Music could be picked. */
      line?: string
      /** The project's model when this computer can't run it, and `model` stands in for it. */
      standsFor?: MusicModelId
      /** A take's time on this computer, where it differs from the Mac's. */
      time?: TakeTime
    }
  | ProjectFailure
  | null

/** What dropping a take answered; null for a track the project does not list. */
export type DropResult =
  | { ok: true }
  | {
      ok: false
      message: string
      /** Set when a failed fade save could not put the game's file back: the game plays the new sound. */
      gameChanged?: true
    }
  | ProjectFailure
  | null

/** What moving a take answered: its number on the other track; null for a track the project does not list. */
export type MoveResult =
  { ok: true; n: number } | { ok: false; message: string } | ProjectFailure | null

/** What stopping answered: how many takes were stopped, made or waiting; null for an unknown track. */
export type StopResult = { ok: true; stopped: number } | ProjectFailure | null

/** What stopping a whole list answered: how many takes were stopped in all, and on each track. */
export type StopAllResult =
  { ok: true; stopped: number; byTrack: Record<string, number> } | ProjectFailure | null

/** What choosing a take answered; null for a track the project does not list. */
export type ChooseResult = CommitResult | null

/** What trimming or untrimming a take answered; null for a track the project does not list. */
export type TrimResult =
  | { ok: true }
  | {
      ok: false
      message: string
      /** Set when a failed board write could not put the game's files back: the game plays the new sound. */
      gameChanged?: true
    }
  | ProjectFailure
  | null

/**
 * A source take's sound at the length a take of the track is now generated at, a loop's opening
 * where the new take's loop will be cut from.
 */
function startingSound(source: Uint8Array, { kind, seconds }: Inputs): Uint8Array {
  const length = generatedSeconds(kind, seconds)
  return writeWav(likeSource(readWav(source), length, kind === 'loop', LOOP_START_SECONDS))
}

/** A track's takes as the page shows them, a project failure, or null for an unknown track. */
export type TakesResult = MusicTakesView | ProjectFailure | null

/** Changes to one track's board, one after another, keyed `<project file>\0<track id>`. */
export function boardQueue(): Serial {
  const shared = globalThis as { contentStudioBoardQueue?: Serial }
  return (shared.contentStudioBoardQueue ??= createSerial())
}

/** Whether a track id is safe as the name of its board and takes folder. */
export function isSafeId(id: string): boolean {
  return SAFE_ID.test(id)
}

/**
 * Deletes a track's board and its cached takes (the caller holds the track's turn on the board
 * queue). Nothing for an id that is not safe as a file name. A refused removal is a `WriteRefused`.
 */
export async function deleteBoard(root: string, id: string): Promise<void> {
  if (!isSafeId(id)) return
  const board = `${MUSIC_BOARD_DIR}/${id}.json`
  await rm(resolveInRoot(root, board), { force: true }).catch(refuseWrite(board))
  const takes = `${MUSIC_TAKES_DIR}/${id}`
  await rm(resolveInRoot(root, takes), { recursive: true, force: true }).catch(refuseWrite(takes))
}

/** What a track's inputs are for the takes: the brief in force, the kind and the style words. */
type Inputs = TakeInputs

/** A take being made or waiting, or one that failed, until it is made. */
interface Entry extends TakeEntry {
  /** The music model it is made with; a retry makes it again with the same. */
  model: MusicModelId
  /** The length of track it is made for, which its time follows: a later change leaves it. */
  track: TrackLength
  /** The take it is made from, for one made by More like this. */
  like?: Like
  /** The press of Make all that started it, which counts it if it is stopped; none if by hand. */
  press?: StoredBatch
  /** A take's time on this computer, where it differs from the Mac's. */
  time?: TakeTime
  /** Its model is loading: the time it is made in starts when that is over. */
  loading?: boolean
}

/**
 * A hash of what went into a take: the track's inputs. It begins with Balanced's recipe whatever
 * model makes the take, as it did when there was one model, so no fingerprint already kept
 * changes and choosing another model never makes a take "earlier".
 */
export function musicTakeHash(inputs: Inputs): string {
  const { brief, kind, seconds, bpm, key, style } = inputs
  // The style words only when there are any, so no fingerprint kept without one changes.
  const words = style ? [style.game, style.act] : []
  return createHash('sha256')
    .update(JSON.stringify([MUSIC_MODEL, brief, kind, seconds, bpm, key, ...words]))
    .digest('hex')
    .slice(0, 16)
}

/** A model as a take's line says it: "Balanced · XL turbo · 4B". */
const lineOf = (model: MusicModelId) => modelLine(musicModel(model).recipe)

/** A failure as a sentence for the page. */
function describeMusicFailure(error: unknown): string {
  const text = errorText(error)
  const prefix = 'The music generator: '
  const sentence = text.startsWith(prefix)
    ? `The music generator stopped: ${text.slice(prefix.length)}`
    : text
  return /[.!?]$/.test(sentence) ? sentence : `${sentence}.`
}

/** What the takes of a track are made of. */
export interface MusicTakes {
  /** The track's board, and those being made. */
  view(projectFile: string, id: string): Promise<TakesResult>
  /** Queues takes on the GPU queue and returns at once; they are made one at a time. */
  make(projectFile: string, id: string, request: MakeRequest): Promise<MakeResult>
  /**
   * What `make` would cost, or the refusal it would give before any take is made: it runs `make`'s
   * own checks and those of reserving the take numbers. Queues and writes nothing.
   */
  cost(projectFile: string, id: string, request: MakeRequest): Promise<MakeCostResult>
  /** Stops the track's takes: the one being made ends and is discarded, the waiting ones never start. */
  stop(projectFile: string, id: string): Promise<StopResult>
  /**
   * Queues four takes, on the project's model, for every track of the list with no chosen take that
   * is not already making takes and that the model can make at its length (`planMakeAll`). Starts
   * nothing when music cannot be made yet, or when one track fails to start (the ones queued are
   * stopped). Null for a list that is not there.
   */
  makeAll(projectFile: string, listId: string): Promise<MakeAllResult | null>
  /**
   * What `makeAll` would cost, the refusal it would give, or that it would make nothing, from the
   * checks `makeAll` and its takes run. Queues and writes nothing. Null for a list that is not there.
   */
  makeAllCost(projectFile: string, listId: string): Promise<MakeCostResult>
  /** The latest press on the list, kept until Close, a hand start or a new press; null when none. */
  batch(projectFile: string, listId: string): Promise<MusicBatch | null>
  /** Forgets the list's finished press (Close); one that still runs is not forgotten. */
  closeBatch(projectFile: string, listId: string): Promise<{ ok: true }>
  /** Stops every take of the list's tracks that waits or is being made. Null for a list that is not there. */
  stopAll(projectFile: string, listId: string): Promise<StopAllResult>
  /** The project's music model, and whether takes can be made with it now. Null without a `music` section. */
  modelState(projectFile: string): Promise<ModelStateResult>
  /** Makes a take on the board the track's music: levelled, encoded, with the manifest and lock. */
  choose(projectFile: string, id: string, name: string): Promise<ChooseResult>
  /** Takes the track's chosen take back: its music file, manifest entry and lock entry go; the take stays on the board. */
  unchoose(projectFile: string, id: string): Promise<ChooseResult>
  /**
   * Accepts a changed brief, tempo or key: the chosen take counts as made from them, and the track
   * is up to date. A changed length is refused.
   */
  accept(projectFile: string, id: string): Promise<ChooseResult>
  /**
   * Saves the fades of a stinger take, or removes them (null). The take on the board stays as
   * generated; if it is the chosen one, the game's file is written again with the faded sound first,
   * and nothing changes if that fails.
   */
  setFades(projectFile: string, id: string, name: string, fades: Fades | null): Promise<DropResult>
  /** Says the marks of the measuring are not a problem for a take (`waved`), or takes that back. */
  wave(projectFile: string, id: string, name: string, waved: boolean): Promise<DropResult>
  /** Measures a take whose measuring failed again, before the takes waiting. */
  measureAgain(projectFile: string, id: string, name: string): Promise<DropResult>
  /** Takes a take off the board and deletes its file; the chosen take stays. */
  drop(projectFile: string, id: string, name: string): Promise<DropResult>
  /**
   * Moves a take to the board of another track of the same kind, as that track's next take, made
   * for its brief; it keeps where it came from. Not the chosen take, and not while either track's
   * list is being refreshed from the game.
   */
  move(projectFile: string, id: string, name: string, toId: string): Promise<MoveResult>
  /**
   * Cuts the near-silent start and end of a stinger take (or, with `undo`, gives it back as
   * generated). The WAV stays as generated; the cut is kept on the board. A take that is the one in
   * the game has the game's file rewritten first, and nothing changes if that fails.
   */
  trim(projectFile: string, id: string, name: string, undo: boolean): Promise<TrimResult>
  /** A trimmed take's sound between its cuts as a WAV; null for a take that is not trimmed. */
  trimmedSound(projectFile: string, id: string, name: string): Promise<Uint8Array | null>
  /** What is being made in the project, by track, for the lists' status. */
  making(projectFile: string): Promise<Record<string, MusicMakingSummary>>
  /** The path of a take's WAV, or null for a track not listed or a name that is not a take's. */
  takeFile(projectFile: string, id: string, name: string): Promise<string | null>
}

/**
 * What one press of Make takes on a list remembers: how many takes it asked for, for which tracks,
 * how many of each track's takes had failed before it, and how many of its own takes were
 * stopped; `running` while any of its tracks still has a take waiting or being made.
 */
export interface MusicBatch {
  total: number
  tracks: string[]
  failedBefore: Record<string, number>
  stopped: number
  running: boolean
}

/** A press as the studio keeps it: `members` are all the list's tracks, whose hand starts end it. */
interface StoredBatch extends Omit<MusicBatch, 'running'> {
  members: string[]
}

/** What of a take's inputs the track no longer has, as its card says it. */
function earlierThan(
  then: TakeInputs,
  now: TakeInputs,
  styleReadable: boolean,
): Pick<TakeView, 'earlier' | 'earlierOf'> {
  const brief = (['brief', 'kind', 'seconds', 'bpm', 'key'] as const).some(
    (field) => then[field] !== now[field],
  )
  const style = styleReadable && changedStyle(then, now).length > 0
  if (!style) return { earlier: brief }
  return { earlier: true, earlierOf: brief ? 'both' : 'style' }
}

/** A take's file name on the board. */
const fileOf = (take: Pick<BoardTake, 'hash' | 'n'>) => `${take.hash}.${take.n}.wav`

/**
 * What the game plays of a take: its WAV between the cuts if it was trimmed, then with its fades if
 * it has some, and the take as the board should hand it to the encoder, with the length that is left.
 */
function playedOf(take: BoardTake, bytes: Uint8Array): { take: BoardTake; wav: Uint8Array } {
  const fades = take.fades && hasFades(take.fades) ? take.fades : null
  if (!take.trim && !fades) return { take, wav: bytes }
  let wav = readWav(bytes)
  if (take.trim) wav = trimWav(wav, take.trim)
  if (fades) wav = applyFades(wav, fades)
  return {
    take: take.trim ? { ...take, seconds: trimmedSeconds(take.seconds, take.trim) } : take,
    wav: writeWav(wav),
  }
}

/**
 * The takes of the game's music: made by `generator` on the GPU `queue` (shared with Whisper),
 * shaped to what the game would play, and kept on a board per track in
 * `content-studio/cache/music/<track>.json` (each take with its seed, waveform and the inputs it was made
 * from), its WAV in `content-studio/cache/music-takes/<track>/<hash>.<n>.wav`. Takes waiting, being made
 * and failed are kept in memory, per track, for the page to poll (they survive a `--dev` reload,
 * not a restart); a take made is a file and a board entry.
 */
export function createMusicTakes({
  generator,
  queue = gpuQueue(),
  now = Date.now,
  newSeed = () => Math.floor(Math.random() * 2 ** 31),
  encode = ffmpegEncoder,
  spent = () => undefined,
  meter,
  measureQueue = createSerial(),
}: {
  /** Measures every take after it is made; none, and takes are not measured. */
  meter?: MusicMeter
  /** The queue the measuring runs on, its own: it never holds the GPU. */
  measureQueue?: Serial
  generator: MusicGenerator
  queue?: Serial
  now?: () => number
  newSeed?: () => number
  /** Encodes the chosen take (tests); ffmpeg by default. */
  encode?: Encoder
  /**
   * Hears what a paid take cost: once it is made, or once it is stopped while being made (the
   * request was sent, so it may be billed). Takes that fail, and free ones, cost nothing.
   */
  spent?: (projectFile: string, take: MusicSpend) => void | Promise<void>
}): MusicTakes {
  // On `globalThis` like the GPU queue the jobs run on, so a `--dev` reload keeps what is being made.
  const shared = globalThis as {
    contentStudioMusicBatches?: Map<string, StoredBatch>
  }
  // The latest press of each list (`<project file>\0<list id>`), so every tab shows its summary.
  const batches = (shared.contentStudioMusicBatches ??= new Map())
  // The press while Make all starts its own takes, which are not hand starts.
  let pressing: StoredBatch | null = null
  // Changes to one track's board, one after another: a take finishing and a drop lose neither.
  const engine = createTakeEngine<Entry, MusicBoard>({
    slot: 'contentStudioMakingTakes',
    boards: boardQueue(),
    now,
    describe: describeMusicFailure,
  })
  // What a stinger take has to cut, by its file's path, size and time, so a poll reads no WAV again.
  const scans = new Map<string, NonNullable<TakeView['trimmable']>>()

  /** What the WAV at `path` has to cut. */
  async function scan(path: string): Promise<NonNullable<TakeView['trimmable']> | null> {
    try {
      // The time to the nanosecond, so a sound written again at once is not taken for the one before.
      const { size, mtimeMs, ctimeMs } = await stat(path)
      const key = `${path}\0${size}\0${mtimeMs}\0${ctimeMs}`
      const known = scans.get(key)
      if (known) return known
      const file = Bun.file(path)
      const found = findTrim(readWav(new Uint8Array(await file.arrayBuffer())))
      const answer = found.kind === 'cut' ? 'cut' : found.kind
      scans.set(key, answer)
      return answer
    } catch {
      return null
    }
  }

  /** The measuring of takes: what a take is measured against, and where the figures are kept. */
  const measures = createTakeChecks<{ path: string; inputs: TakeInputs }, Measure>({
    checker: meter,
    queue: measureQueue,
    hold: (job) => job(),
    async look({ path, inputs }) {
      const analysis = await meter!.analyse(path)
      const wav = readWav(new Uint8Array(await Bun.file(path).arrayBuffer()))
      return {
        ...analysis,
        ...measureWav(wav, { kind: inputs.kind, blendSeconds: SEAM_SECONDS }),
        brief: { bpm: inputs.bpm, key: inputs.key, seconds: inputs.seconds, kind: inputs.kind },
      }
    },
    async load(projectFile, id, n) {
      const found = await resolve(projectFile, id)
      if (!found || !('inputs' in found)) return null
      const board = await readBoard(found.root, found.board)
      if ('ok' in board) return null
      const take = board.takes.find((t) => t.n === n)
      if (!take || take.measure) return null
      const path = takePath(found.root, found.folder, fileOf(take)).file
      if (!(await Bun.file(path).exists())) return null
      return { path, inputs: take.inputs }
    },
    async save(projectFile, id, n, measure) {
      const found = await resolve(projectFile, id)
      if (!found || !('inputs' in found)) return
      const saved = await changeBoard(projectFile, found, (board) => {
        const take = board.takes.find((t) => t.n === n)
        if (take) take.measure = measure
      })
      // A board that cannot be written is a failed measuring, not one to start over on every read.
      if (saved && typeof saved === 'object' && 'ok' in saved && saved.ok === false) {
        throw new Error('the take’s board could not be written')
      }
    },
  })

  /**
   * Measures the loudness change (`arcDb`) of the loops among `takes` measured before it was, from
   * their sound alone, keeps it on the board and brings `takes` up to date. A take waved away whose
   * new figure marks it shows its marks again. A sound that cannot be read leaves its take as it was.
   */
  async function measureArcs(projectFile: string, found: Found, takes: BoardTake[]): Promise<void> {
    const figures = new Map<number, { hash: string; arcDb: number | null }>()
    for (const take of takes) {
      if (take.measure?.brief.kind !== 'loop' || take.measure.arcDb !== undefined) continue
      try {
        const path = takePath(found.root, found.folder, fileOf(take)).file
        const arcDb = arcDbOf(readWav(new Uint8Array(await Bun.file(path).arrayBuffer())))
        figures.set(take.n, { hash: take.hash, arcDb })
      } catch {
        // Tried again the next time the track is opened.
      }
    }
    if (!figures.size) return
    /** Gives `take` its figure, unless it has one by now. */
    const give = (take: BoardTake) => {
      const figure = figures.get(take.n)
      if (!figure || figure.hash !== take.hash) return
      if (!take.measure || take.measure.arcDb !== undefined) return
      take.measure = { ...take.measure, arcDb: figure.arcDb }
      if (judge(take.measure).includes('arc')) delete take.waved
    }
    const kept = await changeBoard(projectFile, found, (board) => {
      board.takes.forEach(give)
      return board.takes
    }).catch((error: unknown) => {
      console.error('keeping a take’s loudness figure failed', error)
      return null
    })
    // A board that cannot be written still says what was found.
    if (!Array.isArray(kept)) return takes.forEach(give)
    for (const take of takes) {
      const now = kept.find((t) => t.n === take.n && t.hash === take.hash)
      if (!now) continue
      take.measure = now.measure
      take.waved = now.waved
    }
  }

  /**
   * How a take measures, for its view; none while the measuring tools are missing. A take with no
   * result and no place on the list yet (made before measuring existed) is put on it.
   */
  function measureOf(projectFile: string, id: string, take: BoardTake): MeasureView {
    if (take.measure) return measureView({ measure: take.measure, waved: take.waved === true })
    let standing = measures.standing(projectFile, id, take.n)
    if (standing === null) {
      measures.schedule(projectFile, id, take.n, false)
      standing = 'waiting'
    }
    return measureView({ standing: standing === 'checking' ? 'measuring' : standing })
  }

  /**
   * The model new takes start on: the project's, or where this computer can't run it, the one that
   * stands in for it (and then `standsFor` is the project's).
   */
  async function startingModel(
    project: MusicModelId,
  ): Promise<{ model: MusicModelId; standsFor?: MusicModelId }> {
    if (!(await generator.about?.(project))?.cannotRun) return { model: project }
    const balanced = await generator.installed('balanced')
    const careful = await generator.installed('careful')
    return {
      model: standInModel(project, (id) => (id === 'balanced' ? balanced : careful)),
      standsFor: project,
    }
  }

  async function resolve(projectFile: string, id: string) {
    if (!SAFE_ID.test(id)) return null
    const opened = await openProject(projectFile)
    if (!opened.ok) return opened
    const { project } = opened
    const root = dirname(projectFile)
    if (!project.music) return null
    const lists = (await readMusic(root, project, []))?.lists ?? []
    const found = trackFor(lists, id)
    if (!found) return null
    const row: TrackRow = found.track
    const kind: Inputs['kind'] = found.list.kind === 'stingers' ? 'stinger' : 'loop'
    const inputs: Inputs = {
      brief: row.brief,
      kind,
      seconds: row.seconds,
      bpm: row.bpm,
      key: row.key,
    }
    const { game = '', act = '' } = row.style ?? {}
    if (game || act) inputs.style = { game, act }
    return {
      root,
      /** False while the style file cannot be read, when no take is marked for it. */
      styleReadable: row.style?.readable !== false,
      id,
      music: project.music,
      /** The project's model; `startingModel` says what new takes are made with. */
      projectModel: project.music.model ?? DEFAULT_MUSIC_MODEL,
      listId: found.list.id,
      title: row.title,
      /** Every track of the game's music, where a take may have moved to. */
      tracks: lists.flatMap((list) => list.tracks),
      inputs,
      hash: musicTakeHash(inputs),
      folder: `${MUSIC_TAKES_DIR}/${id}`,
      board: `${MUSIC_BOARD_DIR}/${id}.json`,
    }
  }
  /** The take new ones are like, with its sound as made. */
  type Source = { take: BoardTake; wav: Uint8Array }
  type Found = Exclude<Awaited<ReturnType<typeof resolve>>, ProjectFailure | null>

  /** A track's board; an empty one before its first take; the problems if its file is broken. */
  async function readBoard(root: string, path: string): Promise<MusicBoard | ProjectFailure> {
    const problems: Problem[] = []
    const board = await readResource(root, path, MusicBoardSchema, problems)
    if (board === 'missing') return { next: 1, takes: [] }
    if (board === 'invalid') return { ok: false, file: path, problems }
    return board
  }

  /** A track's board: read with its problems, written through the refusal. */
  const accessOf = (found: Found): BoardAccess<MusicBoard> => ({
    read: () => readBoard(found.root, found.board),
    write: (text) => writeOrRefuse(found.root, found.board, text),
  })

  /** Changes a track's board and saves it; what `change` returns is the answer. */
  const changeBoard = <T>(
    projectFile: string,
    found: Found,
    change: (board: MusicBoard) => T | Promise<T>,
    /** Called when the board cannot be written, to take back what `change` did elsewhere. */
    undo?: () => Promise<void>,
  ): Promise<T | ProjectFailure> =>
    engine.changeBoard(projectFile, found.id, accessOf(found), change, undo)

  async function run(
    projectFile: string,
    found: Found,
    entry: Entry,
    inputs: Inputs,
    /** The source take's sound, read at the press, so it may be dropped or moved meanwhile. */
    source?: Uint8Array,
  ): Promise<void> {
    // What the take costs, saved once ElevenLabs made it (billed, kept or not), or as it is
    // stopped while being made (the request was sent, so it may be billed).
    const price = takePrice(entry.model, inputs)
    let saving: Promise<void> | undefined
    /** Saves the take's price once; asked again, it answers the first saving. */
    const save = (outcome: MusicSpend['outcome']): Promise<void> =>
      (saving ??= (async () => {
        if (price === null) return
        // Saving what was spent must never undo or crash the take it describes.
        try {
          await spent(projectFile, {
            id: randomUUID(),
            at: new Date(now()).toISOString(),
            part: found.listId,
            track: found.id,
            title: found.title,
            model: entry.model,
            seconds: generatedSeconds(inputs.kind, inputs.seconds),
            cost: price,
            outcome,
          })
        } catch (error) {
          console.error('Content Studio: could not save what a music take cost:', error)
        }
      })())
    await engine.run(projectFile, found.id, entry, {
      // A card that is gone stops making: this take says why, and those waiting for the card
      // leave, on every track, as when Stop is pressed. Eleven Music's carry on.
      failed(error) {
        if (error instanceof CardError && error.kind === 'lost') {
          engine.stopIn(
            projectFile,
            (_, waiting) => {
              if (waiting.press) waiting.press.stopped++
            },
            (waiting) => onThisComputer(waiting.model),
          )
        }
      },
      async job(stop) {
        entry.loading = false
        const seed = newSeed()
        // Asked for as Stop is pressed, so the record has it before Stop answers.
        const stopped = () => void save('stopped')
        stop.addEventListener('abort', stopped, { once: true })
        let take: Awaited<ReturnType<typeof generator.generate>>
        try {
          take = await generator.generate(
            {
              brief: inputs.brief,
              kind: inputs.kind,
              seconds: generatedSeconds(inputs.kind, inputs.seconds),
              bpm: inputs.bpm,
              key: inputs.key,
              seed,
              model: entry.model,
              ...(inputs.style && { style: inputs.style }),
              ...(entry.like &&
                source && {
                  like: {
                    wav: startingSound(source, inputs),
                    strength: likeStrength(entry.model, entry.like.closeness)!,
                  },
                }),
            },
            stop,
            (loading) => {
              if (!loading && entry.loading) entry.startedAt = now()
              entry.loading = loading
            },
          )
        } catch (error) {
          await saving
          throw error
        } finally {
          stop.removeEventListener('abort', stopped)
        }
        // Before the take is listed or shows failed, so it is never seen ended without its price.
        await save('done')
        // Stopped while it was made: it is discarded, and no longer in the map.
        if (stop.aborted) return
        const shaped = shapeTake(take.wav, inputs.kind, inputs.seconds, inputs.bpm)
        const wav = readWav(shaped)
        const made: BoardTake = {
          n: entry.n,
          hash: entry.hash,
          ...(take.seed !== undefined && { seed: take.seed }),
          model: musicModel(entry.model).recipe,
          seconds: wavSeconds(wav),
          peaks: peaks(wav, WAVEFORM_BARS),
          inputs,
          ...(entry.like && { like: entry.like }),
        }
        await engine.save(projectFile, found.id, accessOf(found), {
          entry,
          root: found.root,
          path: takePath(found.root, found.folder, fileOf(made)).path,
          bytes: shaped,
          stop,
          change(board) {
            board.takes = [...board.takes.filter((t) => t.n !== made.n), made].sort(
              (a, b) => a.n - b.n,
            )
          },
        })
        // Once it is on the board, so the measuring finds it; before the older takes waiting.
        measures.schedule(projectFile, found.id, made.n, true)
      },
    })
  }

  /** Whether any take of the press is still waiting or being made. */
  const pressRunning = (projectFile: string, press: StoredBatch) =>
    press.tracks.some((id) => entriesOf(projectFile, id).some((entry) => entry.state !== 'failed'))

  const { entriesOf } = engine

  const didNotFail = (n: number) => ({
    ok: false as const,
    message: `Take ${n} did not fail, so it is not made again.`,
  })

  /** What `make` finds before it queues anything: the track and the model, or why it refuses. */
  async function checkMake(projectFile: string, id: string, request: MakeRequest) {
    const found = await resolve(projectFile, id)
    if (!found || !('inputs' in found)) return { ok: false as const, refusal: found }
    const refused = (message: string) => ({
      ok: false as const,
      refusal: { ok: false as const, message },
    })
    // A retry is made with the model the take was first asked with.
    const retried = 'retry' in request ? engine.entry(projectFile, id, request.retry) : undefined
    const start = await startingModel(found.projectModel)
    const model =
      retried?.model ?? ('retry' in request ? start.model : (request.model ?? start.model))
    const like = 'retry' in request ? undefined : request.like
    const closeness = retried?.like?.closeness ?? like?.closeness
    if (closeness && likeStrength(model, closeness) === null) {
      return refused(`${musicModel(model).name} can’t start from a take.`)
    }
    const about = await generator.about?.(model)
    if (about?.cannotRun) return refused(`${musicModel(model).name} can't run on this computer.`)
    const tooLong = tooLongOnTrack(model, found.inputs.kind, found.inputs.seconds)
    if (tooLong) return refused(tooLong)
    if (!(await generator.installed(model))) {
      const { name } = musicModel(model)
      return refused(
        onThisComputer(model)
          ? `${name} is not on this computer.`
          : `${name} needs an ElevenLabs key.`,
      )
    }
    const ready = await generator.ready(model)
    if (!ready.ok) return refused(ready.message)
    if ('retry' in request && engine.entry(projectFile, id, request.retry)?.state !== 'failed') {
      return { ok: false as const, refusal: didNotFail(request.retry) }
    }
    let from: Source | undefined
    if (like || retried?.like) {
      const board = await readBoard(found.root, found.board)
      if ('ok' in board) return { ok: false as const, refusal: board }
      const take = board.takes.find((t) =>
        like ? fileOf(t) === like.file : t.uid === retried!.like!.uid,
      )
      if (!take) {
        return refused(like ? 'That take is not on the board.' : goneWhy(retried!.like!.n))
      }
      try {
        const path = takePath(found.root, found.folder, fileOf(take)).file
        from = { take, wav: new Uint8Array(await Bun.file(path).arrayBuffer()) }
      } catch {
        return refused(noSoundWhy(take.n))
      }
    }
    return { ok: true as const, found, model, time: about?.time, from }
  }

  /** What new takes keep of the source, which is given its identity on the board if it has none. */
  async function recordSource(
    projectFile: string,
    found: Found,
    source: Source,
    closeness: Like['closeness'],
  ): Promise<Like | { ok: false; message: string } | ProjectFailure> {
    const file = fileOf(source.take)
    return changeBoard(projectFile, found, (board) => {
      const take = board.takes.find((t) => fileOf(t) === file)
      if (!take) return { ok: false as const, message: 'That take is not on the board.' }
      take.uid ??= randomUUID()
      return { track: found.id, title: found.title, n: take.n, uid: take.uid, closeness }
    }).catch(refusalAnswer('making more like a take failed', (reason) => reason))
  }

  /** What one press on a list would do: its list and plan, or why it makes nothing. */
  async function planPress(projectFile: string, listId: string) {
    const refused = <R>(refusal: R) => ({ ok: false as const, refusal })
    const opened = await openProject(projectFile)
    if (!opened.ok) return refused(opened)
    const { project } = opened
    if (!project.music) return refused(null)
    const lists = (await readMusic(dirname(projectFile), project, []))?.lists ?? []
    const list = lists.find((l) => l.id === listId)
    if (!list) return refused(null)
    const state = await api.modelState(projectFile)
    if (!state || !state.ok) return refused(state)
    if (!state.ready) {
      return refused({ ok: false as const, message: state.message ?? 'Music cannot be made yet.' })
    }
    const plan = planMakeAll({
      kind: list.kind === 'stingers' ? 'stinger' : 'loop',
      tracks: list.tracks,
      making: await api.making(projectFile),
      model: state.model,
      ready: true,
    })
    const ready = plan.kind === 'ready' && plan.tracks.length > 0 ? plan : null
    return { ok: true as const, list, model: state.model, plan: ready }
  }

  /** The press's refusal when one of its tracks cannot start. */
  const notStarted = (made: MakeCostResult | MakeResult) => ({
    ok: false as const,
    message: made && 'message' in made ? made.message : 'The takes could not be started.',
  })

  /**
   * How a page says where its takes came from: `takes` are those of the track's board that are
   * there, `likes` every source named on the page. Other tracks' boards are read only for a source
   * that has left this one.
   */
  async function likeViews(found: Found, takes: BoardTake[], likes: Like[]) {
    const here = takes.map((take) => ({ n: take.n, uid: take.uid, file: fileOf(take) }))
    const gone = new Set(
      likes
        .filter((like) => like.track === found.id && !here.some((t) => t.uid === like.uid))
        .map((like) => like.uid),
    )
    const movedTo = new Map<string, string>()
    if (gone.size) {
      for (const track of found.tracks) {
        if (track.id === found.id || !isSafeId(track.id)) continue
        const board = await readBoard(found.root, `${MUSIC_BOARD_DIR}/${track.id}.json`)
        if ('ok' in board) continue
        for (const take of board.takes) {
          if (take.uid && gone.has(take.uid)) movedTo.set(take.uid, track.title)
        }
      }
    }
    return (like: Like) => likeOf(like, found.id, here, (uid) => movedTo.get(uid) ?? null)
  }

  const api: MusicTakes = {
    async view(projectFile, id) {
      const found = await resolve(projectFile, id)
      if (!found || !('inputs' in found)) return found
      const { root, inputs, folder } = found
      const start = await startingModel(found.projectModel)
      await assertReadable(resolveInRoot(root, found.board))
      const read = await engine.read(projectFile, id, accessOf(found))
      if ('ok' in read) return read
      const { board, entries } = read
      await assertFolderReadable(resolveInRoot(root, folder))
      const chosenTracks = await readChosen(root, found.music, [])
      const chosen = chosenTracks.read ? chosenTracks.entries[id]?.lock : undefined
      let inGame: number | null = null
      const takes: TakeView[] = []
      const listed: BoardTake[] = []
      for (const take of board.takes) {
        // The chosen take is in the game even when its sound is gone from the cache: the panel
        // says so, and why nothing can be made from it.
        if (chosen?.take === take.n && chosen.fp === take.hash) inGame = take.n
        if (await Bun.file(takePath(root, folder, fileOf(take)).file).exists()) listed.push(take)
      }
      const asLike = await likeViews(
        found,
        listed,
        [...listed, ...entries].flatMap((t) => (t.like ? [t.like] : [])),
      )
      const meterOff = meter?.ready()
      const measuring = meter !== undefined && meterOff?.ok === true
      if (measuring) await measureArcs(projectFile, found, listed)
      for (const take of listed) {
        const path = takePath(root, folder, fileOf(take)).file
        const trimmable = inputs.kind === 'stinger' && !take.trim ? await scan(path) : null
        takes.push({
          n: take.n,
          file: fileOf(take),
          seconds: take.seconds,
          ...(take.seed !== undefined && { seed: take.seed }),
          peaks: take.peaks,
          ...earlierThan(take.inputs, inputs, found.styleReadable),
          model: modelLine(take.model),
          ...(modelOfRecipe(take.model) && { modelId: modelOfRecipe(take.model)!.id }),
          ...(take.movedFrom && { movedFrom: take.movedFrom }),
          ...(take.like && { like: asLike(take.like) }),
          ...(take.trim && {
            trim: { ...take.trim, seconds: trimmedSeconds(take.seconds, take.trim) },
          }),
          ...(trimmable && { trimmable }),
          ...(take.fades && { fades: take.fades }),
          ...(measuring && { measure: measureOf(projectFile, id, take) }),
        })
      }
      const split = engine.split(entries, takes)
      const making: MakingView[] = split.pending.map((entry) => ({
        n: entry.n,
        state: entry.state as 'waiting' | 'making',
        elapsed:
          entry.state === 'making' && !entry.loading
            ? Math.max(0, (now() - entry.startedAt) / 1000)
            : 0,
        ...(entry.state === 'making' && entry.loading && { loading: true as const }),
        model: lineOf(entry.model),
        expected: takeSeconds(entry.model, entry.track, entry.time),
        paid: musicModel(entry.model).perMinute !== null,
        ...(entry.like && { like: asLike(entry.like) }),
      }))
      const models = await Promise.all(
        MUSIC_MODELS.map(async ({ id }) => ({
          id,
          installed: await generator.installed(id),
          ...(await generator.about?.(id)),
        })),
      )
      // Whatever brief they failed on: Try again makes them from the brief as it is now.
      const failed: FailedView[] = split.failed.map((entry) => ({
        n: entry.n,
        message: entry.message,
        model: lineOf(entry.model),
        modelId: entry.model,
        ...(models.find((m) => m.id === entry.model)?.noCard && { needsCard: true as const }),
        ...(models.find((m) => m.id === entry.model)?.noGit && { needsGit: true as const }),
        ...(entry.like && { like: asLike(entry.like) }),
      }))
      // The project's model says whether music can be made when it can be used; else the first
      // model that is here says the rest (the machine and uv); with none, the project's model says
      // what is missing (its download, or for Eleven Music its key).
      const here =
        models.find((m) => m.id === start.model && m.installed) ?? models.find((m) => m.installed)
      let ready = await generator.ready(here?.id ?? start.model)
      // A PC without its card or git: the red box stands only while no model can make takes.
      if (
        !ready.ok &&
        (ready.why === 'card' || ready.why === 'git') &&
        models.some((m) => m.installed && !m.noCard && !m.noGit && !m.cannotRun)
      ) {
        ready = { ok: true }
      } else if (!ready.ok && ready.why === 'absent' && !start.standsFor) {
        const { name } = musicModel(start.model)
        ready = {
          ...ready,
          message: `${name}, the project's music model, is not on this computer.`,
        }
      }
      return {
        ok: true,
        kind: inputs.kind,
        generator: ready,
        defaultModel: start.model,
        ...(start.standsFor && { standsFor: start.standsFor }),
        models,
        ...(meterOff &&
          !meterOff.ok && { meter: { ok: false as const, message: meterOff.message } }),
        takes,
        making,
        failed,
        busy:
          making.length > 0 ||
          takes.some((t) => t.measure?.state === 'waiting' || t.measure?.state === 'measuring'),
        chosen: chosenOf(chosenTracks.read, inGame),
      }
    },

    async make(projectFile, id, request) {
      // Read before anything is awaited: Make all sets it only around its own synchronous call.
      const press = pressing
      const checked = await checkMake(projectFile, id, request)
      if (!checked.ok) return checked.refusal
      const { found, model, time, from } = checked
      const { inputs, hash } = found
      const track: TrackLength = { kind: inputs.kind, seconds: inputs.seconds }
      let like: Like | undefined
      if (!('retry' in request) && request.like && from) {
        const recorded = await recordSource(projectFile, found, from, request.like.closeness)
        if ('ok' in recorded) return recorded
        like = recorded
      }
      // Takes started by hand end the summary of a finished press (read before they are added);
      // one still running goes on.
      const ended = press
        ? []
        : [...batches]
            .filter(
              ([at, press]) =>
                at.startsWith(`${projectFile}\0`) &&
                press.members.includes(id) &&
                !pressRunning(projectFile, press),
            )
            .map(([at]) => at)
      let queued: Entry[]
      if ('retry' in request) {
        // The brief may have changed since it failed: it is made from it, so it is filed under it.
        const failed = engine.retry(projectFile, id, request.retry, hash)
        // Another call may have taken it since the check.
        if (!failed) return didNotFail(request.retry)
        failed.track = track
        failed.time = time
        queued = [failed]
      } else {
        const reserved = await engine.reserve(
          projectFile,
          id,
          accessOf(found),
          request.count,
          (n) => ({
            n,
            state: 'waiting',
            startedAt: 0,
            message: '',
            hash,
            model,
            track,
            ...(time && { time }),
            ...(like && { like }),
            ...(press && { press }),
          }),
        )
        if (!Array.isArray(reserved)) return reserved
        queued = reserved
      }
      for (const key of ended) batches.delete(key)
      for (const entry of queued) {
        // Takes made on this computer wait for its GPU; takes made in the cloud wait only for
        // each other.
        const turn = onThisComputer(entry.model) ? GPU : CLOUD
        const make = () => run(projectFile, found, entry, inputs, from?.wav)
        void queue.run(turn, turn === GPU ? () => holdGpu('music', make) : make)
      }
      return { ok: true }
    },

    async cost(projectFile, id, request) {
      const checked = await checkMake(projectFile, id, request)
      if (!checked.ok) return checked.refusal
      const { found, model } = checked
      // New takes reserve their numbers on the board before anything is spent; a retry has its own.
      if (!('retry' in request)) {
        const board = await readBoard(found.root, found.board)
        if ('ok' in board) return board
        // Nothing was tried, so nothing is logged: the step logs it if it is made anyway.
        try {
          await refuseUnwritable(found.root, found.board)
        } catch (error) {
          const sentence = refusalSentence(error)
          if (sentence === null) throw error
          return { ok: false, message: noneMade('takes', sentence) }
        }
      }
      return { ok: true, price: perMinuteWords(model) }
    },

    async makeAllCost(projectFile, listId) {
      const press = await planPress(projectFile, listId)
      if (!press.ok) return press.refusal
      if (!press.plan) return { ok: true, unchanged: { ok: true, tracks: 0, takes: 0 } }
      for (const track of press.plan.tracks) {
        const cost = await api.cost(projectFile, track.id, { count: TAKES_EACH })
        if (!cost || !cost.ok) return notStarted(cost)
      }
      return { ok: true, price: perMinuteWords(press.model) }
    },

    async makeAll(projectFile, listId) {
      const planned = await planPress(projectFile, listId)
      if (!planned.ok) return planned.refusal
      const { list, plan } = planned
      if (!plan) return { ok: true, tracks: 0, takes: 0 }
      const started: string[] = []
      const before = await api.making(projectFile)
      // Its takes point at it from the start; it is kept only once they have all been started.
      const press: StoredBatch = {
        total: plan.takes,
        tracks: started,
        members: list.tracks.map((t) => t.id),
        failedBefore: {},
        stopped: 0,
      }
      for (const track of plan.tracks) {
        // Only this call reads it, before its first await; a hand start meanwhile does not.
        pressing = press
        const making = api.make(projectFile, track.id, { count: TAKES_EACH })
        pressing = null
        const made = await making
        if (!made || !made.ok) {
          for (const id of started) await api.stop(projectFile, id)
          return notStarted(made)
        }
        started.push(track.id)
      }
      press.failedBefore = Object.fromEntries(started.map((id) => [id, before[id]?.failed ?? 0]))
      batches.set(`${projectFile}\0${listId}`, press)
      return { ok: true, tracks: plan.tracks.length, takes: plan.takes }
    },

    async batch(projectFile, listId) {
      const press = batches.get(`${projectFile}\0${listId}`)
      if (!press) return null
      const { members: _members, ...kept } = press
      return { ...kept, running: pressRunning(projectFile, press) }
    },

    async closeBatch(projectFile, listId) {
      const key = `${projectFile}\0${listId}`
      const press = batches.get(key)
      if (press && !pressRunning(projectFile, press)) batches.delete(key)
      return { ok: true }
    },

    async stopAll(projectFile, listId) {
      const opened = await openProject(projectFile)
      if (!opened.ok) return opened
      if (!opened.project.music) return null
      const lists = (await readMusic(dirname(projectFile), opened.project, []))?.lists ?? []
      const list = lists.find((l) => l.id === listId)
      if (!list) return null
      let stopped = 0
      const byTrack: Record<string, number> = {}
      for (const track of list.tracks) {
        const result = await api.stop(projectFile, track.id)
        if (result && result.ok && result.stopped > 0) {
          byTrack[track.id] = result.stopped
          stopped += result.stopped
        }
      }
      return { ok: true, stopped, byTrack }
    },

    async modelState(projectFile) {
      const opened = await openProject(projectFile)
      if (!opened.ok) return opened
      const { music } = opened.project
      if (!music) return null
      const { model, standsFor } = await startingModel(music.model ?? DEFAULT_MUSIC_MODEL)
      const about = await generator.about?.(model)
      const answer = await generator.ready(model)
      const common = {
        ok: true as const,
        model,
        ...(standsFor && { standsFor }),
        ...(about?.time && { time: about.time }),
      }
      // A PC without its card or git: said before anything of the download, which it would not
      // help. Only the card has a line of its own on the act's page.
      if (!answer.ok && (answer.why === 'card' || answer.why === 'git')) {
        return {
          ...common,
          ready: false,
          message: answer.message,
          ...(answer.why === 'card' &&
            needsCard(model) &&
            (await generator.installed('eleven')) && { line: pcPageCardLine(model) }),
        }
      }
      if (!(await generator.installed(model))) {
        const { name } = musicModel(model)
        return {
          ...common,
          ready: false,
          message: onThisComputer(model)
            ? `${name} is not on this computer.`
            : `${name} needs an ElevenLabs key.`,
        }
      }
      return { ...common, ready: answer.ok, message: answer.ok ? null : answer.message }
    },

    async stop(projectFile, id) {
      const found = await resolve(projectFile, id)
      if (!found || !('inputs' in found)) return found
      // Its press counts it, wherever Stop was pressed, so a take stopped is never one made.
      const stopped = engine.stop(projectFile, id, (entry) => {
        if (entry.press) entry.press.stopped++
      })
      return { ok: true, stopped }
    },

    async drop(projectFile, id, name) {
      const found = await resolve(projectFile, id)
      if (!found || !('inputs' in found)) return found
      // The lock is read in the board's turn, so a choice under way is either done or not begun.
      const outcome = await changeBoard(
        projectFile,
        found,
        async (board): Promise<DropResult | { dropped: BoardTake }> => {
          const problems: Problem[] = []
          const chosenTracks = await readChosen(found.root, found.music, problems)
          // Which take the game plays is not known: nothing is dropped.
          if (!chosenTracks.read || problems.length)
            return { ok: false, file: MUSIC_LOCK_FILE, problems }
          const chosen = chosenTracks.entries[id]?.lock
          const take = board.takes.find((t) => fileOf(t) === name)
          if (!take) return { ok: false, message: 'That take is not on the board.' }
          if (chosen?.take === take.n && chosen.fp === take.hash) {
            return { ok: false, message: 'That take is the one in the game; choose another first.' }
          }
          board.takes = board.takes.filter((t) => t !== take)
          return { dropped: take }
        },
      ).catch(
        refusalAnswer(
          'dropping the take failed',
          (reason) => `The take could not be dropped: ${reason}.`,
        ),
      )
      if (!outcome || !('dropped' in outcome)) return outcome
      measures.forget(projectFile, id, outcome.dropped.n)
      await rm(takePath(found.root, found.folder, fileOf(outcome.dropped)).file, {
        force: true,
      })
      return { ok: true }
    },

    async wave(projectFile, id, name, waved) {
      const found = await resolve(projectFile, id)
      if (!found || !('inputs' in found)) return found
      return changeBoard(projectFile, found, (board): DropResult => {
        const take = board.takes.find((t) => fileOf(t) === name)
        if (!take) return { ok: false, message: 'That take is not on the board.' }
        if (!take.measure) return { ok: false, message: 'That take has not been measured.' }
        if (waved) take.waved = true
        else delete take.waved
        return { ok: true }
      })
    },

    async measureAgain(projectFile, id, name) {
      const found = await resolve(projectFile, id)
      if (!found || !('inputs' in found)) return found
      const board = await readBoard(found.root, found.board)
      if ('ok' in board) return board
      const take = board.takes.find((t) => fileOf(t) === name)
      if (!take) return { ok: false, message: 'That take is not on the board.' }
      measures.again(projectFile, id, take.n)
      return { ok: true }
    },

    async setFades(projectFile, id, name, fades) {
      const found = await resolve(projectFile, id)
      if (!found || !('inputs' in found)) return found
      /** Puts the game's file back, once the board turned out not to be writable. */
      let putBack: (() => Promise<void>) | null = null
      let stuck = false
      return changeBoard(
        projectFile,
        found,
        async (board): Promise<DropResult> => {
          const problems: Problem[] = []
          const chosenTracks = await readChosen(found.root, found.music, problems)
          // Which take the game plays is not known: nothing is changed.
          if (!chosenTracks.read || problems.length)
            return { ok: false, file: MUSIC_LOCK_FILE, problems }
          if (found.inputs.kind !== 'stinger')
            return { ok: false, message: 'Only a stinger can fade.' }
          const take = board.takes.find((t) => fileOf(t) === name)
          if (!take) return { ok: false, message: 'That take is not on the board.' }
          // The fades are of what the game plays: the take between its cuts, if it is trimmed.
          const wrong =
            fades &&
            fadesProblem(fades, take.trim ? trimmedSeconds(take.seconds, take.trim) : take.seconds)
          if (wrong) return { ok: false, message: wrong }
          const next: BoardTake = { ...take }
          delete next.fades
          if (fades && hasFades(fades)) next.fades = fades
          const chosen = chosenTracks.entries[id]?.lock
          if (chosen?.take === take.n && chosen.fp === take.hash) {
            let wav: Uint8Array
            try {
              wav = new Uint8Array(
                await Bun.file(takePath(found.root, found.folder, name).file).arrayBuffer(),
              )
            } catch {
              return { ok: false, message: 'That take’s sound is gone, so it cannot be faded.' }
            }
            const game = join(found.music.clips, `${id}.mp3`)
            const was = await Bun.file(resolveInRoot(found.root, game))
              .bytes()
              .catch(() => null)
            putBack = async () => {
              if (was) await writeOrRefuse(found.root, game, was)
              else await rm(resolveInRoot(found.root, game), { force: true })
            }
            // Only the sound changes: the manifest and the lock (an accepted change too) stay as they are.
            const done = await commitChoice({
              root: found.root,
              projectFile,
              music: found.music,
              id,
              listId: chosen.list,
              take: next,
              wav: playedOf(next, wav).wav,
              encode,
              soundOnly: true,
            })
            if (!done.ok) return done
          }
          board.takes = board.takes.map((t) => (t === take ? next : t))
          return { ok: true }
        },
        () =>
          (putBack?.() ?? Promise.resolve()).catch((error) => {
            stuck = true
            console.error('putting the game’s file back failed', error)
          }),
      ).catch((error): DropResult => {
        const sentence = refusalSentence(error)
        if (sentence === null) throw error
        // Kept in the server log: the person is told which file, not the stack.
        console.error('saving the fades failed', error)
        return stuck
          ? {
              ok: false,
              message: `${sentence}, and the game’s file could not be put back.`,
              gameChanged: true,
            }
          : { ok: false, message: `${sentence}.` }
      })
    },

    async choose(projectFile, id, name) {
      const found = await resolve(projectFile, id)
      if (!found || !('inputs' in found)) return found
      // In the board's turn, so the take cannot be dropped between the check and the lock.
      return engine.inTurn(projectFile, id, async (): Promise<CommitResult> => {
        const board = await readBoard(found.root, found.board)
        if ('ok' in board) return board
        const take = board.takes.find((t) => fileOf(t) === name)
        if (!take) return { ok: false, message: 'That take is not on the board.' }
        let wav: Uint8Array
        try {
          wav = new Uint8Array(
            await Bun.file(takePath(found.root, found.folder, name).file).arrayBuffer(),
          )
        } catch {
          return { ok: false, message: 'That take’s sound is gone, so it cannot be chosen.' }
        }
        const played = playedOf(take, wav)
        return commitChoice({
          root: found.root,
          projectFile,
          music: found.music,
          id,
          listId: found.listId,
          take: played.take,
          wav: played.wav,
          encode,
        })
      })
    },

    async trim(projectFile, id, name, undo) {
      const found = await resolve(projectFile, id)
      if (!found || !('inputs' in found)) return found
      if (found.inputs.kind !== 'stinger') {
        return { ok: false, message: 'Only a stinger’s take can be trimmed.' }
      }
      /** Puts the game's files back, once the board turned out not to be writable. */
      let putBack: (() => Promise<void>) | null = null
      let stuck = false
      return changeBoard(
        projectFile,
        found,
        async (board): Promise<TrimResult> => {
          const take = board.takes.find((t) => fileOf(t) === name)
          if (!take) return { ok: false, message: 'That take is not on the board.' }
          let bytes: Uint8Array
          await assertReadable(takePath(found.root, found.folder, name).file)
          try {
            bytes = new Uint8Array(
              await Bun.file(takePath(found.root, found.folder, name).file).arrayBuffer(),
            )
          } catch {
            return { ok: false, message: 'The take’s sound file could not be read.' }
          }
          let trim: Trim | undefined
          if (undo) {
            if (!take.trim) return { ok: false, message: 'That take is not trimmed.' }
          } else {
            let finding: ReturnType<typeof findTrim>
            try {
              finding = findTrim(readWav(bytes))
            } catch {
              return { ok: false, message: 'The take’s sound file could not be read.' }
            }
            if (finding.kind === 'nothing') return { ok: false, message: NOTHING_LINE }
            if (finding.kind === 'silent') return { ok: false, message: SILENT_LINE }
            trim = { start: finding.start, end: finding.end }
          }
          const { trim: _was, ...rest } = take
          const next: BoardTake = trim ? { ...rest, trim } : rest
          const problems: Problem[] = []
          const chosenTracks = await readChosen(found.root, found.music, problems)
          if (!chosenTracks.read || problems.length) {
            return { ok: false, message: unread('The music lock could not be read.', problems) }
          }
          const chosen = chosenTracks.entries[id]?.lock
          if (chosen?.take === take.n && chosen.fp === take.hash) {
            let played: ReturnType<typeof playedOf>
            try {
              played = playedOf(next, bytes)
            } catch {
              return { ok: false, message: 'The take’s sound file could not be read.' }
            }
            // This track's clip, manifest and lock entries as they are, put back if the board cannot be.
            putBack = await keepMusicChoice({
              root: found.root,
              projectFile,
              music: found.music,
              id,
            })
            const committed = await commitChoice({
              root: found.root,
              projectFile,
              music: found.music,
              id,
              listId: found.listId,
              // The lock keeps what Accept made it count the take as made from, and when it was chosen.
              take: { ...played.take, inputs: chosen.inputs },
              now: () => new Date(chosen.at),
              wav: played.wav,
              encode,
            })
            if (!committed.ok) {
              return 'message' in committed
                ? {
                    ok: false,
                    message: committed.reason ?? committed.message,
                  }
                : { ok: false, message: `${committed.file} could not be read` }
            }
          }
          board.takes = board.takes.map((t) => (t === take ? next : t))
          return { ok: true }
        },
        () =>
          (putBack?.() ?? Promise.resolve()).catch((error) => {
            stuck = true
            console.error('putting the game’s files back failed', error)
          }),
      ).catch((error): TrimResult => {
        const sentence = refusalSentence(error)
        if (sentence === null) throw error
        // Kept in the server log: the person is told which file, not the stack.
        console.error('saving the trim failed', error)
        return stuck
          ? {
              ok: false,
              message: `${sentence}, and the game’s files could not be put back`,
              gameChanged: true,
            }
          : { ok: false, message: sentence }
      })
    },

    async trimmedSound(projectFile, id, name) {
      const path = await api.takeFile(projectFile, id, name)
      const found = await resolve(projectFile, id)
      if (!path || !found || !('inputs' in found)) return null
      const board = await readBoard(found.root, found.board)
      if ('ok' in board) return null
      const take = board.takes.find((t) => fileOf(t) === name)
      if (!take?.trim) return null
      // Only the cuts: the fades are asked for in the address, or saved ones would be applied twice.
      return playedOf(
        { ...take, fades: undefined },
        new Uint8Array(await Bun.file(path).arrayBuffer()),
      ).wav
    },

    async unchoose(projectFile, id) {
      const found = await resolve(projectFile, id)
      if (!found || !('inputs' in found)) return found
      // In the board's turn, like Choose and Drop, so none slips between another's check and write.
      return engine.inTurn(projectFile, id, () =>
        uncommitChoice({ root: found.root, projectFile, music: found.music, id }),
      )
    },

    async accept(projectFile, id) {
      const found = await resolve(projectFile, id)
      if (!found || !('inputs' in found)) return found
      return engine.inTurn(projectFile, id, () =>
        acceptChange({
          root: found.root,
          projectFile,
          id,
          now: found.inputs,
          compareStyle: found.styleReadable,
        }),
      )
    },

    async move(projectFile, id, name, toId) {
      const from = await resolve(projectFile, id)
      if (!from || !('inputs' in from)) return from
      const to = await resolve(projectFile, toId)
      if (!to) return { ok: false, message: 'That track is not in the game’s list.' }
      if (!('inputs' in to)) return to
      if (to.id === from.id)
        return { ok: false, message: 'A take cannot move to the track it is on.' }
      if (to.inputs.kind !== from.inputs.kind) {
        return { ok: false, message: 'A loop can only move to a loop, and a stinger to a stinger.' }
      }
      // Checked before the boards' turns: a refresh rewrites the game's list, never the boards, so one
      // that starts in between cannot harm the move.
      for (const track of [from, to]) {
        const busy =
          track.listId === 'stingers'
            ? isRefreshingShared(projectFile)
            : isRefreshing(projectFile, track.listId)
        if (busy) return { ok: false, message: `${track.title} is being refreshed from the game.` }
      }
      // Both boards' turns, in a fixed order, so two moves the other way round cannot wait on each other.
      const [first, second] = [from.id, to.id].sort() as [string, string]
      return engine.inTurn(projectFile, first, () =>
        engine.inTurn(projectFile, second, async (): Promise<MoveResult> => {
          const problems: Problem[] = []
          const chosenTracks = await readChosen(from.root, from.music, problems)
          if (!chosenTracks.read || problems.length) {
            return { ok: false, message: unread('The music lock could not be read.', problems) }
          }
          const source = await readBoard(from.root, from.board)
          if ('ok' in source) return source
          const target = await readBoard(to.root, to.board)
          if ('ok' in target) return target
          const take = source.takes.find((t) => fileOf(t) === name)
          if (!take) return { ok: false, message: 'That take is not on the board.' }
          const chosen = chosenTracks.entries[id]?.lock
          if (chosen?.take === take.n && chosen.fp === take.hash) {
            return { ok: false, message: 'That take is the one in the game; choose another first.' }
          }
          let wav: Uint8Array
          try {
            wav = new Uint8Array(
              await Bun.file(takePath(from.root, from.folder, name).file).arrayBuffer(),
            )
          } catch {
            return { ok: false, message: 'That take’s sound is gone, so it cannot be moved.' }
          }
          // The number a take being made there holds is not taken.
          const n = Math.max(
            target.next,
            ...entriesOf(projectFile, to.id).map((entry) => entry.n + 1),
          )
          const moved = movedBoardTake(take, {
            n,
            hash: to.hash,
            inputs: to.inputs,
            from: from.title,
          })
          target.next = n + 1
          target.takes = [...target.takes, moved].sort((a, b) => a.n - b.n)
          source.takes = source.takes.filter((t) => t !== take)
          // The sound first, then the destination's board, then the source's: a crash part-way
          // leaves the take on both boards, never on neither, and a refused write moves nothing.
          // Both tracks are of this project, so one root holds all three.
          const written = await writeTogether(
            from.root,
            [
              [takePath(to.root, to.folder, fileOf(moved)).path, wav],
              [to.board, `${JSON.stringify(target, null, 2)}\n`],
              [from.board, `${JSON.stringify(source, null, 2)}\n`],
            ],
            { files: 'the take boards' },
          )
          if (!written.ok) return written
          await rm(takePath(from.root, from.folder, name).file, { force: true })
          measures.schedule(projectFile, to.id, n, true)
          return { ok: true, n }
        }),
      )
    },

    async making(projectFile) {
      return engine.making(projectFile, (entries) => {
        let takes = 0
        let left = 0
        let failed = 0
        let loading = false
        for (const entry of entries) {
          if (entry.state === 'failed') {
            failed++
            continue
          }
          takes++
          const expected = takeSeconds(entry.model, entry.track, entry.time)
          if (entry.state === 'making' && entry.loading) loading = true
          left +=
            entry.state === 'waiting' || entry.loading
              ? expected
              : Math.max(0, expected - (now() - entry.startedAt) / 1000)
        }
        return takes || failed
          ? { takes, left, failed, ...(loading && { loading: true as const }) }
          : null
      })
    },

    async takeFile(projectFile, id, name) {
      if (!TAKE_FILE.test(name)) return null
      const found = await resolve(projectFile, id)
      if (!found || !('inputs' in found)) return null
      const { file } = takePath(found.root, found.folder, name)
      return (await Bun.file(file).exists()) ? file : null
    },
  }
  return api
}
