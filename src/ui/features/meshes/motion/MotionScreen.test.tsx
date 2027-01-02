import { afterAll, afterEach, describe, expect, it } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import type { MotionClip } from '../../../../core/meshMotion'
import type { Turn } from '../../../../core/meshTurn'
import { unregisterDom } from '../../../../../test/dom'
import type { LoadedMover, MotionKit } from './kit'

// A DOM for this file only: React reads `window` when react-dom loads, so it is imported after.
GlobalRegistrator.register()
const { act, createElement } = await import('react')
const { createRoot } = await import('react-dom/client')
const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
const { MotionScreen } = await import('./MotionScreen')
const { MotionKitContext } = await import('./kit')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const cleanups: (() => void)[] = []
afterEach(() => cleanups.splice(0).forEach((c) => c()))
afterAll(unregisterDom)

const wait = () => act(async () => void (await new Promise((r) => setTimeout(r, 10))))

async function open({ supported = true, readable = true, draws = true } = {}) {
  const asked: string[] = []
  /** What was asked of the mover: the movement and its frame. */
  const moved: [string, number][] = []
  const drawn: Turn[] = []
  let frame: ((seconds: number) => void) | null = null
  const kit: MotionKit = {
    supported: () => supported,
    load: async (url) => {
      asked.push(url)
      if (!readable) throw new Error('unreadable')
      return {
        loaded: {},
        mover: {
          at: (clip: MotionClip, at: number) => {
            moved.push([clip.name, at])
            return { positions: new Float32Array(), normals: new Float32Array() }
          },
        },
      } as unknown as LoadedMover
    },
    renderer: () => {
      if (!draws) throw new Error('lost')
      return {
        show: () => {},
        move: () => {},
        draw: (turn) => void drawn.push(turn),
        dispose: () => {},
      }
    },
    everyFrame: (draw) => {
      frame = draw
      return () => {
        frame = null
      }
    },
  }
  let closed = 0
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  cleanups.push(() => {
    act(() => root.unmount())
    container.remove()
  })
  act(() =>
    root.render(
      createElement(
        QueryClientProvider,
        { client: new QueryClient() },
        createElement(
          MotionKitContext.Provider,
          { value: kit },
          createElement(MotionScreen, { id: 'the guard', n: 2, onClose: () => void closed++ }),
        ),
      ),
    ),
  )
  await wait()
  const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')!
  const key = async (name: string, shiftKey = false) => {
    act(() => {
      const target = dialog().contains(document.activeElement) ? document.activeElement! : dialog()
      target.dispatchEvent(
        new window.KeyboardEvent('keydown', { key: name, shiftKey, bubbles: true }),
      )
    })
    await wait()
  }
  const press = async (name: string) => {
    const button = [...dialog().querySelectorAll('button')].find((b) => b.textContent === name)!
    act(() => button.click())
    await wait()
  }
  return {
    asked,
    moved,
    drawn,
    dialog,
    key,
    press,
    text: () => dialog().textContent!.replace(/\s+/g, ' '),
    pressed: () => dialog().querySelector('[aria-pressed="true"]')!.textContent,
    /** A picture of the screen, so long after the last. */
    tick: (seconds: number) => act(() => frame?.(seconds)),
    running: () => frame !== null,
    closed: () => closed,
  }
}

describe('a mesh shown moving', () => {
  it('reads the take with its skeleton and plays the first movement', async () => {
    const view = await open()
    expect(view.asked).toEqual(['/api/meshes/the%20guard/poses/2/model'])
    expect(view.dialog().getAttribute('aria-label')).toBe('Take 2 · Standing')
    expect(view.pressed()).toBe('Standing')
    view.tick(0)
    view.tick(0.5)
    expect(view.moved).toEqual([
      ['Standing', 0],
      ['Standing', 15],
    ])
    expect(view.drawn).toHaveLength(2)
    expect(view.text()).toContain('The game plays its own.')
  })

  it('starts the movement pressed from its beginning, and steps with the arrows', async () => {
    const view = await open()
    view.tick(0.5)
    await view.press('Walking')
    view.tick(0.1)
    expect(view.moved.at(-1)![0]).toBe('Walking')
    expect(view.moved.at(-1)![1]).toBeCloseTo(3)
    await view.key('ArrowRight')
    expect(view.pressed()).toBe('Running')
    await view.key('ArrowLeft')
    await view.key('ArrowLeft')
    await view.key('ArrowLeft')
    expect(view.pressed()).toBe('Falling')
  })

  it('stands still while paused, by the button or Space, and can still be turned', async () => {
    const view = await open()
    view.tick(0.2)
    await view.press('Pause')
    view.tick(1)
    expect(view.moved.at(-1)![1]).toBeCloseTo(6)
    const before = view.drawn.at(-1)!.azimuth
    await view.key('ArrowRight', true)
    view.tick(0)
    expect(view.drawn.at(-1)!.azimuth).not.toBe(before)
    // Space plays again with a movement's button focused too.
    act(() => view.dialog().querySelector<HTMLButtonElement>('[aria-pressed="true"]')!.focus())
    await view.key(' ')
    expect(view.text()).toContain('Pause')
    expect(view.pressed()).toBe('Standing')
    view.tick(0.1)
    expect(view.moved.at(-1)![1]).toBeCloseTo(9)
  })

  it('zooms with + and −', async () => {
    const view = await open()
    await view.key('+')
    view.tick(0)
    expect(view.drawn.at(-1)!.zoom).toBeCloseTo(1.5625)
    await view.key('-')
    await view.key('-')
    view.tick(0)
    expect(view.drawn.at(-1)!.zoom).toBe(1)
  })

  it('closes on Esc, M, the button and a press outside, and stops drawing', async () => {
    const view = await open()
    expect(view.running()).toBe(true)
    await view.key('Escape')
    await view.key('m')
    await view.press('✕')
    act(() => view.dialog().click())
    expect(view.closed()).toBe(4)
    cleanups.splice(0).forEach((c) => c())
    expect(view.running()).toBe(false)
  })

  it('says so when the browser cannot show 3D, and reads nothing', async () => {
    const view = await open({ supported: false })
    expect(view.text()).toContain('Take 2 cannot be shown moving. This browser cannot show 3D.')
    expect(view.asked).toEqual([])
    expect(view.running()).toBe(false)
  })

  it('says so when the file cannot be read or drawn', async () => {
    const unread = await open({ readable: false })
    expect(unread.text()).toContain('The mesh file could not be read.')
    await unread.press('Try again')
    expect(unread.asked).toHaveLength(2)
    cleanups.splice(0).forEach((c) => c())
    const undrawn = await open({ draws: false })
    expect(undrawn.text()).toContain('The mesh file could not be read.')
    expect(undrawn.running()).toBe(false)
  })
})
