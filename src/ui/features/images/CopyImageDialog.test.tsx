import { afterAll, afterEach, describe, expect, it } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import type { CopyGroup, CopySource } from '../../../core/imageCopy'
import type { CopyFit } from '../../../core/imageFit'
import { unregisterDom } from '../../../../test/dom'

// A DOM for this file only: React reads `window` when react-dom loads, so it is imported after.
GlobalRegistrator.register()
const { act, createElement } = await import('react')
const { createRoot } = await import('react-dom/client')
const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
const { CopyImageDialog } = await import('./CopyImageDialog')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/** What the studio answers for a picture's measure, by image; `null` is a missing picture. */
const measures = new Map<string, { width: number; height: number; edge: string } | null>()
const asked: string[] = []
const realFetch = globalThis.fetch
globalThis.fetch = (async (url: string) => {
  asked.push(url)
  const id = /images\/([^/]+)\/takes/.exec(url)![1]!
  const measured = measures.has(id)
    ? measures.get(id)
    : { width: 400, height: 200, edge: '#102030' }
  if (measured === undefined) return new Promise(() => {})
  return measured ? Response.json(measured) : new Response('Not found', { status: 404 })
}) as typeof fetch

const cleanups: (() => void)[] = []
afterEach(() => {
  cleanups.splice(0).forEach((c) => c())
  measures.clear()
})
afterAll(() => {
  globalThis.fetch = realFetch
  unregisterDom()
})

const src = (
  id: string,
  title: string,
  take: number,
  cropped = false,
  scaled = false,
): CopySource => ({
  id,
  title,
  take,
  size: '640 × 200',
  cropped,
  scaled,
})
const groups: CopyGroup[] = [
  { id: 'a1', title: 'Act One', images: [src('lantern', 'Lantern', 3), src('door', 'Door', 1)] },
  { id: 'a2', title: 'Act Two', images: [src('hall', 'Wide hall', 2, true)] },
]

async function open(list: CopyGroup[] = groups, size = { width: 100, height: 100 }) {
  const copied: CopySource[] = []
  const fits: CopyFit[] = []
  let closed = 0
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  const heard: string[] = []
  const listen = (e: KeyboardEvent) => heard.push(e.key)
  document.addEventListener('keydown', listen)
  const client = new QueryClient()
  const render = (list: CopyGroup[]) =>
    act(async () => {
      root.render(
        createElement(
          QueryClientProvider,
          { client },
          createElement(CopyImageDialog, {
            title: 'Lit lantern',
            size,
            groups: list,
            onCopy: (s: CopySource, fit: CopyFit) => (copied.push(s), fits.push(fit)),
            onClose: () => closed++,
          }),
        ),
      )
    })
  await render(list)
  cleanups.push(() => {
    document.removeEventListener('keydown', listen)
    act(() => root.unmount())
    host.remove()
  })
  return { copied, fits, closed: () => closed, heard, rerender: render }
}
const q = (sel: string) => document.body.querySelector<HTMLElement>(sel)
const all = (sel: string) => [...document.body.querySelectorAll<HTMLElement>(sel)]
const press = (el: Element, key: string, extra: KeyboardEventInit = {}) =>
  act(async () => {
    el.dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...extra }),
    )
  })
const click = (el: Element) => act(async () => (el as HTMLElement).click())
const type = (el: HTMLInputElement, value: string) =>
  act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    set.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
const copyButton = () =>
  all('.modal-actions button').find((b) => b.textContent === 'Copy as a take')!

