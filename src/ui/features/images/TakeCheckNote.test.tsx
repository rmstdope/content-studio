import { afterAll, afterEach, describe, expect, it } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import type { ImageTakeView } from '../../../core/imageTakes'
import type { CheckView } from '../../../core/takeChecks'
import { unregisterDom } from '../../../../test/dom'

// A DOM for this file only: React reads `window` when react-dom loads, so it is imported after.
GlobalRegistrator.register()
const { act, createElement } = await import('react')
const { createRoot } = await import('react-dom/client')
const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
const { TakeCheckNote } = await import('./TakeCheckNote')
const { TakeMarks } = await import('./TakeMarks')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const cleanups: (() => void)[] = []
const realFetch = globalThis.fetch
afterEach(() => {
  cleanups.splice(0).forEach((c) => c())
  globalThis.fetch = realFetch
})
afterAll(unregisterDom)

const take = (check?: CheckView): ImageTakeView => ({
  n: 3,
  width: 1024,
  height: 640,
  model: 'klein',
  earlier: false,
  isNew: false,
  look: 'ready',
  cropped: false,
  ...(check && { check }),
})

const found = (waved = false): CheckView => ({
  state: 'found',
  waved,
  finds: [
    { kind: 'lettering', text: 'THE INN' },
    { kind: 'frame' },
    { kind: 'fold' },
    { kind: 'missing', things: ['the egg', 'the feather', 'the rafter'] },
  ],
})

/** Draws the note and the thumb's marks of a take; `change` says what the page does with its next reading. */
function show(initial: ImageTakeView) {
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
  const draw = (now: ImageTakeView) =>
    act(() =>
      root.render(
        createElement(
          QueryClientProvider,
          { client },
          createElement('div', null, [
            createElement(TakeMarks, { key: 'marks', take: now, kind: 'thumb' }),
            createElement(TakeCheckNote, { key: 'note', id: 'inn', take: now }),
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

describe('the marks of the check on a take', () => {
  it('puts one amber chip per kind on the small take, the count for what is missing', () => {
    const s = show(take(found()))
    const chips = [...s.container.querySelectorAll('.chip-warn')].map((c) => c.textContent)
    expect(chips).toEqual(['lettering', 'frame', 'fold', 'missing 3'])
  })

  it('puts the chips after the take’s other marks', () => {
    const s = show({ ...take(found()), isNew: true })
    const chips = [...s.container.querySelectorAll('.chip')].map((c) => c.textContent)
    expect(chips[0]).toBe('new')
    expect(chips.slice(1)).toEqual(['lettering', 'frame', 'fold', 'missing 3'])
  })

  it('puts the chips last in the heading line', () => {
    const now = { ...take(found()), isNew: true }
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    cleanups.push(() => {
      act(() => root.unmount())
      container.remove()
    })
    act(() => root.render(createElement(TakeMarks, { take: now, kind: 'heading' })))
    const chips = [...container.querySelectorAll('.chip')].map((c) => c.textContent)
    expect(chips).toEqual(['new', 'lettering', 'frame', 'fold', 'missing 3'])
    expect(container.lastElementChild?.textContent).toBe('missing 3')
  })

  it('writes the note with a line for each find, in order, and the button with its hint', () => {
    const s = show(take(found()))
    expect(s.container.querySelector('.take-check b')?.textContent).toBe('The check found')
    expect([...s.container.querySelectorAll('.take-check li')].map((l) => l.textContent)).toEqual([
      'Lettering: “THE INN”.',
      'A frame or border round the picture.',
      'A fold down the middle, like an open book.',
      'Missing from the description: the egg, the feather and the rafter.',
    ])
    expect(s.button('Not a problem')).toBeTruthy()
    expect(s.text()).toContain('The mark goes away for this take.')
  })

  it('says only that there is lettering when it cannot be read', () => {
    const s = show(
      take({ state: 'found', waved: false, finds: [{ kind: 'lettering', text: null }] }),
    )
    expect(s.container.querySelector('.take-check li')?.textContent).toBe(
      'Lettering on the picture.',
    )
  })

  it('shows no chip and a faint line while waiting, checking or with nothing found', () => {
    const cases: [CheckView, string][] = [
      [{ state: 'waiting' }, 'Waiting to be checked.'],
      [{ state: 'checking' }, 'Checking…'],
      [{ state: 'found', waved: false, finds: [] }, 'The check found nothing.'],
    ]
    for (const [check, line] of cases) {
      const s = show(take(check))
      expect(s.container.querySelectorAll('.chip-warn')).toHaveLength(0)
      expect(s.container.querySelector('.take-check')?.textContent).toBe(line)
      expect(s.container.querySelector('button')).toBeNull()
    }
  })

  it('shows nothing for a take with no check', () => {
    const s = show(take())
    expect(s.container.querySelector('.take-check')).toBeNull()
  })

  it('Not a problem asks the server and moves focus to Undo once the take reads as waved; Undo moves it back', async () => {
    const s = show(take(found()))
    await s.click(s.button('Not a problem'))
    expect(s.calls).toEqual([{ url: '/api/images/inn/takes/3/wave', method: 'POST' }])
    await s.draw(take(found(true)))
    expect(s.text()).toContain('You said this take is fine.')
    expect(s.container.querySelectorAll('.chip-warn')).toHaveLength(0)
    expect(document.activeElement).toBe(s.button('Undo'))
    await s.click(s.button('Undo'))
    expect(s.calls.at(-1)).toEqual({ url: '/api/images/inn/takes/3/wave', method: 'DELETE' })
    await s.draw(take(found()))
    expect(document.activeElement).toBe(s.button('Not a problem'))
    expect(s.container.querySelectorAll('.chip-warn')).toHaveLength(4)
  })

  it('says in red why a check failed, with Check again, and no chip', async () => {
    const s = show(
      take({ state: 'failed', message: 'the checking model stopped with exit code 1' }),
    )
    expect(s.container.querySelector('.adopt-error')?.textContent).toBe(
      'This take couldn’t be checked: the checking model stopped with exit code 1.',
    )
    expect(s.container.querySelectorAll('.chip-warn')).toHaveLength(0)
    await s.click(s.button('Check again'))
    expect(s.calls).toEqual([{ url: '/api/images/inn/takes/3/check', method: 'POST' }])
  })
})
