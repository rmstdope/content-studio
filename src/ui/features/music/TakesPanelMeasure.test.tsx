import { afterAll, afterEach, describe, expect, it } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import type { TrackRow } from '../../../core/music'
import type { MeasureView } from '../../../core/musicMeasure'
import type { MusicTakesView, TakeView } from '../../../core/musicTake'
import { unregisterDom } from '../../../../test/dom'

// A DOM for this file only: React reads `window` when react-dom loads, so it is imported after.
GlobalRegistrator.register()
const { act, createElement } = await import('react')
const { createRoot } = await import('react-dom/client')
const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
const { TakesPanel } = await import('./TakesPanel')
const { ORDER_KEY } = await import('../../takeOrder')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const cleanups: (() => void)[] = []
afterEach(() => {
  cleanups.splice(0).forEach((c) => c())
  localStorage.clear()
})
afterAll(unregisterDom)

const track: TrackRow = {
  id: 'hall',
  title: 'Lantern hall',
  plays: null,
  brief: 'A brief',
  seconds: 30,
  bpm: null,
  key: null,
  game: { brief: 'A brief', seconds: 30, bpm: null, key: null },
  gameChanged: false,
  gameWas: null,
  status: 'not-chosen',
  changed: [],
  changes: [],
  chosenAt: null,
  current: { kind: 'none' },
  gameFile: null,
}

const measured = (fit: number, waved = false): MeasureView => ({
  state: 'measured',
  chips: Array.from({ length: waved ? 0 : fit }, (_, i) => ['112 bpm', 'voice', 'clips'][i]!),
  facts: `facts ${fit}`,
  fit: waved ? 0 : fit,
  waved,
  marked: fit > 0,
})

const take = (n: number, measure?: MeasureView): TakeView => ({
  n,
  file: `abc.${n}.wav`,
  seconds: 30,
  peaks: [0.5],
  earlier: false,
  model: 'Balanced',
  ...(measure && { measure }),
})

function show(view: Partial<MusicTakesView>, row: Partial<TrackRow> = {}) {
  const full: MusicTakesView = {
    ok: true,
    kind: 'loop',
    generator: { ok: true },
    defaultModel: 'balanced',
    models: [{ id: 'balanced', installed: true }],
    takes: [],
    making: [],
    failed: [],
    busy: false,
    chosen: { known: true, take: null },
    ...view,
  }
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } })
  client.setQueryData(['music-takes', 'hall'], full)
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  cleanups.push(() => act(() => root.unmount()))
  const draw = () =>
    act(() =>
      root.render(
        createElement(
          QueryClientProvider,
          { client },
          createElement(TakesPanel, { track: { ...track, ...row }, lists: [] }),
        ),
      ),
    )
  draw()
  const order = () =>
    [...container.querySelectorAll('.takes > .take > .take-row:first-child b')].map(
      (b) => b.textContent,
    )
  const button = (text: string) =>
    [...container.querySelectorAll('button')].find((b) => b.textContent === text)!
  return { container, order, button }
}

const FIVE = [
  take(1, { state: 'waiting' }),
  take(2, measured(2)),
  take(3, measured(1)),
  take(4, measured(2)),
  take(5, measured(3, true)),
]

