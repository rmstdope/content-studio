import { afterEach, describe, expect, it } from 'bun:test'
import { QueryClient } from '@tanstack/react-query'
import type { Opening, OpeningEvent } from '../../core/opening'
import { StudioStopped } from '../studioStopped'
import { OPENING_KEY, OpeningFailed, readOpening, retryRead } from './openingProject'

const realFetch = globalThis.fetch
afterEach(() => void (globalThis.fetch = realFetch))

/** Answers every request with `chunks`, then ends, or breaks as a studio that stops does. */
function answers(chunks: string[], { breaks = false } = {}) {
  const encoder = new TextEncoder()
  let next = 0
  globalThis.fetch = (async () =>
    new Response(
      new ReadableStream({
        pull(controller) {
          if (next < chunks.length) controller.enqueue(encoder.encode(chunks[next++]))
          else if (breaks) controller.error(new TypeError('network error'))
          else controller.close()
        },
      }),
    )) as unknown as typeof fetch
}

const line = (event: OpeningEvent) => `${JSON.stringify(event)}\n`
const plan = line({
  type: 'plan',
  name: 'Sample',
  partLabel: 'Act',
  languages: 1,
  steps: [{ step: 'images', parts: 2 }],
})
const result = { ok: false as const, file: 'content-studio.json', problems: [] }

describe('reading the opening of a project', () => {
  it('keeps how far it has come and answers with the project, however the lines are cut', async () => {
    const all = plan + line({ type: 'at', step: 'images', done: 1 })
    const last = line({ type: 'loaded', result })
    answers([all.slice(0, 7), all.slice(7) + last.slice(0, 3), last.slice(3)])
    const client = new QueryClient()

    expect(await readOpening(client)).toEqual(result)
    expect(client.getQueryData<Opening>(OPENING_KEY)).toMatchObject({ name: 'Sample', done: 1 })
  })

  it('tries a read again once, but a failed step not at all', () => {
    expect(retryRead(0, new Error('down'))).toBe(true)
    expect(retryRead(1, new Error('down'))).toBe(false)
    expect(retryRead(0, new OpeningFailed('no'))).toBe(false)
  })

  it('fails as the step did, keeping where it stopped', async () => {
    answers([plan, line({ type: 'failed', step: 'images', cause: 'permission denied' })])
    const client = new QueryClient()

    await expect(readOpening(client)).rejects.toBeInstanceOf(OpeningFailed)
    expect(client.getQueryData<Opening>(OPENING_KEY)!.failed?.cause).toBe('permission denied')
  })

  it.each([false, true])(
    'says the studio stopped when the answer is cut off (%p)',
    async (breaks) => {
      answers([plan], { breaks })
      await expect(readOpening(new QueryClient())).rejects.toBeInstanceOf(StudioStopped)
    },
  )
})
