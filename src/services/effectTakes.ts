import { goneWhy, likeOf, likeSource, likeStrength, noSoundWhy, type Like } from '../core/moreLike'
import type { Problem } from '../core/project'
import { chosenOf } from '../core/lockRead'
import { createHash, randomUUID } from 'node:crypto'
import { rm, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import {
  DEFAULT_EFFECT_MODEL,
  EFFECT_MODEL_IDS,
  defaultEffectModel,
  effectModel,
  effectSecondsOf,
  type EffectModelId,
  type EffectModelState,
} from '../core/effectModels'
import {
  effectTakeChoosable,
  type EffectBoard,
  type EffectBoardTake,
  type EffectFailedView,
  type EffectInputs,
  type EffectMakingSummary,
  type EffectMakingView,
  type EffectModelsView,
  type EffectTakesView,
  type EffectTakeView,
} from '../core/effectTakes'
import { EFFECT_TRIM_RULES, effectTrimOffered } from '../core/effectTrim'
import {
  NOTHING_LINE,
  SILENT_LINE,
  findTrim,
  trimWav,
  trimmedSeconds,
  type Trim,
} from '../core/musicTrim'
import { resolveInRoot } from '../core/paths'
import { shapeEffectLoop, loopRequestSeconds } from '../core/effectLoop'
import { peaks, wavSeconds } from '../core/musicTake'
import { readWav, writeWav } from '../core/wav'
import { applyFades, fadesProblem, hasFades, type Fades } from '../core/fades'
import { LevelSchema, applyLevel, peakOfWav } from '../core/effectLevel'
import { ffmpegEncoder, type Encoder } from './audio'
import { EFFECT_BOARD_DIR, EFFECT_TAKES_DIR, boardFile, readEffectBoard } from './effectBoards'
import {
  acceptEffect,
  commitEffect,
  keepEffect,
  readEffectChosen,
  uncommitEffect,
} from './effectClips'
import { readEffects } from './effectsLists'
import type { EffectGenerator } from './effects'
import type { EffectHealthStore } from './effectHealth'
import { CardError, ImageToolError } from './images'
import { gpuInUse, gpuQueue, GPU, holdGpu } from './gpu'
import { createTakeChecks } from './takeChecks'
import type { EffectMatcher } from './effectMatcher'
import { matchOf, takesMade } from '../core/effectMatch'
import { createTakeEngine, takePath, type BoardAccess, type TakeEntry } from './takeEngine'
import {
  assertFolderReadable,
  assertReadable,
  refusalAnswer,
  refusalSentence,
  writeOrRefuse,
  unread,
} from './files'
import type { CommitResult } from './musicClips'
import { createSerial, type Serial } from './serial'
import { MAKE_ALL_TAKES, type EffectBatch } from '../core/effectsMakeAll'
import { openProject, type ProjectFailure } from './workspace'

export { EFFECT_BOARD_DIR, EFFECT_TAKES_DIR }

/** How many bars a take's waveform has. */
const WAVEFORM_BARS = 120

/** An effect id is a slug (the game's list is validated); this guards the board's path on its own. */
const SAFE_ID = /^[a-z0-9]+(-[a-z0-9]+)*$/

/** A take's file name: the hash of its inputs, its number, `.wav`. */
const TAKE_FILE = /^([0-9a-f]{16})\.(\d+)\.wav$/

/** The queue key Small SFX's effects are made on: one at a time, on the CPU. */
const CPU = 'effects'

/** What to make: this many new takes (with `model`, else the default for the effect), or the failed take with this number again. */
export type MakeEffectRequest =
  | { count: number; model?: EffectModelId; like?: { file: string; closeness: Like['closeness'] } }
  | { retry: number }

/** What asking for takes, dropping or stopping answered; null for an effect the project does not list. */
export type EffectMakeResult =
  | { ok: true }
  | {
      ok: false
      message: string
      /** Set when saving fades failed and the game's file could not be put back as it was. */
      gameChanged?: true
    }
  | ProjectFailure
  | null

/** What stopping answered: how many takes were stopped, made or waiting; null for an unknown effect. */
export type EffectStopResult = { ok: true; stopped: number } | ProjectFailure | null

/** What trimming or untrimming a take answered; null for an effect the project does not list. */
export type EffectTrimResult =
  | CommitResult
  | {
      ok: false
      message: string
      /** Set when the board could not be written and the game's files could not be put back as they were. */
      gameChanged: true
    }
  | null

/** What choosing, un-choosing or accepting answered; null for an effect the project does not list. */
export type EffectChooseResult = CommitResult | null

/** An effect's takes as the page shows them, a project failure, or null for an unknown effect. */
export type EffectTakesResult = EffectTakesView | ProjectFailure | null

/**
 * A hash of what went into a take: the description in use, the length, and for a loop the word
 * "loop" (the model is the take's own field).
 */
export function effectTakeHash(inputs: EffectInputs): string {
  const parts = [inputs.description, inputs.seconds, ...(inputs.loops ? ['loop'] : [])]
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 16)
}

/** The takes the latest Make all started, by effect, and how many of them were stopped. */
interface Batch {
  total: number
  stopped: number
  ns: Map<string, Set<number>>
}

/** A take being made or waiting, or one that failed, until it is made. */
interface Entry extends TakeEntry {
  /** The model it is made with. */
  model: EffectModelId
  /** The take it is made from, for one made by More like this. */
  like?: Like
}

/** What Make all answered: the effects that got takes, or why nothing was started. */
export type EffectMakeAllResult =
  | { ok: true; started: { id: string; takes: number }[] }
  | { ok: false; message: string }
  | ProjectFailure

/** What Stop all answered: how many takes were stopped. */
export type EffectStopAllResult = EffectStopResult

