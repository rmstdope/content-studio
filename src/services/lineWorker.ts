import { join } from 'node:path'
import { killGroup, stopWithStudio } from './stopWithStudio'
import { errorText } from '../core/failure'

/**
 * The studio's own worker folder, where every worker runs: what a worker writes beside itself
 * (ACE-Step's ./.cache) stays with the studio, never in the game's repository the studio runs from.
 */
export const WORKERS_DIR = join(import.meta.dir, '../../worker')

/** The lines of a process's stderr without its progress bars (carriage returns, "%|"), which are noise in a message. */
export function quietLines(text: string): string {
  return text
    .split('\n')
    .filter((line) => line.trim() && !line.includes('\r') && !line.includes('%|'))
    .join('\n')
}

/**
 * How long what an exited worker printed is still read for: its pipes end with it, unless
 * something it started holds them open.
 */
const DRAIN_MS = 2000

/** A request to a worker: anything, plus the `id` the worker answers it by (added here). */
type Payload = Record<string, unknown>

/** A long-lived worker process that speaks JSON lines: one request per line in, one answer per line out. */
export interface LineWorker {
  /**
   * Sends `payload` and gives the worker's answer (its JSON line, without the `id`). An answer
   * with an `error` rejects, saying the worker's name and the error. A line with a `stage` (and
   * no error) is not the answer: it says how far the request is, and goes to `onStage`.
   */
  request(payload: Payload, onStage?: (stage: string) => void): Promise<Record<string, unknown>>
  /**
   * The running process, to tell it from one started after it (what a worker had loaded left
   * with it); null when none runs.
   */
  process(): object | null
  /** Stops the worker, if one is running; resolves once its process is gone and its memory free. */
  close(): Promise<void>
}

interface Pending {
  stage?: (stage: string) => void
  resolve: (answer: Record<string, unknown>) => void
  reject: (error: Error) => void
}

/** A running worker and the requests it has not answered yet. */
interface Running {
  proc: Bun.Subprocess<'pipe', 'pipe', 'pipe'>
  pending: Map<string, Pending>
  /** Why it was stopped on purpose, if it was. */
  stoppedBecause: string | null
  /** Resolves once it has exited and every request it still had has been failed. */
  ended: Promise<void>
}

/** Runs `run` once after `ms` milliseconds, unless what it gives back is called first, cancelling it. */
export type After = (ms: number, run: () => void) => () => void

const afterTimeout: After = (ms, run) => {
  const timer = setTimeout(run, ms)
  return () => clearTimeout(timer)
}

/** How a line worker is run. */
export interface LineWorkerOptions {
  /** What the worker is called, starting a sentence ("Whisper", "The music generator"). */
  name: string
  command: string[]
  /** How long one request may take before the worker is stopped. */
  timeoutMs: number
  /** What counts `timeoutMs`; a timeout unless a test gives its own. */
  after?: After
  /** What to say when the process cannot be started at all; `why` is the system's reason. */
  couldNotStart: (why: string) => string
  /**
   * What to say when the system killed the worker (SIGKILL, exit code 137: on macOS, most often
   * memory running out), in place of its exit code and last log lines.
   */
  killed?: string
  /** Extra environment for the process, over the studio's own. */
  env?: Record<string, string>
}

/**
 * A worker process started on its first request and kept, so a model loads once. Requests are
 * answered by `id`, several may wait at once. A worker that dies fails only the requests waiting
 * for it and is started again next time; one that takes longer than `timeoutMs` on a request is
 * stopped, failing everything it had with that reason. It runs in its own process group, stopped
 * whole (what `uv run` started too) when it is closed or timed out, and when the studio stops.
 */
