import { afterAll, afterEach, describe, expect, it } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { fakeFullScreen } from '../../../../test/fullScreen'
import { heldClock } from '../../../../test/heldClock'
import { unregisterDom } from '../../../../test/dom'

// A DOM for this file only: React reads `window` when react-dom loads, so it is imported after.
GlobalRegistrator.register({ url: 'http://localhost/' })
const { act, createElement, useState } = await import('react')
const { createRoot } = await import('react-dom/client')
const { useFullScreenLook } = await import('./useFullScreenLook')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
afterAll(unregisterDom)

const cleanups: (() => void)[] = []
afterEach(() => cleanups.splice(0).forEach((c) => c()))

/** A tab with three takes, a button that has focus, and whatever `extra` adds beside them. */
async function render(
  over: {
    active?: boolean
    nothing?: boolean
    extra?: ReturnType<typeof createElement>
    onKey?: (key: string) => boolean
  } = {},
) {
  const screen = fakeFullScreen()
  const { clock, pass } = heldClock()
  const heard: string[] = []
  const hear = (event: Event) => heard.push((event as KeyboardEvent).key)
  document.addEventListener('keydown', hear)
  window.addEventListener('keydown', hear)
  let vanish = () => {}
  function Tab() {
    const [take, setTake] = useState(2)
    const [gone, setGone] = useState(false)
    vanish = () => setGone(true)
    const draw = useFullScreenLook(over.active ?? true, clock)
    return createElement(
      'div',
      null,
      createElement('button', { id: 'opener' }, 'Choose'),
      createElement('input', { id: 'words' }),
      createElement('span', { id: 'selected' }, `Take ${take}`),
      over.extra,
      draw(
        over.nothing || gone
          ? null
          : {
              name: `Take ${take}`,
              view: createElement('img', { alt: `picture ${take}` }),
              onKey: over.onKey,
            },
        (by) => setTake((n) => Math.min(3, Math.max(1, n + by))),
      ),
    )
  }
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  await act(async () => root.render(createElement(Tab)))
  cleanups.push(() => {
    act(() => root.unmount())
    host.remove()
    screen.restore()
    document.removeEventListener('keydown', hear)
    window.removeEventListener('keydown', hear)
  })
  const press = async (key: string, over: KeyboardEventInit = {}, on?: Element) => {
    let event!: KeyboardEvent
    await act(async () => {
      event = new window.KeyboardEvent('keydown', {
        key,
        bubbles: true,
        cancelable: true,
        ...over,
      })
      ;(on ?? document.activeElement ?? document.body).dispatchEvent(event)
    })
    return event
  }
  const q = <T extends Element>(selector: string) => host.querySelector<T>(selector)
  q<HTMLButtonElement>('#opener')!.focus()
  return {
    screen,
    pass,
    press,
    q,
    heard,
    vanish: () => act(async () => vanish()),
    full: () => document.querySelector<HTMLElement>('.look-full'),
    name: () => document.querySelector('.look-full-name')?.textContent ?? null,
  }
}

