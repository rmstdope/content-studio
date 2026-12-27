import { afterAll, afterEach, describe, expect, it } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import type { ProjectSummary } from '../core/summary'
import { unregisterDom } from '../../test/dom'

// A DOM for this file only: React reads `window` when react-dom loads, so it is imported after.
GlobalRegistrator.register()
const { act, createElement } = await import('react')
const { createRoot } = await import('react-dom/client')
const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
const { App } = await import('./App')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const realFetch = globalThis.fetch
const cleanups: (() => void)[] = []
afterEach(() => {
  globalThis.fetch = realFetch
  cleanups.splice(0).forEach((c) => c())
})
afterAll(unregisterDom)

const summary = {
  name: 'Sample',
  root: '/x/sample',
  projectFile: '/x/sample/content-studio.json',
  partLabel: 'Act',
  languages: [{ id: 'en', name: 'English' }],
  characters: [],
  problems: [],
  models: { draft: 's2.1-pro', final: 's2.1-pro' },
  parts: [
    {
      id: 'act1',
      title: 'Act I',
      dialogPath: '',
      dialog: 'ok',
      recorded: null,
      lineCount: 1,
      characters: [],
    },
  ],
  music: { lists: [] },
  images: { acts: [] },
  effects: { status: 'ok', done: { done: 0, total: 0, needs: [] } },
} as unknown as ProjectSummary

/**
 * Renders the studio on `hash`, with `loaded` as the project already read; every request fails,
 * except the settings one when `settings` is its answer.
 */
async function render(hash: string, loaded: unknown, settings?: unknown) {
  window.location.hash = hash
  globalThis.fetch = ((path: string) =>
    settings !== undefined && path === '/api/settings'
      ? Promise.resolve(Response.json(settings))
      : Promise.reject(new TypeError('Failed to fetch'))) as unknown as typeof fetch
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(['project'], loaded)
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  cleanups.push(() => act(() => root.unmount()))
  act(() => root.render(createElement(QueryClientProvider, { client }, createElement(App))))
  await settle()
  return { container, client }
}

/** Lets the failed requests come back and the studio draw what follows. */
const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 10)))

describe('the opening screen with the studio stopped', () => {
  it('says the studio line alone under its heading, with Try again', async () => {
    const { container } = await render('#/changes', undefined)
    const state = container.querySelector('.empty-state')!
    expect(state.querySelector('strong')?.textContent).toBe('The studio server did not answer')
    expect(state.querySelector('span')?.textContent).toBe(
      'The studio is not running. Start content-studio again in the terminal.',
    )
    expect(state.querySelector('button')?.textContent).toBe('Try again')
    expect(state.textContent).not.toContain('Failed to fetch')
  })
})

/** The line, with nothing of the page's own wording before it. */
const LINE = 'The studio is not running. Start content-studio again in the terminal.'

describe('a page that cannot read with the studio stopped', () => {
  const character = {
    id: 'mira',
    name: 'Mira',
    voice: null,
    voiceName: null,
    style: '',
    speed: null,
    keywords: [],
    appearances: [],
    totalLines: 0,
    languages: {},
  }
  const cast = { ...summary, characters: [character] }
  for (const [hash, frame] of [
    ['#/changes', 'Could not ask git'],
    ['#/spending', 'what was spent'],
    ['#/setup', 'Could not check'],
    ['#/settings', 'read the project file:'],
    ['#/parts/act1', 'Could not load the part'],
    ['#/parts/act1/lines', 'Could not load the part'],
    ['#/characters/mira', 'Could not'],
    ['#/characters/mira/audition', 'Could not load the audition'],
  ] as const) {
    it(`${hash} says the studio line alone`, async () => {
      const { container } = await render(hash, { ok: true, summary: cast })
      expect(container.textContent).toContain(LINE)
      expect(container.textContent).not.toContain(frame)
      expect(container.textContent).not.toContain('Failed to fetch')
    })
  }
})

describe('a character’s recorded lines with the studio stopped', () => {
  const character = {
    id: 'mira',
    name: 'Mira',
    voice: null,
    voiceName: null,
    style: '',
    speed: null,
    keywords: [],
    appearances: [],
    totalLines: 1,
    languages: {
      en: {
        voice: null,
        voiceName: null,
        clean: false,
        level: 100,
        appearances: [{ part: 'act1', lines: 1 }],
        totalLines: 1,
        longest: null,
      },
    },
  }
  const loaded = { ok: true, summary: { ...summary, characters: [character] } }
  const lines = (container: Element) =>
    container.querySelector('section.in-game .adopt-error')?.textContent

  it('says the studio line alone when no part reached the studio', async () => {
    const { container } = await render('#/characters/mira', loaded)
    expect(lines(container)).toBe(LINE)
  })

  it('keeps the parts’ names when a part was answered', async () => {
    const { container, client } = await render('#/characters/mira', loaded)
    await act(async () => {
      client.setQueryData(['part', 'act1'], { ok: false, problems: [] })
      await new Promise((resolve) => setTimeout(resolve, 10))
    })
    expect(lines(container)).toContain('Could not load the lines of Act I')
  })
})

describe('a brief outage of the studio server', () => {
  it('keeps the page open when the project was already loaded and its refetch fails', async () => {
    const { container, client } = await render('#/changes', { ok: true, summary })
    expect(container.querySelector('h1')?.textContent).toBe('Changes')
    await act(() => client.refetchQueries({ queryKey: ['project'] }))
    await settle()
    expect(client.getQueryState(['project'])?.status).toBe('error')
    expect(container.textContent).not.toContain('The studio server did not answer')
    expect(container.querySelector('h1')?.textContent).toBe('Changes')
  })
})

describe('Settings with a project file the studio refuses', () => {
  const problem = { file: 'content-studio.json', path: 'name', message: 'name is missing' }
  const refused = { ok: false, file: 'content-studio.json', problems: [problem] }

  it('says why the file cannot be read', async () => {
    const answer = { ok: false, reason: 'not valid JSON: oh' }
    const { container } = await render('#/settings', refused, answer)
    expect(container.querySelector('[role="alert"] strong')?.textContent).toBe(
      "Couldn't read the project file.",
    )
  })

  /** The screen that says what to fix, then a read the file may not be read for. */
  async function thenUnreadable(loaded: unknown) {
    const { container, client } = await render('#/changes', loaded)
    globalThis.fetch = (() =>
      Promise.resolve(
        Response.json(
          { error: { cause: 'permission denied', file: 'content-studio.json' } },
          { status: 500 },
        ),
      )) as unknown as typeof fetch
    await act(() => client.refetchQueries({ queryKey: ['project'] }))
    await settle()
    expect(container.textContent).toContain('The project file needs fixing')
    return container
  }

  it('does not name an unreadable project file twice on the screen that says what to fix', async () => {
    const message = 'could not be read (EACCES)'
    const container = await thenUnreadable({
      ...refused,
      problems: [{ file: 'content-studio.json', path: '', message }],
    })
    expect(container.textContent).not.toContain('The project could not be read again')
  })

  it('says a file that can no longer be read over the mistake it had', async () => {
    const container = await thenUnreadable(refused)
    expect(container.textContent).toContain('The project could not be read again')
  })

  it('shows what to fix, as every page does, when the file can be read', async () => {
    const answer = { ok: true, file: {}, schema: {} }
    const { container } = await render('#/settings', refused, answer)
    expect(container.textContent).toContain('The project file needs fixing')
    expect(container.querySelector('h1')).toBeNull()
  })
})
