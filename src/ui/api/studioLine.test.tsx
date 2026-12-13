import { afterAll, afterEach, describe, expect, it } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { unregisterDom } from '../../../test/dom'

// A DOM for this file only: React reads `window` when react-dom loads, so it is imported after.
GlobalRegistrator.register()
const { act, createElement } = await import('react')
const { createRoot } = await import('react-dom/client')
const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
const { closeKept, fetchStudio, getJson, useStudioMutation } = await import('./core')
const { useRecordLines, useTakes } = await import('./narration')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const realFetch = globalThis.fetch
const roots: ReturnType<typeof createRoot>[] = []
afterEach(async () => {
  globalThis.fetch = realFetch
  // Unmounted, so that no test's lines still listen in the next one.
  await act(async () => roots.splice(0).forEach((root) => root.unmount()))
})
/** A root in a fresh element, unmounted after the test. */
function mount() {
  const container = document.createElement('div')
  const root = createRoot(container)
  roots.push(root)
  return { container, root }
}
afterAll(unregisterDom)

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 10))))
const stop = () => {
  globalThis.fetch = (() =>
    Promise.reject(new TypeError('Failed to fetch'))) as unknown as typeof fetch
}
const start = () => {
  globalThis.fetch = (() => Promise.resolve(Response.json({}))) as unknown as typeof fetch
}
const send = (method: string, silent = false) =>
  act(async () => {
    await fetchStudio('/api/x', { method }, { silent }).catch(() => {})
  })

/** An action that reached no studio, with its line on the page. */
async function refused() {
  stop()
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
  let run = () => {}
  function Line() {
    const mutation = useStudioMutation({
      mutationFn: () => fetchStudio('/api/x', { method: 'POST' }),
    })
    run = () => mutation.mutate()
    return createElement('p', null, mutation.error?.message ?? '')
  }
  const { container, root } = mount()
  await act(async () =>
    root.render(createElement(QueryClientProvider, { client }, createElement(Line))),
  )
  await act(async () => run())
  await settle()
  expect(container.textContent).toContain('The studio is not running.')
  return { client, container, run: () => act(async () => run()) }
}

describe('a "not running" line', () => {
  it('goes when a later action reaches the studio', async () => {
    const { container } = await refused()
    start()
    await send('POST')
    expect(container.textContent).toBe('')
  })

  it('goes when a later action is refused too, which has its own line to show', async () => {
    const { container } = await refused()
    await send('DELETE')
    expect(container.textContent).toBe('')
  })

  it('stands through a read', async () => {
    const { container } = await refused()
    await act(async () => void (await getJson('/api/x').catch(() => {})))
    start()
    await act(async () => void (await getJson('/api/x')))
    expect(container.textContent).toContain('The studio is not running.')
  })

  it('stands through a refusal that shows no line of its own', async () => {
    const { client, container } = await refused()
    await send('POST', true)
    await act(async () => closeKept(client, ['batch'], '/api/batch/close'))
    await settle()
    expect(container.textContent).toContain('The studio is not running.')
  })

  it('comes back when the same action is refused again', async () => {
    const { container, run } = await refused()
    start()
    await send('POST')
    stop()
    await run()
    await settle()
    expect(container.textContent).toContain('The studio is not running.')
  })
})

describe('lines kept by key', () => {
  const stopped = 'The studio is not running. Start content-studio again in the terminal.'

  /** Renders `use`, so that its latest answer can be read. */
  async function hook<T>(use: () => T) {
    const client = new QueryClient()
    const latest = { current: null as T | null }
    function Probe() {
      latest.current = use()
      return null
    }
    const { root } = mount()
    await act(async () =>
      root.render(createElement(QueryClientProvider, { client }, createElement(Probe))),
    )
    return latest as { current: T }
  }

  it('keeps one refused line to record, and drops it at the next action', async () => {
    const lines = await hook(() => useRecordLines('act1'))
    stop()
    await act(async () => lines.current.record('a'))
    await act(async () => lines.current.record('b'))
    await settle()
    expect(lines.current.errors).toEqual({ b: stopped })
    start()
    await send('POST')
    expect(lines.current.errors).toEqual({})
  })

  it('keeps one refused audition take, and drops it at the next action', async () => {
    const takes = await hook(() => useTakes('keeper'))
    stop()
    await act(async () => takes.current.record('a'))
    await act(async () => takes.current.record('b'))
    await settle()
    expect(takes.current.errors).toEqual({ b: stopped })
    start()
    await send('POST')
    expect(takes.current.errors).toEqual({})
  })
})
