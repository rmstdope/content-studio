import { afterAll, afterEach, describe, expect, it } from 'bun:test'
import { readFileSync } from 'node:fs'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { unregisterDom } from '../../../test/dom'
import { heldClock } from '../../../test/heldClock'
import { until } from '../../../test/until'
import type { Opening, OpeningEvent } from '../../core/opening'

// A DOM for this file only: React reads `window` when react-dom loads, so it is imported after.
GlobalRegistrator.register()
const { act, createElement } = await import('react')
const { createRoot } = await import('react-dom/client')
const { applyOpening, initialOpening } = await import('../../core/opening')
const { OpeningView } = await import('./OpeningView')
const { focusManager, QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
const { App } = await import('../App')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const realFetch = globalThis.fetch
const cleanups: (() => void)[] = []
afterEach(() => {
  globalThis.fetch = realFetch
  cleanups.splice(0).forEach((c) => c())
  document.body.innerHTML = ''
})
afterAll(unregisterDom)

const plan: OpeningEvent = {
  type: 'plan',
  name: 'RetroQuest',
  partLabel: 'Act',
  languages: 1,
  steps: [
    { step: 'characters', parts: null },
    { step: 'images', parts: 4 },
    { step: 'effects', parts: null },
  ],
}
/** The opening after `events`, the step it is at started at the held clock's beginning. */
const opening = (...events: OpeningEvent[]): Opening =>
  events.reduce((state, event) => applyOpening(state, event, 1_000_000), initialOpening())

const loading = opening(plan, { type: 'at', step: 'images', done: 2 })
const failed = opening(
  plan,
  { type: 'at', step: 'images', done: 2 },
  { type: 'failed', step: 'images', act: 'Act III', cause: 'permission denied', file: 'a.json' },
)

function mount(node: ReturnType<typeof createElement>) {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  cleanups.push(() => act(() => root.unmount()))
  act(() => root.render(node))
  return container
}

function view(state: Opening, onRetry = () => {}) {
  const held = heldClock()
  const container = mount(
    createElement(OpeningView, { opening: state, onRetry, clock: held.clock }),
  )
  return { container, pass: held.pass }
}

const rows = (container: Element) =>
  [...container.querySelectorAll('li')].map((li) => li.textContent)
const title = (container: Element) => container.querySelector('h1')?.textContent

describe('the opening checklist', () => {
  it('is an empty page for the first half second', async () => {
    const { container, pass } = view(loading)
    expect(container.textContent).toBe('')
    await pass(499)
    expect(container.textContent).toBe('')
    await pass(1)
    expect(title(container)).toBe('Opening RetroQuest')
  })

  it('has the heading and an empty bar alone before the parts are known', async () => {
    const { container, pass } = view(initialOpening())
    await pass(500)
    expect(title(container)).toBe('Opening project…')
    expect(container.querySelector('.opening-bar i')!.getAttribute('style')).toBe('width: 0%;')
    expect(container.querySelector('ul')).toBeNull()
  })

  it('shows each step with its mark in words and the count of the one being loaded', async () => {
    const { container, pass } = view(loading)
    await pass(500)
    expect(rows(container)).toEqual([
      '✓loadedCharacters',
      'loadingImages2 of 4 acts',
      'not loaded yetSound effects',
    ])
    expect(container.querySelector('.opening-row.is-loading .opening-spinner')).not.toBeNull()
    expect(container.querySelector('[aria-live="polite"]')!.textContent).toBe('Images')
    expect(container.querySelector('button')).toBeNull()
  })

  it('counts the seconds of a step after five, one at a time', async () => {
    const { container, pass } = view(loading)
    await pass(4_999)
    expect(rows(container)[1]).toBe('loadingImages2 of 4 acts')
    await pass(1)
    expect(rows(container)[1]).toBe('loadingImages2 of 4 acts · 5 s')
    await pass(7_000)
    expect(rows(container)[1]).toBe('loadingImages2 of 4 acts · 12 s')
    expect(rows(container)[0]).toBe('✓loadedCharacters')
  })

  it('counts the seconds alone on a row without a count', async () => {
    const { container, pass } = view(opening(plan, { type: 'at', step: 'effects', done: 0 }))
    await pass(6_000)
    expect(rows(container)[2]).toBe('loadingSound effects6 s')
  })

  it('says which step failed and why, with Try again focused', async () => {
    let retried = 0
    const { container } = view(failed, () => retried++)
    expect(title(container)).toBe('RetroQuest could not be opened')
    expect(rows(container)[1]).toBe(
      '!failedImages2 of 4 actsThe images of Act III could not be loaded: permission denied, a.json',
    )
    expect(container.querySelector('[role="alert"]')).not.toBeNull()
    // The file is set apart from the words, as the mockup draws it (as-pxd0).
    expect(container.querySelector('[role="alert"] code')?.textContent).toBe('a.json')
    const button = container.querySelector('button')!
    expect(button.textContent).toBe('Try again')
    expect(document.activeElement).toBe(button)
    await act(async () => button.click())
    expect(retried).toBe(1)
  })
})

describe('the failed file (as-pxd0)', () => {
  it('is set in the monospace font the studio uses for paths', () => {
    const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8')
    expect(/\n\.opening-why code \{([^}]*)\}/.exec(css)?.[1]).toContain('font-family: var(--mono);')
  })
})

describe('the studio page while a project opens', () => {
  it('shows the failed step, and starts over on Try again', async () => {
    let asked = 0
    const lines = (cause: string) =>
      [plan, { type: 'at', step: 'images', done: 2 }, { type: 'failed', step: 'images', cause }]
        .map((event) => `${JSON.stringify(event)}\n`)
        .join('')
    globalThis.fetch = ((path: string) => {
      if (path !== '/api/project/opening') return Promise.resolve(Response.json({ count: 0 }))
      // Each opening fails for its own reason, so the page shows which of them it has drawn.
      return Promise.resolve(new Response(lines(`no ${++asked}`)))
    }) as unknown as typeof fetch
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const container = mount(createElement(QueryClientProvider, { client }, createElement(App)))
    const shownFailed = (cause: string) =>
      until(() => {
        expect(title(container)).toBe('RetroQuest could not be opened')
        expect(container.querySelector('[role="alert"]')?.textContent).toContain(cause)
      })
    await shownFailed('no 1')
    // Coming back to the window leaves the failed step where it is.
    await act(async () => {
      focusManager.setFocused(false)
      focusManager.setFocused(true)
    })
    // A read on focus asks at once, so the act above has already let it through.
    expect(asked).toBe(1)
    focusManager.setFocused(undefined)
    await act(async () => container.querySelector('button')!.click())
    await until(() => expect(asked).toBe(2))
    await shownFailed('no 2')
  })
})
