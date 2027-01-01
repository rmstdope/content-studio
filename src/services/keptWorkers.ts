import { onGpuFree } from './gpu'
import type { LineWorker } from './lineWorker'

/** Gives the worker to use: the one kept from before, or else the one `make` makes. */
export type KeepWorker = (make: () => LineWorker) => LineWorker

/**
 * The process's one worker called `name`, kept across `--dev` reloads (which rerun the modules) so
 * a reload never leaves a process and its model behind. Only the process is kept: what puts a
 * request to it is built anew by the caller, so a reload runs the current code. The kept worker's own
 * code and what it was first made with (command, time limit, environment, messages) stay until a
 * restart. `gpu` is for a
 * worker that holds the GPU's memory while idle, which an image take frees.
 */
export function keptWorker(name: string, { gpu = false }: { gpu?: boolean } = {}): KeepWorker {
  const state = globalThis as { contentStudioWorkers?: Map<string, LineWorker> }
  const kept = (state.contentStudioWorkers ??= new Map())
  return (make) => {
    let worker = kept.get(name)
    if (!worker) {
      const made = (worker = make())
      kept.set(name, made)
      if (gpu) onGpuFree(() => made.close())
    }
    return worker
  }
}
