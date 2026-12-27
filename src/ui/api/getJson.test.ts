/** Every read of the page reads a failed answer in one place (as-5ior). */
import { afterEach, describe, expect, it } from 'bun:test'
import { StudioStopped } from '../studioStopped'
import { getJson, NO_REASON, ReadFailed } from './core'

const realFetch = globalThis.fetch
afterEach(() => void (globalThis.fetch = realFetch))

/** Answers every request with `response`, or rejects as a studio that stopped does. */
function answers(response: Response | TypeError) {
  globalThis.fetch = (async () => {
    if (response instanceof TypeError) throw response
    return response
  }) as unknown as typeof fetch
}

const failure = (path = '/api/spending') => getJson(path).catch((error: unknown) => error)

describe('a read that fails', () => {
  it('carries the folder or file and the reason the studio gave', async () => {
    answers(
      Response.json(
        { error: { cause: 'permission denied', file: 'content-studio/cache' } },
        { status: 500 },
      ),
    )
    const error = (await failure()) as ReadFailed
    expect(error).toBeInstanceOf(ReadFailed)
    expect([error.message, error.file]).toEqual(['permission denied', 'content-studio/cache'])
  })

  it.each([
    ['no body', new Response('', { status: 500 })],
    ['a missing route', new Response('Not found', { status: 404 })],
  ])('with %s says the studio gave no reason, never a route or status', async (_, response) => {
    answers(response)
    const error = (await failure()) as ReadFailed
    expect([error.message, error.file]).toEqual([NO_REASON, undefined])
  })

  it('says the sentence of a refused write as it is', async () => {
    const sentence = 'content-studio/cache/a.json could not be written: permission denied'
    answers(Response.json({ error: sentence }, { status: 500 }))
    expect(((await failure()) as ReadFailed).message).toBe(sentence)
  })

  it('takes a 409 as an answer, which says why in its body', async () => {
    answers(Response.json({ ok: false, problems: [] }, { status: 409 }))
    expect(await getJson<unknown>('/api/x')).toEqual({ ok: false, problems: [] })
  })

  it('that reaches no studio says it is not running', async () => {
    answers(new TypeError('failed'))
    expect(await failure()).toBeInstanceOf(StudioStopped)
  })
})