describe('the copy window', () => {
  it('titles itself, focuses the search line and lists the images under their acts', async () => {
    await open()
    expect(q('h3')!.textContent).toBe('Copy another image into Lit lantern')
    expect(document.activeElement).toBe(q('input'))
    expect(q('input')!.getAttribute('placeholder')).toBe('Find an image…')
    expect(all('.label').map((l) => l.textContent)).toEqual(['Act One', 'Act Two'])
    const cells = all('[role="option"]')
    expect(cells.map((c) => c.textContent)).toEqual([
      'LanternTake 3 in the game',
      'DoorTake 1 in the game',
      'Wide hall640 × 200 · another shape',
    ])
    expect(cells[0]!.querySelector('img')!.getAttribute('src')).toBe('/api/images/lantern/takes/3')
    expect(cells[0]!.getAttribute('title')).toBe('Lantern')
  })

  it('never says a picture of a list of no act is in the game (as-hig8)', async () => {
    const capsule = { ...src('capsule', 'Capsule', 3), ownList: true as const }
    await open([
      { id: 'a1', title: 'Act One', images: [src('lantern', 'Lantern', 2)] },
      { id: 'steam', title: 'Steam', images: [capsule] },
    ])
    expect(all('[role="option"]').map((c) => c.textContent)).toEqual([
      'LanternTake 2 in the game',
      'CapsuleTake 3 chosen',
    ])
  })

  it('gives a same-shape source of another size only its size, and another shape the faint line', async () => {
    const small = { ...src('map', 'Small map', 1, false, true), size: '160 × 100' }
    await open([{ id: 'a1', title: 'Act One', images: [small] }])
    const cell = all('[role="option"]')[0]!
    expect(cell.textContent).toBe('Small map160 × 100')
    expect(cell.querySelector('.faint.small')!.textContent).toBe('160 × 100')
  })

  it('keeps Copy as a take off until a cell is picked, then names the source in the footer', async () => {
    const { copied } = await open()
    expect(copyButton().getAttribute('aria-disabled')).toBe('true')
    await click(copyButton())
    expect(copied).toEqual([])
    await click(all('[role="option"]')[0]!)
    expect(all('[role="option"]')[0]!.getAttribute('aria-selected')).toBe('true')
    expect(q('.copy-foot .muted')!.textContent).toBe(
      'Lantern · Take 3 — its picture only. Its patches and named areas stay with it.',
    )
    expect(copyButton().getAttribute('aria-disabled')).toBeNull()
    await click(copyButton())
    expect(copied.map((c) => c.id)).toEqual(['lantern'])
  })

  it('copies on a double click, and on Enter only for a picked cell', async () => {
    const { copied } = await open()
    const [lantern, door] = all('[role="option"]')
    await act(async () => {
      door!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    })
    expect(copied.map((c) => c.id)).toEqual(['door'])
    lantern!.focus()
    await press(lantern!, 'Enter')
    expect(copied).toHaveLength(1)
    expect(lantern!.getAttribute('aria-selected')).toBe('true')
    await press(lantern!, 'Enter')
    expect(copied.map((c) => c.id)).toEqual(['door', 'lantern'])
  })

  it('narrows by title whatever the case, drops an act with no match, and says when nothing matches', async () => {
    await open()
    await type(q('input') as HTMLInputElement, 'HALL')
    expect(all('.label').map((l) => l.textContent)).toEqual(['Act Two'])
    await type(q('input') as HTMLInputElement, 'cat')
    expect(all('[role="option"]')).toEqual([])
    expect(q('.modal-note')!.textContent).toBe('No image matches “cat”.')
  })

  it('says so when no other image has a picture, with Copy as a take off', async () => {
    await open([])
    expect(q('.modal-note')!.textContent).toBe(
      'No other image in the game has a picture yet. Choose a take on another image first.',
    )
    expect(copyButton().getAttribute('aria-disabled')).toBe('true')
  })

  it('moves between cells with the arrows, from the search line down and back', async () => {
    await open()
    await press(q('input')!, 'ArrowDown')
    const cells = all('[role="option"]')
    expect(document.activeElement).toBe(cells[0]!)
    await press(cells[0]!, 'ArrowRight')
    expect(document.activeElement).toBe(cells[1]!)
    await press(cells[1]!, 'ArrowUp')
    expect(document.activeElement).toBe(cells[0]!)
    await press(cells[0]!, 'ArrowUp')
    expect(document.activeElement).toBe(q('input'))
  })

  it('closes on Esc, Cancel, ✕ and the backdrop, without copying, and keeps the page’s keys to itself', async () => {
    const { copied, closed, heard } = await open()
    await press(q('input')!, 'Escape')
    await click(all('button').find((b) => b.textContent === 'Cancel')!)
    await click(all('button').find((b) => b.textContent === '✕')!)
    await act(async () => {
      q('.modal-back')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    })
    expect(closed()).toBe(4)
    expect(copied).toEqual([])
    await press(q('input')!, 'c')
    await press(q('input')!, '2')
    await press(q('input')!, 'ArrowRight')
    expect(heard).toEqual([])
  })

  it('closes on Esc after a press on a spot inside the window that is not a control', async () => {
    // A browser moves focus on a press to the nearest focusable ancestor of what was pressed,
    // and to the page's body when there is none; happy-dom does not, so this does it by hand.
    const { closed, heard } = await open()
    for (const spot of [q('#image-picker-title')!, q('.copy-head')!, q('.copy-foot')!]) {
      const focusable = spot.closest<HTMLElement>('[tabindex], button, input')
      if (focusable) focusable.focus()
      else (document.activeElement as HTMLElement | null)?.blur()
      await press(document.activeElement ?? document.body, 'Escape')
    }
    expect(closed()).toBe(3)
    await press(document.activeElement ?? document.body, 'c')
    expect(heard).toEqual([])
  })

  it('keeps the browser from moving focus to the page when the backdrop closes it', async () => {
    // A mousedown's default action moves focus to what was pressed, the body for the backdrop,
    // after the caller has put focus back on the button that opened the window.
    await open()
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
    await act(async () => {
      q('.modal-back')!.dispatchEvent(down)
    })
    expect(down.defaultPrevented).toBe(true)
  })

  it('has one tab stop in the grid: the pick, else the first image shown', async () => {
    await open()
    const stops = () => all('[role="option"]').map((c) => c.getAttribute('tabindex'))
    expect(stops()).toEqual(['0', '-1', '-1'])
    await click(all('[role="option"]')[1]!)
    expect(stops()).toEqual(['-1', '0', '-1'])
    await type(q('input') as HTMLInputElement, 'hall')
    expect(stops()).toEqual(['0'])
  })

  it('wraps Tab inside the window', async () => {
    await open()
    const last = all('.modal-actions button').at(-1)!
    last.focus()
    await press(last, 'Tab')
    expect(document.activeElement).toBe(all('input, button')[0]!)
  })
})

