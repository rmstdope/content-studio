import { dirname } from 'node:path'
import { rm } from 'node:fs/promises'
import { resolveInRoot } from '../core/paths'
import { refusalAnswer, WriteRefused, writeOrRefuse } from './files'
import type { Serial } from './serial'
import type { ProjectFailure } from './workspace'
import { errorText } from '../core/failure'

/** A take being made or waiting, or one that failed, until it is made. */
export interface TakeEntry {
  n: number
  state: 'waiting' | 'making' | 'failed'
  startedAt: number
  message: string
  /** The hash of the inputs it is made for; Try again files it under the inputs as they are then. */
  hash: string
  /** Ends the take while it is being made (Stop). */
  stop?: AbortController
  /**
   * How the take ends is decided (the board lists it, or it failed), so Stop leaves it; it is
   * under way until what that end writes is written.
   */
  decided?: boolean
}

/** What every medium's board has in common: the next take number (each names its list of takes itself). */
export interface TakeBoard {
  next: number
}

/** How a medium reads and writes one board: the file is the medium's, the turns are the engine's. */
export interface BoardAccess<B> {
  /** The board; an empty one before its first take; the problems if its file is broken. */
  read(): Promise<B | ProjectFailure>
  /** Saves the board's text; refuses with the medium's own refusal when it cannot. */
  write(text: string): Promise<void>
}

/**
 * What a take's job is told, and what happens around it. A take is under way until its job is over,
 * so what its end writes is written by the job (or `save`'s `written`), never after it.
 */
export interface TakeJob {
  /**
   * Makes the take; ends when it is on the board. The signal is aborted by Stop. `began` marks the
   * take as being made: the engine calls it before the job unless the job is `queued`.
   */
  job(stop: AbortSignal, began: () => void): Promise<void>
  /** The job waits for something (the GPU) before it starts, and calls `began` when that is over. */
  queued?: boolean
  /**
   * Called with the error when the model's job failed and was not stopped; the entry shows failed
   * once it is done (at once when it returns nothing). Never called for a take that was made but could not be saved: any `WriteRefused` or `BoardUnusable` the job throws (`save`'s refusals) is no news of the model.
   */
  failed?(error: unknown): void | Promise<void>
}

/** A take's board that could not be read after its file was written: no news of the model. */
export class BoardUnusable extends Error {
  constructor(file: string) {
    super(`${file} cannot be used`)
  }
}

/**
 * A take's file, for every read, write and removal of one: `path` in the project (what a write
 * takes, and names when it is refused) and `file` on disk, which `resolveInRoot` keeps inside the
 * project root whatever the folder and the name say.
 */
export function takePath(
  root: string,
  folder: string,
  name: string,
): { path: string; file: string } {
  const path = `${folder}/${name}`
  return { path, file: resolveInRoot(root, path) }
}

/** The refusal of takes whose numbers cannot be reserved, naming what was to be made. */
export function noneMade(noun: string, reason: string): string {
  return `No ${noun} were made: ${reason}.`
}

/** What a view reads of one id: its board and the in-memory state that goes with it, of one moment. */
export interface TakeRead<E, B, X> {
  board: B
  /** Copies of the id's entries, in number order. */
  entries: E[]
  /** The takes the medium has marked (being brought to the look). */
  marked: ReadonlySet<number>
  /** What else the medium keeps in memory and asked to have read with them. */
  also: X
}

/** A failure as a sentence for the page. */
export function describeFailure(error: unknown): string {
  const text = errorText(error)
  return /[.!?]$/.test(text) ? text : `${text}.`
}

/** The slots of the engines whose takes are marked, for a reader that has no engine. */
export type MarkedSlot = 'contentStudioImageTakes' | 'contentStudioPatchTakes'

/** The marked takes of each id of the engine in `slot`, on `globalThis` like its entries. */
function marksOf(slot: string): Map<string, Set<number>> {
  const shared = globalThis as unknown as Record<string, Map<string, Set<number>> | undefined>
  return (shared[`${slot}Marks`] ??= new Map())
}

/**
 * Marks take `n` of an id in the engine in `slot` as being brought to the look, for a caller that
 * has no engine; the answer takes the mark off again.
 */
