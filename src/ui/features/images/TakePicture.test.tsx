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
const { takeSource } = await import('./patchPictures')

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
function show(
  first: ImageTakeView,
  current = false,
  of: ImageRow = row,
  showing: 'model' | 'game' = 'game',
) {
  // The answer of each press, oldest first.
  const answers: ((body: object) => void)[] = []
  globalThis.fetch = (() =>
    new Promise<Response>((resolve) => {
      answers.push((body) => resolve(Response.json(body)))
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
            row: of,
            lookError: null,
            showing,
            current,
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
    answer: async (press = 0, body: object = { ok: true }) => {
      answers[press]!(body)
      await tick()
    },
  }
}

describe("a take's address once the game renames the picture (as-lnbi)", () => {
  it('differs for a JPEG name, so the browser asks again', () => {
    const jpeg = { ...row, gameFile: { file: 'steam/icon.jpg', exists: true } } as ImageRow
    for (const current of [false, true]) {
      const at = (of: ImageRow) => gameSource('inn', take(2), of, null, current)
      expect(at(jpeg)).not.toBe(at(row))
    }
    expect(takeSource('inn', 2, true, 'k', false, true)).not.toBe(
      takeSource('inn', 2, true, 'k', false),
    )
  })
})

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

  it('keeps what is on the way, and why it failed, for each take pressed', async () => {
    const s = show(take(2, 'cut'))
    await s.press()
    s.render(take(3, 'cut'))
    await s.press()
    s.render(take(2, 'cut'))
    expect(s.picture()).toBeNull()
    expect(s.button().getAttribute('aria-disabled')).toBe('true')
    const message = "The edges could not be put back: the take's picture is missing."
    await s.answer(0, { ok: false, message })
    expect(s.container.querySelector('[role="alert"]')?.textContent).toBe(message)
    expect(s.picture()).not.toBeNull()
  })

  it('shows the chosen take at its new address once the press is answered', async () => {
    const s = show(take(2, 'cut'), true)
    const before = s.picture()!.getAttribute('src')
    await s.press()
    expect(s.picture()).toBeNull()
    await s.answer()
    s.render(take(2, 'kept'))
    expect(s.picture()!.getAttribute('src')).not.toBe(before)
  })
})

describe('the caption of a picture the game gets as a JPEG (as-lnbi)', () => {
  const jpeg = { ...row, gameFile: { file: 'steam/icon.JPG', exists: false } } as ImageRow
  const png = { ...row, gameFile: { file: 'steam/icon.png', exists: false } } as ImageRow
  const caption = (of: ImageRow, showing: 'model' | 'game', state?: 'cut') =>
    show(take(1, state), false, of, showing).container.querySelector('.look-side')!.textContent

  it('says JPEG after the game’s size, before what follows about worn edges', () => {
    expect(caption(jpeg, 'game')).toContain('1920 × 1080 · JPEG')
    expect(caption(jpeg, 'game', 'cut')).toContain('1920 × 1080 · JPEG · Worn edges cut off')
  })

  it('says nothing of it for the model’s picture or a PNG', () => {
    expect(caption(jpeg, 'model')).not.toContain('JPEG')
    expect(caption(png, 'game')).not.toContain('JPEG')
    expect(caption(row, 'game')).not.toContain('JPEG')
  })
})
