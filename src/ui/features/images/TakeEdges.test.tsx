import { afterAll, afterEach, describe, expect, it } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import type { ImageTakeView } from '../../../core/imageTakes'
import { unregisterDom } from '../../../../test/dom'

// A DOM for this file only: React reads `window` when react-dom loads, so it is imported after.
GlobalRegistrator.register()
const { act, createElement } = await import('react')
const { createRoot } = await import('react-dom/client')
const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
const { TakeCaption, GameEdge, useEdgesPress } = await import('./TakeEdges')

/** The caption with its press, as `TakePicture` holds them. */
function Caption(props: Omit<Parameters<typeof TakeCaption>[0], 'edges'>) {
  const edges = useEdgesPress('inn', props.take)
  return createElement(TakeCaption, { ...props, edges })
}

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const cleanups: (() => void)[] = []
const realFetch = globalThis.fetch
afterEach(() => {
  cleanups.splice(0).forEach((c) => c())
  globalThis.fetch = realFetch
})
afterAll(unregisterDom)

const window = { x: 40, y: 30, width: 944, height: 580 }
const take = (state?: 'cut' | 'kept'): ImageTakeView => ({
  n: 2,
  width: 1024,
  height: 640,
  model: 'klein',
  earlier: false,
  isNew: false,
  look: 'ready',
  cropped: false,
  ...(state && { edges: { state, window } }),
})

function show(
  now: ImageTakeView,
  showing: 'game' | 'model',
  answer: unknown = { ok: true },
  edge = false,
) {
  const calls: { url: string; method: string; body: unknown }[] = []
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    calls.push({
      url: String(url),
      method: init?.method ?? 'GET',
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    })
    return Response.json(answer, { status: answer && (answer as { ok: boolean }).ok ? 200 : 409 })
  }) as typeof fetch
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  cleanups.push(() => {
    act(() => root.unmount())
    container.remove()
  })
  const text = '1920 × 1080'
  act(() =>
    root.render(
      createElement(
        QueryClientProvider,
        { client },
        edge
          ? createElement(GameEdge, {
              take: now,
              game: { width: 1920, height: 1080 },
              children: createElement('img'),
            })
          : createElement(Caption, { take: now, text, showing, row: {} }),
      ),
    ),
  )
  const button = () => container.querySelector('button')
  const click = () =>
    act(async () => {
      button()!.click()
      await new Promise((resolve) => setTimeout(resolve, 10))
    })
  return { container, calls, button, click }
}

describe('the line under a take with worn edges', () => {
  it('shows the size alone, and no button, for a take without a rim', () => {
    const s = show(take(), 'game')
    expect(s.container.textContent).toBe('1920 × 1080')
    expect(s.button()).toBeNull()
  })

  it('says the edges are cut off with Keep the edges, and kept with Cut them off', () => {
    const cut = show(take('cut'), 'game')
    expect(cut.container.textContent).toBe('1920 × 1080 · Worn edges cut offKeep the edges')
    const kept = show(take('kept'), 'game')
    expect(kept.container.textContent).toBe('1920 × 1080 · Worn edges keptCut them off')
  })

  it("names the dashed line on the model's picture", () => {
    const s = show(take('cut'), 'model')
    expect(s.container.textContent).toBe(
      "1920 × 1080 · The dashed line is the game's edgeKeep the edges",
    )
  })

  it("shows the size alone on the model's picture of a take whose edges were kept", () => {
    const s = show(take('kept'), 'model')
    expect(s.container.textContent).toBe('1920 × 1080')
    expect(s.button()).toBeNull()
  })

  it('presses Keep the edges: asks the server, keeps focus on the button', async () => {
    const s = show(take('cut'), 'game')
    s.button()!.focus()
    await s.click()
    expect(s.calls[0]).toEqual({
      url: '/api/images/inn/takes/2/edges',
      method: 'PUT',
      body: { kept: true },
    })
    expect(document.activeElement).toBe(s.button())
  })

  it('cuts them off again with kept: false', async () => {
    const s = show(take('kept'), 'game')
    await s.click()
    expect(s.calls[0]!.body).toEqual({ kept: false })
  })

  it('says why in red when the press could not be carried out', async () => {
    const sentence = "The edges could not be put back: the take's picture is missing."
    const s = show(take('cut'), 'game', { ok: false, message: sentence })
    await s.click()
    expect(s.container.querySelector('[role="alert"]')?.textContent).toBe(sentence)
  })
})

describe("the game's edge on the model's picture", () => {
  it('is a dashed box over the picture, in fractions of it, for a cut take only', () => {
    const s = show(take('cut'), 'model', undefined, true)
    const line = s.container.querySelector<HTMLElement>('[data-testid="game-edge"]')!
    expect(line.style.left).toBe(`${(40 / 1024) * 100}%`)
    expect(line.style.width).toBe(`${(944 / 1024) * 100}%`)
    expect(
      show(take('kept'), 'model', undefined, true).container.querySelector('.image-edge-line'),
    ).toBeNull()
    expect(
      show(take(), 'model', undefined, true).container.querySelector('.image-edge-line'),
    ).toBeNull()
  })
})