export function markTake(slot: string, projectFile: string, id: string, n: number): () => void {
  const key = `${projectFile}\0${id}`
  const marks = marksOf(slot)
  marks.set(key, (marks.get(key) ?? new Set<number>()).add(n))
  for (const watch of markWatchers()) watch(slot, key, n)
  return () => unmarkTake(slot, key, n)
}

/** Takes the mark off take `n` of the board `key` in the engine in `slot`, if it has one. */
function unmarkTake(slot: string, key: string, n: number): void {
  const marks = marksOf(slot)
  const marked = marks.get(key)
  marked?.delete(n)
  if (marked?.size === 0) marks.delete(key)
}

/** What each read under way in `readWithMarks` is told of a take being marked. */
type MarkWatcher = (slot: string, key: string, n: number) => void

/** The reads under way, on `globalThis` with the marks. */
function markWatchers(): Set<MarkWatcher> {
  const shared = globalThis as unknown as { contentStudioMarkWatchers?: Set<MarkWatcher> }
  return (shared.contentStudioMarkWatchers ??= new Set())
}

/** The boards (engine slot and board key) whose turn is held by a long rendering, on `globalThis` with the marks. */
function renderingKeys(): Set<string> {
  const shared = globalThis as unknown as { contentStudioRendering?: Set<string> }
  return (shared.contentStudioRendering ??= new Set())
}

/**
 * Runs `job`, which holds the turn of the board of `id` in the engine in `slot` for as long as it renders pictures, saying so
 * meanwhile: a page's view then reads that board without waiting for the turn, so it can say what
 * is under way. Call it only from inside that turn, so nothing else is changing the board.
 */
export async function whileRendering<T>(
  slot: MarkedSlot,
  projectFile: string,
  id: string,
  job: () => Promise<T>,
): Promise<T> {
  const key = `${slot}\0${projectFile}\0${id}`
  renderingKeys().add(key)
  try {
    return await job()
  } finally {
    renderingKeys().delete(key)
  }
}

/**
 * A take board and its marks, for a reader that has no engine (a page's view has `read`): `board`
 * is what `read` answers, `marked` every take of `id` the engine in `slot` has marked, for any
 * project file in `root`, at any moment until `read` is over. It does not wait for the board's
 * turn: a take is marked before it is on its board and unmarked once its look is noted there, so
 * no take the board shows as being brought to the look is missing from `marked`.
 */
export async function readWithMarks<B>(
  slot: MarkedSlot,
  root: string,
  id: string,
  read: () => Promise<B>,
): Promise<{ board: B; marked: ReadonlySet<number> }> {
  const marked = new Set<number>()
  const isAsked = (key: string) => {
    const at = key.indexOf('\0')
    return dirname(key.slice(0, at)) === root && key.slice(at + 1) === id
  }
  const watch: MarkWatcher = (of, key, n) => {
    if (of === slot && isAsked(key)) marked.add(n)
  }
  markWatchers().add(watch)
  try {
    for (const [key, takes] of marksOf(slot)) {
      if (isAsked(key)) for (const n of takes) marked.add(n)
    }
    return { board: await read(), marked }
  } finally {
    markWatchers().delete(watch)
  }
}

/**
 * The part of making takes that every medium shares: the entries waiting, being made and failed
 * (in memory, per project and id, so a `--dev` reload keeps them), the numbers reserved on the
 * board, the one-at-a-time changes to a board, and Stop. The medium decides what a take is made
 * of, where its board is, and how its presses are counted.
 */
