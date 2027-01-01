import { describe, expect, it } from 'bun:test'
import { createGpuWorkers } from './gpu'
import { keptWorker } from './keptWorkers'
import type { LineWorker } from './lineWorker'

/** A stand-in that counts the times it was closed. */
function fake() {
  const closed = { times: 0 }
  const worker: LineWorker = {
    request: async () => ({}),
    process: () => null,
    close: async () => void closed.times++,
  }
  return { worker, closed }
}

describe('keptWorker', () => {
  it('makes the worker of a name once and gives it from then on', () => {
    const { worker } = fake()
    let made = 0
    const make = () => {
      made++
      return worker
    }
    expect(keptWorker('test-once')(make)).toBe(worker)
    expect(keptWorker('test-once')(make)).toBe(worker)
    expect(made).toBe(1)
  })

  // A set of its own: freeing the process's set would close other tests' workers.
  it('registers a GPU worker to be freed once, and no other', async () => {
    const slots = globalThis as { contentStudioGpuWorkers?: ReturnType<typeof createGpuWorkers> }
    const before = slots.contentStudioGpuWorkers
    slots.contentStudioGpuWorkers = createGpuWorkers()
    try {
      const gpu = fake()
      const cpu = fake()
      for (let i = 0; i < 2; i++) {
        keptWorker('test-gpu', { gpu: true })(() => gpu.worker)
        keptWorker('test-cpu')(() => cpu.worker)
      }
      await slots.contentStudioGpuWorkers.free()
      expect(gpu.closed.times).toBe(1)
      expect(cpu.closed.times).toBe(0)
    } finally {
      slots.contentStudioGpuWorkers = before
    }
  })
})