describe('the order of the takes', () => {
  it('is by number at first, with the switch at the right of the heading', () => {
    const s = show({ takes: FIVE })
    expect(s.order()).toEqual(['Take 1', 'Take 2', 'Take 3', 'Take 4', 'Take 5'])
    expect(s.container.querySelector('.takes-head .takes-order')?.textContent).toBe(
      'OrderBy numberBest fit first',
    )
    expect(s.button('By number').getAttribute('aria-pressed')).toBe('true')
  })

  it('puts the fewest misses first, a waved take as fitting, unmeasured takes last, and remembers it', async () => {
    const s = show({ takes: FIVE })
    const fit = s.button('Best fit first')
    fit.focus()
    await act(async () => fit.click())
    expect(s.order()).toEqual(['Take 5', 'Take 3', 'Take 2', 'Take 4', 'Take 1'])
    expect(document.activeElement).toBe(fit)
    expect(localStorage.getItem(ORDER_KEY)).toBe('fit')
    await act(async () => s.button('By number').click())
    expect(s.order()).toEqual(['Take 1', 'Take 2', 'Take 3', 'Take 4', 'Take 5'])
  })

  it('starts in the order chosen before, on any track', () => {
    localStorage.setItem(ORDER_KEY, 'fit')
    const s = show({ takes: FIVE })
    expect(s.order()[0]).toBe('Take 5')
    expect(s.button('Best fit first').getAttribute('aria-pressed')).toBe('true')
  })

  it('keeps take-number order for Best fit first while the measuring tools are missing', async () => {
    const s = show({
      takes: [take(1), take(2), take(3)],
      meter: { ok: false, message: 'The measuring tools are gone.' },
    })
    await act(async () => s.button('Best fit first').click())
    expect(s.order()).toEqual(['Take 1', 'Take 2', 'Take 3'])
  })
})

describe('while the measuring tools are not on this computer', () => {
  it('says so in one amber line at the top, and shows no chip or facts on any take', () => {
    const s = show({
      takes: [take(1), take(2)],
      meter: { ok: false, message: 'The measuring tools are gone.' },
    })
    const line = s.container.querySelector('.takes-panel .takes-missing')!
    expect(line.textContent).toBe(
      'Takes aren’t measured against the brief: the measuring tools aren’t on this computer. Setup says how to get them.',
    )
    expect(s.container.querySelector('.takes-head')!.nextElementSibling).toBe(line)
    expect(s.container.querySelectorAll('.chip-warn, .take-measure')).toHaveLength(0)
  })
})

describe('the chosen take in the game', () => {
  it('carries the chips, the facts line and Not a problem like a take card', () => {
    const s = show(
      { takes: [take(1, measured(2)), take(2)], chosen: { known: true, take: 1 } },
      {
        status: 'chosen',
        chosenAt: '2026-10-01T10:00:00.000Z',
        current: { kind: 'take', take: 1, exists: true },
      },
    )
    const game = s.container.querySelector('[aria-label="In the game"]')!
    expect([...game.querySelectorAll('.chip-warn')].map((c) => c.textContent)).toEqual([
      '112 bpm',
      'voice',
    ])
    expect(game.querySelector('.take-measure')?.textContent).toContain('facts 2')
    expect(game.textContent).toContain('Not a problem')
  })
})

describe('a measuring that ends', () => {
  it('shows on the page without a reload', async () => {
    const realFetch = globalThis.fetch
    cleanups.push(() => (globalThis.fetch = realFetch))
    const view = (measure: MeasureView, busy: boolean): MusicTakesView => ({
      ok: true,
      kind: 'loop',
      generator: { ok: true },
      defaultModel: 'balanced',
      models: [{ id: 'balanced', installed: true }],
      takes: [take(1, measure)],
      making: [],
      failed: [],
      busy,
      chosen: { known: true, take: null },
    })
    let reads = 0
    globalThis.fetch = (async (url: string) => {
      if (!String(url).endsWith('/tracks/hall/takes')) return Response.json({})
      return Response.json(
        reads++ === 0 ? view({ state: 'measuring' }, true) : view(measured(1), false),
      )
    }) as unknown as typeof fetch
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    cleanups.push(() => act(() => root.unmount()))
    act(() =>
      root.render(
        createElement(
          QueryClientProvider,
          { client },
          createElement(TakesPanel, { track, lists: [] }),
        ),
      ),
    )
    const until = async (text: string) => {
      for (let i = 0; i < 300 && !container.textContent!.includes(text); i++) {
        await act(async () => new Promise((resolve) => setTimeout(resolve, 10)))
      }
      expect(container.textContent).toContain(text)
    }
    await until('Measuring…')
    await until('facts 1')
  })
})