/** What the takes of an effect are made of. */
export interface EffectTakes {
  /** Which models can run, for the project as a whole; null when the project has no effects section. */
  models(projectFile: string): Promise<EffectModelsView | ProjectFailure | null>
  /** Four takes for each listed effect that has no chosen take and is not making takes; the others are skipped. */
  makeAll(projectFile: string, ids: string[]): Promise<EffectMakeAllResult>
  /** Stops every take waiting or being made in the project. */
  stopAll(projectFile: string): Promise<EffectStopAllResult>
  /** What the latest Make all made, stopped and failed so far; null when there has been none. */
  batch(projectFile: string): Promise<EffectBatch | null>
  /** Forgets the latest Make all's summary (Close); a press that still runs is not forgotten. */
  closeBatch(projectFile: string): Promise<{ ok: true }>
  /** The effect's board, and the takes being made. */
  view(projectFile: string, id: string): Promise<EffectTakesResult>
  /** Queues takes and returns at once; they are made one at a time. */
  make(projectFile: string, id: string, request: MakeEffectRequest): Promise<EffectMakeResult>
  /** Stops the effect's takes: the one being made ends and is discarded, the waiting ones never start. */
  stop(projectFile: string, id: string): Promise<EffectStopResult>
  /** Makes a take on the board the effect's clip: encoded, with the manifest and lock. */
  choose(projectFile: string, id: string, name: string): Promise<EffectChooseResult>
  /** Takes the chosen take back: its clip, manifest entry and lock entry go; the take stays on the board. */
  unchoose(projectFile: string, id: string): Promise<EffectChooseResult>
  /** Accepts a changed description: the chosen take counts as made from it. A changed length is refused. */
  accept(projectFile: string, id: string): Promise<EffectChooseResult>
  /**
   * Saves the fades of a take made to play once, or removes them (null). The take on the board stays
   * as generated; if it is the chosen one, the game's file is written again with the faded sound
   * first (the lock and manifest untouched), and nothing changes if that fails.
   */
  setFades(
    projectFile: string,
    id: string,
    name: string,
    fades: Fades | null,
  ): Promise<EffectMakeResult>
  /** Takes a take off the board and deletes its file; the chosen take stays. */
  drop(projectFile: string, id: string, name: string): Promise<EffectMakeResult>
  /**
   * Cuts the near-silent start and end of a take made to play once (or, with `undo`, gives it back
   * as generated). The WAV stays as generated; the cut is kept on the board. A take that is the
   * one in the game, with its clip there, has the game's file rewritten first, and nothing changes
   * if that fails.
   */
  trim(projectFile: string, id: string, name: string, undo: boolean): Promise<EffectTrimResult>
  /**
   * Saves a take's level (10% to 200%, 1 as made; 1 removes it), for takes that loop and that play
   * once alike. Like fades: on the chosen take the game's file is written again first, and nothing
   * changes if that fails.
   */
  setLevel(projectFile: string, id: string, name: string, level: number): Promise<EffectMakeResult>
  /** A trimmed take's sound between its cuts as a WAV; null for a take that is not trimmed. */
  trimmedSound(projectFile: string, id: string, name: string): Promise<Uint8Array | null>
  /** What is being made in the project, by effect, for the list's status. */
  making(projectFile: string): Promise<Record<string, EffectMakingSummary>>
  /** The path of a take's WAV, or null for an effect not listed or a name that is not a take's. */
  takeFile(projectFile: string, id: string, name: string): Promise<string | null>
}

/** A take's file name on the board. */
const fileOf = (take: Pick<EffectBoardTake, 'hash' | 'n'>) => `${take.hash}.${take.n}.wav`

/**
 * What the game plays of a take: its WAV between the cuts if it was trimmed, then with its fades if
 * it has some, and the take as the board should hand it to the encoder, with the length that is left.
 */
function playedOf(take: EffectBoardTake, bytes: Uint8Array) {
  const fades = take.fades && hasFades(take.fades) ? take.fades : null
  const level = take.level ?? 1
  if (!take.trim && !fades && level === 1) return { take, wav: bytes }
  let wav = readWav(bytes)
  if (take.trim) wav = trimWav(wav, take.trim)
  if (fades) wav = applyFades(wav, fades)
  wav = applyLevel(wav, level)
  return {
    take: take.trim ? { ...take, seconds: trimmedSeconds(take.seconds, take.trim) } : take,
    wav: writeWav(wav),
  }
}

/** A model's full name; an id the studio does not know is shown as it is. */
const modelName = (id: string) =>
  (EFFECT_MODEL_IDS as readonly string[]).includes(id) ? effectModel(id as EffectModelId).name : id

/**
 * The takes of the game's sound effects: made by `generator` one at a time (the CPU), each ending
 * where its sound ends, and kept on a board per effect in `content-studio/cache/effect-boards/<effect>.json`
 * (with its seed, real length and waveform), its WAV in
 * `content-studio/cache/effect-takes/<effect>/<hash>.<n>.wav`. Takes waiting, being made and failed are
 * kept in memory, per effect, for the page to poll (they survive a `--dev` reload, not a restart).
 * The generator's failures and successes go to `health`, which Setup's Sound-effect models row reads.
 */
