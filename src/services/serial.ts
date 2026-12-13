/** Runs jobs with the same key one after another, each after the one before has finished. */
export interface Serial {
  /**
   * Queues `job` behind the jobs for `key`; `ahead` puts it before those still waiting that were
   * not asked to go ahead themselves, never before the one running.
   */
  run<T>(key: string, job: () => Promise<T>, options?: { ahead?: boolean }): Promise<T>
}

/** A job waiting its turn: what starts it (never rejecting), and whether it was asked to go ahead. */
interface Waiting {
  ahead: boolean
  start: () => Promise<void>
}

/**
 * A queue per key: jobs for one key run one at a time in the order asked (those asked to go ahead
 * first), jobs for different keys run side by side. A failed job does not stop the ones after it.
 */
export function createSerial(): Serial {
  // A key is here while one of its jobs runs; the list is those waiting behind it.
  const queues = new Map<string, Waiting[]>()
  async function drain(key: string, first: Waiting, waiting: Waiting[]): Promise<void> {
    for (let next: Waiting | undefined = first; next; next = waiting.shift()) await next.start()
    queues.delete(key)
  }
  return {
    run<T>(key: string, job: () => Promise<T>, { ahead = false } = {}): Promise<T> {
      return new Promise<T>((resolve, reject) => {
        const start = () => Promise.resolve().then(job).then(resolve, reject)
        const item = { ahead, start }
        const waiting = queues.get(key)
        if (!waiting) {
          const list: Waiting[] = []
          queues.set(key, list)
          void drain(key, item, list)
          return
        }
        const at = ahead ? waiting.findIndex((other) => !other.ahead) : -1
        waiting.splice(at < 0 ? waiting.length : at, 0, item)
      })
    },
  }
}
