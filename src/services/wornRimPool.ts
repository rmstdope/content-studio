/**
 * Looks at take pictures for worn rims on threads beside the server's, several at once: a large
 * project has over a thousand pictures, which one thread takes a minute over (as-y0ws).
 */
import { availableParallelism } from 'node:os'
import type { Window } from '../core/imagePixels'

/** The most pictures looked at at once: one core is left for the rest of the studio. */
export const RIM_WORKERS = Math.max(1, Math.min(8, availableParallelism() - 1))

interface Job {
  path: string
  resolve: (rim: Window | null) => void
  reject: (error: Error) => void
}

type Answer = { rim: Window | null } | { error: string }

const waiting: Job[] = []
let running = 0

/** The worn rim of the picture in `path` (`findWornEdges`); refused when it cannot be read. */
export function findRimInFile(path: string): Promise<Window | null> {
  return new Promise((resolve, reject) => {
    waiting.push({ path, resolve, reject })
    if (running < RIM_WORKERS) startWorker()
  })
}

/** A thread that takes the waiting pictures one after another, and ends when there are none. */
function startWorker(): void {
  running++
  const worker = new Worker(new URL('./wornRimWorker.ts', import.meta.url).href)
  let job: Job | undefined
  const stop = () => {
    running--
    worker.terminate()
  }
  const next = () => {
    job = waiting.shift()
    if (job) worker.postMessage(job.path)
    else stop()
  }
  worker.onmessage = ({ data }: MessageEvent<Answer>) => {
    if ('error' in data) job?.reject(new Error(data.error))
    else job?.resolve(data.rim)
    next()
  }
  // The thread itself failed: its picture is refused, and another takes over what waits.
  worker.onerror = (event) => {
    job?.reject(new Error(event.message))
    stop()
    if (waiting.length) startWorker()
  }
  next()
}