describe('full screen for looking (as-zz1t)', () => {
  it('opens on F with the tab’s picture, and names it for two seconds', async () => {
    const tab = await render()
    await tab.press('f')
    expect(tab.screen.element()).toBe(tab.full())
    expect(tab.full()!.querySelector('img')!.alt).toBe('picture 2')
    expect(tab.name()).toBe('Take 2')
    await tab.pass(1999)
    expect(tab.name()).toBe('Take 2')
    await tab.pass(1)
    expect(tab.name()).toBeNull()
  })

  it('steps with the arrows, and names the picture again, at an end too', async () => {
    const tab = await render()
    await tab.press('F', { shiftKey: true })
    await tab.pass(2000)
    await tab.press('ArrowRight')
    expect(tab.name()).toBe('Take 3')
    expect(tab.full()!.querySelector('img')!.alt).toBe('picture 3')
    await tab.pass(2000)
    await tab.press('ArrowRight')
    expect(tab.name()).toBe('Take 3')
    await tab.press('ArrowLeft')
    expect(tab.q('#selected')!.textContent).toBe('Take 2')
  })

  it('takes every other key from the page', async () => {
    const tab = await render()
    await tab.press('f')
    tab.heard.length = 0
    for (const key of ['c', 'd', 's', 'z', '2', ' ', 'Enter', 'Tab', 'Delete', 'ArrowLeft']) {
      expect((await tab.press(key)).defaultPrevented).toBe(true)
    }
    // The browser keeps its own shortcuts, but the studio hears none of them.
    expect((await tab.press('a', { metaKey: true })).defaultPrevented).toBe(false)
    expect(tab.heard).toEqual([])
    expect(tab.full()).not.toBeNull()
  })

  it('hands a key to the tab’s own handler, and names the picture again when it acts', async () => {
    const tab = await render({ onKey: (key) => key === 's' })
    await tab.press('f')
    tab.heard.length = 0
    await tab.pass(2000)
    expect(tab.name()).toBeNull()
    await tab.press('c')
    expect(tab.name()).toBeNull()
    await tab.press('s')
    expect(tab.name()).toBe('Take 2')
    expect(tab.heard).toEqual([])
  })

  it('does not hand a held key or one with a modifier to the tab’s handler', async () => {
    const asked: string[] = []
    const tab = await render({ onKey: (key) => asked.push(key) > 0 })
    await tab.press('f')
    await tab.press('s', { repeat: true })
    await tab.press('s', { metaKey: true })
    expect(asked).toEqual([])
  })

  it.each(['f', 'F', 'Escape'])('leaves on %s, and focus returns to where it was', async (key) => {
    const tab = await render()
    await tab.press('f')
    expect(document.activeElement).toBe(tab.full())
    await tab.press(key)
    expect(tab.screen.element()).toBeNull()
    expect(tab.full()).toBeNull()
    expect(document.activeElement).toBe(tab.q('#opener'))
  })

  it('closes when the browser leaves full screen by itself, keeping the take stepped to', async () => {
    const tab = await render()
    await tab.press('f')
    await tab.press('ArrowRight')
    await tab.screen.leaveByEsc()
    expect(tab.full()).toBeNull()
    expect(tab.q('#selected')!.textContent).toBe('Take 3')
    expect(document.activeElement).toBe(tab.q('#opener'))
    // The page hears its keys again.
    tab.heard.length = 0
    await tab.press('c')
    expect(tab.heard).toContain('c')
  })

  it('shows nothing when the browser refuses full screen', async () => {
    const tab = await render()
    tab.screen.refuse()
    await tab.press('f')
    expect(tab.full()).toBeNull()
  })

  it('closes, and gives the page its keys back, when the browser refuses to leave', async () => {
    const tab = await render()
    await tab.press('f')
    tab.screen.refuseExit()
    await tab.press('f')
    expect(tab.full()).toBeNull()
  })

  it('leaves when the tab loses its picture', async () => {
    const tab = await render()
    await tab.press('f')
    await tab.vanish()
    expect(tab.full()).toBeNull()
    // The page hears its keys again.
    tab.heard.length = 0
    await tab.press('c')
    expect(tab.heard).toContain('c')
  })

  it('does nothing while typing, with Cmd, Ctrl or Alt, or held down', async () => {
    const tab = await render()
    await tab.press('f', {}, tab.q('#words')!)
    await tab.press('f', { metaKey: true })
    await tab.press('f', { ctrlKey: true })
    await tab.press('f', { altKey: true })
    await tab.press('f', { repeat: true })
    expect(tab.full()).toBeNull()
  })

  it.each(['dialog', 'alertdialog'])('does nothing while a %s is open', async (role) => {
    const tab = await render({ extra: createElement('div', { role }, 'Sure?') })
    await tab.press('f')
    expect(tab.full()).toBeNull()
  })

  it('opens past a question left in a closed tab', async () => {
    const tab = await render({
      extra: createElement('div', { hidden: true }, createElement('div', { role: 'alertdialog' })),
    })
    await tab.press('f')
    expect(tab.full()).not.toBeNull()
  })

  it.each([{ active: false }, { nothing: true }])(
    'does nothing on a closed tab or with no picture: %o',
    async (over) => {
      const tab = await render(over)
      const event = await tab.press('f')
      expect(event.defaultPrevented).toBe(false)
      expect(tab.full()).toBeNull()
    },
  )
})
