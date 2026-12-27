/** A page that cannot read the game says which folder or file and why (as-5ior). */
import { afterAll, afterEach, describe, expect, it } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { cpSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startServer } from '../server'
import { unregisterDom } from '../../test/dom'

const root = mkdtempSync(join(tmpdir(), 'content-studio-test-'))
cpSync(join(import.meta.dir, '../../test/fixtures/sample'), root, { recursive: true })
const server = startServer({
  projectFile: join(root, 'content-studio.json'),
  port: 0,
  elevenlabs: null,
})

/** What the studio answers each read of the pages, taken before the DOM replaces `fetch`. */
const answers = new Map<string, unknown>()
for (const path of [
  '/api/project',
  '/api/spending',
  '/api/changes',
  '/api/setup',
  '/api/models',
  '/api/settings',
  '/api/auditions/narrator?language=en',
  '/api/auditions/narrator/sitting?language=en',
  '/api/characters/narrator/voice?language=en',
  '/api/parts/act1?language=en',
  '/api/characters/narrator/cleaned-lines?language=en',
  '/api/characters/narrator/ruled-out?language=en',
  '/api/parts/act1/plan?stage=draft&language=en',
  '/api/music/tracks/lantern-hall/takes',
  '/api/effects/door-creak/takes',
  '/api/images/silver-stag-inn/takes',
  '/api/images/silver-stag-inn/patches?fresh=1',
  '/api/images/silver-stag-inn/fine-tunes',
]) {
  const response = await fetch(new URL(path, server.url))
  answers.set(path.split('?')[0]!, await response.json())
}
server.stop(true)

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

const FILE = 'content-studio/cache/unreadable'

/** Opens `hash`; every read of `failing` fails once `fail()` has been called (or from the start). */
async function open(hash: string, failing: string, fromStart: boolean) {
  window.location.hash = hash
  let broken = fromStart
  globalThis.fetch = (async (path: string) => {
    if (broken && path.split('?')[0] === failing) {
      return Response.json({ error: { cause: 'permission denied', file: FILE } }, { status: 500 })
    }
    const answer = answers.get(path.split('?')[0]!)
    return answer === undefined ? new Response('', { status: 404 }) : Response.json(answer)
  }) as unknown as typeof fetch
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(['project'], answers.get('/api/project'))
  const container = document.createElement('div')
  document.body.append(container)
  const reactRoot = createRoot(container)
  await act(async () => {
    reactRoot.render(createElement(QueryClientProvider, { client }, createElement(App)))
  })
  const settle = async () => {
    for (let i = 0; i < 5; i++) await act(() => new Promise<void>((r) => setTimeout(r, 10)))
  }
  await settle()
  return {
    container,
    /** Every read of `failing` fails from now on, and what was read is read again. */
    async fail() {
      broken = true
      await act(() => client.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'project' }))
      await settle()
    },
    unmount: () => act(() => reactRoot.unmount()),
  }
}

/** The headings of the boxes on the page. */
const boxes = (container: HTMLElement) =>
  [...container.querySelectorAll('.read-failed h2')].map((h) => h.textContent)

const TAKES = 'The takes could not be read'
const AUDITION = 'The audition could not be read'
const PART = 'The part could not be read'

/** Each page's address, the read that fails, the box's heading and something its content holds. */
const PAGES: [string, string, string, string][] = [
  ['#/spending', '/api/spending', 'What was spent could not be read', 'No paid recordings yet.'],
  ['#/changes', '/api/changes', 'The changes could not be read', 'The studio never commits'],
  ['#/setup', '/api/setup', 'The setup could not be checked', 'Check again'],
  ['#/settings', '/api/settings', 'The project file could not be read', 'Change'],
  ['#/music/tracks/lantern-hall', '/api/music/tracks/lantern-hall/takes', TAKES, 'Make'],
  ['#/effects/items/door-creak', '/api/effects/door-creak/takes', TAKES, 'Make'],
  ['#/images/items/silver-stag-inn', '/api/images/silver-stag-inn/takes', TAKES, 'Make'],
  ['#/characters/narrator/audition', '/api/auditions/narrator', AUDITION, 'Audition for'],
  ['#/characters/narrator/audition', '/api/auditions/narrator/sitting', AUDITION, 'Audition for'],
  ['#/characters/narrator', '/api/auditions/narrator', AUDITION, 'Hear it in the game'],
  ['#/characters/narrator', '/api/characters/narrator/ruled-out', AUDITION, 'Hear it in the game'],
  [
    '#/characters/narrator',
    '/api/characters/narrator/voice',
    'The voice could not be read',
    'Hear it in the game',
  ],
  ['#/parts/act1', '/api/parts/act1', PART, 'The Lantern'],
  ['#/parts/act1/lines', '/api/parts/act1', PART, 'The Lantern'],
  [
    '#/parts/act1/lines',
    '/api/parts/act1/plan',
    'The recording could not be planned',
    'The Lantern',
  ],
]

describe.each(PAGES)('%s, when %s fails', (hash, path, heading, content) => {
  it('has the box in place of the content', async () => {
    const page = await open(hash, path, true)
    expect(boxes(page.container)).toEqual([heading])
    expect(page.container.textContent).toContain(`${FILE}: permission denied`)
    expect(page.container.textContent).toContain('when you come back to this window')
    expect(page.container.textContent).not.toContain('answered')
    await page.unmount()
  })

  it('keeps what was shown, with the box above it', async () => {
    const page = await open(hash, path, false)
    expect(boxes(page.container)).toEqual([])
    await page.fail()
    expect(boxes(page.container)).toEqual([`${heading} again`])
    expect(page.container.textContent).toContain(content)
    await page.unmount()
  })
})