export function createLineWorker({
  name,
  command,
  timeoutMs,
  after = afterTimeout,
  couldNotStart,
  killed,
  env,
}: LineWorkerOptions): LineWorker {
  let worker: Running | null = null
  /** Processes that said they are going, or exited, and have not ended yet: `close` ends them too. */
  const going = new Set<Running>()
  let counter = 0

  function start(): Running {
    const { proc, forget } = stopWithStudio(() =>
      Bun.spawn(command, {
        cwd: WORKERS_DIR,
        stdin: 'pipe',
        stdout: 'pipe',
        stderr: 'pipe',
        detached: true,
        ...(env ? { env: { ...process.env, ...env } } : {}),
      }),
    )
    const current: Running = {
      proc,
      pending: new Map(),
      stoppedBecause: null,
      ended: Promise.resolve(),
    }
    let stderr = ''
    const note = (text: string) => {
      const kept = quietLines(text)
      if (kept) stderr = `${stderr}\n${kept}`.slice(-2000)
    }
    const errorsRead = (async () => {
      for await (const chunk of proc.stderr) note(new TextDecoder().decode(chunk))
    })()
    const answersRead = (async () => {
      let buffer = ''
      for await (const chunk of proc.stdout) {
        buffer += new TextDecoder().decode(chunk)
        let newline = buffer.indexOf('\n')
        while (newline >= 0) {
          const line = buffer.slice(0, newline)
          buffer = buffer.slice(newline + 1)
          if (!answer(current, line)) note(`(not an answer) ${line}`)
          newline = buffer.indexOf('\n')
        }
      }
    })()
    current.ended = proc.exited.then(async (code) => {
      forget()
      going.add(current)
      if (worker === current) worker = null
      // Read now: a request's time limit may still run out below, which is not why it exited.
      const stoppedBecause = current.stoppedBecause
      // It is often known to have exited before what it printed last, the reason or even the
      // answer, has been read.
      let cancelDrain = () => {}
      const drainedLongEnough = new Promise<void>((resolve) => {
        cancelDrain = afterTimeout(DRAIN_MS, resolve)
      })
      await Promise.race([Promise.allSettled([errorsRead, answersRead]), drainedLongEnough])
      cancelDrain()
      going.delete(current)
      const why = stderr.trim().split('\n').slice(-3).join(' ')
      const wasKilled = code === 137 || current.proc.signalCode === 'SIGKILL'
      const reason =
        stoppedBecause ??
        (killed && wasKilled
          ? killed
          : `${name} stopped (exit code ${code})${why ? `: ${why}` : ''}`)
      for (const waiting of current.pending.values()) waiting.reject(new Error(reason))
      current.pending.clear()
    })
    return current
  }

  /** Settles the request an answer line is for; false if the line is not an answer. */
  function answer(current: Running, line: string): boolean {
    if (!line.trim()) return true
    let message: {
      id?: string
      error?: string
      stage?: unknown
      restart?: unknown
    } & Record<string, unknown>
    try {
      message = JSON.parse(line)
    } catch {
      return false
    }
    const waiting = message.id ? current.pending.get(message.id) : undefined
    if (!waiting || !message.id) return false
    if (typeof message.stage === 'string' && !message.error) {
      waiting.stage?.(message.stage)
      return true
    }
    current.pending.delete(message.id)
    // A worker that says it is going is not asked again: the next request starts a new one.
    if (message.restart === true && worker === current) {
      going.add(current)
      worker = null
    }
    const { id: _id, restart: _restart, ...rest } = message
    if (message.error) waiting.reject(new Error(`${name}: ${message.error}`))
    else waiting.resolve(rest)
    return true
  }

  return {
    process: () => worker?.proc ?? null,
    request(payload, onStage) {
      if (!worker) {
        try {
          worker = start()
        } catch (error) {
          const why = errorText(error)
          return Promise.reject(new Error(couldNotStart(why)))
        }
      }
      const current = worker
      const id = String(++counter)
      return new Promise((resolve, reject) => {
        const cancelLimit = after(timeoutMs, () => {
          current.stoppedBecause = `${name} took longer than ${timeoutMs / 1000} s; it was stopped`
          killGroup(current.proc.pid, 'SIGTERM')
        })
        current.pending.set(id, {
          stage: onStage,
          resolve: (result) => {
            cancelLimit()
            resolve(result)
          },
          reject: (error) => {
            cancelLimit()
            reject(error)
          },
        })
        // A worker that is already going has no reader on its input, so the write fails (EPIPE):
        // the request stays waiting and is failed with the reason it stopped once it has exited.
        try {
          current.proc.stdin.write(`${JSON.stringify({ id, ...payload })}\n`)
          void Promise.resolve(current.proc.stdin.flush()).catch(() => {})
        } catch {
          // Its exit says why.
        }
      })
    },
    async close() {
      const closing = worker ? [...going, worker] : [...going]
      worker = null
      for (const each of closing) killGroup(each.proc.pid, 'SIGTERM')
      await Promise.all(closing.map((each) => each.ended))
    },
  }
}
