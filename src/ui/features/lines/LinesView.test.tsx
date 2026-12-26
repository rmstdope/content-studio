import { afterAll, describe, expect, it } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { cpSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Problem } from '../../../core/project'
import type { ProjectSummary } from '../../../core/summary'
import { tempRepo } from '../../../../test/helpers'
import { valuesInEveryWindow } from '../../../../test/stylesheet'
import { startServer } from '../../../server/index'
import { unregisterDom } from '../../../../test/dom'

// The studio itself, on a copy of the sample whose cast is broken as when the bug was seen: a
// voice that is a number.
const root = tempRepo({})
cpSync(join(import.meta.dir, '../../../../test/fixtures/sample'), root, { recursive: true })
const castFile = join(root, 'content-studio/narration/cast.json')
const cast = JSON.parse(readFileSync(castFile, 'utf8')) as {
  speakers: Record<string, Record<string, unknown>>
}
cast.speakers.narrator!.voice = 42
writeFileSync(castFile, JSON.stringify(cast, null, 2))
const server = startServer({
  projectFile: join(root, 'content-studio.json'),
  port: 0,
  fish: null,
  transcriber: null,
  elevenlabs: null,
})
const realFetch = globalThis.fetch
afterAll(() => server.stop(true))

// A DOM for this file only: React reads `window` when react-dom loads, so it is imported after.
// The studio runs in this process, so it keeps Bun's own fetch classes, not the DOM's.
const { Request, Response, Headers } = globalThis
GlobalRegistrator.register()
Object.assign(globalThis, { Request, Response, Headers })
const { act, createElement } = await import('react')
const { createRoot } = await import('react-dom/client')
const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
const { Problems } = await import('../../components/Problems')
const { LinesView } = await import('./LinesView')
const { PartOverview } = await import('../overview/PartOverview')
const { ProblemScope, useBannerProblems } = await import('../../components/ProblemScope')

/** The top banner as App lays it out: the first on the page, so the others leave out its problems. */
function TopBanner({ problems }: { problems: Problem[] }) {
  const shown = useBannerProblems('project', problems)
  return shown.length
    ? createElement(Problems, { title: 'Some files could not be read', problems: shown })
    : null
}

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

afterAll(unregisterDom)

/** Waits until `ready` holds, letting React and the studio answer meanwhile. */
async function until(ready: () => boolean) {
  for (let i = 0; i < 200 && !ready(); i++) {
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
  }
  expect(ready()).toBe(true)
}

/** Renders `page` under the top banner and returns the page's text once `ready` holds in it. */
async function pageText(
  page: (
    summary: ProjectSummary,
    part: ProjectSummary['parts'][number],
  ) => ReturnType<typeof createElement>,
  ready: string,
) {
  globalThis.fetch = ((input: string, init?: RequestInit) =>
    realFetch(new URL(input, server.url), init)) as typeof fetch
  try {
    const { summary } = (await (await fetch('/api/project')).json()) as { summary: ProjectSummary }
    const part = summary.parts.find((p) => p.id === 'act1')!
    const container = document.createElement('div')
    document.body.append(container)
    const rendered = createRoot(container)
    await act(() =>
      rendered.render(
        createElement(
          QueryClientProvider,
          { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) },
          createElement(
            ProblemScope,
            null,
            createElement(TopBanner, { problems: summary.problems }),
            page(summary, part),
          ),
        ),
      ),
    )
    await until(() => (container.textContent ?? '').includes(ready))
    const text = container.textContent ?? ''
    const items = [...container.querySelectorAll('.problems li')].map((li) => li.textContent ?? '')
    await act(() => rendered.unmount())
    return { text, items, summary }
  } finally {
    globalThis.fetch = realFetch
    document.body.innerHTML = ''
  }
}

/** How many times each problem the project reports appears in `text`. */
function timesShown(text: string, problems: Problem[]) {
  return problems.map((p) => text.split(p.message).length - 1)
}

describe('a part’s pages, with the cast file broken', () => {
  const message = 'speakers.narrator.voice must be text (it is a number)'

  it('read each problem once on the All lines page', async () => {
    const { text, items, summary } = await pageText(
      (summary, part) => createElement(LinesView, { summary, part }),
      'Generation cannot be planned',
    )
    expect(summary.problems.map((p) => p.message)).toContain(message)
    expect(timesShown(text, summary.problems).every((n) => n === 1)).toBe(true)
    expect(items).toEqual([...new Set(items)])
  })

  it('read each problem once on the part’s overview', async () => {
    const { text, items, summary } = await pageText(
      (summary, part) => createElement(PartOverview, { summary, part }),
      'Lines up to date',
    )
    expect(timesShown(text, summary.problems).every((n) => n === 1)).toBe(true)
    expect(items).toEqual([...new Set(items)])
  })
})

