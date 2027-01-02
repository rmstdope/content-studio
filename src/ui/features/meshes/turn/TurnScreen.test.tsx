import { afterAll, afterEach, describe, expect, it } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import type { Turn } from '../../../../core/meshTurn'
import { unregisterDom } from '../../../../../test/dom'
import type { LoadedMesh, TurnKit } from './kit'

// A DOM for this file only: React reads `window` when react-dom loads, so it is imported after.
GlobalRegistrator.register()
const { act, createElement } = await import('react')
const { createRoot } = await import('react-dom/client')
const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
const { TurnScreen } = await import('./TurnScreen')
const { TurnKitContext } = await import('./kit')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const cleanups: (() => void)[] = []
afterEach(() => cleanups.splice(0).forEach((c) => c()))
afterAll(unregisterDom)

const wait = () => act(async () => void (await new Promise((r) => setTimeout(r, 10))))

/** A kit whose meshes are got ready when the test says. */
function fakeKit({ supported = true } = {}) {
  const asked: string[] = []
  const waiting = new Map<string, { done: () => void; fail: () => void }>()
  const drawn: Turn[] = []
  const state = { supported }
  const kit: TurnKit = {
    supported: () => state.supported,
    load: (url) => {
      asked.push(url)
      return new Promise((resolve, reject) => {
        waiting.set(url, {
          done: () => resolve({ url } as unknown as LoadedMesh),
          fail: () => reject(new Error('unreadable')),
        })
      })
    },
    renderer: () => ({
      show: () => {},
      move: () => {},
      draw: (turn) => void drawn.push(turn),
      dispose: () => {},
    }),
  }
  const url = (n: number) => `/api/meshes/oak-chest/takes/mesh/${n}/model`
  const ready = async (n: number) => {
    waiting.get(url(n))!.done()
    await wait()
  }
  const fail = async (n: number) => {
    waiting.get(url(n))!.fail()
    await wait()
  }
  return { kit, asked, drawn, state, ready, fail }
}

async function open({
  takes = [1, 2, 3],
  from = { n: 3, view: 0 },
  inGame = 1 as number | null,
  refused = [2],
  supported = true,
  old = [] as number[],
} = {}) {
  const fake = fakeKit({ supported })
  const closed: number[] = []
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  cleanups.push(() => {
    act(() => root.unmount())
    container.remove()
  })
  const client = new QueryClient()
  act(() =>
    root.render(
      createElement(
        QueryClientProvider,
        { client },
        createElement(
          TurnKitContext.Provider,
          { value: fake.kit },
          createElement(TurnScreen, {
            id: 'oak-chest',
            takes,
            from,
            inGame,
            refused,
            old,
            onLook: () => {},
            onClose: (n: number) => void closed.push(n),
          }),
        ),
      ),
    ),
  )
  await wait()
  const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')!
  const text = () => dialog().textContent!.replace(/\s+/g, ' ')
  const title = () => dialog().querySelector('[aria-live] strong')!.textContent
  const key = async (name: string, shiftKey = false) => {
    act(() => {
      const target = dialog().contains(document.activeElement) ? document.activeElement! : dialog()
      target.dispatchEvent(
        new window.KeyboardEvent('keydown', { key: name, shiftKey, bubbles: true }),
      )
    })
    await wait()
  }
  const button = (label: string) =>
    [...dialog().querySelectorAll('button')].find(
      (b) => (b.getAttribute('aria-label') ?? b.textContent) === label,
    )!
  const press = async (label: string) => {
    act(() => button(label).click())
    await wait()
  }
  const pressed = () =>
    [...dialog().querySelectorAll('[aria-pressed="true"]')].map((b) => b.textContent)
  const stage = () => dialog().querySelector<HTMLElement>('.mesh-turn-stage')!
  const pointer = (type: string, on: Element, x = 0, y = 0, button = 0, buttons = 1) =>
    act(() => {
      on.dispatchEvent(
        new window.PointerEvent(type, {
          bubbles: true,
          clientX: x,
          clientY: y,
          pointerId: 1,
          button,
          buttons,
        }),
      )
    })
  const click = async (on: Element) => {
    pointer('pointerdown', on)
    pointer('pointerup', on)
    act(() => (on as HTMLElement).click())
    await wait()
  }
  const drag = async (x: number, y: number) => {
    pointer('pointerdown', stage(), 100, 100)
    pointer('pointermove', stage(), 100 + x, 100 + y)
    pointer('pointerup', stage(), 100 + x, 100 + y)
    await wait()
  }
  const wheel = async (deltaY: number) => {
    act(() => {
      stage().dispatchEvent(
        new window.WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY }),
      )
    })
    await wait()
  }
  return {
    ...fake,
    closed,
    dialog,
    text,
    title,
    key,
    button,
    press,
    pressed,
    stage,
    pointer,
    click,
    drag,
    wheel,
  }
}