export function createEffectTakes({
  generator,
  health,
  queue,
  gpu = gpuQueue(),
  hasUv = () => Bun.which('uv') !== null,
  now = Date.now,
  newSeed = () => Math.floor(Math.random() * 2 ** 31),
  encode = ffmpegEncoder,
  matcher,
  matchQueue = createSerial(),
}: {
  generator: EffectGenerator
  health?: Pick<EffectHealthStore, 'read' | 'record' | 'clear'>
  /** Where Small SFX's takes wait their turn (the CPU); one shared queue by default. */
  queue?: Serial
  /** Where Open 1.0's takes wait their turn, with music, images and recording checks; the process's GPU queue by default. */
  gpu?: Serial
  /** Whether uv, which runs the models, is on the PATH (tests). */
  hasUv?: () => boolean
  now?: () => number
  newSeed?: () => number
  /** Encodes the chosen take (tests); ffmpeg by default. */
  encode?: Encoder
  /** Compares every take with its description; none, and takes are made as asked and not put in order. */
  matcher?: EffectMatcher
  /** Where the comparisons wait their turn (the processor); one queue of this studio's own by default. */
  matchQueue?: Serial
}): EffectTakes {
  // On `globalThis`, so a `--dev` reload keeps what is being made and the one queue.
  const shared = globalThis as {
    contentStudioEffectQueue?: Serial
    contentStudioEffectBoards?: Serial
    contentStudioEffectBatches?: Map<string, Batch>
  }
  const cpu = queue ?? (shared.contentStudioEffectQueue ??= createSerial())
  // Changes to one effect's board, one after another: a take finishing and a drop lose neither.
  const engine = createTakeEngine<Entry, EffectBoard>({
    slot: 'contentStudioEffectEntries',
    boards: (shared.contentStudioEffectBoards ??= createSerial()),
    now,
  })
  // The latest Make all of each project, so its summary can be worked out from what is running.
  const batches = (shared.contentStudioEffectBatches ??= new Map())
  // Set while Make all starts its own takes, which are not hand starts.
  let pressing = false
  // What a take has to cut, by its file's path, size and time, so a poll reads no WAV again.
  const scans = new Map<string, NonNullable<EffectTakeView['trimmable']>>()

  // The loudest sample of each take's WAV, by its file's path, size and time.
  const loudest = new Map<string, number>()

  /** The loudest sample of the WAV at `path`, 0 to 1; 1 when it cannot be read (the warning then asks for none). */
  async function peakOf(path: string): Promise<number> {
    try {
      const { size, mtimeMs, ctimeMs } = await stat(path)
      const key = `${path}\0${size}\0${mtimeMs}\0${ctimeMs}`
      const known = loudest.get(key)
      if (known !== undefined) return known
      const found = peakOfWav(readWav(new Uint8Array(await Bun.file(path).arrayBuffer())))
      loudest.set(key, found)
      return found
    } catch {
      return 1
    }
  }

  /** What the WAV at `path` has to cut; null when it cannot be read. */
  async function scan(path: string): Promise<NonNullable<EffectTakeView['trimmable']> | null> {
    try {
      // The time to the nanosecond, so a sound written again at once is not taken for the one before.
      const { size, mtimeMs, ctimeMs } = await stat(path)
      const key = `${path}\0${size}\0${mtimeMs}\0${ctimeMs}`
      const known = scans.get(key)
      if (known) return known
      const found = findTrim(
        readWav(new Uint8Array(await Bun.file(path).arrayBuffer())),
        EFFECT_TRIM_RULES,
      )
      scans.set(key, found.kind)
      return found.kind
    } catch {
      return null
    }
  }

  /** The comparing of takes with their description, and where the scores are kept (on the board take). */
  const matches = createTakeChecks<
    { path: string; text: string },
    { score: number; against: string }
  >({
    checker: matcher,
    queue: matchQueue,
    hold: (job) => job(),
    async look({ path, text }) {
      return { score: await matcher!.score(path, text), against: text }
    },
    async load(projectFile, id, n) {
      const found = await resolve(projectFile, id)
      if (!found || !('inputs' in found)) return null
      const board = await readEffectBoard(found.root, id)
      if ('ok' in board) return null
      const take = board.takes.find((t) => t.n === n)
      if (!take || take.match?.against === found.inputs.description) return null
      const path = takePath(found.root, found.folder, fileOf(take)).file
      if (!(await Bun.file(path).exists())) return null
      return { path, text: found.inputs.description }
    },
    async save(projectFile, id, n, match) {
      const found = await resolve(projectFile, id)
      if (!found || !('inputs' in found)) return
      const saved = await changeBoard(projectFile, found, (board) => {
        const take = board.takes.find((t) => t.n === n)
        if (take) take.match = match
      })
      // A board that cannot be written is a failed comparing, not one to start over on every read.
      if (saved && typeof saved === 'object' && 'ok' in saved && saved.ok === false) {
        throw new Error('the take’s board could not be written')
      }
    },
  })

  async function resolve(projectFile: string, id: string) {
    if (!SAFE_ID.test(id)) return null
    const opened = await openProject(projectFile)
    if (!opened.ok) return opened
    const { project } = opened
    const root = dirname(projectFile)
    if (!project.effects) return null
    const row = (await readEffects(root, project, []))?.rows.find((r) => r.id === id)
    if (!row) return null
    const inputs: EffectInputs = {
      description: row.description,
      seconds: row.seconds,
      ...(row.loops && { loops: true }),
    }
    return {
      root,
      id,
      effects: project.effects,
      inputs,
      projectModel: project.effects.model ?? DEFAULT_EFFECT_MODEL,
      hash: effectTakeHash(inputs),
      folder: `${EFFECT_TAKES_DIR}/${id}`,
    }
  }
  type Found = Exclude<Awaited<ReturnType<typeof resolve>>, ProjectFailure | null>

  /** An effect's board: read with its problems, written through the refusal. */
  const accessOf = (found: Found): BoardAccess<EffectBoard> => ({
    read: () => readEffectBoard(found.root, found.id),
    write: (text) => writeOrRefuse(found.root, boardFile(found.id), text),
  })

  /** Changes an effect's board and saves it; what `change` returns is the answer. */
  const changeBoard = <T>(
    projectFile: string,
    found: Found,
    change: (board: EffectBoard) => T | Promise<T>,
    /** Called when the board cannot be written, to take back what `change` did elsewhere. */
    undo?: () => Promise<void>,
  ): Promise<T | ProjectFailure> =>
    engine.changeBoard(projectFile, found.id, accessOf(found), change, undo)

  /** What a new take keeps of the source, which is given its identity on the board if it has none. */
  async function recordSource(
    projectFile: string,
    found: Found,
    file: string,
    closeness: Like['closeness'],
  ): Promise<Like | { ok: false; message: string } | ProjectFailure> {
    return changeBoard(projectFile, found, (board) => {
      const take = board.takes.find((t) => fileOf(t) === file)
      if (!take) return { ok: false as const, message: 'That take is not on the board.' }
      take.uid ??= randomUUID()
      return { track: found.id, title: found.id, n: take.n, uid: take.uid, closeness }
    }).catch(refusalAnswer('making more like a take failed', (reason) => reason))
  }

  /** The source take's sound as made, or why nothing can be made from it. */
  async function sourceSound(
    found: Found,
    take: EffectBoardTake,
  ): Promise<Uint8Array | { ok: false; message: string }> {
    try {
      const path = takePath(found.root, found.folder, fileOf(take)).file
      return new Uint8Array(await Bun.file(path).arrayBuffer())
    } catch {
      return { ok: false, message: noSoundWhy(take.n) }
    }
  }

  function run(
    projectFile: string,
    found: Found,
    entry: Entry,
    /** The source take's sound, read at the press, so it may be dropped meanwhile. */
    source?: Uint8Array,
  ): Promise<void> {
    const { inputs } = found
    const asked = inputs.loops ? loopRequestSeconds(inputs.seconds) : inputs.seconds
    return engine.run(projectFile, found.id, entry, {
      async job(stop) {
        const generate = () =>
          generator.generate(
            {
              prompt: inputs.description,
              seconds: asked,
              seed: newSeed(),
              model: entry.model,
              ...(inputs.loops && { loops: true }),
              ...(entry.like &&
                source && {
                  like: {
                    wav: writeWav(likeSource(readWav(source), asked, Boolean(inputs.loops))),
                    strength: likeStrength(entry.model, entry.like.closeness)!,
                  },
                }),
            },
            stop,
          )
        const take = await (entry.model === 'open-1' ? holdGpu('effect', generate) : generate())
        // Stopped while it was made: it is discarded, and no longer in the map.
        if (stop.aborted) return
        // A loop is made seamless at the length the game asks; a one-shot ends where its sound does.
        const shaped = inputs.loops ? shapeEffectLoop(readWav(take.wav), inputs.seconds) : null
        const wav = shaped ? shaped.wav : readWav(take.wav)
        const bytes = shaped ? writeWav(wav) : take.wav
        const made: EffectBoardTake = {
          n: entry.n,
          hash: entry.hash,
          seed: take.seed,
          model: entry.model,
          seconds: wavSeconds(wav),
          peaks: peaks(wav, WAVEFORM_BARS),
          inputs,
          ...(shaped?.quietAt != null && { quietAt: shaped.quietAt }),
          ...(entry.like && { like: entry.like }),
        }
        await engine.save(projectFile, found.id, accessOf(found), {
          entry,
          root: found.root,
          path: takePath(found.root, found.folder, fileOf(made)).path,
          bytes,
          stop,
          change(board) {
            const before = board.made ?? board.takes.length
            board.made = before + (board.takes.some((t) => t.n === made.n) ? 0 : 1)
            board.takes = [...board.takes.filter((t) => t.n !== made.n), made].sort(
              (a, b) => a.n - b.n,
            )
          },
          // The model worked and the board lists the take: its failure is cleared before the take
          // shows. A refused board write never gets here, so it clears nothing.
          async written() {
            await health?.clear(projectFile, entry.model).catch(() => {})
          },
        })
        // Put in its place as soon as it is compared; the takes made later wait behind it.
        matches.schedule(projectFile, found.id, made.n, true)
      },
      async failed(error) {
        if (error instanceof CardError) {
          // A card's trouble is not the model's. One that is gone stops making: this take says
          // why, and those waiting for the card leave, on every effect.
          if (error.kind === 'lost') {
            engine.stopIn(
              projectFile,
              (id, waiting) => countStopped(projectFile, id, waiting.n),
              (waiting) => waiting.model === 'open-1',
            )
          }
          return
        }
        const said = error instanceof ImageToolError ? error.lastLine : entry.message
        const last = said.split('\n').filter(Boolean).pop() ?? entry.message
        await health
          ?.record(projectFile, entry.model, { error: last, effect: found.id })
          .catch(() => {})
      },
    })
  }

  /** Each model: how much of it is on this computer, and whether its last effect failed. */
  async function modelStates(projectFile: string) {
    const failures = (await health?.read(projectFile)) ?? {}
    const states = {} as Record<EffectModelId, EffectModelState>
    for (const id of EFFECT_MODEL_IDS) {
      states[id] = {
        download: await generator.download(id),
        failed: Boolean(failures[id]),
        ...(await generator.about?.(id)),
      }
    }
    return states
  }

  /** Which models can run here. */
  async function modelsOf(projectFile: string, projectModel = DEFAULT_EFFECT_MODEL) {
    const states = await modelStates(projectFile)
    const runnable = await Promise.all(
      EFFECT_MODEL_IDS.map(async (model) => (await generator.ready(model)).ok),
    )
    return {
      ok: true as const,
      canMake: runnable.some(Boolean),
      projectModel,
      uv: hasUv(),
      matching: matcher?.ready().ok === true,
      models: EFFECT_MODEL_IDS.map((model) => ({ id: model, ...states[model] })),
    }
  }

  /** Counts a take stopped into the latest Make all, if it was one of its takes. */
  function countStopped(projectFile: string, id: string, n: number) {
    const batch = batches.get(projectFile)
    if (batch?.ns.get(id)?.has(n)) batch.stopped++
  }

  /** Whether any take of the press is still waiting or being made. */
  function pressRunning(projectFile: string, press: Batch) {
    for (const [id, ns] of press.ns) {
      for (const entry of entriesOf(projectFile, id)) {
        if (ns.has(entry.n) && entry.state !== 'failed') return true
      }
    }
    return false
  }

  const { entriesOf } = engine

  /**
   * Changes one setting of a take that shapes what the game plays (fades, level): `change` gives the
   * take as it should be kept, or a refusal. On the chosen take the game's file is written first
   * with the new sound (the manifest and lock untouched) and the board second; a board that cannot
   * be written puts the game's previous file back.
   */
  async function editPlayed(
    projectFile: string,
    id: string,
    name: string,
    verb: string,
    what: string,
    change: (
      take: EffectBoardTake,
      found: Found,
    ) => EffectBoardTake | { ok: false; message: string },
  ): Promise<EffectMakeResult | ProjectFailure | null> {
    const found = await resolve(projectFile, id)
    if (!found || !('inputs' in found)) return found
    /** Puts the game's file back, once the board turned out not to be writable. */
    let putBack: (() => Promise<void>) | null = null
    let stuck = false
    return changeBoard(
      projectFile,
      found,
      async (board): Promise<EffectMakeResult> => {
        const unreadable: Problem[] = []
        const chosenEffects = await readEffectChosen(found.root, found.effects, unreadable)
        // Which take the game plays is not known: nothing is changed.
        if (!chosenEffects.read) {
          return {
            ok: false,
            message: unread('The sound effects lock could not be read.', unreadable),
          }
        }
        const take = board.takes.find((t) => fileOf(t) === name)
        if (!take) return { ok: false, message: 'That take is not on the board.' }
        const next = change(take, found)
        if ('ok' in next) return next
        const chosen = chosenEffects.entries[id]?.lock
        if (chosen?.take === take.n && chosen.fp === take.hash) {
          let wav: Uint8Array
          try {
            wav = new Uint8Array(
              await Bun.file(takePath(found.root, found.folder, name).file).arrayBuffer(),
            )
          } catch {
            return { ok: false, message: `That take’s sound is gone, so it cannot be ${verb}.` }
          }
          let played: ReturnType<typeof playedOf>
          try {
            played = playedOf(next, wav)
          } catch {
            return { ok: false, message: `That take’s sound cannot be ${verb}.` }
          }
          const game = join(found.effects.clips, `${id}.mp3`)
          const was = await Bun.file(resolveInRoot(found.root, game))
            .bytes()
            .catch(() => null)
          putBack = async () => {
            if (was) await writeOrRefuse(found.root, game, was)
            else await rm(resolveInRoot(found.root, game), { force: true })
          }
          // Only the sound changes: the manifest and the lock (an accepted change too) stay as they are.
          const done = await commitEffect({
            root: found.root,
            projectFile,
            effects: found.effects,
            id,
            take: played.take,
            inUse: found.inputs,
            wav: played.wav,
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
    ).catch((error): EffectMakeResult => {
      // Kept in the server log: the person is told the plain reason, not the stack.
      console.error(`saving the ${what} failed`, error)
      const board = refusalSentence(error)
      if (board === null) throw error
      return stuck
        ? {
            ok: false,
            message: `${board}, and the game’s file could not be put back.`,
            gameChanged: true,
          }
        : { ok: false, message: `${board}.` }
    })
  }

  /**
   * How a take compares with the words in use, for its view. A take with no score for them and no
   * place on the list yet (made before comparing existed, or its words changed) is put on it.
   */
  function matchOfTake(projectFile: string, id: string, take: EffectBoardTake, words: string) {
    let standing = matches.standing(projectFile, id, take.n)
    if (take.match?.against !== words && standing === null) {
      matches.schedule(projectFile, id, take.n, false)
      standing = 'waiting'
    }
    return matchOf(take.match, words, standing)
  }

  const api: EffectTakes = {
    async models(projectFile) {
      const opened = await openProject(projectFile)
      if (!opened.ok) return opened
      if (!opened.project.effects) return null
      return modelsOf(projectFile, opened.project.effects.model ?? DEFAULT_EFFECT_MODEL)
    },

    async view(projectFile, id) {
      const found = await resolve(projectFile, id)
      if (!found || !('inputs' in found)) return found
      const { root, folder } = found
      await assertReadable(resolveInRoot(root, boardFile(found.id)))
      // A save is over, the model's failure cleared included, before the take it put on the board
      // can be seen.
      // What uses the GPU is read with the entries, so a take never waits behind itself.
      const read = await engine.read(projectFile, id, accessOf(found), () => gpuInUse())
      if ('ok' in read) return read
      const { board, entries, also: using } = read
      await assertFolderReadable(resolveInRoot(root, folder))
      const chosenEffects = await readEffectChosen(root, found.effects, [])
      const chosen = chosenEffects.read ? chosenEffects.entries[id]?.lock : undefined
      const takes: EffectTakeView[] = []
      let inGame: number | null = null
      const listed: EffectBoardTake[] = []
      for (const take of board.takes) {
        // The chosen take is in the game even when its sound is gone from the cache: the panel
        // says so, and why nothing can be made from it.
        if (chosen?.take === take.n && chosen.fp === take.hash) inGame = take.n
        if (await Bun.file(takePath(root, folder, fileOf(take)).file).exists()) listed.push(take)
      }
      const matcherOff = matcher?.ready()
      const comparing = matcher !== undefined && matcherOff?.ok === true
      const here = listed.map((take) => ({ n: take.n, uid: take.uid, file: fileOf(take) }))
      // Effects' takes don't move, so a source that is not on this board was dropped.
      const asLike = (like: Like) => likeOf(like, id, here, () => null)
      for (const take of listed) {
        const path = takePath(root, folder, fileOf(take)).file
        const loops = Boolean(take.inputs.loops)
        const trimmable =
          !take.trim && effectTrimOffered({ loops }, Boolean(found.inputs.loops))
            ? await scan(path)
            : null
        takes.push({
          ...(comparing && { match: matchOfTake(projectFile, id, take, found.inputs.description) }),
          n: take.n,
          file: fileOf(take),
          seconds: take.seconds,
          peaks: take.peaks,
          model: modelName(take.model),
          ...((EFFECT_MODEL_IDS as readonly string[]).includes(take.model) && {
            modelId: take.model as EffectModelId,
          }),
          earlier: take.inputs.description !== found.inputs.description,
          loops,
          quietAt: take.quietAt ?? null,
          level: take.level ?? 1,
          peak: await peakOf(path),
          ...(take.fades && { fades: take.fades }),
          ...(take.trim && {
            trim: { ...take.trim, seconds: trimmedSeconds(take.seconds, take.trim) },
          }),
          ...(trimmable && { trimmable }),
          ...(take.like && { like: asLike(take.like) }),
        })
      }
      const split = engine.split(entries, takes)
      const { pending } = split
      const modelsView = await modelsOf(projectFile, found.projectModel)
      const stateOf = (id: EffectModelId) => modelsView.models.find((m) => m.id === id)!
      // The first Open 1.0 take that waits for the chip says so and what is using it, unless one
      // of this effect's own takes is making: then the takes behind it say "waiting".
      const first = pending.some((entry) => entry.state === 'making')
        ? undefined
        : pending.find((entry) => entry.state === 'waiting' && entry.model === 'open-1')
      const making: EffectMakingView[] = pending.map((entry) => ({
        n: entry.n,
        state: entry.state as 'waiting' | 'making',
        elapsed: entry.state === 'making' ? Math.max(0, (now() - entry.startedAt) / 1000) : 0,
        expected: effectSecondsOf(entry.model, stateOf(entry.model).seconds),
        model: modelName(entry.model),
        ...(entry === first
          ? {
              chip: {
                using,
                ...(stateOf(entry.model).onCard && { unnamed: true as const }),
              },
            }
          : {}),
        ...(entry.like && { like: asLike(entry.like) }),
      }))
      // Whatever words they failed on: Try again makes them from the words as they are now.
      const failed: EffectFailedView[] = split.failed.map((entry) => ({
        n: entry.n,
        message: entry.message,
        ...(stateOf(entry.model).noCard && { needsCard: true as const }),
        ...(stateOf(entry.model).noGit && { needsGit: true as const }),
        ...(entry.like && { like: asLike(entry.like) }),
      }))
      return {
        ...modelsView,
        takes,
        making,
        failed,
        busy: making.length > 0 || takes.some((t) => t.match?.state === 'comparing'),
        chosen: chosenOf(chosenEffects.read, inGame),
        asked: board.asked ?? listed.length,
        batches: board.batches ?? 0,
        made: board.made ?? board.takes.length,
        ...(matcherOff &&
          !matcherOff.ok && { matcher: { ok: false as const, message: matcherOff.message } }),
      }
    },

    async make(projectFile, id, request) {
      const found = await resolve(projectFile, id)
      if (!found || !('inputs' in found)) return found
      const { hash } = found
      let model: EffectModelId
      if ('retry' in request) {
        const failed = engine.entry(projectFile, id, request.retry)
        if (!failed || failed.state !== 'failed') {
          return {
            ok: false,
            message: `Take ${request.retry} did not fail, so it is not made again.`,
          }
        }
        model = failed.model
      } else {
        model =
          request.model ??
          defaultEffectModel(found.projectModel, await modelStates(projectFile), hasUv())
      }
      const ready = await generator.ready(model)
      if (!ready.ok) return { ok: false, message: ready.message }

      // More like this: the source's sound is read now, so a drop afterwards does not stop it.
      const asked = 'retry' in request ? undefined : request.like
      const retried = 'retry' in request ? engine.entry(projectFile, id, request.retry) : undefined
      let source: Uint8Array | undefined
      let like: Like | undefined
      if (asked || retried?.like) {
        const board = await readEffectBoard(found.root, id)
        if ('ok' in board) return board
        const take = board.takes.find((t) =>
          asked ? fileOf(t) === asked.file : t.uid === retried!.like!.uid,
        )
        if (!take) {
          const message = asked ? 'That take is not on the board.' : goneWhy(retried!.like!.n)
          return { ok: false, message }
        }
        const sound = await sourceSound(found, take)
        if ('ok' in sound) return sound
        source = sound
        if (asked) {
          const recorded = await recordSource(projectFile, found, asked.file, asked.closeness)
          if ('ok' in recorded) return recorded
          like = recorded
        }
      }

      // Takes started by hand (a retry too) end the summary of a finished press; read before the
      // entries change. One still running goes on.
      const press = batches.get(projectFile)
      const ended = !pressing && press !== undefined && !pressRunning(projectFile, press)
      let queued: Entry[]
      if ('retry' in request) {
        // The words may have changed since it failed: it is made from them, so it is filed under them.
        const failed = engine.retry(projectFile, id, request.retry, hash)
        // Another press of Try again got there first.
        if (!failed) {
          return {
            ok: false,
            message: `Take ${request.retry} did not fail, so it is not made again.`,
          }
        }
        queued = [failed]
      } else {
        // Small SFX makes more than asked so the best can be shown, when something can compare them.
        const extras = !request.like && matcher?.ready().ok === true
        const reserved = await engine.reserve(
          projectFile,
          id,
          accessOf(found),
          takesMade(model, request.count, extras),
          (n) => ({
            n,
            state: 'waiting',
            startedAt: 0,
            message: '',
            hash,
            model,
            ...(like && { like }),
          }),
          undefined,
          (board) => {
            board.asked = (board.asked ?? board.takes.length) + request.count
            board.batches = (board.batches ?? 0) + 1
          },
        )
        if (!Array.isArray(reserved)) return reserved
        queued = reserved
      }
      if (ended) batches.delete(projectFile)
      for (const entry of queued) {
        const make = () => run(projectFile, found, entry, source)
        void (entry.model === 'open-1' ? gpu.run(GPU, make) : cpu.run(CPU, make))
      }
      return { ok: true }
    },

    async stop(projectFile, id) {
      const found = await resolve(projectFile, id)
      if (!found || !('inputs' in found)) return found
      const stopped = engine.stop(projectFile, id, (entry) =>
        countStopped(projectFile, id, entry.n),
      )
      return { ok: true, stopped }
    },

    async drop(projectFile, id, name) {
      const found = await resolve(projectFile, id)
      if (!found || !('inputs' in found)) return found
      // The lock is read in the board's turn, so a choice under way is either done or not begun.
      const outcome = await changeBoard(
        projectFile,
        found,
        async (board): Promise<EffectMakeResult | { dropped: EffectBoardTake }> => {
          const unreadable: Problem[] = []
          const chosenEffects = await readEffectChosen(found.root, found.effects, unreadable)
          // Which take the game plays is not known: nothing is dropped.
          if (!chosenEffects.read) {
            return {
              ok: false,
              message: unread('The sound effects lock could not be read.', unreadable),
            }
          }
          const chosen = chosenEffects.entries[id]?.lock
          const take = board.takes.find((t) => fileOf(t) === name)
          if (!take) return { ok: false, message: 'That take is not on the board.' }
          if (chosen?.take === take.n && chosen.fp === take.hash) {
            return { ok: false, message: 'That take is the one in the game; choose another first.' }
          }
          board.made ??= board.takes.length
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
      await rm(takePath(found.root, found.folder, fileOf(outcome.dropped)).file, {
        force: true,
      })
      matches.forget(projectFile, id, outcome.dropped.n)
      return { ok: true }
    },

    async choose(projectFile, id, name) {
      const found = await resolve(projectFile, id)
      if (!found || !('inputs' in found)) return found
      // In the board's turn, so the take cannot be dropped between the check and the lock.
      return engine.inTurn(projectFile, id, async (): Promise<CommitResult> => {
        const board = await readEffectBoard(found.root, id)
        if ('ok' in board) return board
        const take = board.takes.find((t) => fileOf(t) === name)
        if (!take) return { ok: false, message: 'That take is not on the board.' }
        if (
          !effectTakeChoosable({ loops: Boolean(take.inputs.loops) }, Boolean(found.inputs.loops))
        ) {
          const made = take.inputs.loops ? 'to loop' : 'to play once'
          const plays = found.inputs.loops ? 'loops' : 'plays once'
          return {
            ok: false,
            message: `Take ${take.n} was made ${made}, so it can't be chosen for an effect that ${plays}.`,
          }
        }
        let wav: Uint8Array
        try {
          wav = new Uint8Array(
            await Bun.file(takePath(found.root, found.folder, name).file).arrayBuffer(),
          )
        } catch {
          return { ok: false, message: 'That take’s sound is gone, so it cannot be chosen.' }
        }
        let played: ReturnType<typeof playedOf>
        try {
          played = playedOf(take, wav)
        } catch {
          return { ok: false, message: 'That take’s sound is gone, so it cannot be chosen.' }
        }
        return commitEffect({
          root: found.root,
          projectFile,
          effects: found.effects,
          id,
          take: played.take,
          inUse: found.inputs,
          wav: played.wav,
          encode,
        })
      })
    },

    setFades: (projectFile, id, name, fades) =>
      editPlayed(projectFile, id, name, 'faded', 'fades', (take, found) => {
        if (take.inputs.loops || found.inputs.loops) {
          return { ok: false, message: 'Only a sound that plays once can fade.' }
        }
        // The fades are of what the game plays: the take between its cuts, if it is trimmed.
        const wrong =
          fades &&
          fadesProblem(fades, take.trim ? trimmedSeconds(take.seconds, take.trim) : take.seconds)
        if (wrong) return { ok: false, message: wrong }
        const next: EffectBoardTake = { ...take }
        delete next.fades
        if (fades && hasFades(fades)) next.fades = fades
        return next
      }),

    setLevel: (projectFile, id, name, level) =>
      editPlayed(projectFile, id, name, 'changed', 'level', (take) => {
        if (!LevelSchema.safeParse(level).success) {
          return { ok: false, message: 'A level is between 10% and 200%, in steps of 5%.' }
        }
        const next: EffectBoardTake = { ...take }
        delete next.level
        if (level !== 1) next.level = level
        return next
      }),

    async trim(projectFile, id, name, undo) {
      const found = await resolve(projectFile, id)
      if (!found || !('inputs' in found)) return found
      /** Puts the game's files back, once the board turned out not to be writable. */
      let putBack: (() => Promise<void>) | null = null
      let stuck = false
      return changeBoard(
        projectFile,
        found,
        async (board): Promise<EffectTrimResult> => {
          const take = board.takes.find((t) => fileOf(t) === name)
          if (!take) return { ok: false, message: 'That take is not on the board.' }
          // Undo is always allowed, so a trim made before the effect began to loop is never stuck.
          if (
            !undo &&
            !effectTrimOffered({ loops: Boolean(take.inputs.loops) }, Boolean(found.inputs.loops))
          ) {
            return {
              ok: false,
              message:
                'Only a take made to play once, for an effect that plays once, can be trimmed.',
            }
          }
          // The sound is read only when it is needed: a new trim, or the game's file rewritten.
          const sound = async () => {
            await assertReadable(takePath(found.root, found.folder, name).file)
            try {
              return new Uint8Array(
                await Bun.file(takePath(found.root, found.folder, name).file).arrayBuffer(),
              )
            } catch {
              return null
            }
          }
          let trim: Trim | undefined
          if (undo) {
            if (!take.trim) return { ok: false, message: 'That take is not trimmed.' }
          } else {
            const bytes = await sound()
            if (!bytes) return { ok: false, message: 'The take’s sound file could not be read.' }
            let finding: ReturnType<typeof findTrim>
            try {
              finding = findTrim(readWav(bytes), EFFECT_TRIM_RULES)
            } catch {
              return { ok: false, message: 'The take’s sound file could not be read.' }
            }
            if (finding.kind === 'nothing') return { ok: false, message: NOTHING_LINE }
            if (finding.kind === 'silent') return { ok: false, message: SILENT_LINE }
            trim = { start: finding.start, end: finding.end }
          }
          const { trim: _was, ...rest } = take
          const next: EffectBoardTake = trim ? { ...rest, trim } : rest
          const unreadable: Problem[] = []
          const chosenEffects = await readEffectChosen(found.root, found.effects, unreadable)
          if (!chosenEffects.read)
            return {
              ok: false,
              message: unread('The sound effects lock could not be read.', unreadable),
            }
          const chosen = chosenEffects.entries[id]
          // The take in the game, with its clip there, is rewritten first; with the clip missing only
          // the take changes, and Choose again writes it.
          if (chosen?.fileExists && chosen.lock.take === take.n && chosen.lock.fp === take.hash) {
            let played: ReturnType<typeof playedOf>
            try {
              played = playedOf(next, (await sound()) ?? new Uint8Array())
            } catch {
              return { ok: false, message: 'The take’s sound file could not be read.' }
            }
            // This effect's clip, manifest and lock entries as they are, put back if the board cannot be.
            putBack = await keepEffect({
              root: found.root,
              projectFile,
              effects: found.effects,
              id,
            })
            const committed = await commitEffect({
              root: found.root,
              projectFile,
              effects: found.effects,
              id,
              take: played.take,
              // The lock keeps what Accept made it count the take as made from, and when it was chosen.
              inUse: chosen.lock.inputs,
              now: () => new Date(chosen.lock.at),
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
      ).catch((error): EffectTrimResult => {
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
      const board = await readEffectBoard(found.root, id)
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
      return engine.inTurn(projectFile, id, () =>
        uncommitEffect({ root: found.root, projectFile, effects: found.effects, id }),
      )
    },

    async accept(projectFile, id) {
      const found = await resolve(projectFile, id)
      if (!found || !('inputs' in found)) return found
      return engine.inTurn(projectFile, id, () =>
        acceptEffect({
          root: found.root,
          projectFile,
          id,
          now: found.inputs,
        }),
      )
    },

    async making(projectFile) {
      // Only the models with takes under way are asked what a take takes here.
      const seconds = {} as Partial<Record<EffectModelId, number>>
      const underWay = Object.values(engine.making(projectFile, (entries) => entries)).flat()
      for (const model of new Set(underWay.map((entry) => entry.model))) {
        seconds[model] = (await generator.about?.(model))?.seconds
      }
      return engine.making(projectFile, (entries) => {
        let takes = 0
        let left = 0
        for (const entry of entries) {
          if (entry.state === 'failed') continue
          takes++
          const each = effectSecondsOf(entry.model, seconds[entry.model])
          left +=
            entry.state === 'waiting' ? each : Math.max(0, each - (now() - entry.startedAt) / 1000)
        }
        return takes ? { takes, left } : null
      })
    },

    async makeAll(projectFile, ids) {
      const opened = await openProject(projectFile)
      if (!opened.ok) return opened
      const { project } = opened
      const root = dirname(projectFile)
      if (!project.effects) return { ok: false, message: 'The project has no sound effects.' }
      const listed = new Set(
        ((await readEffects(root, project, []))?.rows ?? []).map((row) => row.id),
      )
      const unreadable: Problem[] = []
      const chosen = await readEffectChosen(root, project.effects, unreadable)
      if (!chosen.read)
        return {
          ok: false,
          message: unread('The sound effects lock could not be read.', unreadable),
        }
      const busy = (id: string) =>
        entriesOf(projectFile, id).some((entry) => entry.state !== 'failed')
      const wanted = [...new Set(ids)].filter(
        (id) => listed.has(id) && !chosen.entries[id] && !busy(id),
      )
      if (!wanted.length) return { ok: true, started: [] }
      // The model every effect uses is a hand start's; when it cannot run, none is started.
      const model = defaultEffectModel(
        project.effects.model ?? DEFAULT_EFFECT_MODEL,
        await modelStates(projectFile),
        hasUv(),
      )
      const ready = await generator.ready(model)
      if (!ready.ok) return { ok: false, message: ready.message }
      const started: { id: string; takes: number }[] = []
      // Registered before the first take is queued, so a stop that arrives while the rest are
      // being started is counted in this press.
      const before = batches.get(projectFile)
      const batch: Batch = { total: 0, stopped: 0, ns: new Map() }
      batches.set(projectFile, batch)
      let failure: EffectMakeAllResult | null = null
      for (const id of wanted) {
        const had = new Set(entriesOf(projectFile, id).map((entry) => entry.n))
        pressing = true
        const make = api.make(projectFile, id, { count: MAKE_ALL_TAKES, model })
        const result = await make.finally(() => {
          pressing = false
        })
        if (!result || !result.ok) {
          // This effect cannot be started (its board cannot be read); the others still are.
          failure = result ?? { ok: false, message: `${id} is not listed.` }
          continue
        }
        const made = entriesOf(projectFile, id).filter((entry) => !had.has(entry.n))
        batch.ns.set(id, new Set(made.map((entry) => entry.n)))
        batch.total += made.length
        started.push({ id, takes: made.length })
      }
      if (!started.length) {
        if (before) batches.set(projectFile, before)
        else batches.delete(projectFile)
        return failure ?? { ok: true, started }
      }
      return { ok: true, started }
    },

    async stopAll(projectFile) {
      const opened = await openProject(projectFile)
      if (!opened.ok) return opened
      const stopped = engine.stopIn(projectFile, (id, entry) =>
        countStopped(projectFile, id, entry.n),
      )
      return { ok: true, stopped }
    },

    async batch(projectFile) {
      const batch = batches.get(projectFile)
      if (!batch) return null
      const failed: EffectBatch['failed'] = []
      let running = 0
      for (const [id, ns] of batch.ns) {
        for (const entry of entriesOf(projectFile, id)) {
          if (!ns.has(entry.n)) continue
          if (entry.state === 'failed') failed.push({ id, n: entry.n })
          else running++
        }
      }
      return {
        total: batch.total,
        made: batch.total - batch.stopped - failed.length - running,
        stopped: batch.stopped,
        failed,
        running: running > 0,
      }
    },

    async closeBatch(projectFile) {
      const press = batches.get(projectFile)
      if (press && !pressRunning(projectFile, press)) batches.delete(projectFile)
      return { ok: true }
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
