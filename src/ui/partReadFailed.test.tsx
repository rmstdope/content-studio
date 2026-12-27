/** An act whose part cannot be read names the folder and why, not the request (as-gpig). */
import { afterAll, afterEach, describe, expect, it } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { join } from 'node:path'
import { loadProject } from '../services/workspace'
import { unregisterDom } from '../../test/dom'

const loaded = await loadProject(
  join(import.meta.dir, '../../test/fixtures/sample/content-studio.json'),
)

// A DOM for this file only: React reads `window` when react-dom loads, so it is imported after.
GlobalRegistrator.register()
const { act, createElement } = await import('react')
const { createRoot } = await import('react-dom/client')
const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
const { App } = await import('./App')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const realFetch = globalThis.fetch
afterAll(unregisterDom)
afterEach(() => {
  globalThis.fetch = realFetch
  document.body.innerHTML = ''
})

/** Opens `hash` with every read of act1 failing (or `answer`ed), and waits for `said` to show. */
async function openUnreadable(
  hash: string,
  said: string,
  answer: () => Promise<Response> | Response = () =>
    Response.json(
      { error: { cause: 'permission denied', file: 'audio/narration/act1/en' } },
      { status: 500 },
    ),
) {
  window.location.hash = hash
  globalThis.fetch = (async (path: string) =>
    path === '/api/project'
      ? Response.json(loaded)
      : path.startsWith('/api/parts/act1')
        ? answer()
        : new Response('', { status: 404 })) as unknown as typeof fetch
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(['project'], loaded)
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(createElement(QueryClientProvider, { client }, createElement(App)))
  })
  for (let i = 0; i < 50 && !container.textContent?.includes(said); i++) {
    await act(() => new Promise<void>((r) => setTimeout(r, 20)))
  }
  return { container, unmount: () => act(() => root.unmount()) }
}

describe('an act whose clips folder cannot be read', () => {
  it.each(['#/parts/act1', '#/parts/act1/lines'])('%s names the folder and why', async (hash) => {
    const said = 'The part could not be read'
    const { container, unmount } = await openUnreadable(hash, said)
    expect(container.textContent).toContain(said)
    expect(container.textContent).toContain('audio/narration/act1/en: permission denied')
    expect(container.textContent).not.toContain('answered')
    await unmount()
  })

  const unread = 'The lines could not be read: audio/narration/act1/en: permission denied'

  it('the character page says so on the act’s row (as-lbfe)', async () => {
    const { container, unmount } = await openUnreadable('#/characters/narrator', unread)
    const row = container.querySelector('a.part-lines')
    expect(row?.textContent).toContain(unread)
    expect(row?.textContent).not.toContain('…')
    await unmount()
  })

  it('Walk through says so in the Line cell (as-lbfe)', async () => {
    const { container, unmount } = await openUnreadable('#/walk/parts/act1', unread)
    const cell = container.querySelector('.walk-line')
    expect(cell?.textContent).toContain(unread)
    expect(cell?.textContent).not.toContain('No lines recorded')
    expect(cell?.querySelector('button')?.dataset.why).not.toContain('No lines recorded')
    await unmount()
  })

  it('Walk through claims no lack of lines while they are being read (as-lbfe)', async () => {
    const never = () => new Promise<Response>(() => {})
    const { container, unmount } = await openUnreadable('#/walk/parts/act1', 'Loading…', never)
    const cell = container.querySelector('.walk-line')
    expect(cell?.textContent).toContain('Loading…')
    expect(cell?.textContent).not.toContain('No lines recorded')
    await unmount()
  })

  it('Walk through gives one reason when no studio is reached (as-lbfe)', async () => {
    const gone = () => Promise.reject(new TypeError('fetch failed'))
    const said = 'The studio is not running.'
    const { container, unmount } = await openUnreadable('#/walk/parts/act1', said, gone)
    const cell = container.querySelector('.walk-line')
    expect(cell?.textContent).toContain(said)
    expect(cell?.querySelector('button')?.dataset.why).toContain(said)
    await unmount()
  })
})
