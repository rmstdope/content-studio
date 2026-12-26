/**
 * Looks at take pictures for worn rims on threads beside the server's, several at once: a large
 * project has over a thousand pictures, which one thread takes a minute over (as-y0ws).
 */
import { availableParallelism } from 'node:os'
import type { Window } from '../core/imagePixels'
import { findWornEdges } from '../core/wornEdges'
import { decodePng } from './png'

/** The most pictures looked at at once: one core is left for the rest of the studio. */
export const RIM_WORKERS = Math.max(1, Math.min(8, availableParallelism() - 1))

interface Job {
  path: string
  resolve: (rim: Window | null | Promise<Window | null>) => void
  reject: (error: Error) => void
}

type Answer = { rim: Window | null } | { error: string }

/** The look on the calling thread, for a picture whose worker failed. */
async function lookHere(path: string): Promise<Window | null> {
  return findWornEdges(decodePng(await Bun.file(path).bytes()))
}

/**
 * A pool of threads running `script`: each takes the waiting pictures one after another and ends
 * when there are none. The function returned gives the worn rim of the picture in `path`
 * (`findWornEdges`) and is refused when it cannot be read. A thread that fails says nothing about
 * its picture, which is then looked at on the calling thread.
 */
export function createRimPool(script: string): (path: string) => Promise<Window | null> {
  const waiting: Job[] = []
  let running = 0

  function startWorker(): void {
    let worker: Worker
    try {
      worker = new Worker(script)
    } catch {
      for (const job of waiting.splice(0)) job.resolve(lookHere(job.path))
      return
    }
    running++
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
    // The thread itself failed: its picture is looked at here, and another takes over what waits.
    worker.onerror = (event) => {
      event.preventDefault()
      job?.resolve(lookHere(job.path))
      stop()
      if (waiting.length) startWorker()
    }
    next()
  }

  return (path) =>
    new Promise((resolve, reject) => {
      waiting.push({ path, resolve, reject })
      if (running < RIM_WORKERS) startWorker()
    })
}

/** The worn rim of the picture in `path`, looked for on a thread of the studio's own pool. */
export const findRimInFile = createRimPool(new URL('./wornRimWorker.ts', import.meta.url).href)
