import { afterAll, afterEach, describe, expect, it } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import type { EffectRow } from '../../../core/effects'
import type { EffectTakesView, EffectTakeView } from '../../../core/effectTakes'
import type { MatchView } from '../../../core/effectMatch'
import { installFakeWebAudio } from '../../../../test/fakeWebAudio'
import { chosenAmong, type Marked } from '../../../../test/chosen'
import { unregisterDom } from '../../../../test/dom'

GlobalRegistrator.register()
const { act, createElement } = await import('react')
const { createRoot } = await import('react-dom/client')
const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
const { EffectTakesPanel } = await import('./EffectTakesPanel')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
installFakeWebAudio()

const realFetch = globalThis.fetch
const cleanups: (() => void)[] = []
afterEach(() => {
  globalThis.fetch = realFetch
  cleanups.splice(0).forEach((c) => c())
})
afterAll(unregisterDom)

const take = (
  n: number,
  match?: MatchView,
  over: Partial<EffectTakeView> = {},
): Marked<EffectTakeView> => ({
  n,
  file: `0123456789abcdef.${n}.wav`,
  seconds: 1.4,
  peaks: [0.2, 0.8, 0.5],
  chosen: false,
  model: 'Stable Audio 3 Small SFX',
  loops: false,
  quietAt: null,
  level: 1,
  peak: 0.5,
  ...(match && { match }),
  ...over,
})
const scored = (score: number): MatchView => ({ state: 'scored', score })
const view = (over: Partial<EffectTakesView> = {}): EffectTakesView => ({
  ok: true,
  canMake: true,
  projectModel: 'small-sfx',
  uv: true,
  matching: true,
  models: [
    { id: 'small-sfx', download: 'whole', failed: false },
    { id: 'open-1', download: 'whole', failed: false },
  ],
  takes: [],
  making: [],
  failed: [],
  busy: false,
  chosen: chosenAmong(over.takes ?? []),
  ...over,
})
const row: EffectRow = {
  id: 'chest-open',
  name: 'Chest open',
  description: 'a chest opens',
  gameDescription: 'a chest opens',
  seconds: 2,
  loops: false,
  changedHere: false,
  gameChanged: false,
  status: 'none-yet',
  current: { kind: 'nothing' },
  changed: [],
  changes: [],
}

function render(
  data: EffectTakesView,
  answer: (url: string) => Response = () => Response.json({ ok: true }),
  queries: { enabled: boolean; staleTime?: number } = { enabled: false },
) {
  globalThis.fetch = ((url: string) => Promise.resolve(answer(String(url)))) as typeof fetch
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, ...queries } } })
  client.setQueryData(['effect-takes', row.id], data)
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  cleanups.push(() => {
    act(() => root.unmount())
    container.remove()
  })
  const draw = () =>
    root.render(
      createElement(QueryClientProvider, { client }, createElement(EffectTakesPanel, { row })),
    )
  act(() => draw())
  const update = (next: EffectTakesView) =>
    act(() => {
      client.setQueryData(['effect-takes', row.id], next)
      draw()
    })
  const text = () => container.textContent!.replace(/\s+/g, ' ')
  const names = () =>
    [...container.querySelectorAll('.take b.grow')].map((b) => b.textContent!.replace('Take ', ''))
  return { container, text, names, update }
}

/** Twelve takes made, four asked for; take n scores n/30 so a higher number is closer. */
const twelve = () => Array.from({ length: 12 }, (_, i) => take(i + 1, scored((i + 1) / 30)))