export function createTakeEngine<E extends TakeEntry, B extends TakeBoard>({
  slot,
  boards,
  now,
  describe = describeFailure,
}: {
  /** The name of the `globalThis` slot that keeps this medium's entries. */
  slot: string
  /** Changes to one board, one after another: a take finishing and a drop lose neither. */
  boards: Serial
  now: () => number
  /** A failure as a sentence for the page, when the medium rewords some. */
  describe?: (error: unknown) => string
}) {
  const shared = globalThis as unknown as Record<string, Map<string, Map<number, E>> | undefined>
  const active = (shared[slot] ??= new Map<string, Map<number, E>>())
  // The marked takes of each id, kept like the entries.
  const marks = marksOf(slot)
  const keyOf = (projectFile: string, id: string) => `${projectFile}\0${id}`

  /** An id's entries: waiting, being made, or failed. */
  function entriesOf(projectFile: string, id: string): E[] {
    return [...(active.get(keyOf(projectFile, id))?.values() ?? [])].sort((a, b) => a.n - b.n)
  }

  /** Stops the take, if it is waiting or being made: it ends, is forgotten, and is told to `onStopped`. */
  function stopEntry(entries: Map<number, E>, entry: E, onStopped?: (entry: E) => void): boolean {
    if (entry.state === 'failed' || entry.decided) return false
    entry.stop?.abort()
    entries.delete(entry.n)
    onStopped?.(entry)
    return true
  }

  return {
    entriesOf,

    /** Marks take `n` of an id as being brought to the look, until `unmark`. */
    mark(projectFile: string, id: string, n: number): void {
      markTake(slot, projectFile, id, n)
    },

    /** Takes the mark off take `n` of an id, if it has one. */
    unmark(projectFile: string, id: string, n: number): void {
      unmarkTake(slot, keyOf(projectFile, id), n)
    },

    /**
     * What a page's view reads: the board, in the id's turn, and then at once the entries, the
     * marked takes and what `also` answers, so no change falls between the board and the state in
     * memory that goes with it. A view asks nothing more of that state afterwards. A take dropped
     * from the entries once the board has it is thus in the board or in the entries, never in
     * neither, and a save under way (what it does after listing the take included) is over first.
     * A turn held by `whileRendering` is not waited for.
     * Answers the failure of a board that cannot be read.
     */
    async read<X = undefined>(
      projectFile: string,
      id: string,
      access: Pick<BoardAccess<B>, 'read'>,
      also?: () => X,
    ): Promise<TakeRead<E, B, X> | ProjectFailure> {
      const snapshot = async (): Promise<TakeRead<E, B, X> | ProjectFailure> => {
        const board = await access.read()
        if ('ok' in board) return board
        return {
          board,
          entries: entriesOf(projectFile, id).map((entry) => ({ ...entry })),
          marked: new Set(marks.get(keyOf(projectFile, id))),
          also: also?.() as X,
        }
      }
      // Another medium's turns are its own, even for the same id.
      const key = `${slot}\0${keyOf(projectFile, id)}`
      if (renderingKeys().has(key)) {
        const answer = await snapshot()
        // A rendering that ended meanwhile has given up the turn: read again in turn.
        if (renderingKeys().has(key)) return answer
      }
      return this.inTurn(projectFile, id, snapshot)
    },

    /** Runs `job` in the id's turn on the board, so nothing else changes the board meanwhile. */
    inTurn<T>(projectFile: string, id: string, job: () => Promise<T>): Promise<T> {
      return boards.run(keyOf(projectFile, id), job)
    },

    /** Changes a board and saves it; what `change` returns is the answer. */
    changeBoard<T>(
      projectFile: string,
      id: string,
      access: BoardAccess<B>,
      change: (board: B) => T | Promise<T>,
      /** Called when the board cannot be written, to take back what `change` did elsewhere. */
      undo?: () => Promise<void>,
      /** Called in the same turn once the board is saved (or needed no write), before the turn ends. */
      written?: () => Promise<void>,
    ): Promise<T | ProjectFailure> {
      return this.inTurn(projectFile, id, async () => {
        const board = await access.read()
        if ('ok' in board) return board
        const before = JSON.stringify(board, null, 2)
        const answer = await change(board)
        const after = JSON.stringify(board, null, 2)
        // Nothing changed (a drop of a take that is not there): nothing is written.
        if (after !== before) {
          try {
            await access.write(`${after}\n`)
          } catch (error) {
            await undo?.()
            throw error
          }
        }
        await written?.()
        return answer
      })
    },

    /**
     * Reserves `count` numbers on the board at once, so none is used twice, even by a take that
     * fails or is stopped, and registers a waiting entry for each, made by `make` and returned in
     * number order. When the board cannot be saved nothing is reserved and the answer is a failure
     * naming the board ("No <noun> were made: <file> could not be written: <reason>."), so no caller words it.
     */
    async reserve(
      projectFile: string,
      id: string,
      access: BoardAccess<B>,
      count: number,
      make: (n: number) => E,
      /** What the press makes, as the refusal says it ("takes", "fine-tunes"). */
      noun = 'takes',
      /** Also changes the board in the same save as the numbers are reserved. */
      alsoChange?: (board: B) => void,
    ): Promise<E[] | ProjectFailure | { ok: false; message: string }> {
      const key = keyOf(projectFile, id)
      // Registered before the board is awaited, so two presses at once share one map.
      const entries = active.get(key) ?? new Map<number, E>()
      active.set(key, entries)
      const first = await this.changeBoard(projectFile, id, access, (board) => {
        const first = Math.max(board.next, ...[...entries.values()].map((entry) => entry.n + 1))
        board.next = first + count
        alsoChange?.(board)
        return first
      }).catch(
        refusalAnswer('reserving the take numbers failed', (reason) => noneMade(noun, reason)),
      )
      if (typeof first !== 'number') return first
      const made: E[] = []
      for (let i = 0; i < count; i++) {
        const entry = make(first + i)
        entries.set(entry.n, entry)
        made.push(entry)
      }
      return made
    },

    /** The take `n` of an id, if it is waiting, being made or failed. */
    entry(projectFile: string, id: string, n: number): E | undefined {
      return active.get(keyOf(projectFile, id))?.get(n)
    },

    /** A failed take made to wait again, filed under `hash`; null when there is no failed take `n`. */
    retry(projectFile: string, id: string, n: number, hash: string): E | null {
      const entry = active.get(keyOf(projectFile, id))?.get(n)
      if (!entry || entry.state !== 'failed') return null
      entry.state = 'waiting'
      delete entry.decided
      entry.hash = hash
      return entry
    },

    /**
     * Makes a waiting take: it is being made while `job` runs, forgotten once `job` is done, and
     * shown failed when `job` throws. A take stopped meanwhile (or while it waited) is never
     * shown failed and never made.
     */
    async run(projectFile: string, id: string, entry: E, { job, queued, failed }: TakeJob) {
      const entries = active.get(keyOf(projectFile, id))
      // Stopped while it waited: it is no longer in the map.
      if (entries?.get(entry.n) !== entry || entry.state !== 'waiting') return
      const began = () => {
        entry.state = 'making'
        entry.startedAt = now()
      }
      if (!queued) began()
      const stop = new AbortController()
      entry.stop = stop
      try {
        await job(stop.signal, began)
        if (stop.signal.aborted) return
        entries.delete(entry.n)
      } catch (error) {
        if (stop.signal.aborted) return
        entry.message = describe(error)
        entry.decided = true
        try {
          // The model made it; only saving it failed, which is no news of the model.
          if (error instanceof WriteRefused) console.error('saving the take failed', error)
          else if (!(error instanceof BoardUnusable)) {
            const writing = failed?.(error)
            // Awaited only when there is something to wait for: a hook that writes nothing leaves no gap.
            if (writing) await writing
          }
        } finally {
          entry.state = 'failed'
        }
      }
    },

    /**
     * Saves a made take: its file first (a take is on the board only once its file is there), then
     * the board in its turn, where `change` puts it (not run once `stop` is aborted). The file is
     * removed again, and `cleanup` called, when the take was stopped before the board listed it or could
     * not be saved; a take the board lists keeps its file and answers true, whenever Stop came.
     * Answers false when stopped; throws the `WriteRefused` of a file or board that cannot be
     * written, or `BoardUnusable` when the board cannot be read: neither is the model's failure.
     */
    async save(
      projectFile: string,
      id: string,
      access: BoardAccess<B>,
      take: {
        /** The take's entry, whose end is decided once the board lists it. */
        entry: E
        root: string
        /** The file's path in the project. */
        path: string
        bytes: Uint8Array
        stop: AbortSignal
        change: (board: B) => void | Promise<void>
        cleanup?: () => void
        /** Called in the board's turn once the board lists the take, before the turn ends; must not throw. */
        written?: () => Promise<void>
      },
    ): Promise<boolean> {
      const removeFile = async () => {
        take.cleanup?.()
        await rm(resolveInRoot(take.root, take.path), { force: true }).catch(() => {})
      }
      try {
        await writeOrRefuse(take.root, take.path, take.bytes)
      } catch (error) {
        await removeFile()
        throw error
      }
      let saved: void | ProjectFailure
      // Decided in the board's turn: a take that reached the board keeps its file, whenever Stop comes.
      let listed = false
      try {
        saved = await this.changeBoard(
          projectFile,
          id,
          access,
          async (board) => {
            // Stopped while its file was written or it waited for the board: not put on it.
            if (take.stop.aborted) return
            await take.change(board)
            listed = true
          },
          undefined,
          async () => {
            if (!listed) return
            take.entry.decided = true
            await take.written?.()
          },
        )
      } catch (error) {
        await removeFile()
        throw error
      }
      if (!listed && take.stop.aborted) {
        await removeFile()
        return false
      }
      if (saved && 'ok' in saved) {
        await removeFile()
        throw new BoardUnusable(saved.file)
      }
      return true
    },

    /** Ends one take in any state (a failed one is only forgotten) and forgets it; false when there is none. */
    discard(projectFile: string, id: string, n: number): boolean {
      const entries = active.get(keyOf(projectFile, id))
      const entry = entries?.get(n)
      if (!entries || !entry) return false
      entry.stop?.abort()
      entries.delete(n)
      return true
    },

    /** Stops an id's takes that are waiting or being made; how many. Failed ones stay. */
    stop(projectFile: string, id: string, onStopped?: (entry: E) => void): number {
      const entries = active.get(keyOf(projectFile, id))
      let stopped = 0
      for (const entry of [...(entries?.values() ?? [])]) {
        if (stopEntry(entries!, entry, onStopped)) stopped++
      }
      return stopped
    },

    /** Stops the named takes of an id that are waiting or being made; how many. Failed ones stay. */
    stopTakes(
      projectFile: string,
      id: string,
      ns: number[],
      onStopped?: (entry: E) => void,
    ): number {
      const entries = active.get(keyOf(projectFile, id))
      let stopped = 0
      for (const n of ns) {
        const entry = entries?.get(n)
        if (entry && stopEntry(entries!, entry, onStopped)) stopped++
      }
      return stopped
    },

    /** Forgets the named takes of an id whatever their state, stopping the ones being made; how many. */
    discardTakes(projectFile: string, id: string, ns: number[]): number {
      const entries = active.get(keyOf(projectFile, id))
      let discarded = 0
      for (const n of ns) {
        const entry = entries?.get(n)
        if (!entry) continue
        entry.stop?.abort()
        entries!.delete(n)
        discarded++
      }
      return discarded
    },

    /** Stops every take of the project, whichever id; how many. */
    stopIn(
      projectFile: string,
      onStopped?: (id: string, entry: E) => void,
      /** Stops only the takes this answers true for. */
      only: (entry: E) => boolean = () => true,
    ): number {
      const prefix = `${projectFile}\0`
      let stopped = 0
      for (const [key, entries] of active) {
        if (!key.startsWith(prefix)) continue
        for (const entry of [...entries.values()].filter(only)) {
          if (stopEntry(entries, entry, (e) => onStopped?.(key.slice(prefix.length), e))) stopped++
        }
      }
      return stopped
    },

    /** What is being made in the project, by id; `summarize` answers null for an id with nothing to say. */
    making<S>(projectFile: string, summarize: (entries: E[]) => S | null): Record<string, S> {
      const summary: Record<string, S> = {}
      const prefix = `${projectFile}\0`
      for (const [key, entries] of active) {
        if (!key.startsWith(prefix)) continue
        const said = summarize([...entries.values()])
        if (said !== null) summary[key.slice(prefix.length)] = said
      }
      return summary
    },

    /**
     * What a view shows of the entries it got from `read`: the ones still waiting or being made
     * and not yet on the board, and the failed ones.
     */
    split(entries: E[], onBoard: { n: number }[]): { pending: E[]; failed: E[] } {
      return {
        pending: entries.filter(
          (entry) => entry.state !== 'failed' && !onBoard.some((take) => take.n === entry.n),
        ),
        failed: entries.filter((entry) => entry.state === 'failed'),
      }
    },
  }
}
