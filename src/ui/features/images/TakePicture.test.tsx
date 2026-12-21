import { afterAll, afterEach, describe, expect, it } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import type { ImageRow } from '../../../core/images'
import type { ImageTakeView } from '../../../core/imageTakes'
import { unregisterDom } from '../../../../test/dom'

// A DOM for this file only: React reads `window` when react-dom loads, so it is imported after.
GlobalRegistrator.register()
const { act, createElement } = await import('react')
const { createRoot } = await import('react-dom/client')
const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
const { TakePicture, gameSource } = await import('./TakePicture')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const cleanups: (() => void)[] = []
const realFetch = globalThis.fetch
afterEach(() => {
  cleanups.splice(0).forEach((c) => c())
  globalThis.fetch = realFetch
})
afterAll(unregisterDom)

const row = {
  width: 1920,
  height: 1080,
  look: { key: 'k' },
  looksOld: false,
} as unknown as ImageRow
const take = (n: number, state?: 'cut' | 'kept'): ImageTakeView => ({
  n,
  width: 1024,
  height: 640,
  model: 'klein',
  earlier: false,
  isNew: false,
  look: 'ready',
  cropped: false,
  ...(state && { edges: { state, window: { x: 40, y: 30, width: 944, height: 580 } } }),
})

/** A take's picture whose press is answered only when `answer` is called. */
function show(first: ImageTakeView) {
  let answer = () => {}
  globalThis.fetch = (() =>
    new Promise<Response>((resolve) => {
      answer = () => resolve(Response.json({ ok: true }))
    })) as unknown as typeof fetch
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  cleanups.push(() => {
    act(() => root.unmount())
    container.remove()
  })
  const render = (now: ImageTakeView) =>
    act(() =>
      root.render(
        createElement(
          QueryClientProvider,
          { client },
          createElement(TakePicture, {
            id: 'inn',
            take: now,
            row,
            lookError: null,
            showing: 'game',
          }),
        ),
      ),
    )
  render(first)
  const tick = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 10)))
  return {
    container,
    render,
    picture: () => container.querySelector('img'),
    button: () => container.querySelector('button')!,
    press: async () => {
      act(() => container.querySelector('button')!.click())
      await tick()
    },
    answer: async () => {
      answer()
      await tick()
    },
  }
}

describe("a take's picture while its worn edges are put back or cut off (as-ytjr)", () => {
  it('has another address once the edges are kept, so the browser asks again', () => {
    for (const current of [false, true]) {
      const at = (state: 'cut' | 'kept') => gameSource('inn', take(2, state), row, null, current)
      expect(at('cut')).not.toBe(at('kept'))
    }
  })

  it("says it is bringing it to the game's look in the picture's place until the press is answered", async () => {
    const s = show(take(2, 'cut'))
    await s.press()
    expect(s.picture()).toBeNull()
    expect(s.container.querySelector('.look-empty')?.textContent).toBe(
      "Bringing to the game's look…",
    )
    expect(s.container.textContent).toContain('Worn edges cut off')
    expect(s.button().getAttribute('aria-disabled')).toBe('true')
    await s.answer()
    expect(s.picture()).not.toBeNull()
    expect(s.button().getAttribute('aria-disabled')).toBeNull()
  })

  it('does not say so of another take compared meanwhile', async () => {
    const s = show(take(2, 'cut'))
    await s.press()
    s.render(take(3, 'cut'))
    expect(s.picture()).not.toBeNull()
    expect(s.button().getAttribute('aria-disabled')).toBeNull()
  })
})
