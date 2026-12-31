import { GPU, gpuQueue, holdGpu } from './gpu'
import { CardError } from './images'
import type { Serial } from './serial'
import { errorText } from '../core/failure'

/** Where a take's check stands while it has no result stored. */
export type CheckStanding = 'waiting' | 'checking' | { failed: string }

/** The take checks of a studio (images', and music's measuring): which wait, which run, which failed, and the order they run in. */
export interface TakeChecks {
  /** The standing of a take's check, or null when it has none (not scheduled, or done). */
  standing(projectFile: string, id: string, n: number): CheckStanding | null
  /**
   * Puts a take on the GPU queue's list of checks unless it is already there or failed. A `fresh`
   * take (just made, or asked again) goes before the ones waiting, an earlier take after them.
   * Does nothing while the checking model is not on this computer.
   */
  schedule(projectFile: string, id: string, n: number, fresh: boolean): void
  /** Forgets a failed check and schedules the take again, first. */
  again(projectFile: string, id: string, n: number): void
  /** Forgets everything about a take (it was dropped). */
  forget(projectFile: string, id: string, n: number): void
  /** Why takes are not checked now, or null when they are. */
  unavailable(): string | null
}

/** A take on the list, with the key its standing is kept under. */
interface Job {
  projectFile: string
  id: string
  n: number
}

/**
 * Runs the checks one at a time on the GPU `queue`, each when its turn comes, taking the first take
 * of the list then (so a take made later goes before older ones). `load` gives what there is to
 * look at, inside the turn; `save` stores what was found, after it. The list and the standings are
 * this studio's own: a `--dev` reload forgets them, and the next read of a board puts its unchecked
 * takes on the list again.
 */
export function createTakeChecks<Source, Result>({
  checker,
  queue = gpuQueue(),
  hold = (job) => holdGpu('image', job),
  look,
  load,
  save,
}: {
  /** What looks at takes, when there is one; takes are not scheduled while it is not ready. */
  checker: { ready(): { ok: true } | { ok: false; message: string } } | undefined
  queue?: Serial
  /** Wraps each look: the image check holds the GPU's memory; the music measuring holds nothing. */
  hold?: <T>(job: () => Promise<T>) => Promise<T>
  /** Looks at a loaded take. */
  look: (source: Source) => Promise<Result>
  /** What there is to look at for a take, or null when it is gone or already looked at. */
  load: (projectFile: string, id: string, n: number) => Promise<Source | null>
  save: (
    projectFile: string,
    id: string,
    n: number,
    result: Result,
    source: Source,
  ) => Promise<void>
}): TakeChecks {
  const list: Job[] = []
  const standings = new Map<string, CheckStanding>()
  const keyOf = (j: Job) => `${j.projectFile}\0${j.id}\0${j.n}`

  /** Looks at the first take of the list. It runs in the queue's turn, so it takes no board turn. */
  async function lookAtNext() {
    const job = list.shift()
    if (!job || !checker) return null
    const key = keyOf(job)
    standings.set(key, 'checking')
    try {
      const source = await load(job.projectFile, job.id, job.n)
      if (!source) return void standings.delete(key)
      return { job, key, source, found: await hold(() => look(source)) }
    } catch (error) {
      fail(key, error)
    }
  }

  function fail(key: string, error: unknown): void {
    // A card that is gone is not the take's failure: it is listed again once the card is found.
    if (error instanceof CardError && error.kind === 'lost') return void standings.delete(key)
    standings.set(key, { failed: errorText(error) })
  }

  /**
   * One check in its turn, then its save. The save waits for the take's board, and whoever holds
   * the board may be waiting for the queue (bringing a take to the look upscales it in the board's
   * turn), so the turn is given back first: saving inside it stopped the studio (as-4u89).
   */
  async function next(): Promise<void> {
    const looked = await queue.run(GPU, lookAtNext)
    if (!looked) return
    const { job, key, source, found } = looked
    try {
      await save(job.projectFile, job.id, job.n, found, source)
      standings.delete(key)
    } catch (error) {
      fail(key, error)
    }
  }

  return {
    standing: (projectFile, id, n) => standings.get(keyOf({ projectFile, id, n })) ?? null,
    unavailable() {
      if (!checker) return null
      const ready = checker.ready()
      return ready.ok ? null : ready.message
    },
    schedule(projectFile, id, n, fresh) {
      if (!checker?.ready().ok) return
      const job = { projectFile, id, n }
      const key = keyOf(job)
      const standing = standings.get(key)
      if (standing === 'checking' || (standing && typeof standing === 'object')) return
      if (standing === 'waiting') {
        // Already on the list: a take made now moves to the front.
        const at = list.findIndex((j) => keyOf(j) === key)
        if (fresh && at > 0) list.unshift(...list.splice(at, 1))
        return
      }
      standings.set(key, 'waiting')
      if (fresh) list.unshift(job)
      else list.push(job)
      void next().catch(() => {})
    },
    again(projectFile, id, n) {
      const key = keyOf({ projectFile, id, n })
      if (typeof standings.get(key) === 'object') standings.delete(key)
      this.schedule(projectFile, id, n, true)
    },
    forget(projectFile, id, n) {
      const job = { projectFile, id, n }
      const key = keyOf(job)
      standings.delete(key)
      const at = list.findIndex((j) => keyOf(j) === key)
      if (at >= 0) list.splice(at, 1)
    },
  }
}