describe('a part’s All lines page, previous and next', () => {
  it('steps through the parts, the first with no previous, keeping the language', async () => {
    globalThis.fetch = ((input: string, init?: RequestInit) =>
      realFetch(new URL(input, server.url), init)) as typeof fetch
    try {
      const project = (await (await fetch('/api/project')).json()) as {
        summary: ProjectSummary
      }
      const { summary } = project
      const part = summary.parts[0]!
      const container = document.createElement('div')
      document.body.append(container)
      const page = createRoot(container)
      await act(() =>
        page.render(
          createElement(
            QueryClientProvider,
            { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) },
            createElement(LinesView, { summary, part, language: 'en' }),
          ),
        ),
      )
      const pager = container.querySelector('.pager')!
      expect(pager.textContent).toBe(`‹1 of ${summary.parts.length}›`)
      // One piece with the header's buttons, at the header's right end when it wraps (as-85z).
      expect(pager.parentElement!.classList.contains('header-actions')).toBe(true)
      expect(valuesInEveryWindow(pager.parentElement!, 'margin-left').at(-1)).toEndWith(': auto')
      expect(valuesInEveryWindow(pager.parentElement!, 'justify-content').at(-1)).toEndWith(
        ': flex-end',
      )
      const [prev, next] = [...pager.querySelectorAll('button')]
      expect(prev!.getAttribute('aria-disabled')).toBe('true')
      window.location.hash = '#/start'
      await act(() => next!.click())
      expect(window.location.hash).toBe(`#/parts/${summary.parts[1]!.id}/lines?language=en`)
      await act(() => page.unmount())
    } finally {
      globalThis.fetch = realFetch
      document.body.innerHTML = ''
    }
  })
})

describe('a line asked for in the address', () => {
  /** The part as the studio reports it, with every line up to date: nothing needs attention. */
  async function upToDate(url: URL, init?: RequestInit) {
    const answer = await realFetch(url, init)
    if (url.pathname !== '/api/parts/act1') return answer
    const body = (await answer.json()) as { part: { lines: { status: string }[] } }
    for (const l of body.part.lines) l.status = 'ok'
    return Response.json(body)
  }

  it.each([undefined, 'sv'])(
    'is on screen, marked and focused, though it needs nothing (language %p)',
    async (language) => {
      globalThis.fetch = ((input: string, init?: RequestInit) =>
        upToDate(new URL(input, server.url), init)) as typeof fetch
      const scrolled: string[] = []
      const scroll = HTMLElement.prototype.scrollIntoView
      HTMLElement.prototype.scrollIntoView = function (this: HTMLElement) {
        scrolled.push(this.dataset.key ?? '')
      }
      try {
        const { summary } = (await (await fetch('/api/project')).json()) as {
          summary: ProjectSummary
        }
        const part = summary.parts.find((p) => p.id === 'act1')!
        const detail = (await (
          await fetch(`/api/parts/act1${language ? `?language=${language}` : ''}`)
        ).json()) as { part: { lines: { key: string }[] } }
        const asked = detail.part.lines[1]!.key
        const container = document.createElement('div')
        document.body.append(container)
        const page = createRoot(container)
        const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
        const show = (line: string | undefined) =>
          act(() =>
            page.render(
              createElement(
                QueryClientProvider,
                { client },
                createElement(LinesView, { summary, part, language, line }),
              ),
            ),
          )
        const tab = () =>
          container.querySelector('.toolbar [role="tab"][aria-selected="true"]')!.textContent
        await show(asked)
        await until(() => container.querySelector('tr[aria-current="true"]') !== null)
        const row = container.querySelector<HTMLElement>('tr[aria-current="true"]')!
        expect(row.dataset.key).toBe(asked)
        expect(row.classList.contains('asked')).toBe(true)
        expect(tab()).toStartWith('All')
        expect(document.activeElement).toBe(row)
        expect(scrolled).toEqual([asked])
        // The same page without a line starts from what needs attention, as before.
        await show(undefined)
        expect(tab()).toStartWith('Needs attention')
        expect(container.querySelector('tr[aria-current]')).toBeNull()
        await act(() => page.unmount())
      } finally {
        HTMLElement.prototype.scrollIntoView = scroll
        globalThis.fetch = realFetch
        document.body.innerHTML = ''
      }
    },
  )
})

describe('the lines page with no line asked for', () => {
  it('keeps the search when the language is switched', async () => {
    globalThis.fetch = ((input: string, init?: RequestInit) =>
      realFetch(new URL(input, server.url), init)) as typeof fetch
    try {
      const { summary } = (await (await fetch('/api/project')).json()) as {
        summary: ProjectSummary
      }
      const part = summary.parts.find((p) => p.id === 'act1')!
      const container = document.createElement('div')
      document.body.append(container)
      const page = createRoot(container)
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
      const show = (language: string) =>
        act(() =>
          page.render(
            createElement(
              QueryClientProvider,
              { client },
              createElement(LinesView, { summary, part, language }),
            ),
          ),
        )
      const box = () => container.querySelector<HTMLInputElement>('.filters input')
      await show('en')
      await until(() => box() !== null)
      // React reads the input through its own setter, so the value is set on the prototype's.
      await act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(box(), 'a1')
        box()!.dispatchEvent(new Event('input', { bubbles: true }))
      })
      await show('sv')
      await until(() => box() !== null)
      expect(box()!.value).toBe('a1')
      await act(() => page.unmount())
    } finally {
      globalThis.fetch = realFetch
      document.body.innerHTML = ''
    }
  })
})
