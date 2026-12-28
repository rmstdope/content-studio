import { afterAll, afterEach, describe, expect, it } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import type { MeasureView } from '../../../core/musicMeasure'
import type { TakeView } from '../../../core/musicTake'
import { unregisterDom } from '../../../../test/dom'

// A DOM for this file only: React reads `window` when react-dom loads, so it is imported after.
GlobalRegistrator.register()
const { act, createElement } = await import('react')
const { createRoot } = await import('react-dom/client')
const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
const { MeasureChips, OrderSwitch, TakeMeasureNote } = await import('./TakeMeasure')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const cleanups: (() => void)[] = []
const realFetch = globalThis.fetch
afterEach(() => {
  cleanups.splice(0).forEach((c) => c())
  globalThis.fetch = realFetch
})
afterAll(unregisterDom)

const take = (measure?: MeasureView): TakeView => ({
  n: 3,
  file: 'hall.3.wav',
  seconds: 90,
  peaks: [],
  earlier: false,
  model: 'Balanced',
  ...(measure && { measure }),
})

const FACTS =
  '112 bpm, brief 84 · A minor, brief D major · a voice · full length · no clipping · smooth seam'
const marked = (waved = false): MeasureView => ({
  state: 'measured',
  chips: waved ? [] : ['112 bpm', 'A minor', 'voice'],
  facts: FACTS,
  fit: waved ? 0 : 3,
  waved,
  marked: true,
})

function show(initial: TakeView) {
  const calls: { url: string; method: string }[] = []
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    calls.push({ url: String(url), method: init?.method ?? 'GET' })
    return Response.json({ ok: true })
  }) as typeof fetch
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  cleanups.push(() => {
    act(() => root.unmount())
    container.remove()
  })
  const draw = (now: TakeView) =>
    act(() =>
      root.render(
        createElement(
          QueryClientProvider,
          { client },
          createElement('div', null, [
            createElement(MeasureChips, { key: 'chips', take: now }),
            createElement(TakeMeasureNote, { key: 'note', trackId: 'hall', take: now }),
          ]),
        ),
      ),
    )
  draw(initial)
  const button = (text: string) =>
    [...container.querySelectorAll('button')].find((b) => b.textContent === text)!
  const click = (el: Element) =>
    act(async () => {
      ;(el as HTMLElement).click()
      await new Promise((resolve) => setTimeout(resolve, 10))
    })
  return { container, calls, draw, button, click, text: () => container.textContent ?? '' }
}

describe('what was measured of a music take', () => {
  it('puts one amber chip per miss in the heading, and the facts line with Not a problem under it', () => {
    const s = show(take(marked()))
    expect([...s.container.querySelectorAll('.chip-warn')].map((c) => c.textContent)).toEqual([
      '112 bpm',
      'A minor',
      'voice',
    ])
    expect(s.container.querySelector('.take-measure p')?.textContent).toBe(FACTS)
    expect(s.button('Not a problem')).toBeTruthy()
    expect(s.text()).toContain('The marks go away for this take.')
  })

  it('shows the facts and no chip or button for a take that fits', () => {
    const s = show(
      take({
        state: 'measured',
        chips: [],
        facts: '85 bpm · D major · no voice · full length · no clipping · smooth seam',
        fit: 0,
        waved: false,
        marked: false,
      }),
    )
    expect(s.container.querySelectorAll('.chip-warn')).toHaveLength(0)
    expect(s.text()).toBe('85 bpm · D major · no voice · full length · no clipping · smooth seam')
  })

  it('says faintly that a take waits or is measured, with no chip and no button', () => {
    for (const [measure, line] of [
      [{ state: 'waiting' }, 'Waiting to be measured.'],
      [{ state: 'measuring' }, 'Measuring…'],
    ] as const) {
      const s = show(take(measure))
      expect(s.text()).toBe(line)
      expect(s.container.querySelector('button')).toBeNull()
    }
  })

  it('shows nothing for a take with no measuring', () => {
    expect(show(take()).text()).toBe('')
  })

  it('says in red why measuring failed, with Measure again and no chip', async () => {
    const s = show(
      take({ state: 'failed', message: 'the measuring tool stopped with exit code 1' }),
    )
    expect(s.container.querySelector('.adopt-error')?.textContent).toBe(
      'This take couldn’t be measured: the measuring tool stopped with exit code 1.',
    )
    expect(s.container.querySelectorAll('.chip-warn')).toHaveLength(0)
    await s.click(s.button('Measure again'))
    expect(s.calls).toEqual([
      { url: '/api/music/tracks/hall/takes/hall.3.wav/measure', method: 'POST' },
    ])
  })

  it('Not a problem moves focus to Undo once the take reads as waved, and Undo moves it back', async () => {
    const s = show(take(marked()))
    await s.click(s.button('Not a problem'))
    expect(s.calls).toEqual([
      { url: '/api/music/tracks/hall/takes/hall.3.wav/wave', method: 'POST' },
    ])
    await s.draw(take(marked(true)))
    expect(s.text()).toContain(FACTS)
    expect(s.text()).toContain('You said this take is fine.')
    expect(s.container.querySelectorAll('.chip-warn')).toHaveLength(0)
    expect(document.activeElement).toBe(s.button('Undo'))
    await s.click(s.button('Undo'))
    expect(s.calls.at(-1)).toEqual({
      url: '/api/music/tracks/hall/takes/hall.3.wav/wave',
      method: 'DELETE',
    })
    await s.draw(take(marked()))
    expect(document.activeElement).toBe(s.button('Not a problem'))
    expect(s.container.querySelectorAll('.chip-warn')).toHaveLength(3)
  })
})

describe('the Order switch', () => {
  it('has two parts, the chosen one pressed, and keeps focus when pressed', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    cleanups.push(() => {
      act(() => root.unmount())
      container.remove()
    })
    const picks: string[] = []
    const draw = (order: 'number' | 'fit') =>
      act(() => root.render(createElement(OrderSwitch, { order, onChange: (o) => picks.push(o) })))
    await draw('number')
    const buttons = () => [...container.querySelectorAll('button')]
    expect(container.textContent).toBe('OrderBy numberBest fit first')
    expect(buttons().map((b) => b.getAttribute('aria-pressed'))).toEqual(['true', 'false'])
    const fit = buttons()[1]!
    fit.focus()
    await act(async () => fit.click())
    expect(picks).toEqual(['fit'])
    await draw('fit')
    expect(buttons().map((b) => b.getAttribute('aria-pressed'))).toEqual(['false', 'true'])
    expect(document.activeElement).toBe(fit)
  })
})

describe('a change to a take’s measure that cannot read a file (as-xiai)', () => {
  it('says the folder and why under the take', async () => {
    const s = show(take(marked()))
    globalThis.fetch = (async () =>
      Response.json(
        { error: { cause: 'permission denied', file: 'content-studio/cache/music-takes' } },
        { status: 500 },
      )) as unknown as typeof fetch
    await s.click(s.button('Not a problem'))
    expect(s.text()).toContain('content-studio/cache/music-takes: permission denied')
  })
})
