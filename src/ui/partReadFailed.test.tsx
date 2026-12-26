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

describe('an act whose clips folder cannot be read', () => {
  it.each(['#/parts/act1', '#/parts/act1/lines'])('%s names the folder and why', async (hash) => {
    window.location.hash = hash
    globalThis.fetch = (async (path: string) =>
      path === '/api/project'
        ? Response.json(loaded)
        : path.startsWith('/api/parts/act1')
          ? Response.json(
              { error: { cause: 'permission denied', file: 'audio/narration/act1/en' } },
              { status: 500 },
            )
          : new Response('', { status: 404 })) as unknown as typeof fetch
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    client.setQueryData(['project'], loaded)
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    await act(async () => {
      root.render(createElement(QueryClientProvider, { client }, createElement(App)))
    })
    const said = 'Could not load the part: audio/narration/act1/en: permission denied'
    for (let i = 0; i < 50 && !container.textContent?.includes(said); i++) {
      await act(() => new Promise<void>((r) => setTimeout(r, 20)))
    }
    expect(container.textContent).toContain(said)
    expect(container.textContent).not.toContain('answered')
    await act(() => root.unmount())
  })
})