describe('takes put in order by the matching model', () => {
  it('shows the best four, best first, with a best match chip and a fold for the rest', () => {
    const { names, text, container } = render(view({ takes: twelve(), asked: 4, batches: 1 }))
    expect(names()).toEqual(['12', '11', '10', '9'])
    expect(text()).toContain('Made 12. The 4 closest to the description are first.')
    expect(container.querySelectorAll('.chip-ok')).toHaveLength(1)
    expect(container.querySelector('.take .chip-ok')!.textContent).toBe('best match')
    expect(text()).toContain('▸ 8 more takes, further from the description')
  })

  it('says close, fair or far with a bar on each take', () => {
    const takes = [take(1, scored(0.4)), take(2, scored(0.35)), take(3, scored(0.05))]
    const { container } = render(view({ takes, asked: 4, batches: 1 }))
    const words = [...container.querySelectorAll('.match-word')].map((w) => w.textContent)
    expect(words).toEqual(['close', 'fair', 'far'])
    expect(container.querySelectorAll('.match-bar')).toHaveLength(3)
  })

  it('opens the fold in place, in order, and closes it again; the fold keeps the focus', async () => {
    const { container, names, text } = render(view({ takes: twelve(), asked: 4, batches: 1 }))
    const fold = container.querySelector<HTMLButtonElement>('.takes-fold')!
    expect(fold.getAttribute('aria-expanded')).toBe('false')
    await act(async () => fold.focus())
    await act(async () => fold.click())
    expect(names()).toEqual(['12', '11', '10', '9', '8', '7', '6', '5', '4', '3', '2', '1'])
    expect(text()).toContain('▾ 8 more takes, further from the description')
    expect(document.activeElement).toBe(fold)
    await act(async () => fold.click())
    expect(names()).toHaveLength(4)
  })

  it('has no fold when fewer takes were made than asked', () => {
    const { container, text } = render(
      view({ takes: [take(1, scored(0.2)), take(2, scored(0.4))], asked: 4, batches: 1 }),
    )
    expect(container.querySelector('.takes-fold')).toBeNull()
    expect(text()).toContain('Made 2. The closest to the description is first.')
  })

  it('says how many takes were made, not how many are left to list', () => {
    const takes = twelve().slice(2)
    const { text } = render(view({ takes, made: 12, asked: 4, batches: 1 }))
    expect(text()).toContain('Made 12. The 4 closest to the description are first.')
  })

  it('counts the takes of this run while more are being made, after a drop', () => {
    const takes = twelve().slice(0, 2)
    const making = [13, 14].map((n) => ({
      n,
      state: 'waiting' as const,
      elapsed: 0,
      expected: 2,
      model: 'Stable Audio 3 Small SFX',
    }))
    const first = view({ takes, made: 12, asked: 4, batches: 1 })
    const { text, update } = render(first)
    update(view({ takes, made: 12, making, asked: 6, batches: 2 }))
    update(view({ takes: takes.slice(1), made: 13, making: making.slice(1), asked: 6 }))
    expect(text()).toContain('Making 2 takes · 1 made')
  })

  it('counts only the listed takes in a run found already going, not the dropped ones', () => {
    const making = [13, 14].map((n) => ({
      n,
      state: 'waiting' as const,
      elapsed: 0,
      expected: 2,
      model: 'Stable Audio 3 Small SFX',
    }))
    const takes = twelve().slice(0, 2)
    const { text } = render(view({ takes, made: 12, making, asked: 6, batches: 2 }))
    expect(text()).toContain('Making 4 takes · 2 made')
  })

  it('counts the batches when there were more than one', () => {
    const { text } = render(view({ takes: twelve(), asked: 8, batches: 2 }))
    expect(text()).toContain(
      '8 takes asked for, 12 made. The 8 closest to the description are first.',
    )
  })

  it('puts a take being compared at the end of the shown, and a failed one last in the fold', async () => {
    const takes = [
      ...twelve().slice(0, 5),
      take(13, { state: 'comparing' }),
      take(14, { state: 'failed' }),
    ]
    const { names, text, container } = render(view({ takes, asked: 4, batches: 1 }))
    expect(names()).toEqual(['5', '4', '3', '2', '13'])
    expect(text()).toContain('comparing…')
    expect(text()).toContain('▸ 2 more takes')
    await act(async () => container.querySelector<HTMLButtonElement>('.takes-fold')!.click())
    expect(names().at(-1)).toBe('14')
    expect(text()).toContain('couldn’t be compared')
  })

  it('moves a take that comes in to its place, and keeps the fold open', async () => {
    const first = view({ takes: twelve().slice(0, 6), asked: 4, batches: 1 })
    const { names, container, update } = render(first)
    await act(async () => container.querySelector<HTMLButtonElement>('.takes-fold')!.click())
    update(view({ takes: [...first.takes, take(7, scored(0.9))], asked: 4, batches: 1 }))
    expect(names()[0]).toBe('7')
    expect(container.querySelector('.takes-fold')!.getAttribute('aria-expanded')).toBe('true')
  })

  it('says how many are made so far while takes are being made, with two dashed cards at most', () => {
    const making = [3, 4, 5].map((n) => ({
      n,
      state: 'waiting' as const,
      elapsed: 0,
      expected: 2,
      model: 'Stable Audio 3 Small SFX',
    }))
    const { text, container } = render(
      view({ takes: twelve().slice(0, 2), making, asked: 4, batches: 1 }),
    )
    expect(text()).toContain(
      'Making 5 takes · 2 made, about 6 s left. The best so far are first; the order changes as takes come in.',
    )
    expect(container.querySelectorAll('.take-making')).toHaveLength(2)
    expect(text()).toContain('… and 1 more waiting')
  })

  it('adds that it was put in order again when a take was made from other words', () => {
    const takes = twelve().map((t) => (t.n === 3 ? { ...t, earlier: true } : t))
    const { text } = render(view({ takes, asked: 4, batches: 1 }))
    expect(text()).toContain('Put in order again for the new description.')
  })

  it('says what Small SFX makes in the count menu, and Open 1.0 as today', () => {
    const { container } = render(view())
    const menu = container.querySelector<HTMLSelectElement>(
      'select[aria-label="Number of new takes"]',
    )!
    expect([...menu.options].map((o) => o.textContent).slice(0, 4)).toEqual([
      '1 take · makes 3, about 6 s',
      '2 takes · makes 6, about 12 s',
      '3 takes · makes 9, about 20 s',
      '4 takes · makes 12, about 25 s',
    ])
    expect(menu.options[7]!.textContent).toBe('8 takes · makes 24, about 50 s')
    expect(container.textContent).toContain('Make 4 takes')
  })

  it('without the matching model: takes as made, no word, no fold, an amber line and Open Setup', () => {
    const takes = [take(1), take(2), take(3), take(4), take(5)]
    const { names, container, text } = render(
      view({
        takes,
        asked: 4,
        batches: 1,
        matching: false,
        matcher: { ok: false, message: 'not here' },
      }),
    )
    expect(names()).toEqual(['1', '2', '3', '4', '5'])
    expect(container.querySelector('.match-mark')).toBeNull()
    expect(container.querySelector('.takes-fold')).toBeNull()
    expect(container.querySelector('.chip-ok')).toBeNull()
    expect(text()).toContain(
      'Takes aren’t put in order: the model that compares a sound with its description isn’t on this computer.',
    )
    expect(text()).toContain('Open Setup')
    // Amber text, not the red box of something that failed.
    const line = container.querySelector('.match-missing')!
    expect(line.classList.contains('takes-missing')).toBe(true)
    expect(container.querySelector('.errbox')).toBeNull()
    const menu = container.querySelector<HTMLSelectElement>(
      'select[aria-label="Number of new takes"]',
    )!
    expect(menu.options[3]!.textContent).toBe('4 takes')
  })

  it('sends the focus to the Make button after Drop, and the next best comes up', async () => {
    const { container, names, update, text } = render(
      view({ takes: twelve(), asked: 4, batches: 1 }),
    )
    const drop = [...container.querySelectorAll('button')].find((b) => b.textContent === 'Drop')!
    await act(async () => drop.click())
    await act(async () => void (await new Promise((r) => setTimeout(r, 5))))
    update(view({ takes: twelve().filter((t) => t.n !== 12), asked: 4, batches: 1 }))
    expect(names()).toEqual(['11', '10', '9', '8'])
    expect(text()).toContain('▸ 7 more takes')
    expect(document.activeElement?.textContent).toBe('Make 4 more takes')
  })

  it('asks again while a take is compared though nothing is being made, then stops', async () => {
    const done = view({ takes: [take(1, scored(0.4))], asked: 4, batches: 1 })
    let asked = 0
    const { text } = render(
      view({ takes: [take(1, { state: 'comparing' })], asked: 4, batches: 1, busy: true }),
      (url) => {
        if (!url.endsWith('/takes')) return Response.json({ ok: false, problems: [] })
        asked++
        return Response.json(done)
      },
      // Fresh on arrival, so only the polling asks again.
      { enabled: true, staleTime: Infinity },
    )
    const pause = (ms: number) =>
      act(async () => void (await new Promise((r) => setTimeout(r, ms))))
    // Waits for the answer rather than a set time, which a loaded machine can overrun.
    for (let i = 0; i < 100 && text().includes('comparing…'); i++) await pause(100)
    expect(text()).not.toContain('comparing…')
    expect(text()).toContain('close')
    await pause(1300)
    expect(asked).toBe(1)
  })
})