describe('a mesh take full screen', () => {
  it('opens on the still view that was pressed, with focus on the screen itself', async () => {
    const view = await open({ from: { n: 3, view: 1 } })
    expect(view.title()).toBe('Take 3 · Left')
    expect(view.pressed()).toEqual(['Left'])
    expect(document.activeElement).toBe(view.dialog())
    expect(view.dialog().querySelector('[role="group"]')!.getAttribute('aria-label')).toBe('Views')
    expect(view.dialog().querySelector('.mesh-view')).not.toBeNull()
    expect(view.text()).toContain('Getting it ready to turn…')
    expect(view.text()).toContain('← → takes · ↑ ↓ views · Esc back')
    expect(view.text()).not.toContain('Drag to turn')
  })

  it('does not turn until it is ready, then does, and no view is highlighted', async () => {
    const view = await open()
    await view.drag(50, 0)
    await view.wheel(-100)
    await view.ready(3)
    expect(view.drawn.at(-1)).toMatchObject({ view: 0, zoom: 1 })
    expect(view.text()).toContain('Drag to turn, or Shift and the arrows · Scroll to zoom, or + −')
    expect(view.text()).not.toContain('Getting it ready')
    await view.drag(50, 0)
    expect(view.drawn.at(-1)!.azimuth).toBeLessThan(0)
    expect(view.title()).toBe('Take 3')
    expect(view.pressed()).toEqual([])
  })

  it('turns only with the main button held', async () => {
    const view = await open()
    await view.ready(3)
    const still = view.drawn.at(-1)
    // A right press: its context menu may swallow the release.
    view.pointer('pointerdown', view.stage(), 100, 100, 2, 2)
    view.pointer('pointermove', view.stage(), 160, 100, -1, 2)
    // A press whose release never came: the next move has no button down.
    view.pointer('pointerdown', view.stage(), 100, 100)
    view.pointer('pointermove', view.stage(), 160, 100, -1, 0)
    view.pointer('pointermove', view.stage(), 220, 100, -1, 1)
    await wait()
    expect(view.drawn.at(-1)).toEqual(still!)
  })

  it('keeps saying so for every take once the browser drops the drawing, until tried again', async () => {
    const view = await open()
    await view.ready(3)
    const dropped = view.dialog().querySelector('canvas')!
    act(() => void dropped.dispatchEvent(new window.Event('webglcontextlost')))
    await wait()
    await view.key('ArrowRight')
    await view.ready(1)
    expect(view.text()).toContain('Take 1 could not be turned. This browser cannot show 3D.')
    await view.press('Try again')
    expect(view.text()).not.toContain('could not be turned')
    expect(view.dialog().querySelector('canvas')).not.toBe(dropped)
  })

  it('hides the still from a screen reader once the mesh is there', async () => {
    const view = await open()
    const still = () => view.dialog().querySelector('.mesh-view')!.closest('[aria-hidden="true"]')
    expect(still()).toBeNull()
    await view.ready(3)
    expect(still()).not.toBeNull()
  })

  it('zooms with the wheel and the keys, and a view button shows the whole mesh again', async () => {
    const view = await open()
    await view.ready(3)
    await view.wheel(-400)
    expect(view.drawn.at(-1)!.zoom).toBeGreaterThan(2)
    await view.key('+')
    await view.key('-')
    await view.key('ArrowRight', true)
    expect(view.title()).toBe('Take 3')
    await view.press('Back')
    expect(view.drawn.at(-1)).toMatchObject({ zoom: 1, view: 2 })
    expect(view.title()).toBe('Take 3 · Back')
  })

  it('shows the other takes from the same angle, and says which is in the game', async () => {
    const view = await open()
    await view.ready(3)
    // Dragged left, to nearly the left side.
    await view.drag(-130, 0)
    await view.wheel(-200)
    const turned = view.drawn.at(-1)!
    await view.key('ArrowRight')
    // Take 1 is not ready: its nearest still view, the whole of it.
    expect(view.title()).toBe('Take 1 · In the game · Left')
    await view.ready(1)
    expect(view.title()).toBe('Take 1 · In the game')
    expect(view.drawn.at(-1)).toEqual(turned)
    // A take got ready before turns at once.
    await view.key('ArrowLeft')
    expect(view.title()).toBe('Take 3')
    expect(view.asked).toHaveLength(2)
    await view.key('ArrowLeft')
    expect(view.text()).toContain('Does not match its picture')
  })

  it('steps through the views from the one nearest a turned mesh', async () => {
    const view = await open()
    await view.ready(3)
    await view.key('ArrowDown')
    expect(view.title()).toBe('Take 3 · Left')
    await view.key('ArrowUp')
    await view.key('ArrowUp')
    expect(view.title()).toBe('Take 3 · Three-quarter')
  })

  it('says why a take cannot be turned, keeps its views, and tries again', async () => {
    const view = await open()
    await view.fail(3)
    const said = view.dialog().querySelector('[role="status"]')!.textContent!
    expect(said).toContain('Take 3 could not be turned.')
    expect(said).toContain('The mesh file could not be read.')
    expect(said).toContain('You can still look at its four views.')
    expect(view.text()).not.toContain('Getting it ready')
    await view.press('Left')
    expect(view.title()).toBe('Take 3 · Left')
    // Away and back: it is got ready again only when asked.
    await view.key('ArrowLeft')
    await view.key('ArrowRight')
    expect(view.asked.filter((url) => url.includes('/3/'))).toHaveLength(1)
    expect(view.text()).toContain('Take 3 could not be turned.')
    await view.press('Try again')
    expect(view.text()).toContain('Getting it ready to turn…')
    expect(document.activeElement).toBe(view.dialog())
    await view.ready(3)
    expect(view.drawn.at(-1)).toMatchObject({ view: 1 })
  })

  it('says the browser cannot show 3D', async () => {
    const view = await open({ supported: false })
    expect(view.text()).toContain('Take 3 could not be turned. This browser cannot show 3D.')
    expect(view.asked).toEqual([])
    view.state.supported = true
    await view.press('Try again')
    expect(view.asked).toHaveLength(1)
  })

  it('says nothing about takes when there is only one', async () => {
    const view = await open({ takes: [1], from: { n: 1, view: 0 }, refused: [] })
    expect(view.text()).toContain('↑ ↓ views · Esc back')
    expect(view.text()).not.toContain('takes')
  })

  it('goes back with ✕, Esc, F or a press outside the grey square', async () => {
    const view = await open()
    await view.press('Close')
    await view.key('Escape')
    await view.key('f')
    await view.click(view.dialog())
    expect(view.closed).toEqual([3, 3, 3, 3])
    await view.click(view.stage())
    await view.press('Left')
    await view.key('c')
    await view.key('d')
    expect(view.closed).toHaveLength(4)
    // A drag that leaves the square is not a press outside it.
    view.pointer('pointerdown', view.stage())
    await act(async () => view.dialog().click())
    expect(view.closed).toHaveLength(4)
  })

  it('keeps Tab inside', async () => {
    const view = await open()
    await view.key('Tab')
    expect(document.activeElement).toBe(view.button('Close'))
    await view.key('Tab', true)
    expect(document.activeElement).toBe(view.button('Three-quarter'))
    await view.key('Tab')
    expect(document.activeElement).toBe(view.button('Close'))
  })
})

describe('a take drawn in the light of before', () => {
  it('has its old still view until the mesh is ready to turn', async () => {
    const view = await open({ old: [3] })
    const still = () => view.dialog().querySelector<HTMLElement>('.mesh-view')!
    expect(still().style.backgroundImage).toBe('url("/api/meshes/oak-chest/takes/mesh/3")')
    await view.key('ArrowLeft')
    expect(still().style.backgroundImage).toBe('url("/api/meshes/oak-chest/takes/mesh/2?light=2")')
  })
})
