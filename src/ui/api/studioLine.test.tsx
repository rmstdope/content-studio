import { afterAll, describe, expect, it } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import type { QueryClient as Client } from '@tanstack/react-query'
import { reachingAction } from '../../../test/reachingAction'
import { unregisterDom } from '../../../test/dom'

// A DOM for this file only: React reads `window` when react-dom loads, so it is imported after.
GlobalRegistrator.register()
const { act, createElement } = await import('react')
const { createRoot } = await import('react-dom/client')
const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
const { closeKept, StudioStopped, useStudioMutation } = await import('./core')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const realFetch = globalThis.fetch
afterAll(() => {
  globalThis.fetch = realFetch
  return unregisterDom()
})

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 10))))

/** An action that reaches no studio, with its line on the page. */
async function refused() {
  const client: Client = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
  let run = () => {}
  function Line() {
    const mutation = useStudioMutation({
      mutationFn: () => Promise.reject(new StudioStopped()),
    })
    run = () => mutation.mutate()
    return createElement('p', null, mutation.error?.message ?? '')
  }
  const container = document.createElement('div')
  const root = createRoot(container)
  await act(async () =>
    root.render(createElement(QueryClientProvider, { client }, createElement(Line))),
  )
  await act(async () => run())
  await settle()
  expect(container.textContent).toContain('The studio is not running.')
  return { client, container }
}

describe('a "not running" line', () => {
  it('stands through an action that reaches no studio in the browser’s own words', async () => {
    const { client, container } = await refused()
    await act(async () => {
      await client
        .getMutationCache()
        .build(client, { mutationFn: () => Promise.reject(new TypeError('Failed to fetch')) })
        .execute(undefined)
        .catch(() => undefined)
    })
    await settle()
    expect(container.textContent).toContain('The studio is not running.')
  })

  it('clears after an action the studio answers with an error', async () => {
    const { client, container } = await refused()
    await act(async () => {
      await client
        .getMutationCache()
        .build(client, { mutationFn: () => Promise.reject(new Error('answered 500')) })
        .execute(undefined)
        .catch(() => undefined)
    })
    await settle()
    expect(container.textContent).toBe('')
  })

  it('clears after a Close of a kept summary reaches the studio', async () => {
    const { client, container } = await refused()
    globalThis.fetch = (() => Promise.resolve(Response.json({}))) as unknown as typeof fetch
    await act(async () => closeKept(client, ['batch'], '/api/batch/close'))
    await settle()
    expect(container.textContent).toBe('')
  })

  it('clears after any other action that reaches the studio', async () => {
    const { client, container } = await refused()
    await act(async () => void (await reachingAction(client)))
    await settle()
    expect(container.textContent).toBe('')
  })
})
