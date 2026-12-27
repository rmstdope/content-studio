/** An open page says when the studio's latest read of the project failed (as-hbab). */
import { afterAll, describe, expect, it } from 'bun:test'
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

afterAll(unregisterDom)

/** What `/api/project` answers after the opening. */
let later: () => Promise<Response> = async () => Response.json(loaded)
const studio = (async (path: string) => {
  if (path === '/api/project/opening')
    return new Response(`${JSON.stringify({ type: 'loaded', result: loaded })}\n`)
  if (path === '/api/project') return later()
  return new Response('', { status: 404 })
}) as unknown as typeof fetch

async function settle() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 50))
  })
}

describe('an open project that can no longer be read', () => {
  it('says so, naming the folder and the reason, until a read succeeds', async () => {
    globalThis.fetch = studio
    window.fetch = studio
    const container = document.createElement('div')
    document.body.append(container)
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, networkMode: 'always' } },
    })
    const root = createRoot(container)
    await act(async () => {
      root.render(createElement(QueryClientProvider, { client }, createElement(App)))
    })
    for (let i = 0; i < 20 && !container.querySelector('.shell'); i++) await settle()
    expect(container.querySelector('.shell')).not.toBeNull()
    const said = 'The project could not be read again'
    expect(container.textContent).not.toContain(said)

    later = async () =>
      Response.json(
        { error: { cause: 'permission denied', file: 'web/public/music' } },
        { status: 500 },
      )
    await act(() => client.invalidateQueries({ queryKey: ['project'] }))
    await settle()
    expect(container.textContent).toContain(said)
    expect(container.textContent).toContain('web/public/music: permission denied')
    expect(container.querySelector('.shell')).not.toBeNull()

    /** The window comes back and the next read of the project answers as `answer` does. */
    const readAgain = async (answer: () => Promise<Response>) => {
      later = answer
      await act(() => client.invalidateQueries({ queryKey: ['project'] }))
      await settle()
    }
    const good = async () => Response.json(loaded)
    await readAgain(good)
    expect(container.textContent).not.toContain(said)

    // A stopped studio is said where an action or a read fails, not here.
    await readAgain(() => Promise.reject(new TypeError('Failed to fetch')))
    expect(container.textContent).not.toContain(said)

    await readAgain(async () => new Response('', { status: 500 }))
    expect(container.textContent).toContain('The studio gave no reason.')
    expect(container.textContent).not.toContain('answered')

    // The same on the page that says the project file needs fixing.
    await readAgain(async () =>
      Response.json({ ok: false, file: 'content-studio.json', problems: [] }),
    )
    await readAgain(async () => new Response('', { status: 500 }))
    expect(container.textContent).toContain('The project file needs fixing')
    expect(container.textContent).toContain(said)
    act(() => root.unmount())
  })
})