/** Lets the measure answer arrive. */
const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 5)))
const pick = async (title: string) => {
  await click(all('[role="option"]').find((c) => c.title === title)!)
  await settle()
}
const way = (name: string) => all('.copy-ways button').find((b) => b.textContent === name)!
const ctl = () => q('.copy-ctl')!.textContent
const stage = () => q('.copy-stage')!
const slide = (value: string) => type(q('input[type="range"]') as HTMLInputElement, value)
const pictureStyle = () => q('.copy-in img')!.getAttribute('style')

describe('how the picked picture will look', () => {
  it('heads the right side with this image’s size, and waits for a pick', async () => {
    await open(groups, { width: 480, height: 640 })
    expect(q('.copy-fit h4')!.textContent).toBe('How it will look480 × 640')
    expect(q('.copy-none')!.textContent).toBe('Pick an image to see how it will look here.')
    expect(q('.copy-ways')).toBeNull()
  })

  it('crops to fill to begin with, the middle kept and the cut parts faint around', async () => {
    await open()
    await pick('Lantern')
    expect(all('.copy-ways button').map((b) => b.textContent)).toEqual([
      'Crop to fill',
      'Whole picture',
      'Stretch',
    ])
    expect(way('Crop to fill').getAttribute('aria-pressed')).toBe('true')
    expect(ctl()).toContain('Drag the picture to choose the part that is kept.')
    expect(ctl()).toContain('Closer in1.0 ×')
    expect(ctl()).not.toContain('Back to the middle')
    expect(pictureStyle()).toBe('left: -50%; top: 0%; width: 200%; height: 100%;')
    expect(q('.copy-ghost')).not.toBeNull()
    expect(q('.copy-in img')!.getAttribute('src')).toBe('/api/images/lantern/takes/3')
    expect(stage().getAttribute('tabindex')).toBe('0')
  })

  it('moves the picture with the arrows and goes closer in, then copies it so', async () => {
    const { fits, heard } = await open()
    await pick('Lantern')
    await press(stage(), 'ArrowRight')
    expect(ctl()).toContain('Back to the middle')
    await press(stage(), '+')
    await press(stage(), '+')
    expect(ctl()).toContain('1.2 ×')
    await press(stage(), '-')
    expect(ctl()).toContain('1.1 ×')
    await press(stage(), '+', { metaKey: true })
    await press(stage(), '-', { ctrlKey: true })
    expect(ctl()).toContain('1.1 ×')
    await click(copyButton())
    expect(fits[0]!.way).toBe('crop')
    expect(fits[0]!.closer).toBe(1.1)
    expect(fits[0]!.x).toBeLessThan(0.5)
    expect(heard).toEqual([])
  })

  it('moves the picture as it is dragged, and Back to the middle leaves Closer in', async () => {
    const { fits } = await open()
    await pick('Lantern')
    q('.copy-frame')!.getBoundingClientRect = () => ({ width: 100, height: 100 }) as DOMRect
    const at = (name: string, x: number) =>
      act(async () => {
        stage().dispatchEvent(
          new PointerEvent(name, { bubbles: true, clientX: x, clientY: 0, button: 0 }),
        )
      })
    await at('pointerdown', 0)
    await at('pointermove', 25)
    await at('pointerup', 25)
    await at('pointermove', 90)
    expect(pictureStyle()).toBe('left: -25%; top: 0%; width: 200%; height: 100%;')
    await slide('2')
    await click(all('button').find((b) => b.textContent === 'Back to the middle')!)
    await click(copyButton())
    expect(fits[0]).toMatchObject({ x: 0.5, y: 0.5, closer: 2 })
  })

  it('shows the whole picture with edge-coloured borders, or a colour of one’s own', async () => {
    const { fits } = await open()
    await pick('Lantern')
    await click(way('Whole picture'))
    expect(ctl()).toContain('Nothing is cut off.')
    expect(ctl()).toContain('Borders')
    expect(ctl()).toContain("the colour of the picture's edges")
    expect(ctl()).not.toContain('Back to the edge colour')
    const swatch = q('input[type="color"]') as HTMLInputElement
    expect(swatch.value).toBe('#102030')
    expect(stage().getAttribute('tabindex')).toBeNull()
    await type(swatch, '#ff0000')
    expect(ctl()).toContain('your own colour')
    expect((q('.copy-in') as HTMLElement).style.background).toBe('#ff0000')
    await click(copyButton())
    expect(fits[0]!.colour).toBe('#ff0000')
    await click(all('button').find((b) => b.textContent === 'Back to the edge colour')!)
    expect(ctl()).toContain("the colour of the picture's edges")
  })

  it('says whether stretching makes things wider or narrower', async () => {
    await open()
    await pick('Lantern')
    await click(way('Stretch'))
    expect(ctl()).toBe('Nothing is cut off, but everything in it looks narrower than it is.')
    expect(pictureStyle()).toBe('left: 0%; top: 0%; width: 100%; height: 100%;')
    cleanups.splice(0).forEach((c) => c())
    await open(groups, { width: 800, height: 100 })
    await pick('Lantern')
    await click(way('Stretch'))
    expect(ctl()).toBe('Nothing is cut off, but everything in it looks wider than it is.')
  })

  it('has the three ways for the same shape too, each saying what it does', async () => {
    await open(groups, { width: 800, height: 400 })
    await pick('Lantern')
    expect(ctl()).toContain(
      'The same shape as this image, so nothing is cut off. Go closer in to keep only a part.',
    )
    await click(way('Whole picture'))
    expect(ctl()).toBe('The same shape as this image, so there are no borders.')
    await click(way('Stretch'))
    expect(ctl()).toBe('The same shape as this image, so nothing changes.')
    await click(way('Crop to fill'))
    await slide('2')
    expect(ctl()).toContain('Drag the picture to choose the part that is kept.')
  })

  it('keeps only the way when another picture is picked, and everything when the way changes', async () => {
    const { fits } = await open()
    await pick('Lantern')
    await slide('3')
    await click(way('Whole picture'))
    await type(q('input[type="color"]') as HTMLInputElement, '#ff0000')
    await click(way('Crop to fill'))
    expect(ctl()).toContain('3.0 ×')
    await click(way('Whole picture'))
    expect(ctl()).toContain('your own colour')
    await pick('Door')
    expect(way('Whole picture').getAttribute('aria-pressed')).toBe('true')
    expect(ctl()).toContain("the colour of the picture's edges")
    await click(way('Crop to fill'))
    expect(ctl()).toContain('1.0 ×')
    await click(copyButton())
    expect(fits[0]).toEqual({ way: 'crop', x: 0.5, y: 0.5, closer: 1 })
  })

  it('says a missing picture cannot be copied, with no ways and Copy off', async () => {
    measures.set('lantern', null)
    const { copied } = await open()
    await pick('Lantern')
    expect(q('.copy-none')!.textContent).toBe(
      'This picture is gone from this computer, so it cannot be copied.',
    )
    expect(q('.copy-ways')).toBeNull()
    expect(copyButton().getAttribute('aria-disabled')).toBe('true')
    await click(copyButton())
    expect(copied).toEqual([])
    await pick('Door')
    expect(copyButton().getAttribute('aria-disabled')).toBeNull()
  })

  it('shows an empty frame while the picture is read', async () => {
    measures.set('lantern', undefined as never)
    await open()
    await pick('Lantern')
    expect(q('.copy-frame')!.textContent).toBe('')
    expect(q('.copy-ways')).toBeNull()
  })

  it('keeps the pick shown when a search matches nothing', async () => {
    const { copied } = await open()
    await pick('Lantern')
    await type(q('input') as HTMLInputElement, 'cat')
    expect(q('.copy-ways')).not.toBeNull()
    await click(copyButton())
    expect(copied.map((c) => c.id)).toEqual(['lantern'])
  })

  it('copies with the fit shown on a double click or Enter on the picked picture', async () => {
    const { fits } = await open()
    await pick('Lantern')
    await click(way('Stretch'))
    const cell = all('[role="option"]')[0]!
    await act(async () => {
      cell.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    })
    cell.focus()
    await press(cell, 'Enter')
    expect(fits.map((f) => f.way)).toEqual(['stretch', 'stretch'])
  })

  it('reads the picked image’s take anew when the take chosen on it changes', async () => {
    const { rerender } = await open()
    await pick('Lantern')
    await rerender([{ ...groups[0]!, images: [src('lantern', 'Lantern', 5)] }])
    await settle()
    expect(q('.copy-in img')!.getAttribute('src')).toBe('/api/images/lantern/takes/5')
    expect(asked).toContain('/api/images/lantern/takes/5/measure')
  })
})
