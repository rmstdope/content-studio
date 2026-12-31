import { figuresOf } from '../../../core/takeTimes'
import { chosenAmong, type Marked } from '../../../../test/chosen'
import { chosenOf } from '../../../core/lockRead'
import { afterAll, afterEach, describe, expect, it } from 'bun:test'
import { readFileSync } from 'node:fs'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import type { ImageRow } from '../../../core/images'
import type { CheckView } from '../../../core/takeChecks'
import type { CopyGroup } from '../../../core/imageCopy'
import type { ImageTakeView, ImageTakesView } from '../../../core/imageTakes'
import { studioAction } from '../../studioStopped'
import { unregisterDom } from '../../../../test/dom'
import { fakeFullScreen } from '../../../../test/fullScreen'
import { valuesInEveryWindow } from '../../../../test/stylesheet'

// A DOM for this file only: React reads `window` when react-dom loads, so it is imported after.
GlobalRegistrator.register()
const isOff = (element: Element) => element.getAttribute('aria-disabled') === 'true'
const { ImageBusyProvider } = await import('./ImageBusy')
const { act, createElement, useState } = await import('react')
const { createRoot } = await import('react-dom/client')
const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
const { TakesSection } = await import('./TakesSection')
const { useSetImageWords } = await import('../../api')
const { TakePicture, gameShown } = await import('./TakePicture')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/** A button's words without the key shown on it. */
const labelOf = (b: Element) => {
  const copy = b.cloneNode(true) as Element
  copy.querySelectorAll('kbd').forEach((k) => k.remove())
  return (copy.textContent ?? '').trim()
}

const cleanups: (() => void)[] = []
const realFetch = globalThis.fetch
afterEach(() => {
  cleanups.splice(0).forEach((c) => c())
  globalThis.fetch = realFetch
})
afterAll(unregisterDom)

const row: ImageRow = {
  id: 'inn',
  title: 'Inn',
  partId: 'act1',
  description: 'a low inn',
  width: 320,
  height: 200,
  words: 'a low inn',
  changed: false,
  gameChanged: false,
  gameWas: null,
  patches: [],
  areas: [],
  effects: {},
  prompt: 'a low inn',
  actStyle: null,
  sharedWith: [],
  actStyleChange: null,
  chosen: chosenOf(true, null),
  gameFile: null,
  madeFrom: { words: 'a low inn', style: '', width: 320, height: 200 },
  missing: { patches: 0, areas: 0 },
  status: 'none yet',
  reasons: [],
  changes: [],
  look: {
    line: "320 × 200 · the game's palette, 2 colours · patterned dithering",
    key: 'k',
    error: null,
  },
  looksOld: false,
  takesOld: false,
}

const take = (n: number, over: Partial<Marked<ImageTakeView>> = {}): Marked<ImageTakeView> => ({
  n,
  width: 1024,
  height: 640,
  model: 'klein',
  earlier: false,
  isNew: false,
  look: 'ready',
  cropped: false,
  ...over,
})

const view = ({
  lockUnread = false,
  ...over
}: Partial<ImageTakesView> & { lockUnread?: boolean } = {}): ImageTakesView => ({
  ok: true,
  generator: { ok: true },
  projectModel: 'klein',
  models: [
    { id: 'klein', installed: true, download: 'whole', failed: false },
    { id: 'z-image-turbo', installed: true, download: 'whole', failed: false },
    { id: 'qwen-image', installed: true, download: 'whole', failed: false },
  ],
  takes: [],
  making: [],
  failed: [],
  busy: false,
  chosen: chosenAmong(over.takes ?? [], lockUnread),
  lookError: null,
  ...over,
})

/** What a test says of the image's row: its fields, and its take in the game as a number. */
type RowOver = Partial<ImageRow> & { chosenTake?: number | null }

/** The row's fields a test's words stand for. */
const rowFields = ({ chosenTake, ...fields }: RowOver): Partial<ImageRow> => ({
  ...(chosenTake !== undefined && { chosen: chosenOf(true, chosenTake) }),
  ...fields,
})

/** Shows the section with this view, and records what the page asks the server. */
async function show(
  data: ImageTakesView,
  over: RowOver = {},
  prompt?: ReturnType<typeof createElement>,
  answer: unknown = { ok: true },
  copyGroups: CopyGroup[] = [],
  busy: string | null = null,
) {
  const calls: { url: string; method: string; body: unknown }[] = []
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    calls.push({
      url: String(url),
      method: init?.method ?? 'GET',
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    })
    return Response.json(answer)
  }) as typeof fetch
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } })
  client.setQueryData(['image-takes', 'inn'], data)
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  cleanups.push(() => {
    act(() => root.unmount())
    container.remove()
  })
  const draw = (now: RowOver, active = true) =>
    act(() =>
      root.render(
        createElement(
          QueryClientProvider,
          { client },
          createElement(
            ImageBusyProvider,
            { value: busy },
            createElement(TakesSection, {
              row: { ...row, ...rowFields({ ...over, ...now }) },
              prompt,
              active,
              copyGroups,
            }),
          ),
        ),
      ),
    )
  draw({})
  await act(async () => {})
  const buttons = (text: string) =>
    [...container.querySelectorAll('button')].filter((b) => labelOf(b) === text)
  const button = (text: string) => {
    const found = buttons(text)[0]
    if (!found) throw new Error(`no button "${text}"`)
    return found
  }
  const click = (el: Element) =>
    act(async () => {
      ;(el as HTMLElement).click()
    })
  const key = (name: string, target: Element = container.querySelector('section')!) =>
    act(async () => {
      target.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true }))
    })
  const text = () => container.textContent ?? ''
  /** The take on the right, from the heading of its side. */
  const right = () => container.querySelector('[data-side="right"] b')?.textContent
  const left = () => container.querySelector('[data-side="left"] b')?.textContent
  const rerender = (now: RowOver) => draw(now)
  /** A later read of the takes arrives. */
  const read = async (next: ImageTakesView) => {
    await act(async () => {
      client.setQueryData(['image-takes', 'inn'], next)
      await new Promise((r) => setTimeout(r, 0))
    })
  }
  /** The tile of a take being made or failed. */
  const tile = (n: number) => {
    const found = container.querySelector<HTMLElement>(
      `[data-strip] [role="group"][aria-label="Take ${n}"]`,
    )
    if (!found) throw new Error(`no tile of take ${n}`)
    return found
  }
  const said = () => container.querySelector('[data-area="strip"] [role="status"]')?.textContent
  const setActive = (active: boolean) => draw({}, active)
  return {
    setActive,
    read,
    tile,
    said,
    client,
    container,
    calls,
    buttons,
    button,
    click,
    key,
    text,
    right,
    left,
    rerender,
  }
}

const three = [take(1), take(2), take(3)]

/** Drops focus from a focused button the moment it is switched off, as Chrome does; happy-dom does not. */
function dropFocusWhenDisabled(container: Element) {
  const observer = new MutationObserver((records) => {
    for (const r of records)
      if (
        r.attributeName === 'disabled' &&
        r.target === document.activeElement &&
        (r.target as HTMLButtonElement).disabled
      ) {
        // happy-dom's blur() does nothing on a disabled button, so focus is moved away instead.
        const away = document.createElement('div')
        away.tabIndex = -1
        document.body.append(away)
        away.focus()
        away.remove()
      }
  })
  observer.observe(container, { attributes: true, subtree: true })
  cleanups.push(() => observer.disconnect())
}

describe('full screen while a take’s worn edges are changed (as-ytjr)', () => {
  it('says it is bringing it to the look, not showing the picture from before', async () => {
    const window = { x: 40, y: 30, width: 944, height: 580 }
    const s = await show(view({ takes: [take(2, { edges: { state: 'cut', window } })] }))
    // The press is never answered.
    globalThis.fetch = (() => new Promise<Response>(() => {})) as unknown as typeof fetch
    await s.click(s.button('Keep the edges'))
    const screen = fakeFullScreen()
    cleanups.push(screen.restore)
    await s.key('f', document.body)
    expect(document.querySelector('.look-full')?.textContent).toContain(
      "Bringing to the game's look…",
    )
    expect(document.querySelector('.look-full img')).toBeNull()
  })
})

describe('the Takes section’s empty states', () => {
  it('nothing chosen and no takes: two empty frames and the first make button beneath', async () => {
    const s = await show(view())
    expect(s.text()).toContain('No picture yet')
    expect(s.text()).toContain('Choose a take and the game shows it.')
    expect(s.text()).toContain('Make takes to compare them here.')
    expect(s.buttons('Make 4 takes')).toHaveLength(1)
    await s.click(s.button('Make 4 takes'))
    expect(s.calls.at(-1)).toMatchObject({
      url: '/api/images/inn/takes',
      method: 'POST',
      body: { count: 4 },
    })
  })

  it('a chosen take and no others: the right says so, and there is no strip', async () => {
    const s = await show(view({ takes: [take(2, { chosen: true })] }), {
      chosenTake: 2,
      status: 'chosen',
    })
    expect(s.left()).toBe('Take 2')
    expect(s.text()).toContain('chosen')
    expect(s.text()).toContain(
      'No other takes yet — make a few more to compare with the chosen one.',
    )
    expect(s.buttons('Make 4 takes')).toHaveLength(1)
  })

  it('a chosen take and others waiting or being made: the right says they are on their way', async () => {
    const s = await show(
      view({
        takes: [take(1, { chosen: true })],
        making: [
          { n: 2, state: 'making', elapsed: 10, expected: 60 },
          { n: 3, state: 'waiting', elapsed: 0, expected: 60 },
        ],
      }),
      { chosenTake: 1, status: 'chosen' },
    )
    const rightSide = s.container.querySelector('[data-side="right"]')?.textContent
    expect(rightSide).not.toContain('No other takes yet')
    expect(rightSide).toContain('Other takes on their way')
    expect(rightSide).toContain('Other takes are on their way — each shows here once it is made.')
  })

  it('no take chosen and the first takes being made: the right says they are on their way', async () => {
    const s = await show(view({ making: [{ n: 1, state: 'making', elapsed: 10, expected: 60 }] }))
    const rightSide = s.container.querySelector('[data-side="right"]')?.textContent
    expect(rightSide).not.toContain('Make takes to compare them here.')
    expect(rightSide).toContain('Takes are on their way — each shows here once it is made.')
  })

  it('the chosen take’s picture is gone: the left shows what the game has, not “No picture yet”', async () => {
    const s = await show(view({ takes: [take(2)], chosenLost: { take: 1, why: 'gone' } }), {
      chosenTake: 1,
      status: 'chosen',
      gameFile: { file: 'web/inn.png', exists: true },
    })
    const side = s.container.querySelector('[data-side="left"]')!
    expect(side.textContent).not.toContain('No picture yet')
    expect(side.textContent).not.toContain('own image')
    expect(s.left()).toBe('Take 1')
    expect(side.querySelector('img')?.getAttribute('src')).toBe('/api/images/inn/current?take=1')
    expect(side.textContent).toContain(
      'The studio has lost the picture of take 1. This is the game’s copy.',
    )
  })

  it('says nothing of the game of a lost picture in a list of no act (as-pann)', async () => {
    const s = await show(view({ chosenLost: { take: 1, why: 'gone' } }), {
      chosenTake: 1,
      ownList: true,
    })
    const side = s.container.querySelector('[data-side="left"]')!
    expect(side.textContent).toContain(
      'The studio has lost the picture of take 1. This is the written copy.',
    )
    expect(side.querySelector('img')?.getAttribute('alt')).toBe('Take 1, what is written')
  })

  it('the same of an image with no file of its own in the game', async () => {
    const s = await show(view({ chosenLost: { take: 1, why: 'gone' } }), {
      chosenTake: 1,
      status: 'chosen',
    })
    const side = s.container.querySelector('[data-side="left"]')!
    expect(side.textContent).not.toContain('No picture yet')
    expect(side.querySelector('img')?.getAttribute('src')).toBe('/api/images/inn/current?take=1')
  })

  it('the game’s own image shows with its path, until a take is chosen', async () => {
    const s = await show(view(), { gameFile: { file: 'web/inn.png', exists: true } })
    expect(s.text()).toContain('The game’s own image'.replace('’', "'"))
    expect(s.text()).toContain('web/inn.png')
    expect(s.text()).toContain('Choose a take and the game shows it instead.')
    expect(s.container.querySelector('img')?.getAttribute('src')).toBe('/api/images/inn/current')
    // Both lines stand in the block the stylesheet gives the third row, under the picture.
    const notes = s.container.querySelector('[data-side="left"] .image-notes')?.textContent
    expect(notes).toContain('web/inn.png')
    expect(notes).toContain('Choose a take and the game shows it instead.')
  })
})

describe('comparing takes', () => {
  it('puts the newest take on the right, leaves the others in the strip, and Choose chooses it', async () => {
    const s = await show(view({ takes: three }))
    expect(s.right()).toBe('Take 3')
    await s.click(s.button('Choose'))
    expect(s.calls.at(-1)).toMatchObject({ url: '/api/images/inn/choose', body: { n: 3 } })
  })

  it('does not list the chosen take in the strip, and marks earlier words', async () => {
    const s = await show(
      view({ takes: [take(1, { earlier: true }), take(2, { chosen: true }), take(3)] }),
      { chosenTake: 2, status: 'chosen' },
    )
    const thumbs = [...s.container.querySelectorAll('[data-strip] button')]
    expect(thumbs.map((t) => t.textContent)).toEqual(['Take 1earlier words', 'Take 3'])
    // The chosen take keeps its own border and never wears the mark (as-u870).
    expect(s.container.querySelector('[data-chosen]')!.classList.contains('mark-card')).toBe(false)
    expect(s.left()).toBe('Take 2')
  })

  it('says what a fine-tuned take was fine-tuned from, on the left and on the right', async () => {
    const from3 = { take: 3, words: 'Add a black cat' }
    const own = { take: null, words: 'Add a lamp' }
    const s = await show(
      view({
        takes: [
          take(1, { fineTunedFrom: own }),
          take(2),
          take(4, { chosen: true, fineTunedFrom: from3 }),
        ],
      }),
      { chosenTake: 4, status: 'chosen' },
    )
    const line = (side: string) =>
      s.container.querySelector(`[data-side="${side}"] .fine-tuned-from`)?.textContent
    expect(line('left')).toBe('Fine-tuned from Take 3: “Add a black cat”')
    expect(s.container.querySelector('[data-side="right"] .fine-tuned-from')).toBeNull()
    await s.click(s.container.querySelector('[data-strip] button')!)
    expect(line('right')).toBe("Fine-tuned from the game's own image: “Add a lamp”")
  })

  it('shows "new" on a take not yet shown on the right, and marks the one on the right seen', async () => {
    const s = await show(view({ takes: [take(1, { isNew: true }), take(2, { isNew: true })] }))
    const thumbs = [...s.container.querySelectorAll('[data-strip] button')]
    expect(thumbs[0]!.textContent).toContain('new')
    expect(s.calls.map((c) => c.url)).toContain('/api/images/inn/takes/2/seen')
    expect(s.calls.map((c) => c.url)).not.toContain('/api/images/inn/takes/1/seen')
  })

  it('a press on the strip, or ← and →, puts a take on the right', async () => {
    const s = await show(view({ takes: three }))
    const thumbs = () => [...s.container.querySelectorAll<HTMLButtonElement>('[data-strip] button')]
    /** Which of the strip's buttons wear the mark, among those that can (as-u870). */
    const marked = () =>
      thumbs().map((t) => t.classList.contains('mark-card') && t.dataset.marked === 'true')
    await s.click(thumbs()[0]!)
    expect(s.right()).toBe('Take 1')
    expect(thumbs()[0]!.getAttribute('aria-pressed')).toBe('true')
    expect(marked()).toEqual([true, false, false])
    await s.key('ArrowRight')
    expect(s.right()).toBe('Take 2')
    expect(marked()).toEqual([false, true, false])
    await s.key('ArrowLeft')
    await s.key('ArrowLeft')
    expect(s.right()).toBe('Take 1')
  })

  it('takes the focus along from the clicked take, so only one take has a ring (as-glet)', async () => {
    const s = await show(view({ takes: [take(1, { chosen: true }), take(2), take(3), take(4)] }), {
      chosenTake: 1,
      status: 'chosen',
    })
    const thumbs = () => [...s.container.querySelectorAll<HTMLButtonElement>('[data-strip] button')]
    await act(async () => {
      thumbs()[0]!.focus()
      thumbs()[0]!.click()
    })
    await s.key('ArrowRight', thumbs()[0]!)
    expect(s.right()).toBe('Take 3')
    expect(document.activeElement).toBe(thumbs()[1]!)
    await s.key('ArrowLeft', thumbs()[1]!)
    expect(document.activeElement).toBe(thumbs()[0]!)
  })

  it('leaves the focus where it is when it is not on a take (as-glet)', async () => {
    const s = await show(view({ takes: three }))
    const button = s.button('Choose') as HTMLButtonElement
    button.focus()
    await s.key('ArrowLeft', button)
    expect(s.right()).toBe('Take 2')
    expect(document.activeElement).toBe(button)
  })

  it('leaves the arrow keys to the count menu', async () => {
    const s = await show(view({ takes: three }))
    await s.key('ArrowLeft', s.container.querySelector('select')!)
    expect(s.right()).toBe('Take 3')
  })

  it('Choose moves the take left and brings the one chosen before to the right, marked "was chosen"', async () => {
    const s = await show(view({ takes: [take(1), take(2, { chosen: true }), take(3)] }), {
      chosenTake: 2,
      status: 'chosen',
    })
    await s.click(s.container.querySelector<HTMLButtonElement>('[data-strip] button')!)
    expect(s.right()).toBe('Take 1')
    await s.click(s.button('Choose'))
    expect(s.calls.at(-1)).toMatchObject({ body: { n: 1 } })
    expect(s.right()).toBe('Take 2')
    const thumbs = [...s.container.querySelectorAll('[data-strip] button')]
    expect(thumbs.some((t) => t.textContent?.includes('was chosen'))).toBe(true)
  })

  it('a refused Choose leaves no "was chosen" on the take still chosen in the game', async () => {
    const s = await show(view({ takes: [take(1), take(2, { chosen: true }), take(3)] }), {
      chosenTake: 2,
      status: 'chosen',
    })
    await s.click(s.container.querySelector<HTMLButtonElement>('[data-strip] button')!)
    globalThis.fetch = (async () =>
      Response.json(
        { ok: false, message: 'content-studio/images/lock.json could not be written.' },
        { status: 409 },
      )) as unknown as typeof fetch
    await s.click(s.button('Choose'))
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10))
    })
    expect(s.text()).toContain('content-studio/images/lock.json could not be written.')
    const thumbs = [...s.container.querySelectorAll('[data-strip] button')]
    expect(thumbs.some((t) => t.textContent?.includes('was chosen'))).toBe(false)
  })

  it('a refused Choose after a chosen one leaves "was chosen" on the take it was on', async () => {
    const s = await show(view({ takes: [take(1), take(2, { chosen: true }), take(3)] }), {
      chosenTake: 2,
      status: 'chosen',
    })
    const thumb = (n: number) =>
      [...s.container.querySelectorAll<HTMLButtonElement>('[data-strip] button')].find((t) =>
        t.textContent?.includes(`Take ${n}`),
      )!
    await s.click(thumb(1))
    await s.click(s.button('Choose'))
    await s.click(thumb(3))
    globalThis.fetch = (async () =>
      Response.json(
        { ok: false, message: 'No choosing now.' },
        { status: 409 },
      )) as unknown as typeof fetch
    await s.click(s.button('Choose'))
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10))
    })
    expect(s.text()).toContain('No choosing now.')
    const labelled = [...s.container.querySelectorAll('[data-strip] button')].filter((t) =>
      t.textContent?.includes('was chosen'),
    )
    expect(labelled.map((t) => t.textContent?.includes('Take 2'))).toEqual([true])
  })

  it('stops a poll that is on its way before showing a choice, so it cannot undo it', async () => {
    const s = await show(view({ takes: [take(1), take(2, { chosen: true }), take(3)] }), {
      chosenTake: 2,
    })
    const cancelled: unknown[] = []
    const real = s.client.cancelQueries.bind(s.client)
    s.client.cancelQueries = ((filters: unknown) => {
      cancelled.push(filters)
      return real(filters as never)
    }) as typeof s.client.cancelQueries
    await s.click(s.button('Choose'))
    expect(cancelled).toEqual([{ queryKey: ['image-takes', 'inn'] }])
    await act(async () => await new Promise((r) => setTimeout(r, 20)))
    await s.click(s.button('Drop'))
    expect(cancelled).toHaveLength(2)
  })

  it('after Choose, focus is on the right side’s Choose button, once the change is done', async () => {
    const s = await show(view({ takes: [take(1), take(2, { chosen: true }), take(3)] }), {
      chosenTake: 2,
    })
    s.button('Choose').focus()
    await s.click(s.button('Choose'))
    await act(async () => {})
    expect(document.activeElement).toBe(s.button('Choose'))
  })

  it('after Choose, focus survives the button being off while the choice is saved (as in Chrome)', async () => {
    const s = await show(view({ takes: [take(1), take(2, { chosen: true }), take(3)] }), {
      chosenTake: 2,
    })
    dropFocusWhenDisabled(s.container)
    let release: () => void = () => {}
    globalThis.fetch = (async () => {
      await new Promise<void>((resolve) => (release = resolve))
      return Response.json({ ok: true })
    }) as unknown as typeof fetch
    s.button('Choose').focus()
    await s.click(s.button('Choose'))
    await act(async () => release())
    for (let i = 0; i < 5; i++) await act(async () => await new Promise((r) => setTimeout(r, 5)))
    expect(document.activeElement).toBe(s.button('Choose'))
  })

  it('after the first Choose from nothing, focus is on the right side’s Choose button', async () => {
    const s = await show(view({ takes: three }))
    s.button('Choose').focus()
    await s.click(s.button('Choose'))
    await act(async () => {})
    expect(document.activeElement).toBe(s.button('Choose'))
  })

  it('asks for the game’s picture of the chosen take only after the choice is saved', async () => {
    const s = await show(view({ takes: three }))
    let release: () => void = () => {}
    globalThis.fetch = (async () => {
      await new Promise<void>((resolve) => (release = resolve))
      return Response.json({ ok: true })
    }) as unknown as typeof fetch
    const current = () =>
      [...s.container.querySelectorAll<HTMLImageElement>('img')].filter((i) =>
        i.src.includes('/current'),
      )
    await s.click(s.button('Choose'))
    expect(current()).toHaveLength(0)
    await act(async () => release())
    for (let i = 0; i < 5; i++) await act(async () => await new Promise((r) => setTimeout(r, 5)))
    expect(current().length).toBeGreaterThan(0)
  })

  it('keeps the arrow keys from also scrolling the strip', async () => {
    const s = await show(view({ takes: three }))
    const event = new KeyboardEvent('keydown', {
      key: 'ArrowLeft',
      bubbles: true,
      cancelable: true,
    })
    await act(async () => {
      s.container.querySelector('[data-strip] button')!.dispatchEvent(event)
    })
    expect(event.defaultPrevented).toBe(true)
  })

  it('hears no keys while the takes load again', async () => {
    const s = await show(view({ takes: three }))
    await act(async () => s.client.removeQueries({ queryKey: ['image-takes', 'inn'] }))
    await s.rerender({ id: 'other' })
    const before = s.calls.length
    await s.key('d')
    expect(s.calls).toHaveLength(before)
  })

  it('Drop removes the take on the right at once, and the next one comes to the right', async () => {
    const s = await show(view({ takes: three }))
    await s.click(s.container.querySelector<HTMLButtonElement>('[data-strip] button')!)
    await s.click(s.button('Drop'))
    expect(s.calls.at(-1)).toMatchObject({ url: '/api/images/inn/takes/1', method: 'DELETE' })
    expect(s.right()).toBe('Take 2')
  })
})

/**
 * Shows `data` with a Choose or a Drop answered by `answer`, and the takes really read again
 * afterwards, as in the app: the server still holds `data`, unless `reread` says otherwise.
 */
async function showRefusing(
  data: ImageTakesView,
  answer: () => Response,
  { reread = () => Response.json(data), over = {} as RowOver } = {},
) {
  const s = await show(data, over)
  globalThis.fetch = (async (url: string, init?: RequestInit) =>
    String(url).endsWith('/choose') || init?.method === 'DELETE'
      ? answer()
      : reread()) as unknown as typeof fetch
  s.client.setQueryDefaults(['image-takes', 'inn'], { enabled: true, staleTime: Infinity })
  await s.rerender({})
  const thumb = (n: number) =>
    [...s.container.querySelectorAll<HTMLButtonElement>('[data-strip] button')].find((t) =>
      t.textContent?.includes(`Take ${n}`),
    )!
  const strip = () =>
    [...s.container.querySelectorAll('[data-strip] button')].map((t) => t.textContent)
  const settle = () =>
    act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20))
    })
  return { ...s, thumb, strip, settle }
}

/** A read of the takes that fails. */
const unreadable = () => new Response('', { status: 500 })

describe('a Choose or Drop while the studio is stopped', () => {
  const stopped = 'The studio is not running. Start content-studio again in the terminal.'
  const unreached = () => {
    throw new TypeError('Failed to fetch')
  }

  for (const action of ['Choose', 'Drop']) {
    it(`says so under the comparison after a ${action}, not the browser’s words`, async () => {
      const s = await showRefusing(view({ takes: three }), unreached, { reread: unreached })
      await s.click(s.button(action))
      await s.settle()
      expect(s.container.querySelector('.adopt-error')?.textContent).toBe(stopped)
      expect(s.text()).not.toContain('Failed to fetch')
    })
  }
})

describe('a refused Choose and the take compared', () => {
  const refused = 'Take could not be brought to the game’s look.'
  const refusal = () => Response.json({ ok: false, message: refused }, { status: 409 })

  it('puts the take that was being chosen back on the right, none chosen before', async () => {
    const s = await showRefusing(view({ takes: three }), refusal)
    await s.click(s.thumb(2))
    await s.click(s.button('Choose'))
    await s.settle()
    expect(s.text()).toContain(refused)
    expect(s.right()).toBe('Take 2')
  })

  it('puts it back on the right when another take stays chosen', async () => {
    const s = await showRefusing(
      view({ takes: [take(1), take(2, { chosen: true }), take(3), take(4)] }),
      refusal,
    )
    await s.click(s.thumb(3))
    await s.click(s.button('Choose'))
    await s.settle()
    expect(s.left()).toBe('Take 2')
    expect(s.right()).toBe('Take 3')
  })

  it('puts it back on the right when the request itself fails', async () => {
    const s = await showRefusing(view({ takes: three }), () => new Response('', { status: 500 }))
    await s.click(s.thumb(1))
    await s.click(s.button('Choose'))
    await s.settle()
    expect(s.text()).toContain('changing the takes answered 500')
    expect(s.right()).toBe('Take 1')
  })

  /** The takes with Choose on take 2 refused, its error shown. */
  async function refusedOnTake2(answer: () => Response = refusal) {
    const s = await showRefusing(view({ takes: three }), answer)
    await s.click(s.thumb(2))
    await s.click(s.button('Choose'))
    await s.settle()
    return s
  }

  for (const key of ['ArrowLeft', 'ArrowRight']) {
    it(`removes the error when ${key} steps to another take`, async () => {
      const s = await refusedOnTake2()
      await s.key(key)
      await s.settle()
      expect(s.right()).not.toBe('Take 2')
      expect(s.text()).not.toContain(refused)
    })
  }

  it('removes the error when another take is clicked', async () => {
    const s = await refusedOnTake2()
    await s.click(s.thumb(3))
    await s.settle()
    expect(s.right()).toBe('Take 3')
    expect(s.text()).not.toContain(refused)
  })

  it('removes the error of a failed request the same way', async () => {
    const s = await refusedOnTake2(() => new Response('', { status: 500 }))
    await s.click(s.thumb(3))
    await s.settle()
    expect(s.text()).not.toContain('changing the takes answered 500')
  })

  it('keeps the error while the same take stays compared', async () => {
    const s = await refusedOnTake2()
    await s.click(s.thumb(2))
    await s.settle()
    expect(s.text()).toContain(refused)
  })

  it('still puts the refused take back when another is clicked before the answer', async () => {
    let answer = (_: Response) => {}
    const later = new Promise<Response>((resolve) => (answer = resolve))
    const s = await showRefusing(view({ takes: three }), () => later as unknown as Response)
    await s.click(s.thumb(2))
    await s.click(s.button('Choose'))
    expect(s.right()).toBe('Take 3')
    await s.click(s.thumb(1))
    expect(s.right()).toBe('Take 1')
    await act(async () => answer(refusal()))
    await s.settle()
    expect(s.right()).toBe('Take 2')
    expect(s.text()).toContain(refused)
  })

  it('shows the page as it was when the read after the refusal also fails', async () => {
    const s = await showRefusing(
      view({ takes: [take(1), take(2, { chosen: true }), take(3), take(4)] }),
      refusal,
      { reread: unreadable, over: { chosenTake: 2, status: 'chosen' } },
    )
    await s.click(s.thumb(3))
    const before = s.strip()
    await s.click(s.button('Choose'))
    await s.settle()
    expect(s.text()).toContain(refused)
    expect(s.left()).toBe('Take 2')
    expect(s.right()).toBe('Take 3')
    expect(s.strip()).toEqual(before)
    expect(s.text()).not.toContain('was chosen')
  })

  it('keeps what a read after the refusal brings', async () => {
    const data = view({ takes: three })
    const s = await showRefusing(data, refusal, {
      reread: () => Response.json(view({ takes: [...three, take(4)] })),
    })
    await s.click(s.thumb(2))
    await s.click(s.button('Choose'))
    await s.settle()
    expect(s.strip()).toHaveLength(4)
    expect(s.right()).toBe('Take 2')
  })
})

describe('a refused Drop', () => {
  const refused = 'content-studio/images/lock.json could not be written.'
  const refusal = () => Response.json({ ok: false, message: refused }, { status: 409 })

  it('puts the take back on the right, with focus on it in the strip', async () => {
    const s = await showRefusing(view({ takes: three }), refusal)
    await s.click(s.thumb(1))
    await s.click(s.button('Drop'))
    await s.settle()
    expect(s.text()).toContain(refused)
    expect(s.right()).toBe('Take 1')
    expect(document.activeElement).toBe(s.thumb(1))
  })

  it('shows the page as it was when the read after it also fails', async () => {
    const s = await showRefusing(view({ takes: three }), unreadable, { reread: unreadable })
    await s.click(s.thumb(2))
    const before = s.strip()
    await s.click(s.button('Drop'))
    await s.settle()
    expect(s.text()).toContain('changing the takes answered 500')
    expect(s.strip()).toEqual(before)
    expect(s.right()).toBe('Take 2')
  })
})

describe('un-choosing', () => {
  const chosen = () =>
    show(view({ takes: [take(2, { chosen: true })] }), { chosenTake: 2, status: 'chosen' })

  it('asks first, with the exact words, and Cancel changes nothing', async () => {
    const s = await chosen()
    await s.click(s.button('Un-choose'))
    expect(s.text()).toContain('Un-choose take 2?')
    expect(s.text()).toContain(
      'The game shows no image here until you choose another. Take 2 stays among the takes.',
    )
    await s.click(s.button('Cancel'))
    expect(s.calls).toHaveLength(0)
    expect(s.text()).not.toContain('Un-choose take 2?')
    expect(document.activeElement?.textContent).toBe('Un-choose')
  })

  it('un-chooses on the second Un-choose', async () => {
    const s = await chosen()
    await s.click(s.button('Un-choose'))
    await s.click(s.button('Un-choose'))
    expect(s.calls.at(-1)).toMatchObject({ url: '/api/images/inn/unchoose', method: 'POST' })
  })
})

describe('patches set aside', () => {
  const patch = (title: string, chosenOn: number[], chosenOnGone = false) => ({
    id: title.toLowerCase().replace(/ /g, '-'),
    title,
    description: '',
    words: '',
    changed: false,
    gameChanged: false,
    gameWas: null,
    chosenOn,
    chosenOnGone,
    chosenArea: chosenOf(true, null),
  })
  const three = [patch('Bread taken', [2]), patch('Door open', [2]), patch('Lamp lit', [2])]
  /** Take 2 is in the game with these patches chosen on it; takes 1 and 4 are others. */
  const inGame = (patches = three, answer: unknown = { ok: true }) =>
    show(
      view({ takes: [take(1), take(2, { chosen: true }), take(4)] }),
      { chosenTake: 2, status: 'chosen', patches },
      undefined,
      answer,
    )
  const q = (s: Awaited<ReturnType<typeof inGame>>) =>
    s.container.querySelector('[role="alertdialog"]')

  it('asks before Choose, in the place of the picture in the game, and names the patches', async () => {
    const s = await inGame()
    await s.click(s.button('Choose'))
    expect(s.calls).toHaveLength(0)
    expect(s.container.querySelector('[data-side="left"] [role="alertdialog"]')).not.toBeNull()
    expect(s.text()).toContain('Choose take 4?')
    expect(s.text()).toContain(
      '3 chosen patches were made on take 2. The game will stop showing them until you make new ones.',
    )
    expect([...q(s)!.querySelectorAll('li')].map((li) => li.textContent)).toEqual([
      'Bread taken',
      'Door open',
      'Lamp lit',
    ])
    expect(s.text()).toContain('Choosing take 2 again brings them all back.')
    expect(s.button('Choose take 4')).toBeDefined()
    expect(document.activeElement?.textContent).toBe('Choose take 4')
    // the take on the right stays in view with Drop and Choose off
    expect(s.right()).toBe('Take 4')
    expect(isOff(s.button('Drop'))).toBe(true)
    expect(isOff(s.button('Choose'))).toBe(true)
  })

  it('chooses on the yes and not before', async () => {
    const s = await inGame()
    await s.click(s.button('Choose'))
    await s.click(s.button('Choose take 4'))
    expect(s.calls.at(-1)).toMatchObject({ url: '/api/images/inn/choose', body: { n: 4 } })
    expect(q(s)).toBeNull()
  })

  it('asks the same on C, rests ← → C D while open, and Cancel returns focus to Choose', async () => {
    const s = await inGame()
    await s.key('c')
    expect(s.text()).toContain('Choose take 4?')
    await s.key('ArrowLeft')
    await s.key('c')
    await s.key('d')
    expect(s.right()).toBe('Take 4')
    expect(s.calls).toHaveLength(0)
    await s.click(s.button('Cancel'))
    expect(s.calls).toHaveLength(0)
    expect(q(s)).toBeNull()
    expect(document.activeElement?.textContent).toBe('Choose C')
  })

  it('says the singular words for one patch', async () => {
    const s = await inGame([patch('Bread taken', [2])])
    await s.click(s.button('Choose'))
    expect(s.text()).toContain(
      '1 chosen patch was made on take 2. The game will stop showing it until you make a new one.',
    )
    expect(s.text()).toContain('Choosing take 2 again brings it back.')
  })

  it('says which patches come back with the take chosen', async () => {
    const s = await inGame([
      patch('Bread taken', [2]),
      patch('Door open', [4]),
      patch('Lamp lit', [4]),
    ])
    await s.click(s.button('Choose'))
    expect(s.text()).toContain(
      '2 patches made on take 4 come back: Door open, Lamp lit. Choosing take 2 again brings Bread taken back.',
    )
  })

  it('does not ask when the take in the game has no chosen patches, even if the new one has some', async () => {
    const s = await inGame([patch('Door open', [4]), patch('Well', [])])
    await s.click(s.button('Choose'))
    expect(q(s)).toBeNull()
    expect(s.calls.at(-1)).toMatchObject({ url: '/api/images/inn/choose' })
  })

  it('keeps the question open with the studio’s message in red when the choice cannot be saved', async () => {
    const s = await inGame(three, { ok: false, message: 'manifest.json cannot be used' })
    await s.click(s.button('Choose'))
    await s.click(s.button('Choose take 4'))
    expect(q(s)).not.toBeNull()
    expect(q(s)!.querySelector('.adopt-error')?.textContent).toBe('manifest.json cannot be used')
    expect(s.left()).not.toBe('Take 4')
  })

  it('adds the patches to the Un-choose question, with its own words and button', async () => {
    const s = await inGame()
    await s.click(s.button('Un-choose'))
    expect(s.text()).toContain('Un-choose take 2?')
    expect(s.text()).toContain(
      'The game shows no image here until you choose another. Take 2 stays among the takes.',
    )
    expect(s.text()).toContain('3 chosen patches were made on take 2.')
    expect([...q(s)!.querySelectorAll('li')]).toHaveLength(3)
    expect(s.text()).toContain('Choosing take 2 again brings them all back.')
    await s.click(s.button('Un-choose'))
    expect(s.calls.at(-1)).toMatchObject({ url: '/api/images/inn/unchoose' })
  })

  it('asks before Drop of a take with patches set aside, in the place of its picture', async () => {
    const s = await inGame([
      patch('Bread taken', [4]),
      patch('Door open', [4]),
      patch('Lamp lit', []),
    ])
    await s.click(s.button('Drop'))
    expect(s.calls).toHaveLength(0)
    expect(s.container.querySelector('[data-side="right"] [role="alertdialog"]')).not.toBeNull()
    expect(s.text()).toContain('Drop take 4?')
    expect(s.text()).toContain(
      '2 chosen patches were made on take 4. After this they cannot be brought back; only new ones can be made.',
    )
    expect([...q(s)!.querySelectorAll('li')].map((li) => li.textContent)).toEqual([
      'Bread taken',
      'Door open',
    ])
    await s.click(s.button('Cancel'))
    expect(document.activeElement?.textContent).toBe('Drop D')
    await s.key('d')
    await s.click(s.button('Drop take 4'))
    expect(s.calls.at(-1)).toMatchObject({ url: '/api/images/inn/takes/4', method: 'DELETE' })
  })

  it('keeps the question’s words on screen until the save and the reload are done', async () => {
    const s = await inGame()
    await s.click(s.button('Choose'))
    // the project reload after the save is slow: the row already shows the new take meanwhile
    globalThis.fetch = (async () => new Promise(() => {})) as unknown as typeof fetch
    await s.click(s.button('Choose take 4'))
    s.rerender({ chosenTake: 4, patches: three.map((p) => ({ ...p, chosenOn: [2] })) })
    expect(q(s)!.textContent).toContain('3 chosen patches were made on take 2.')
    expect(q(s)!.querySelectorAll('li')).toHaveLength(3)
  })

  it('Cancel of the Drop question returns focus to Drop, with the button and with D', async () => {
    const s = await inGame([patch('Bread taken', [4])])
    await s.key('d')
    await s.click(s.button('Cancel'))
    expect(document.activeElement?.textContent).toBe('Drop D')
  })

  it('keeps the Choose question’s message when another take is clicked under it', async () => {
    const s = await inGame()
    globalThis.fetch = (async () => {
      throw new Error('network down')
    }) as unknown as typeof fetch
    await s.click(s.button('Choose'))
    await s.click(s.button('Choose take 4'))
    for (let i = 0; i < 20 && !q(s)?.querySelector('.adopt-error'); i++) {
      await act(async () => new Promise((resolve) => setTimeout(resolve, 5)))
    }
    const other = [...s.container.querySelectorAll('[data-strip] button')].find((b) =>
      b.textContent?.includes('Take 1'),
    )!
    await s.click(other)
    await act(async () => new Promise((resolve) => setTimeout(resolve, 20)))
    expect(s.right()).toBe('Take 1')
    expect(q(s)!.querySelector('.adopt-error')?.textContent).toBe('network down')
  })

  it('keeps the Un-choose question open with the message, also when the request fails', async () => {
    const refused = await inGame(three, { ok: false, message: 'cannot be used' })
    await refused.click(refused.button('Un-choose'))
    await refused.click(refused.button('Un-choose'))
    for (let i = 0; i < 20 && !q(refused)?.querySelector('.adopt-error'); i++) {
      await act(async () => new Promise((resolve) => setTimeout(resolve, 5)))
    }
    expect(q(refused)!.querySelector('.adopt-error')?.textContent).toBe('cannot be used')
    const failed = await inGame()
    globalThis.fetch = (async () => {
      throw new Error('network down')
    }) as unknown as typeof fetch
    await failed.click(failed.button('Choose'))
    await failed.click(failed.button('Choose take 4'))
    for (let i = 0; i < 20 && !q(failed)?.querySelector('.adopt-error'); i++) {
      await act(async () => new Promise((resolve) => setTimeout(resolve, 5)))
    }
    expect(q(failed)!.querySelector('.adopt-error')?.textContent).toBe('network down')
    expect(q(failed)!.textContent).toContain('3 chosen patches were made on take 2.')
  })

  it('switches Un-choose off while a question is open', async () => {
    const s = await inGame([patch('Bread taken', [4])])
    await s.click(s.button('Drop'))
    expect(isOff(s.button('Un-choose'))).toBe(true)
  })

  it('drops at once a take with no patches set aside', async () => {
    const s = await inGame()
    await s.click(s.button('Drop'))
    expect(q(s)).toBeNull()
    expect(s.calls.at(-1)).toMatchObject({ method: 'DELETE' })
  })

  it('keeps the Drop question open with the message when the drop cannot be saved', async () => {
    const s = await inGame([patch('Bread taken', [4])], { ok: false, message: 'no luck' })
    await s.click(s.button('Drop'))
    await s.click(s.button('Drop take 4'))
    for (let i = 0; i < 20 && !q(s)?.querySelector('.adopt-error'); i++) {
      await act(async () => new Promise((resolve) => setTimeout(resolve, 5)))
    }
    expect(q(s)!.querySelector('.adopt-error')?.textContent).toBe('no luck')
    expect(s.right()).toBe('Take 4')
  })
})

describe('named areas set aside', () => {
  const box = { x: 1, y: 1, width: 10, height: 10 }
  const area = (title: string, ...takes: number[]) => ({
    id: title.toLowerCase().replace(/ /g, '-'),
    title,
    placed: takes.includes(2),
    box: takes.includes(2) ? box : null,
    boxes: Object.fromEntries(takes.map((n) => [n, box])),
    elsewhere: [],
    elsewhereGone: false,
  })
  const patch = (title: string, chosenOn: number[]) => ({
    id: title.toLowerCase().replace(/ /g, '-'),
    title,
    description: '',
    words: '',
    changed: false,
    gameChanged: false,
    gameWas: null,
    chosenOn,
    chosenOnGone: false,
    chosenArea: chosenOf(true, null),
  })
  const five = ['Bucket', 'Well', 'Cottage door', 'Old oak', 'Path north'].map((t) => area(t, 2))
  const inGame = (
    areas = five,
    patches: ReturnType<typeof patch>[] = [],
    answer: unknown = { ok: true },
  ) =>
    show(
      view({ takes: [take(1), take(2, { chosen: true }), take(4)] }),
      { chosenTake: 2, status: 'chosen', areas, patches },
      undefined,
      answer,
    )
  const q = (s: Awaited<ReturnType<typeof inGame>>) =>
    s.container.querySelector('[role="alertdialog"]')
  const items = (s: Awaited<ReturnType<typeof inGame>>) =>
    [...q(s)!.querySelectorAll('li')].map((li) => li.textContent)

  it('asks before Choose when areas are placed, naming them with no headings', async () => {
    const s = await inGame()
    await s.click(s.button('Choose'))
    expect(s.calls).toHaveLength(0)
    expect(s.container.querySelector('[data-side="left"] [role="alertdialog"]')).not.toBeNull()
    expect(s.text()).toContain('Choose take 4?')
    expect(s.text()).toContain(
      '5 named areas are placed on take 2. The game will stop using them until you place them on take 4.',
    )
    expect(items(s)).toEqual(['Bucket', 'Well', 'Cottage door', 'Old oak', 'Path north'])
    expect(q(s)!.querySelector('h4')).toBeNull()
    expect(s.text()).toContain('Choosing take 2 again brings them all back.')
    expect(document.activeElement?.textContent).toBe('Choose take 4')
    expect(isOff(s.button('Drop'))).toBe(true)
    await s.click(s.button('Choose take 4'))
    expect(s.calls.at(-1)).toMatchObject({ url: '/api/images/inn/choose', body: { n: 4 } })
  })

  it('names only the areas placed on the take in the game', async () => {
    const s = await inGame([area('Bucket', 2), area('Well', 1)])
    await s.click(s.button('Choose'))
    expect(items(s)).toEqual(['Bucket'])
    expect(s.text()).toContain('1 named area is placed on take 2.')
    expect(s.text()).toContain('Choosing take 2 again brings it back.')
  })

  it('asks once for patches and areas, in two lists under small headings, patches first', async () => {
    const s = await inGame([area('Bucket', 2), area('Well', 2)], [patch('Door open', [2])])
    await s.click(s.button('Choose'))
    expect(s.text()).toContain(
      'Take 2 has 1 chosen patch and 2 placed named areas. The game will stop showing the patch and stop using the areas until you make and place them again.',
    )
    expect([...q(s)!.querySelectorAll('h4')].map((h) => h.textContent)).toEqual([
      'Patches',
      'Named areas',
    ])
    expect(items(s)).toEqual(['Door open', 'Bucket', 'Well'])
  })

  it('counts the areas that come back with the take chosen', async () => {
    const s = await inGame([area('Bucket', 2), area('Well', 4), area('Gate', 4)])
    await s.click(s.button('Choose'))
    expect(s.text()).toContain(
      '2 named areas placed on take 4 come back. Choosing take 2 again brings back what leaves now.',
    )
  })

  it('asks nothing when the take in the game has no placed areas, also if the new one has some', async () => {
    const s = await inGame([area('Bucket', 4), area('Well')])
    await s.click(s.button('Choose'))
    expect(q(s)).toBeNull()
    expect(s.calls.at(-1)).toMatchObject({ url: '/api/images/inn/choose' })
  })

  it('adds the areas to the Un-choose question', async () => {
    const s = await inGame()
    await s.click(s.button('Un-choose'))
    expect(s.text()).toContain('Un-choose take 2?')
    expect(s.text()).toContain(
      'The game shows no image here until you choose another. Take 2 stays among the takes.',
    )
    expect(s.text()).toContain(
      '5 named areas are placed on take 2. The game will stop using them until you place them on another take.',
    )
    await s.click(s.button('Un-choose'))
    expect(s.calls.at(-1)).toMatchObject({ url: '/api/images/inn/unchoose' })
  })

  it('asks before Drop of a take with areas set aside on it, in the place of its picture', async () => {
    const s = await inGame([area('Bucket', 4), area('Well', 4), area('Gate', 2)])
    await s.click(s.button('Drop'))
    expect(s.calls).toHaveLength(0)
    expect(s.container.querySelector('[data-side="right"] [role="alertdialog"]')).not.toBeNull()
    expect(s.text()).toContain('Drop take 4?')
    expect(s.text()).toContain(
      '2 named areas were placed on take 4. After this they cannot be brought back; only new ones can be placed.',
    )
    expect(items(s)).toEqual(['Bucket', 'Well'])
    await s.click(s.button('Cancel'))
    expect(document.activeElement?.textContent).toBe('Drop D')
    await s.key('d')
    await s.click(s.button('Drop take 4'))
    expect(s.calls.at(-1)).toMatchObject({ url: '/api/images/inn/takes/4', method: 'DELETE' })
  })

  it('keeps the question open with the message in red when it cannot be saved', async () => {
    const s = await inGame(five, [], { ok: false, message: 'manifest.json cannot be used' })
    await s.click(s.button('Choose'))
    await s.click(s.button('Choose take 4'))
    expect(q(s)!.querySelector('.adopt-error')?.textContent).toBe('manifest.json cannot be used')
  })
})

describe('making takes', () => {
  const making = [
    { n: 4, state: 'making' as const, elapsed: 10, expected: 60 },
    { n: 5, state: 'waiting' as const, elapsed: 0, expected: 60 },
  ]

  it('shows each take in the strip at once, with Stop, and the menus wait', async () => {
    const s = await show(view({ takes: [take(1), take(2)], making }))
    expect(s.text()).toContain('making · about 50 s left')
    expect(s.text()).toContain('waiting')
    expect(s.container.querySelectorAll('[role="progressbar"]')).toHaveLength(2)
    expect(isOff(s.button('Stop'))).toBe(false)
    expect(isOff(s.container.querySelector<HTMLSelectElement>('select')!)).toBe(true)
    expect(isOff(s.button('Make 4 takes'))).toBe(true)
    await s.click(s.button('Stop'))
    expect(s.calls.at(-1)).toMatchObject({ url: '/api/images/inn/stop', method: 'POST' })
  })

  it('after Make takes, focus stays in the Takes section, so ← and → still step the right side (as in Chrome)', async () => {
    const s = await show(view({ takes: [take(1), take(2), take(3)] }))
    dropFocusWhenDisabled(s.container)
    let release: () => void = () => {}
    globalThis.fetch = (async () => {
      await new Promise<void>((resolve) => (release = resolve))
      return Response.json({ ok: true })
    }) as unknown as typeof fetch
    const makeButton = s.button('Make 4 takes')
    makeButton.focus()
    const scrolls: unknown[] = []
    const focus = HTMLElement.prototype.focus
    HTMLElement.prototype.focus = function (options?: FocusOptions) {
      scrolls.push(options?.preventScroll)
      focus.call(this, options)
    }
    cleanups.push(() => (HTMLElement.prototype.focus = focus))
    await s.click(makeButton)
    const onRight = s.container.querySelector('[data-strip] [aria-pressed="true"]')
    expect(onRight?.textContent).toContain('Take 3')
    expect(document.activeElement).toBe(onRight)
    // A press with the mouse leaves the page where it is, with the strip below the fold.
    expect(scrolls.at(-1)).toBe(true)
    expect(s.right()).toBe('Take 3')
    await s.key('ArrowLeft', document.activeElement!)
    expect(s.right()).toBe('Take 2')
    await act(async () => release())
  })

  it('after the first Make takes, focus stays in the Takes section (as in Chrome)', async () => {
    const s = await show(view())
    dropFocusWhenDisabled(s.container)
    s.button('Make 4 takes').focus()
    await s.click(s.button('Make 4 takes'))
    expect(document.activeElement?.textContent).toBe('Comparing')
  })

  it('does not move the right side when a take finishes', async () => {
    const first = await show(view({ takes: [take(1)] }))
    expect(first.right()).toBe('Take 1')
    const s = await show(view({ takes: [take(1), take(2, { isNew: true })] }))
    await s.click(s.container.querySelector<HTMLButtonElement>('[data-strip] button')!)
    expect(s.right()).toBe('Take 1')
    expect(s.container.textContent).toContain('new')
  })

  it('keeps the number of takes picked after Make', async () => {
    const s = await show(view({ takes: three }))
    const count = s.container.querySelector<HTMLSelectElement>('select.takes-count')!
    await act(async () => {
      count.value = '6'
      count.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await s.click(s.button('Make 6 takes'))
    expect(s.calls.at(-1)).toMatchObject({ body: { count: 6 } })
    expect(count.value).toBe('6')
    expect(s.button('Make 6 takes')).toBeTruthy()
  })
})

describe('what can go wrong', () => {
  it('when images cannot be made, it says so and links Setup, but takes can still be chosen and dropped', async () => {
    const s = await show(
      view({
        generator: { ok: false, message: 'mflux is not on the PATH', fix: 'uv tool install mflux' },
        takes: three,
      }),
    )
    expect(s.text()).toContain('Images can’t be made yet.'.replace('’', "'"))
    expect(s.text()).toContain(
      'No image model can run on this computer. Setup says what is missing.',
    )
    expect(s.container.querySelector('a')?.getAttribute('href')).toBe('#/setup')
    expect(isOff(s.button('Make 4 takes'))).toBe(true)
    expect(isOff(s.container.querySelector<HTMLSelectElement>('select')!)).toBe(true)
    expect(isOff(s.button('Choose'))).toBe(false)
    expect(isOff(s.button('Drop'))).toBe(false)
  })

  it('on a PC with no card, says why in the red box, and why on the buttons', async () => {
    const why = 'No NVIDIA card was found. Setup says what is missing.'
    const s = await show(
      view({
        generator: {
          ok: false,
          why,
          message: `Images can't be made yet. ${why}`,
          fix: 'Setup says what is missing.',
        },
        takes: three,
      }),
    )
    expect(s.text()).toContain("Images can't be made yet.")
    expect(s.text()).toContain(why)
    expect(s.container.querySelector('a')?.getAttribute('href')).toBe('#/setup')
    expect(s.button('Make 4 takes').getAttribute('data-why')).toBe(
      `Images can't be made yet. ${why}`,
    )
    expect(isOff(s.button('Choose'))).toBe(false)
  })

  it('keeps the red box as far from the panels under it as the lines page does', async () => {
    const s = await show(
      view({ generator: { ok: false, message: 'mflux is not on the PATH', fix: 'x' } }),
    )
    // The lines page's box sits in the page column, spaced by the column's gap; the Make tab's
    // box sits in its tab, so it brings that space itself.
    const column = document.createElement('div')
    column.className = 'content'
    const gap = valuesInEveryWindow(column, 'gap')[0]!.split(': ')[1]!
    const box = s.container.querySelector('.errbox')!
    expect(valuesInEveryWindow(box, 'margin-bottom')).toEqual([`.image-make-wait: ${gap}`])
  })

  it("keeps a failed read's box as far from the panels under it as the red box", async () => {
    const s = await showRefusing(view({ takes: three }), unreadable, { reread: unreadable })
    await act(async () => {
      await s.client.refetchQueries({ queryKey: ['image-takes', 'inn'] })
    })
    await s.settle()
    const under = s.container.querySelector('.read-failed')!.nextElementSibling!
    expect(under.className).toBe('image-workbench')
    expect(valuesInEveryWindow(under, 'margin-top')).toEqual([
      '.read-failed + .image-workbench: 20px',
    ])
  })

  it('on a PC, keeps models it cannot run out of the menu', async () => {
    const models = view({}).models.map((m) =>
      m.id === 'klein' ? m : { ...m, cannotRun: true as const },
    )
    const s = await show(view({ models, projectModel: 'z-image-turbo' }))
    expect(s.text()).toContain(
      "Z-Image-Turbo, the project's image model, can't run on this computer, so these takes use FLUX.2 klein.",
    )
    expect(
      [...s.container.querySelectorAll<HTMLOptionElement>('select.takes-model option')].map(
        (o) => o.value,
      ),
    ).toEqual(['klein'])
  })

  it('while the lock cannot be read, nothing is chosen or dropped', async () => {
    const s = await show(view({ takes: [take(1), take(2)], lockUnread: true }))
    expect(isOff(s.button('Choose'))).toBe(true)
    expect(isOff(s.button('Drop'))).toBe(true)
  })

  it('while the lock cannot be read, the In the game side claims nothing about the take', async () => {
    const hint =
      'Which take the game shows is not known until the images lock can be read; fix it, then reload.'
    for (const over of [{}, { gameFile: { file: 'a.png', exists: true } }]) {
      for (const takes of [[], [take(1), take(2)]]) {
        const s = await show(view({ takes, lockUnread: true }), over)
        const left = s.container.querySelector('[data-side="left"]')!
        expect(left.textContent).toContain('The images lock could not be read')
        expect(left.textContent).toContain(hint)
        expect(left.querySelector('.image-take-empty')).not.toBeNull()
        expect(left.querySelector('[data-unknown="true"]')).not.toBeNull()
        for (const claim of ['No picture yet', 'The game', 'Choose a take and', 'Un-choose'])
          expect(left.textContent).not.toContain(claim)
        if (takes.length > 0)
          expect(s.text()).toContain(
            'Choosing, dropping and un-choosing wait until the images lock',
          )
      }
    }
    const none = await show(view({ takes: [], lockUnread: true }))
    expect(none.text()).toContain('Make takes to compare them here.')
  })

  it('while the lock cannot be read, the empty frame is as wide as the take beside it can be', async () => {
    const s = await show(view({ takes: [take(1), take(2)], lockUnread: true }))
    const frame = s.container.querySelector<HTMLElement>('[data-side="left"] .image-take-empty')!
    const picture = s.container.querySelector<HTMLElement>('[data-side="right"] img')!
    expect(frame.style.maxWidth).not.toBe('')
    expect(frame.style.maxWidth).toBe(picture.style.maxWidth)
  })

  it('shows only the latest action’s refusal', async () => {
    const s = await show(view({ takes: three }))
    globalThis.fetch = (async (_url: string, init?: RequestInit) =>
      init?.method === 'DELETE'
        ? Response.json({ ok: true })
        : Response.json(
            { ok: false, message: 'No choosing now.' },
            { status: 409 },
          )) as unknown as typeof fetch
    await s.click(s.button('Choose'))
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10))
    })
    expect(s.text()).toContain('No choosing now.')
    await s.click(s.button('Drop'))
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10))
    })
    expect(s.text()).not.toContain('No choosing now.')
  })

  it('shows a refusal under the buttons', async () => {
    const s = await show(view({ takes: three }))
    globalThis.fetch = (async () =>
      Response.json(
        { ok: false, message: 'That take is gone.' },
        { status: 409 },
      )) as unknown as typeof fetch
    await s.click(s.button('Drop'))
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10))
    })
    expect(s.text()).toContain('That take is gone.')
  })
})

describe('the Takes section’s model menu', () => {
  type Id = 'klein' | 'z-image-turbo' | 'qwen-image'
  /** Only this model is here; the other two are not downloaded. */
  const only = (id: Id) => [
    model('klein', id === 'klein' ? 'whole' : 'absent'),
    model('z-image-turbo', id === 'z-image-turbo' ? 'whole' : 'absent'),
    model('qwen-image', id === 'qwen-image' ? 'whole' : 'absent'),
  ]
  const model = (id: Id, download: 'whole' | 'partial' | 'absent', failed = false) => ({
    id,
    installed: download === 'whole',
    download,
    failed,
  })
  const modelMenu = (s: { container: HTMLElement }) =>
    s.container.querySelector<HTMLSelectElement>('select[aria-label="Model for new takes"]')!
  /** The text of the closed menu's face, which wraps in a narrow window. */
  const faceOf = (s: { container: HTMLElement }) =>
    modelMenu(s).closest('.menu-face')!.firstElementChild!.textContent
  const pick = (s: { container: HTMLElement }, value: string) =>
    act(async () => {
      modelMenu(s).value = value
      modelMenu(s).dispatchEvent(new Event('change', { bubbles: true }))
    })

  it('comes before the count menu, starts on the project’s model, and lists the three with their times', async () => {
    const s = await show(view({ takes: three }))
    const menus = [...s.container.querySelectorAll('select')].map((m) =>
      m.getAttribute('aria-label'),
    )
    expect(menus).toEqual(['Model for new takes', 'Number of new takes'])
    expect(modelMenu(s).value).toBe('klein')
    expect([...modelMenu(s).options].map((o) => o.textContent)).toEqual([
      'FLUX.2 klein 4B — a guess: about 20 s a take',
      'Z-Image-Turbo — a guess: about 1 min a take',
      'Qwen-Image — a guess: about 4 min a take',
    ])
    // Closed, a face that can wrap shows the short name and the time; the list keeps full entries.
    expect(faceOf(s)).toBe('FLUX.2 klein — a guess: about 20 s a take')
    expect(modelMenu(s).options[0]!.hasAttribute('label')).toBe(false)
  })

  it('reads each model for itself: timed here loses the word guess, the other keeps it', async () => {
    const s = await show(view({ takes: three }))
    await act(async () => {
      s.client.setQueryData(['image-take-times'], {
        ...figuresOf({}),
        klein: { seconds: 23, guess: false },
        'z-image-turbo': { seconds: 60, guess: true },
        'qwen-image': { seconds: 240, guess: true },
        'qwen-edit': { seconds: 480, guess: true },
        'klein-edit': { seconds: 20, guess: true },
        'klein-like': { seconds: 25, guess: true },
        'klein-layout': { seconds: 20, guess: true },
      })
      await new Promise((resolve) => setTimeout(resolve, 5))
    })
    expect([...modelMenu(s).options].map((o) => o.textContent)).toEqual([
      'FLUX.2 klein 4B — about 25 s a take',
      'Z-Image-Turbo — a guess: about 1 min a take',
      'Qwen-Image — a guess: about 4 min a take',
    ])
    expect(faceOf(s)).toBe('FLUX.2 klein — about 25 s a take')
  })

  it('has the face follow the model picked', async () => {
    const s = await show(view({ takes: three }))
    await pick(s, 'z-image-turbo')
    expect(faceOf(s)).toBe('Z-Image-Turbo — a guess: about 1 min a take')
  })

  it('starts on Setup’s model when that is the other one', async () => {
    const s = await show(view({ takes: three, projectModel: 'z-image-turbo' }))
    expect(modelMenu(s).value).toBe('z-image-turbo')
  })

  it('makes takes with Qwen-Image when it is picked, and a missing Qwen-Image is listed but cannot be picked', async () => {
    const s = await show(view({ takes: three }))
    await pick(s, 'qwen-image')
    expect(modelMenu(s).value).toBe('qwen-image')
    expect(faceOf(s)).toBe('Qwen-Image — a guess: about 4 min a take')
    await s.click(s.button('Make 4 takes'))
    expect(s.calls.at(-1)).toMatchObject({ body: { count: 4, model: 'qwen-image' } })
    const absent = await show(
      view({
        takes: three,
        models: [
          model('klein', 'whole'),
          model('z-image-turbo', 'whole'),
          model('qwen-image', 'absent'),
        ],
      }),
    )
    const q = modelMenu(absent).options[2]!
    expect(q.textContent).toContain(' — not on this computer')
    expect(q.disabled).toBe(true)
  })

  it('starts on the fastest model in place, in menu order, when Qwen-Image is the project’s and is missing', async () => {
    const s = await show(
      view({
        takes: three,
        projectModel: 'qwen-image',
        models: [
          model('klein', 'whole'),
          model('z-image-turbo', 'whole'),
          model('qwen-image', 'absent'),
        ],
      }),
    )
    expect(modelMenu(s).value).toBe('klein')
    expect(s.text()).toContain(
      "Qwen-Image, the project's image model, isn't on this computer, so these takes use FLUX.2 klein. Setup says how to download it.",
    )
  })

  it('makes takes with the model picked', async () => {
    const s = await show(view({ takes: three }))
    await pick(s, 'z-image-turbo')
    await s.click(s.button('Make 4 takes'))
    expect(s.calls.at(-1)).toMatchObject({
      url: '/api/images/inn/takes',
      body: { count: 4, model: 'z-image-turbo' },
    })
  })

  it('lists a model that is not here as such, and cannot be picked', async () => {
    const s = await show(view({ takes: three, models: only('klein') }))
    const z = modelMenu(s).options[1]!
    expect(z.textContent).toBe('Z-Image-Turbo — a guess: about 1 min a take — not on this computer')
    expect(z.disabled).toBe(true)
    expect(s.text()).not.toContain("isn't on this computer")
  })

  it('starts on the model that is here when the project’s is missing, and says so', async () => {
    const s = await show(view({ takes: three, models: only('z-image-turbo') }))
    expect(modelMenu(s).value).toBe('z-image-turbo')
    expect(s.text()).toContain(
      "FLUX.2 klein, the project's image model, isn't on this computer, so these takes use Z-Image-Turbo. Setup says how to download it.",
    )
    await s.click(s.button('Make 4 takes'))
    expect(s.calls.at(-1)).toMatchObject({ body: { count: 4, model: 'z-image-turbo' } })
  })

  it('marks a model whose last take failed, which can still be picked', async () => {
    const s = await show(
      view({
        takes: three,
        models: [
          model('klein', 'whole'),
          model('z-image-turbo', 'whole', true),
          model('qwen-image', 'whole'),
        ],
      }),
    )
    const z = modelMenu(s).options[1]!
    expect(z.textContent).toBe('Z-Image-Turbo — a guess: about 1 min a take — last take failed')
    expect(z.disabled).toBe(false)
    expect(modelMenu(s).value).toBe('klein')
  })

  it('marks a partly downloaded model, which cannot be picked', async () => {
    const s = await show(
      view({
        takes: three,
        models: [
          model('klein', 'whole'),
          model('z-image-turbo', 'partial'),
          model('qwen-image', 'whole'),
        ],
      }),
    )
    const z = modelMenu(s).options[1]!
    expect(z.textContent).toBe('Z-Image-Turbo — a guess: about 1 min a take — download incomplete')
    expect(z.disabled).toBe(true)
  })

  it('starts on the other model when the main one failed its last take, and says so', async () => {
    const s = await show(
      view({
        takes: three,
        models: [
          model('klein', 'whole', true),
          model('z-image-turbo', 'whole'),
          model('qwen-image', 'whole'),
        ],
      }),
    )
    expect(modelMenu(s).value).toBe('z-image-turbo')
    expect(s.text()).toContain(
      "FLUX.2 klein, the project's image model, failed on its last take, so these takes use Z-Image-Turbo. Setup says what went wrong.",
    )
    expect(modelMenu(s).options[0]!.disabled).toBe(false)
    await pick(s, 'klein')
    expect(modelMenu(s).value).toBe('klein')
    await s.click(s.button('Make 4 takes'))
    expect(s.calls.at(-1)).toMatchObject({ body: { count: 4, model: 'klein' } })
  })

  it('names no model in the switched line that the menu has been moved off by hand', async () => {
    for (const main of [
      model('klein', 'whole', true),
      model('klein', 'partial'),
      model('klein', 'absent'),
    ]) {
      const s = await show(
        view({
          takes: three,
          models: [main, model('z-image-turbo', 'whole'), model('qwen-image', 'whole')],
        }),
      )
      expect(s.text()).toContain('so these takes use Z-Image-Turbo')
      await pick(s, 'qwen-image')
      expect(modelMenu(s).value).toBe('qwen-image')
      expect(s.text()).not.toContain('so these takes use')
      await pick(s, 'z-image-turbo')
      expect(s.text()).toContain('so these takes use Z-Image-Turbo')
    }
  })

  it('stays on the failed main model when the other is not in place', async () => {
    const s = await show(
      view({
        takes: three,
        models: [
          model('klein', 'whole', true),
          model('z-image-turbo', 'partial'),
          model('qwen-image', 'absent'),
        ],
      }),
    )
    expect(modelMenu(s).value).toBe('klein')
    expect(s.text()).not.toContain('failed on its last take')
    expect(modelMenu(s).options[0]!.textContent).toContain('last take failed')
  })

  it('waits while takes are being made', async () => {
    const s = await show(
      view({ takes: three, making: [{ n: 4, state: 'making', elapsed: 1, expected: 8 }] }),
    )
    expect(isOff(modelMenu(s))).toBe(true)
  })

  it('names the model after each take on the two sides, and not in the strip', async () => {
    const s = await show(
      view({
        takes: [
          take(2, { chosen: true, model: 'z-image-turbo' }),
          take(3),
          take(4, { model: 'klein' }),
        ],
      }),
      { chosenTake: 2, status: 'chosen' },
    )
    const side = (name: string) => s.container.querySelector(`[data-side="${name}"] .take-row`)!
    expect(side('left').textContent).toContain('Take 2')
    expect(side('left').textContent).toContain('Z-Image-Turbo')
    expect(side('right').textContent).toContain('Take 4')
    expect(side('right').textContent).toContain('FLUX.2 klein')
    const strip = s.container.querySelector('[data-strip]') ?? s.container
    const thumbs = [...strip.querySelectorAll('.image-thumb-label')].map((t) => t.textContent)
    expect(thumbs.join(' ')).not.toContain('FLUX')
  })

  it('says images can’t be made yet when no model can run, and waits', async () => {
    const s = await show(
      view({
        takes: three,
        generator: { ok: false, message: 'No image model is on this computer.', fix: 'x' },
        models: [
          model('klein', 'absent'),
          model('z-image-turbo', 'absent'),
          model('qwen-image', 'absent'),
        ],
      }),
    )
    expect(s.text()).toContain("Images can't be made yet.")
    expect(s.text()).toContain(
      'No image model can run on this computer. Setup says what is missing.',
    )
    expect(s.text()).toContain('Open Setup')
    expect(isOff(modelMenu(s))).toBe(true)
    expect(
      isOff(
        s.container.querySelector<HTMLSelectElement>('select[aria-label="Number of new takes"]')!,
      ),
    ).toBe(true)
    expect(isOff(s.button('Make 4 takes'))).toBe(true)
    expect(s.text()).not.toContain("isn't on this computer")
  })
})

describe('a take’s picture', () => {
  const imgs = (s: { container: HTMLElement }, side: string) =>
    [...s.container.querySelectorAll(`[data-side="${side}"] img`)].map((i) => ({
      alt: i.getAttribute('alt'),
      src: i.getAttribute('src'),
    }))
  const sources = (s: { container: HTMLElement }, where: string) =>
    [...s.container.querySelectorAll(`${where} img`)].map(
      (i) => i.getAttribute('src')!.split('?')[0],
    )
  const box = (s: { container: HTMLElement }) =>
    s.container.querySelector<HTMLInputElement>('input[type="checkbox"]')!
  const captions = (s: { container: HTMLElement }, side: string) =>
    [...s.container.querySelectorAll(`[data-side="${side}"] .look-side > .small`)].map(
      (l) => l.textContent,
    )

  it('has a tick box that says what is written, for a list of no act (as-6v26)', async () => {
    const window = { x: 1, y: 1, width: 318, height: 198 }
    const s = await show(
      view({ takes: [take(1, { chosen: true }), take(2, { edges: { state: 'cut', window } })] }),
      { ownList: true },
    )
    expect(box(s).closest('label')?.textContent).toBe('What is written')
    expect(imgs(s, 'right')[0]!.alt).toBe('Take 2, what is written')
    await s.click(box(s))
    expect(s.text()).toContain('The dashed line is where it is cut')
    expect(s.text()).not.toContain('game')
  })

  it('shows what the game gets for every take at first, each with its size', async () => {
    const s = await show(view({ takes: [take(1, { chosen: true }), take(2), take(3)] }))
    expect(box(s).checked).toBe(true)
    expect(box(s).closest('label')?.textContent).toBe('What the game gets')
    expect(sources(s, '[data-side="left"]')).toEqual(['/api/images/inn/current'])
    expect(sources(s, '[data-side="right"]')).toEqual(['/api/images/inn/takes/3/game'])
    expect(sources(s, '[data-strip]')).toEqual([
      '/api/images/inn/takes/1/game',
      '/api/images/inn/takes/2/game',
      '/api/images/inn/takes/3/game',
    ])
    expect(captions(s, 'right')).toEqual(['320 × 200'])
  })

  it('gives the game’s picture its own size once it loads, as one made before the size changed', async () => {
    const s = await show(view({ takes: [take(1, { chosen: true }), take(2, { look: 'old' })] }), {
      width: 1920,
      height: 1080,
    })
    const pictures = [
      ...s.container.querySelectorAll<HTMLImageElement>('[data-side] .look-side img'),
    ]
    expect(pictures).toHaveLength(2)
    await act(async () => {
      for (const picture of pictures) {
        Object.defineProperty(picture, 'naturalWidth', { value: 480 })
        Object.defineProperty(picture, 'naturalHeight', { value: 360 })
        picture.dispatchEvent(new Event('load'))
      }
    })
    expect([...captions(s, 'left'), ...captions(s, 'right')]).toEqual(['480 × 360', '480 × 360'])
    expect(pictures.map((p) => p.style.aspectRatio)).toEqual(['480 / 360', '480 / 360'])
  })

  it('keeps the game’s picture’s own size when the box is cleared and ticked again', async () => {
    const s = await show(view({ takes: [take(1, { chosen: true }), take(2, { look: 'old' })] }), {
      width: 1920,
      height: 1080,
    })
    const right = s.container.querySelector<HTMLImageElement>('[data-side="right"] img')!
    await act(async () => {
      Object.defineProperty(right, 'naturalWidth', { value: 480 })
      Object.defineProperty(right, 'naturalHeight', { value: 360 })
      right.dispatchEvent(new Event('load'))
    })
    await s.click(box(s))
    await s.click(box(s))
    expect(captions(s, 'right')).toEqual(['480 × 360'])
  })

  it('limits a game picture made before the image’s size changed to its own size once it loads', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    cleanups.push(() => {
      act(() => root.unmount())
      container.remove()
    })
    const big = { ...row, width: 1920, height: 1080 }
    act(() =>
      root.render(
        createElement(
          QueryClientProvider,
          { client: new QueryClient() },
          createElement(TakePicture, {
            id: 'inn',
            take: take(2, { look: 'old' }),
            row: big,
            lookError: null,
            showing: 'game',
          }),
        ),
      ),
    )
    const picture = container.querySelector<HTMLImageElement>('img')!
    expect(picture.style.maxWidth).toBe('1920px')
    await act(async () => {
      Object.defineProperty(picture, 'naturalWidth', { value: 480 })
      Object.defineProperty(picture, 'naturalHeight', { value: 360 })
      picture.dispatchEvent(new Event('load'))
    })
    expect(picture.style.maxWidth).toBe('480px')
  })

  it('shows what the model made for every take when the box is cleared, and back when it is ticked', async () => {
    const s = await show(
      view({ takes: [take(1, { chosen: true }), take(2), take(3, { width: 1280, height: 720 })] }),
    )
    await s.click(box(s))
    expect(box(s).checked).toBe(false)
    expect(sources(s, '[data-side="left"]')).toEqual(['/api/images/inn/takes/1'])
    expect(sources(s, '[data-side="right"]')).toEqual(['/api/images/inn/takes/3'])
    expect(sources(s, '[data-strip]')).toEqual([
      '/api/images/inn/takes/1',
      '/api/images/inn/takes/2',
      '/api/images/inn/takes/3',
    ])
    expect(captions(s, 'right')).toEqual(['1280 × 720'])
    expect(imgs(s, 'right')[0]!.alt).toBe('Take 3, what the model made')
    await s.click(box(s))
    expect(sources(s, '[data-side="right"]')).toEqual(['/api/images/inn/takes/3/game'])
    expect(imgs(s, 'right')[0]!.alt).toBe('Take 3, what the game gets')
  })

  it('says the model’s picture is cropped to fit when it has another shape', async () => {
    const s = await show(view({ takes: [take(4, { width: 1024, height: 1024, cropped: true })] }))
    await s.click(box(s))
    expect(s.text()).toContain('1024 × 1024 · cropped to fit')
  })

  it('shows the picture the game has now for the chosen take, tagging an old look', async () => {
    const s = await show(view({ takes: [take(1, { chosen: true, look: 'old' })] }), {
      looksOld: true,
    })
    expect(sources(s, '[data-side="left"]')).toEqual(['/api/images/inn/current'])
    expect(s.container.querySelector('[data-side="left"]')?.textContent).toContain('Old look')
  })

  it('marks the take with the old look, not the one in the game that is up to date (as-bpal)', async () => {
    const s = await show(view({ takes: [take(1, { look: 'old' }), take(2, { chosen: true })] }), {
      looksOld: true,
    })
    expect(s.container.querySelector('[data-side="left"]')?.textContent).not.toContain('Old look')
    expect(s.container.querySelector('[data-strip]')?.textContent).toContain('Old look')
  })

  it('marks the Comparing take with the old look, and not an up-to-date one (as-0iz3)', async () => {
    const old = await show(view({ takes: [take(1, { chosen: true }), take(2, { look: 'old' })] }), {
      looksOld: true,
    })
    expect(old.container.querySelector('[data-side="right"] .take-row')?.textContent).toContain(
      'Old look',
    )
    const fresh = await show(view({ takes: [take(1, { chosen: true, look: 'old' }), take(2)] }), {
      looksOld: true,
    })
    expect(
      fresh.container.querySelector('[data-side="right"] .take-row')?.textContent,
    ).not.toContain('Old look')
  })

  it('writes a take’s marks the same on the In the game heading, the Comparing heading and the strip (as-x54i)', async () => {
    const marks = (s: Awaited<ReturnType<typeof show>>, where: string) =>
      [...s.container.querySelectorAll(`${where} .chip`)].map((c) => c.textContent)
    const old = await show(
      view({
        takes: [
          take(1, { chosen: true, look: 'old' }),
          take(2, { look: 'old', isNew: true, earlier: true }),
        ],
      }),
      { looksOld: true },
    )
    expect(marks(old, '[data-side="left"] .take-row')).toEqual(['Old look'])
    expect(marks(old, '[data-side="right"] .take-row')).toEqual(['new', 'Old look'])
    expect(marks(old, '[data-strip] .image-thumb:nth-child(1)')).toEqual(['Old look'])
    expect(marks(old, '[data-strip] .image-thumb:nth-child(2)')).toEqual(['Old look', 'new'])
    expect(old.container.querySelector('[data-side="right"] .take-row')?.textContent).toContain(
      'earlier words',
    )
    expect(old.container.querySelector('[data-strip]')?.textContent).toContain('earlier words')
    expect(old.container.querySelector('[data-side="left"] .take-row')?.textContent).toContain(
      'FLUX.2 klein',
    )
    const fresh = await show(view({ takes: [take(1, { chosen: true }), take(2)] }))
    for (const where of [
      '[data-side="left"] .take-row',
      '[data-side="right"] .take-row',
      '[data-strip]',
    ])
      expect(fresh.container.querySelector(where)?.textContent).not.toContain('Old look')
  })

  it('keeps what each label leaves out: In the game shows no new or earlier words, and a copy’s caption is shorter in the strip (as-x54i)', async () => {
    const s = await show(
      view({
        takes: [
          take(1, { chosen: true, isNew: true, earlier: true }),
          take(2, { copiedFrom: { title: 'Cellar', take: 3 } }),
        ],
      }),
    )
    const game = s.container.querySelector('[data-side="left"] .take-row')?.textContent ?? ''
    expect(game).not.toContain('new')
    expect(game).not.toContain('earlier words')
    const heading = s.container.querySelector('[data-side="right"] .take-row')?.textContent ?? ''
    const thumb =
      s.container.querySelector('[data-strip] .image-thumb:nth-child(2)')?.textContent ?? ''
    expect(heading).toContain('Cellar')
    expect(thumb).toContain('Cellar')
    expect(heading).not.toBe(thumb)
    expect(thumb).not.toContain('FLUX.2 klein')
  })

  it('says it is bringing the take to the look, and cannot be chosen until it is done', async () => {
    const s = await show(view({ takes: [take(5, { look: 'bringing' })] }))
    expect(s.text()).toContain("Bringing to the game's look…")
    expect(imgs(s, 'right')).toHaveLength(0)
    expect(sources(s, '[data-strip]')).toEqual([])
    expect(isOff(s.button('Choose'))).toBe(true)
    await s.click(box(s))
    expect(sources(s, '[data-side="right"]')).toEqual(['/api/images/inn/takes/5'])
    expect(s.text()).not.toContain("Bringing to the game's look…")
  })

  it('shows what to fix in place of the game’s version, and turns Choose off', async () => {
    const message =
      "Can't bring this take to the game's look: the style's palette has a colour that isn't one: palette 3, “#7fb0e”."
    const s = await show(view({ takes: [take(3, { look: 'old' })], lookError: message }))
    expect(s.container.querySelector('[role="alert"]')?.textContent).toBe(message)
    expect(imgs(s, 'right')).toHaveLength(0)
    expect(s.text()).toContain('Fix the style to choose this take.')
    expect(isOff(s.button('Choose'))).toBe(true)
  })

  it('shows a place for a take never brought to the look, instead of a missing picture', async () => {
    const s = await show(view({ takes: [take(2, { look: 'missing' })] }))
    expect(imgs(s, 'right')).toHaveLength(0)
    expect(s.text()).toContain("Not brought to the game's look yet.")
    expect(isOff(s.button('Choose'))).toBe(false)
  })

  it('leaves Choose on when the game’s version is ready', async () => {
    const s = await show(view({ takes: [take(3)] }))
    expect(isOff(s.button('Choose'))).toBe(false)
    expect(s.text()).not.toContain('Fix the game')
  })

  it('has no box before there are takes', async () => {
    const s = await show(view())
    expect(s.container.querySelector('input[type="checkbox"]')).toBeNull()
  })
})

describe('the workbench', () => {
  const band = (s: { container: HTMLElement }) => s.container.querySelector('.image-band')!

  it('keeps the prompt and Make in the band above the two pictures, the strip below both', async () => {
    const prompt = createElement('section', { className: 'panel', 'aria-label': 'Prompt' }, 'words')
    const s = await show(view({ takes: [take(1, { chosen: true }), take(2), take(3)] }), {}, prompt)
    const column = [...band(s).children].map((c) => c.getAttribute('aria-label'))
    expect(column).toEqual(['Prompt', 'Make takes'])
    expect(band(s).contains(s.container.querySelector('[data-area="strip"]'))).toBe(false)
    const make = band(s).querySelector('[aria-label="Make takes"]')!
    expect(make.querySelector('select[aria-label="Model for new takes"]')).not.toBeNull()
    expect(make.querySelector('select[aria-label="Number of new takes"]')).not.toBeNull()
    expect(make.textContent).toContain('Make 4 takes')
    expect(s.container.querySelectorAll('[data-strip] button')).toHaveLength(2)
    const stage = s.container.querySelector('.image-stage')!
    expect(band(s).contains(stage)).toBe(false)
    expect(stage.querySelector('[data-side="left"]')).not.toBeNull()
    expect(stage.querySelector('[data-side="right"]')).not.toBeNull()
  })

  it('has Make in its band before there are takes, and one make button only', async () => {
    const s = await show(view())
    expect(band(s).querySelector('[aria-label="Make takes"]')?.textContent).toContain(
      'Make 4 takes',
    )
    expect(s.buttons('Make 4 takes')).toHaveLength(1)
  })

  it('counts every take in the heading of the strip', async () => {
    const s = await show(view({ takes: [take(1, { chosen: true }), take(2), take(3)] }))
    expect(s.container.querySelector('[aria-label="Takes"] h2')?.textContent).toBe('Takes · 3')
  })

  const changes = (s: { calls: { url: string; method: string }[] }) =>
    s.calls
      .filter((c) => c.method !== 'GET' && !c.url.endsWith('/seen'))
      .map((c) => `${c.method} ${c.url}`)

  it('C chooses the take on the right', async () => {
    const s = await show(view({ takes: three }))
    await s.key('c')
    expect(changes(s)).toEqual(['POST /api/images/inn/choose'])
    expect(s.calls.at(-1)).toMatchObject({ body: { n: 3 } })
  })

  it('D drops the take on the right', async () => {
    const s = await show(view({ takes: three }))
    await s.key('d')
    expect(changes(s)).toEqual(['DELETE /api/images/inn/takes/3'])
  })

  it('does nothing more while C or D is held down', async () => {
    const s = await show(view({ takes: three }))
    await act(async () => {
      document.body.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'd', repeat: true, bubbles: true }),
      )
      document.body.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'c', repeat: true, bubbles: true }),
      )
    })
    expect(changes(s)).toEqual([])
  })

  it('drops one take only for two presses of D before the first has settled', async () => {
    const s = await show(view({ takes: three }))
    let answer = () => {}
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      s.calls.push({ url: String(url), method: init?.method ?? 'GET', body: undefined })
      if (init?.method === 'DELETE') await new Promise<void>((done) => (answer = done))
      return Response.json({ ok: true })
    }) as typeof fetch
    await act(async () => {
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', bubbles: true }))
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', bubbles: true }))
    })
    expect(changes(s)).toEqual(['DELETE /api/images/inn/takes/3'])
    await act(async () => answer())
  })

  it('hears no keys while its tab is not open', async () => {
    const s = await show(view({ takes: three }))
    s.setActive(false)
    await s.key('c', document.body)
    await s.key('d', document.body)
    expect(changes(s)).toEqual([])
  })

  it('hears the keys while the box is focused', async () => {
    const s = await show(view({ takes: three }))
    await s.key('c', s.container.querySelector('input[type="checkbox"]')!)
    expect(changes(s)).toEqual(['POST /api/images/inn/choose'])
  })

  it('brings the thumb of the take stepped to into view in the strip, never moving the page', async () => {
    const pageMoves: string[] = []
    const real = HTMLElement.prototype.scrollIntoView
    HTMLElement.prototype.scrollIntoView = function (this: HTMLElement) {
      pageMoves.push(this.textContent ?? '')
    }
    cleanups.push(() => (HTMLElement.prototype.scrollIntoView = real))
    // Opening the page keeps the newest take in view without moving the page.
    const s = await show(view({ takes: three }))
    expect(pageMoves).toEqual([])
    // The strip shows 300px and is scrolled to its end; the thumbs stand 150px apart, so Take 3
    // (on the right) is in view and Takes 1 and 2 are out of view to the left.
    const strip = s.container.querySelector<HTMLElement>('[data-strip]')!
    const rect = (left: number, width: number) =>
      ({ left, right: left + width, top: 0, bottom: 100, width, height: 100 }) as DOMRect
    strip.scrollLeft = 300
    strip.getBoundingClientRect = () => rect(0, 300)
    const thumbs = [...strip.querySelectorAll<HTMLElement>('.image-thumb')]
    thumbs.forEach((thumb, i) => {
      thumb.getBoundingClientRect = () => rect(i * 150 - strip.scrollLeft, 140)
    })
    await s.key('ArrowLeft')
    expect(strip.scrollLeft).toBe(150)
    await s.key('ArrowLeft')
    expect(strip.scrollLeft).toBe(0)
    expect(pageMoves).toEqual([])
  })

  it('keeps the words being written in the prompt while the takes come and go', async () => {
    function Draft() {
      const [words, setWords] = useState('')
      return createElement('textarea', {
        'aria-label': 'Prompt',
        value: words,
        onChange: (e: { target: { value: string } }) => setWords(e.target.value),
      })
    }
    const s = await show({ ok: false } as unknown as ImageTakesView, {}, createElement(Draft))
    const field = s.container.querySelector('textarea')!
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
      setter.call(field, 'a new inn')
      field.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => {
      s.client.setQueryData(['image-takes', 'inn'], view({ takes: three }))
      // The query tells the page on its next turn.
      await new Promise((done) => setTimeout(done, 0))
    })
    expect(s.text()).toContain('Takes · 3')
    expect(s.container.querySelector('textarea')).toBe(field)
    expect(field.value).toBe('a new inn')
  })

  it('hears C, D and the arrows anywhere on the page, not only inside the workbench', async () => {
    const s = await show(view({ takes: three }))
    await s.key('ArrowLeft', document.body)
    expect(s.right()).toBe('Take 2')
    await s.key('c', document.body)
    expect(s.calls.at(-1)).toMatchObject({ url: '/api/images/inn/choose', body: { n: 2 } })
  })

  it('leaves the keys alone while a key is held with Command or Control', async () => {
    const s = await show(view({ takes: three }))
    const before = s.calls.length
    await act(async () => {
      document.body.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'c', metaKey: true, bubbles: true }),
      )
    })
    expect(s.calls.slice(before).filter((c) => c.method !== 'GET')).toEqual([])
  })

  it('leaves C and D to the words being typed', async () => {
    const prompt = createElement('textarea', { 'aria-label': 'Prompt' })
    const s = await show(view({ takes: three }), {}, prompt)
    const before = s.calls.length
    await s.key('c', s.container.querySelector('textarea')!)
    await s.key('d', s.container.querySelector('textarea')!)
    expect(s.calls.slice(before).filter((c) => c.method !== 'GET')).toEqual([])
  })

  it('shows the prompt while the takes cannot be listed', async () => {
    const prompt = createElement('section', { 'aria-label': 'Prompt' }, 'the words')
    const s = await show({ ok: false } as unknown as ImageTakesView, {}, prompt)
    expect(s.text()).toContain('the words')
    expect(s.text()).toContain('The takes could not be listed.')
  })

  it('does not choose with C when Choose is off', async () => {
    const s = await show(view({ takes: three, lockUnread: true }))
    await s.key('c')
    await s.key('d')
    expect(s.calls.filter((c) => c.method !== 'GET' && !c.url.endsWith('/seen'))).toEqual([])
  })
})

describe('saving an image’s words', () => {
  it('reloads its takes, so earlier ones are marked at once', async () => {
    const s = await show(view({ takes: three }))
    const asked: unknown[] = []
    const real = s.client.invalidateQueries.bind(s.client)
    s.client.invalidateQueries = ((filters: { queryKey?: unknown[] }) => {
      asked.push(filters?.queryKey?.[0])
      return real(filters as never)
    }) as typeof s.client.invalidateQueries
    function Saver() {
      const save = useSetImageWords('inn')
      return createElement('button', { onClick: () => save.mutate('new words') }, 'Save')
    }
    const holder = document.createElement('div')
    document.body.append(holder)
    const root = createRoot(holder)
    cleanups.push(() => act(() => root.unmount()))
    act(() =>
      root.render(createElement(QueryClientProvider, { client: s.client }, createElement(Saver))),
    )
    await act(async () => {
      holder.querySelector('button')!.click()
    })
    await act(async () => {})
    expect(asked).toContain('image-takes')
  })
})

describe('the Make frame', () => {
  const chosenRow3 = { chosenTake: 3, status: 'chosen' as const }
  const chosenAndTwo = [take(1), take(2, { chosen: true }), take(3, { isNew: true })]
  const chosenRow = { chosenTake: 2, status: 'chosen' as const }
  const frame = (s: { container: HTMLElement }) => s.container.querySelector('.image-workbench')!

  it('lays out the band, the stage and the strip as the three areas of the frame', async () => {
    const s = await show(view({ takes: chosenAndTwo }), chosenRow)
    const areas = [...frame(s).children].map((c) => c.getAttribute('data-area'))
    expect(areas).toEqual(['band', 'stage', 'strip'])
    expect(s.container.querySelector('.image-workbench-tools')).toBeNull()
  })

  it('puts a caption line above each picture, with the buttons at the line’s end', async () => {
    const s = await show(view({ takes: chosenAndTwo }), chosenRow)
    for (const side of ['left', 'right']) {
      const box = s.container.querySelector(`[data-side="${side}"]`)!
      const row = box.querySelector('.take-row')!
      const picture = box.querySelector('img')!
      expect(row.compareDocumentPosition(picture) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      expect(row.querySelector('.image-take-actions')).not.toBeNull()
    }
    const left = s.container.querySelector('[data-side="left"] .take-row')!
    const right = s.container.querySelector('[data-side="right"] .take-row')!
    expect([...left.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Un-choose'])
    expect(
      [...right.querySelectorAll('button')].map((b) => b.textContent?.replace(/\s/g, '')),
    ).toEqual(['DropD', 'ChooseC'])
  })

  it('never scrolls the page when D or C moves focus after the change', async () => {
    const original = HTMLElement.prototype.focus
    const options: (FocusOptions | undefined)[] = []
    HTMLElement.prototype.focus = function (o?: FocusOptions) {
      options.push(o)
      original.call(this, o)
    }
    try {
      const s = await show(view({ takes: [take(1, { chosen: true }), take(2), take(3)] }), {
        width: 480,
        height: 640,
      })
      await s.key('d')
      await s.key('c')
      expect(options.length).toBeGreaterThan(0)
      expect(options.every((o) => o?.preventScroll === true)).toBe(true)
    } finally {
      HTMLElement.prototype.focus = original
    }
  })

  it('draws a tall image at its own size, not enlarged', async () => {
    const s = await show(view({ takes: [take(1, { chosen: true }), take(2)] }), {
      width: 480,
      height: 640,
    })
    const imgs = [...s.container.querySelectorAll<HTMLImageElement>('[data-side] img')]
    expect(imgs.map((i) => i.style.maxWidth)).toEqual(['480px', '480px'])
    expect(imgs.map((i) => i.style.aspectRatio)).toEqual(['480 / 640', '480 / 640'])
  })

  it('has no buttons on the right caption with no take to compare', async () => {
    const s = await show(view())
    const row = s.container.querySelector('[data-side="right"] .take-row')!
    expect(row.textContent).toBe('Comparing')
    expect(row.querySelector('button')).toBeNull()
  })

  it('captions the two sides “In the game · Take N” and “Comparing · Take N” with the new chip', async () => {
    const s = await show(view({ takes: chosenAndTwo }), chosenRow)
    const caption = (side: string) =>
      s.container.querySelector(`[data-side="${side}"] .take-row`)?.textContent
    expect(caption('left')).toContain('In the game · Take 2')
    expect(caption('right')).toContain('Comparing · Take 3')
    expect(caption('right')).toContain('new')
  })

  it('shows the key on Drop and Choose, and none on Un-choose', async () => {
    const s = await show(view({ takes: chosenAndTwo }), chosenRow)
    const keyOf = (text: string) => s.button(text).querySelector('kbd')?.textContent ?? null
    expect(keyOf('Drop')).toBe('D')
    expect(keyOf('Choose')).toBe('C')
    expect(keyOf('Un-choose')).toBeNull()
    expect(s.text()).not.toContain('or press')
  })

  it('puts every take in the strip, the chosen one marked, the compared one pressed', async () => {
    const s = await show(view({ takes: chosenAndTwo }), chosenRow)
    const strip = s.container.querySelector('[data-strip]')!
    expect(s.container.querySelector('[data-area="strip"] h2')?.textContent).toBe('Takes · 3')
    expect(strip.querySelectorAll('[data-chosen="true"]')).toHaveLength(1)
    expect(strip.querySelector('[data-chosen="true"]')?.textContent).toContain('Take 2')
    expect(strip.querySelector('[data-chosen="true"]')?.tagName).not.toBe('BUTTON')
    expect(strip.querySelector('[aria-pressed="true"]')?.textContent).toContain('Take 3')
  })

  it('has the prompt, then Make takes, holding What the game gets and the keys, in the band', async () => {
    const prompt = createElement('section', { className: 'panel', 'aria-label': 'Prompt' }, 'words')
    const s = await show(view({ takes: chosenAndTwo }), chosenRow, prompt)
    const band = s.container.querySelector('[data-area="band"]')!
    expect(band.children).toHaveLength(2)
    expect(band.children[0]!.getAttribute('aria-label')).toBe('Prompt')
    const make = band.children[1]!
    expect(make.getAttribute('aria-label')).toBe('Make takes')
    expect(make.textContent).toContain('What the game gets')
    expect(make.textContent).toContain('← → takes · C choose · D drop')
  })

  it('draws each picture no wider than its own size, never enlarged', async () => {
    const wide = await show(view({ takes: [take(1, { chosen: true }), take(2)] }), {
      width: 1920,
      height: 1080,
    })
    for (const side of ['left', 'right']) {
      const img = wide.container.querySelector<HTMLImageElement>(`[data-side="${side}"] img`)!
      expect(img.style.maxWidth).toBe('1920px')
      expect(img.style.aspectRatio).toBe('1920 / 1080')
    }
    await wide.click(wide.container.querySelector<HTMLInputElement>('input[type="checkbox"]')!)
    const model = wide.container.querySelector<HTMLImageElement>('[data-side="right"] img')!
    expect(model.style.maxWidth).toBe('1024px')
  })

  it('draws a small image at its own size, with the frames of no take capped the same', async () => {
    const small = await show(
      view({ takes: [take(1, { chosen: true }), take(2, { look: 'old' })] }),
      {
        width: 320,
        height: 200,
      },
    )
    const imgs = [...small.container.querySelectorAll<HTMLImageElement>('[data-side] img')]
    expect(imgs.map((i) => i.style.maxWidth)).toEqual(['320px', '320px'])
    const none = await show(view(), { width: 320, height: 200 })
    const frame = none.container.querySelector<HTMLElement>(
      '[data-side="right"] .image-take-empty',
    )!
    expect(frame.style.maxWidth).toBe('320px')
    expect(frame.style.aspectRatio).toBe('320 / 200')
  })

  it('offers 1 to 10 takes, starts at 4, and keeps the pick across a redraw', async () => {
    const s = await show(view({ takes: chosenAndTwo }), chosenRow)
    const count = () => s.container.querySelector<HTMLSelectElement>('select.takes-count')!
    expect([...count().options].map((o) => o.value)).toEqual([
      '1',
      '2',
      '3',
      '4',
      '5',
      '6',
      '7',
      '8',
      '9',
      '10',
    ])
    expect(count().value).toBe('4')
    expect(s.buttons('Make 4 takes')).toHaveLength(1)
    await act(async () => {
      count().value = '10'
      count().dispatchEvent(new Event('change', { bubbles: true }))
    })
    await s.rerender({})
    expect(s.buttons('Make 10 takes')).toHaveLength(1)
    await s.click(s.button('Make 10 takes'))
    expect(s.calls.at(-1)).toMatchObject({ body: { count: 10 } })
  })

  it('says the time for the number asked under Make', async () => {
    const s = await show(view({ takes: chosenAndTwo }), chosenRow)
    expect(s.text()).toContain('1 to 10 at a time · a guess: about 1 min for 4 takes')
  })

  it('says to make takes on the right when there are none, and “No picture yet” on the left', async () => {
    const s = await show(view())
    expect(s.container.querySelector('[data-side="right"]')?.textContent).toContain(
      'Make takes to compare them here.',
    )
    expect(s.container.querySelector('[data-side="left"]')?.textContent).toContain('No picture yet')
    expect(s.container.querySelectorAll('[data-strip] button')).toHaveLength(0)
  })

  it('names the take a fine-tuned take came from in its thumb', async () => {
    const s = await show(
      view({
        takes: [
          take(1, { fineTunedFrom: { take: 3, words: 'Add a cat' } }),
          take(2, { fineTunedFrom: { take: null, words: 'Add a lamp' } }),
          take(3, { chosen: true }),
        ],
      }),
      chosenRow3,
    )
    const labels = [...s.container.querySelectorAll('[data-strip] .image-thumb-label')].map(
      (l) => l.textContent,
    )
    expect(labels[0]).toContain('fine-tuned from Take 3')
    expect(labels[1]).toContain("fine-tuned from the game's own image")
  })

  it('shows the game’s own image on the left and the empty text on the right', async () => {
    const s = await show(view(), { gameFile: { file: 'web/inn.png', exists: true } })
    expect(s.container.querySelector('[data-side="left"]')?.textContent).toContain(
      'The game’s own image'.replace('’', "'"),
    )
    expect(s.container.querySelector('[data-side="right"]')?.textContent).toContain(
      'Make takes to compare them here.',
    )
  })

  it('lets the page scroll for the pictures: the frame has no fixed height and the stage no clipping', () => {
    const css = readFileSync(new URL('../../styles.css', import.meta.url), 'utf8').replace(
      /\/\*[\s\S]*?\*\//g,
      '',
    )
    const block = (selector: string) => {
      const at = css.indexOf(`${selector} {`)
      return css.slice(at, css.indexOf('}', at))
    }
    expect(block('.image-workbench')).not.toMatch(/height|fill-height/)
    expect(block('.image-stage-panel')).not.toMatch(/overflow/)
  })

  it('paints the images-lock warning inside its column, a gap from the take beside it and from the panel', () => {
    const css = readFileSync(new URL('../../styles.css', import.meta.url), 'utf8').replace(
      /\/\*[\s\S]*?\*\//g,
      '',
    )
    // Nothing of the block reaches past its column's edge: no negative inset or margin. The column
    // sits the stage's gap from the take beside it and the panel's padding from its border.
    const reaching = [...css.matchAll(/([^{}]*\.image-side-unknown[^{}]*)\{([^}]*)\}/g)].flatMap(
      ([, selector, body]) =>
        [...body!.matchAll(/(inset|margin[a-z-]*|left|right):\s*([^;]*-\d[^;]*);/g)].map(
          ([, property, value]) => `${selector!.trim()} ${property}: ${value}`,
        ),
    )
    expect(reaching).toEqual([])
  })
})

describe('copying another image', () => {
  const groups: CopyGroup[] = [
    {
      id: 'act1',
      title: 'Act One',
      images: [
        {
          id: 'lantern',
          title: 'Lantern',
          take: 3,
          size: '320 × 200',
          cropped: false,
          scaled: false,
        },
      ],
    },
  ]
  const copiedTake = take(4, { copiedFrom: { title: 'Lantern', take: 3 }, isNew: true })

  it('puts "or", the button and "No model, nothing spent" under Make takes', async () => {
    const s = await show(view(), {}, undefined, { ok: true }, groups)
    const box = s.container.querySelector('.takes-copy')!
    expect(box.textContent).toBe(
      'orCopy another imageNo model, nothing spent'.replace('image', 'image…'),
    )
    expect(s.button('Copy another image…').getAttribute('aria-disabled')).toBeNull()
  })

  it('marks the usual line as a hint and a reason as a reason, for the layout', async () => {
    const s = await show(view(), {}, undefined, { ok: true }, groups)
    const box = s.container.querySelector('.takes-copy')!
    expect(box.querySelector('.takes-copy-hint')!.textContent).toBe('No model, nothing spent')
    expect(box.querySelector('.takes-copy-why')).toBeNull()
  })

  it('is off with its line when no other image has a picture', async () => {
    const s = await show(view())
    expect(s.container.querySelector('.takes-copy')!.textContent).toContain(
      'No other image has a picture yet.',
    )
    expect(isOff(s.button('Copy another image…'))).toBe(true)
    const box = s.container.querySelector('.takes-copy')!
    expect(box.querySelector('.takes-copy-why')!.textContent).toBe(
      'No other image has a picture yet.',
    )
    expect(box.querySelector('.takes-copy-hint')).toBeNull()
  })

  it('says beside the button that the lock cannot be read, not that no image has a picture', async () => {
    // With the lock unreadable the server reports no other picture, so the groups are empty.
    const s = await show(view({ lockUnread: true }))
    const line = s.container.querySelector('.takes-copy')!.textContent
    expect(line).toContain(
      'The images lock cannot be read, so a picture cannot be copied. Fix the lock file, then reload.',
    )
    expect(line).not.toContain('No other image has a picture yet.')
  })

  it('says beside the button that the style needs fixing, not that nothing is spent', async () => {
    const s = await show(view({ lookError: 'bad style' }), {}, undefined, { ok: true }, groups)
    const line = s.container.querySelector('.takes-copy')!.textContent
    expect(line).toContain('The style needs fixing first. Fix it to copy a picture.')
    expect(line).not.toContain('No model, nothing spent')
  })

  it('is off while the lock cannot be read or the style needs fixing', async () => {
    for (const over of [{ lockUnread: true }, { lookError: 'bad style' }]) {
      const s = await show(view(over), {}, undefined, { ok: true }, groups)
      expect(isOff(s.button('Copy another image…'))).toBe(true)
    }
  })

  it('opens the window, copies the picked image, and says so', async () => {
    const s = await show(view({ takes: [take(1)] }), {}, undefined, { ok: true, n: 4 }, groups)
    await s.click(s.button('Copy another image…'))
    expect(document.body.querySelector('[role="dialog"] h3')!.textContent).toBe(
      'Copy another image into Inn',
    )
    await act(async () => {
      document.body.querySelector<HTMLElement>('[role="option"]')!.click()
    })
    s.client.setQueryData(['image-takes', 'inn'], view({ takes: [take(1), copiedTake] }))
    await act(async () => {
      ;[...document.body.querySelectorAll('button')]
        .find((b) => b.textContent === 'Copy as a take')!
        .click()
    })
    await act(async () => {})
    expect(s.calls.find((c) => c.url.endsWith('/copy'))).toEqual({
      url: '/api/images/inn/copy',
      method: 'POST',
      body: { from: 'lantern' },
    })
    expect(document.body.querySelector('[role="dialog"]')).toBeNull()
    expect(s.text()).toContain(
      "Copied Lantern's picture as Take 4. Choose it, then fine-tune it on the Fine-tune tab.",
    )
    expect(s.right()).toBe('Take 4')
    expect(s.text()).toContain('Copied from Lantern · Take 3')
    expect(s.text()).toContain('copied from Lantern')
    expect(s.text()).toContain('new')
    expect(document.activeElement?.textContent).toContain('Take 4')
  })

  it('sends the fit chosen in the window with the copy', async () => {
    const s = await show(view({ takes: [take(1)] }), {}, undefined, { ok: true, n: 2 }, groups)
    await s.click(s.button('Copy another image…'))
    await act(async () => {
      document.body.querySelector<HTMLElement>('[role="option"]')!.click()
    })
    await act(async () => new Promise((resolve) => setTimeout(resolve, 5)))
    const press = (name: string) =>
      act(async () => {
        ;[...document.body.querySelectorAll('button')].find((b) => b.textContent === name)!.click()
      })
    await press('Stretch')
    await press('Copy as a take')
    await act(async () => {})
    expect(s.calls.find((c) => c.url.endsWith('/copy'))!.body).toEqual({
      from: 'lantern',
      way: 'stretch',
    })
  })

  it('while copying, reads "Copying…" with the button off and says which picture', async () => {
    const s = await show(view({ takes: [take(1)] }), {}, undefined, { ok: true, n: 2 }, groups)
    globalThis.fetch = (() => new Promise(() => {})) as unknown as typeof fetch
    await s.click(s.button('Copy another image…'))
    await act(async () => {
      document.body
        .querySelector('[role="option"]')!
        .dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    })
    expect(isOff(s.button('Copying…'))).toBe(true)
    expect(s.text()).toContain("Copying Lantern's picture…")
    expect(s.buttons('Make 4 takes')).toHaveLength(1)
    expect(isOff(s.button('Make 4 takes'))).toBe(false)
  })

  it('says why a copy failed, adds nothing, and leaves the button on to try again', async () => {
    const s = await show(
      view({ takes: [take(1)] }),
      {},
      undefined,
      { ok: false, message: 'Lantern’s picture is gone from this computer.' },
      groups,
    )
    await s.click(s.button('Copy another image…'))
    await act(async () => {
      document.body
        .querySelector('[role="option"]')!
        .dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    })
    await act(async () => {})
    expect(s.text()).toContain(
      'Lantern’s picture is gone from this computer. Nothing was added; try again.',
    )
    expect(s.container.querySelectorAll('[data-strip] .image-thumb')).toHaveLength(1)
    expect(s.button('Copy another image…').getAttribute('aria-disabled')).toBeNull()
  })

  it('says the studio is not running when the copy reaches none', async () => {
    const s = await show(view({ takes: [take(1)] }), {}, undefined, { ok: true }, groups)
    globalThis.fetch = (async () => {
      throw new TypeError('Failed to fetch')
    }) as unknown as typeof fetch
    await s.click(s.button('Copy another image…'))
    await act(async () => {
      document.body
        .querySelector('[role="option"]')!
        .dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    })
    await act(async () => await new Promise((resolve) => setTimeout(resolve, 20)))
    expect(s.container.querySelector('.copy-note')!.textContent).toBe(
      'The studio is not running. Start content-studio again in the terminal.',
    )
    act(() => studioAction())
    await act(async () => await new Promise((resolve) => setTimeout(resolve, 5)))
    expect(s.container.querySelector('.copy-note')).toBeNull()
  })

  it.each(['refused', 'unreachable'])(
    'shows the line of a %s copy in the Make takes card, under the copy button',
    async (how) => {
      const s = await show(
        view({ takes: [take(1)] }),
        {},
        undefined,
        { ok: false, message: 'Lantern’s picture is gone from this computer.' },
        groups,
      )
      if (how === 'unreachable')
        globalThis.fetch = (async () => {
          throw new TypeError('Failed to fetch')
        }) as unknown as typeof fetch
      await s.click(s.button('Copy another image…'))
      await act(async () => {
        document.body
          .querySelector('[role="option"]')!
          .dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
      })
      await act(async () => await new Promise((resolve) => setTimeout(resolve, 20)))
      const note = s.container.querySelector('.copy-note[role="alert"]')!
      expect(note.closest('[aria-label="Make takes"]')).not.toBeNull()
      expect(note.previousElementSibling?.className).toBe('takes-copy')
    },
  )

  it('keeps the opening for a refusal that does not name the picture', async () => {
    const s = await show(
      view({ takes: [take(1)] }),
      {},
      undefined,
      { ok: false, message: 'content-studio/cache/images/lantern.json could not be written.' },
      groups,
    )
    await s.click(s.button('Copy another image…'))
    await act(async () => {
      document.body
        .querySelector('[role="option"]')!
        .dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    })
    await act(async () => {})
    expect(s.text()).toContain(
      "Lantern's picture could not be copied: content-studio/cache/images/lantern.json could not be written. Nothing was added; try again.",
    )
  })

  it('closes with Esc and gives focus back to the button; the page keys are not heard while open', async () => {
    const s = await show(view({ takes: three }), {}, undefined, { ok: true }, groups)
    await s.click(s.button('Copy another image…'))
    const before = s.right()
    await act(async () => {
      document.body
        .querySelector('[role="dialog"] input')!
        .dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))
    })
    expect(s.right()).toBe(before)
    await act(async () => {
      document.body
        .querySelector('[role="dialog"] input')!
        .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(document.body.querySelector('[role="dialog"]')).toBeNull()
    expect(document.activeElement).toBe(s.button('Copy another image…'))
  })
})

describe('a take that could not be made', () => {
  const reason =
    'content-studio/cache/image-takes/inn/5.png could not be written: permission denied.'
  const failed = (n: number) => ({ n, message: reason })
  const waiting = (n: number) => ({ n, state: 'waiting' as const, elapsed: 0, expected: 60 })
  const strip = (s: Awaited<ReturnType<typeof show>>) => [
    ...s.container.querySelector('[data-strip]')!.children,
  ]
  const heading = (s: Awaited<ReturnType<typeof show>>) =>
    s.container.querySelector('[data-area="strip"] h2')?.textContent

  it('keeps its tile at its number, saying why, with Try again as its only control', async () => {
    const s = await show(
      view({ takes: [take(4), take(6)], failed: [failed(5)], making: [waiting(7)] }),
    )
    expect(strip(s).map((e) => e.querySelector('.image-thumb-label .grow')?.textContent)).toEqual([
      'Take 4',
      'Take 5',
      'Take 6',
      'Take 7',
    ])
    const tile = s.tile(5)
    expect(tile.tagName).toBe('DIV')
    expect(tile.querySelector('.image-thumb-well')?.textContent).toBe('!')
    expect(tile.querySelector('.image-thumb-well')?.getAttribute('aria-hidden')).toBe('true')
    expect(tile.textContent).toBe(`!Take 5Could not be made${reason}Try again`)
    expect([...tile.querySelectorAll('button')].map(labelOf)).toEqual(['Try again'])
    expect(tile.querySelector('[role="progressbar"]')).toBeNull()
    // Neither a failed take nor one being made is ever marked (as-u870).
    expect(strip(s).map((e) => e.classList.contains('mark-card'))).toEqual([
      true,
      false,
      true,
      false,
    ])
  })

  it('is told there only: no box above the page, and no word of the other takes', async () => {
    const s = await show(view({ takes: [take(1)], failed: [failed(5)] }))
    expect(s.container.querySelector('.errbox')).toBeNull()
    expect(s.text()).not.toContain('Your other takes are kept.')
    expect(s.text()).not.toContain('Take 5 could not be made.')
  })

  it('is not counted by the heading', async () => {
    const s = await show(view({ takes: [take(1)], failed: [failed(2)] }))
    expect(heading(s)).toBe('Takes · 1')
    const none = await show(view({ failed: [failed(1), failed(2)] }))
    expect(heading(none)).toBe('Takes')
    expect(strip(none)).toHaveLength(2)
    const making = await show(view({ making: [waiting(1)] }))
    expect(heading(making)).toBe('Takes')
  })

  it('is passed over by the arrows, which step the made takes', async () => {
    const s = await show(view({ takes: [take(1), take(3)], failed: [failed(2)] }))
    expect(s.right()).toBe('Take 3')
    await s.key('ArrowLeft')
    expect(s.right()).toBe('Take 1')
  })

  it('Try again asks for the same number, with focus on its tile as it is made again', async () => {
    const s = await show(view({ failed: [failed(5), failed(6)] }))
    const tile = s.tile(5)
    const button = tile.querySelector('button')!
    button.focus()
    await s.click(button)
    expect(s.calls.at(-1)).toMatchObject({ url: '/api/images/inn/takes', body: { retry: 5 } })
    expect(document.activeElement === tile).toBe(true)
    await s.read(view({ making: [waiting(5)], failed: [failed(6)] }))
    expect(s.tile(5) === tile).toBe(true)
    expect(document.activeElement === tile).toBe(true)
    expect(tile.textContent).toBe('Take 5waiting')
    expect(tile.querySelector('[role="progressbar"]')).not.toBeNull()
    expect(s.tile(6).textContent).toContain('Could not be made')
  })

  it('once made, is an ordinary new take in its place, and focus follows to it', async () => {
    const s = await show(view({ takes: [take(4)], making: [waiting(5)], failed: [failed(6)] }))
    s.tile(5).focus()
    await s.read(view({ takes: [take(4), take(5, { isNew: true })], failed: [failed(6)] }))
    const made = strip(s)[1] as HTMLElement
    expect(made.tagName).toBe('BUTTON')
    expect(made.textContent).toBe('Take 5new')
    expect(document.activeElement === made).toBe(true)
  })

  it('a take made elsewhere in the row moves no focus', async () => {
    const s = await show(view({ takes: [take(4)], making: [waiting(5)] }))
    const make = s.button('Make 4 takes')
    make.focus()
    await s.read(view({ takes: [take(4), take(5)] }))
    expect(document.activeElement === make).toBe(true)
  })

  it('greys Try again with the reason while another change is on its way', async () => {
    const s = await show(view({ failed: [failed(5), failed(6)] }))
    globalThis.fetch = (() => new Promise<Response>(() => {})) as unknown as typeof fetch
    await s.click(s.tile(5).querySelector('button')!)
    await act(async () => await new Promise((r) => setTimeout(r, 0)))
    const other = s.tile(6).querySelector('button')!
    expect(isOff(other)).toBe(true)
    expect(other.getAttribute('data-why')).toBe('Wait for the current change to finish.')
  })

  it('is spoken as it fails, and not for a failure already there', async () => {
    const s = await show(view({ making: [waiting(6), waiting(7)], failed: [failed(5)] }))
    expect(s.said()).toBe('')
    await s.read(view({ making: [waiting(7)], failed: [failed(5), failed(6)] }))
    expect(s.said()).toBe('Take 6 could not be made.')
    await s.read(view({ failed: [failed(5), failed(6), failed(7)] }))
    expect(s.said()).toBe('Take 7 could not be made.')
  })

  it('is spoken again when it fails again after Try again', async () => {
    const s = await show(view({ making: [waiting(5)] }))
    await s.read(view({ failed: [failed(5)] }))
    globalThis.fetch = (() => new Promise<Response>(() => {})) as unknown as typeof fetch
    await s.click(s.button('Try again'))
    expect(s.said()).toBe('')
    await s.read(view({ making: [waiting(5)] }))
    await s.read(view({ failed: [failed(5)] }))
    expect(s.said()).toBe('Take 5 could not be made.')
  })

  it('is spoken again when it fails before the takes are read after Try again', async () => {
    const s = await show(view({ failed: [failed(5)] }))
    await s.click(s.button('Try again'))
    for (let i = 0; i < 3; i++) await act(async () => await new Promise((r) => setTimeout(r, 0)))
    expect(s.said()).toBe('Take 5 could not be made.')
  })

  it('is not spoken when the read after Try again shows the take being made', async () => {
    const s = await show(view({ failed: [failed(5)] }))
    let asked = false
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST') {
        asked = true
        return Response.json({ ok: true })
      }
      if (!String(url).endsWith('/takes')) return Response.json({})
      // The read takes a moment, as over the network.
      await new Promise((r) => setTimeout(r, 5))
      return Response.json(view(asked ? { making: [waiting(5)] } : { failed: [failed(5)] }))
    }) as typeof fetch
    // This test's takes are read from the studio again, as the page reads them.
    s.client.setDefaultOptions({ queries: { retry: false } })
    await s.rerender({})
    for (let i = 0; i < 3; i++) await act(async () => await new Promise((r) => setTimeout(r, 5)))
    const heard: string[] = []
    const listener = new MutationObserver(() => heard.push(s.said() ?? ''))
    listener.observe(s.container, { childList: true, characterData: true, subtree: true })
    cleanups.push(() => listener.disconnect())
    await s.click(s.button('Try again'))
    for (let i = 0; i < 10; i++) await act(async () => await new Promise((r) => setTimeout(r, 5)))
    expect(s.tile(5).textContent).toBe('Take 5waiting')
    expect(heard.filter(Boolean)).toEqual([])
  })

  it('is not spoken after a Try again the studio refused', async () => {
    const s = await show(view({ failed: [failed(5)] }), {}, undefined, {
      ok: false,
      message: 'Take 5 did not fail, so it is not made again.',
    })
    await s.click(s.button('Try again'))
    for (let i = 0; i < 3; i++) await act(async () => await new Promise((r) => setTimeout(r, 0)))
    expect(s.said()).toBe('')
  })
})

describe('the Make tab’s picture in full screen (as-zz1t)', () => {
  const full = async () => {
    const screen = fakeFullScreen()
    cleanups.push(screen.restore)
    const press = (name: string) =>
      act(async () => {
        document.body.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true }))
      })
    await press('f')
    const overlay = () => document.querySelector('.look-full')
    const picture = () => overlay()?.querySelector('img')?.getAttribute('src') ?? null
    const name = () => overlay()?.querySelector('.look-full-name')?.textContent ?? null
    return { press, overlay, picture, name }
  }
  const make = (s: { container: HTMLElement }) =>
    s.container.querySelector('[aria-label="Make takes"]')!.textContent

  it('shows only the take compared, and the arrows step the takes on the tab', async () => {
    const s = await show(view({ takes: [take(1, { chosen: true }), take(2), take(3)] }))
    expect(make(s)).toContain('← → takes · C choose · D drop · F full screen')
    const screen = await full()
    expect(screen.overlay()!.querySelectorAll('img')).toHaveLength(1)
    expect(screen.picture()).toContain('/takes/3/game')
    expect(screen.name()).toBe('Take 3')
    await screen.press('ArrowLeft')
    expect(screen.picture()).toContain('/takes/2/game')
    expect(screen.name()).toBe('Take 2')
    expect(s.right()).toBe('Take 2')
    // Nothing else works there.
    await screen.press('c')
    await screen.press('d')
    expect(s.calls.filter((c) => /choose|takes\/\d$/.test(c.url))).toEqual([])
    await screen.press('Escape')
    expect(screen.overlay()).toBeNull()
    expect(s.right()).toBe('Take 2')
  })

  it('leaves the focus on the take stepped to there, once closed (as-glet)', async () => {
    const s = await show(view({ takes: three }))
    const thumbs = () => [...s.container.querySelectorAll<HTMLButtonElement>('[data-strip] button')]
    await act(async () => {
      thumbs()[2]!.focus()
      thumbs()[2]!.click()
    })
    const screen = await full()
    await screen.press('ArrowLeft')
    await screen.press('f')
    expect(document.activeElement).toBe(thumbs()[1]!)
  })

  it('shows the model’s version when the tab does', async () => {
    const s = await show(view({ takes: [take(1, { chosen: true }), take(2)] }))
    await s.click(s.container.querySelector<HTMLInputElement>('input[type="checkbox"]')!)
    const screen = await full()
    expect(screen.picture()).toBe('/api/images/inn/takes/2')
  })

  it('shows the chosen take when it is the only one', async () => {
    await show(view({ takes: [take(1, { chosen: true })] }))
    const screen = await full()
    expect(screen.picture()).toContain('/api/images/inn/current')
    expect(screen.name()).toBe('Take 1')
  })

  it.each([
    ['bringing', 'Bringing to the game’s look…'],
    ['missing', 'Not brought to the game’s look yet.'],
  ] as const)('shows the tab’s message for a take that is %s', async (look, message) => {
    await show(view({ takes: [take(1, { chosen: true }), take(2, { look })] }))
    const screen = await full()
    expect(screen.overlay()!.querySelector('img')).toBeNull()
    expect(screen.overlay()!.textContent).toBe(message.replaceAll('’', "'") + 'Take 2')
  })

  it('shows the style’s error in red', async () => {
    await show(
      view({ takes: [take(1, { chosen: true }), take(2)], lookError: 'The palette is wrong.' }),
    )
    const screen = await full()
    expect(screen.overlay()!.querySelector('.look-full-says-err')!.textContent).toBe(
      'The palette is wrong.',
    )
  })

  const jpeg = { width: 184, height: 184, gameFile: { file: 'steam/icon.jpg', exists: false } }

  it('names a JPEG picture’s size and that it is a JPEG beside the take (as-lnbi)', async () => {
    await show(view({ takes: [take(1, { chosen: true }), take(2)] }), jpeg)
    const screen = await full()
    expect(screen.name()).toBe('Take 2 · 184 × 184 · JPEG')
    // The size is the one the Takes caption shows: the picture's own, once it has loaded.
    const img = screen.overlay()!.querySelector('img')!
    Object.defineProperty(img, 'naturalWidth', { value: 160 })
    Object.defineProperty(img, 'naturalHeight', { value: 90 })
    await act(async () => {
      img.dispatchEvent(new Event('load'))
    })
    expect(screen.name()).toBe('Take 2 · 160 × 90 · JPEG')
  })

  it('names only the take where the model’s picture or no picture shows (as-lnbi)', async () => {
    const s = await show(view({ takes: [take(1, { chosen: true }), take(2)] }), jpeg)
    await s.click(s.container.querySelector<HTMLInputElement>('input[type="checkbox"]')!)
    const screen = await full()
    expect(screen.name()).toBe('Take 2')
  })

  it('names only the take while its game version is not there (as-lnbi)', async () => {
    await show(view({ takes: [take(1, { chosen: true }), take(2, { look: 'bringing' })] }), jpeg)
    const screen = await full()
    expect(screen.name()).toBe('Take 2')
  })

  it('does nothing, and does not list F, with no take to show', async () => {
    const s = await show(view(), { gameFile: { file: 'inn.png', exists: true } })
    const screen = await full()
    expect(screen.overlay()).toBeNull()
    expect(s.text()).not.toContain('full screen')
  })
})

describe('what stands for a take’s game version (as-zz1t)', () => {
  it('says nothing, not the style’s error, while the choice is being saved', () => {
    expect(gameShown('inn', take(1), row, 'The palette is wrong.', true, true)).toEqual({
      src: null,
      error: false,
      message: '',
    })
  })
})

describe('while a fine-tune is put in the game (as-bypv)', () => {
  const busyWhy = 'Fine-tune 2 is being put in the game. Wait for it to finish.'

  it('has every control that changes the image off with the reason, and the keys do nothing', async () => {
    const s = await show(
      view({ takes: [take(1, { chosen: true }), take(2)] }),
      { chosenTake: 1 },
      undefined,
      { ok: true },
      [],
      busyWhy,
    )
    for (const name of ['Make 4 takes', 'Copy another image…', 'Un-choose', 'Drop', 'Choose'])
      expect([name, s.button(name).dataset.why]).toEqual([name, busyWhy])
    expect(s.container.querySelector('select')!.getAttribute('data-why')).toBe(busyWhy)
    await s.key('c')
    await s.key('d')
    expect(s.calls.filter((c) => c.method !== 'GET' && !c.url.endsWith('/seen'))).toEqual([])
  })
})

describe('a chain of fine-tunes', () => {
  const from = (take: number) => ({ take, words: 'light it' })
  /** Takes 1, 2 and 3, with 4 fine-tuned from 3. */
  const chain = (inGame: number) =>
    view({
      takes: [
        take(1, { chosen: inGame === 1 }),
        take(2, { chosen: inGame === 2 }),
        take(3, { chosen: inGame === 3, inGameAt: 1 }),
        take(4, { chosen: inGame === 4, inGameAt: 2, fineTunedFrom: from(3) }),
      ],
    })
  const shown = (s: Awaited<ReturnType<typeof show>>) =>
    [...s.container.querySelectorAll('[data-strip] .image-thumb-label .grow')].map(
      (e) => e.textContent,
    )
  const line = (s: Awaited<ReturnType<typeof show>>) =>
    s.container.querySelector('[data-area="strip"] .takes-hidden')?.textContent ?? null

  it('shows the take in the game and not the one it was made from, and says so', async () => {
    const s = await show(chain(4), { chosenTake: 4, status: 'chosen' })
    expect(shown(s)).toEqual(['Take 1', 'Take 2', 'Take 4'])
    expect(s.container.querySelector('[data-area="strip"] h2')?.textContent).toBe('Takes · 3')
    expect(line(s)).toBe('Take 3 is not shown: it is a step of Take 4. See History on Fine-tune')
    await s.key('ArrowLeft')
    expect(s.right()).toBe('Take 1')
    await s.key('ArrowRight')
    expect(s.right()).toBe('Take 2')
  })

  it('has no line with nothing hidden', async () => {
    const s = await show(view({ takes: three }))
    expect(line(s)).toBeNull()
  })

  it('keeps the take the user was at when another is chosen, without a flash of the other', async () => {
    const s = await show(
      view({
        takes: [
          take(2),
          take(3, { chosen: true, inGameAt: 1 }),
          take(4, { inGameAt: 2, fineTunedFrom: from(3) }),
        ],
      }),
      { chosenTake: 3, status: 'chosen' },
    )
    expect(line(s)).toBe(
      'Take 4 is not shown: it is a later step of Take 3. See History on Fine-tune',
    )
    await s.click(s.button('Choose'))
    expect(shown(s)).toEqual(['Take 2', 'Take 3'])
    expect(line(s)).toBe(
      'Take 4 is not shown: it is a later step of Take 3. Choose Take 3 to see its History on Fine-tune.',
    )
    expect(s.right()).toBe('Take 3')
  })

  it('drops only the take shown, and compares the step that takes its place', async () => {
    const s = await show(chain(2), { chosenTake: 2, status: 'chosen' })
    await s.click(s.container.querySelectorAll<HTMLButtonElement>('[data-strip] button')[1]!)
    expect(s.right()).toBe('Take 4')
    await s.click(s.button('Drop'))
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10))
    })
    expect(s.calls.some((c) => c.method === 'DELETE' && c.url.endsWith('/4'))).toBe(true)
    expect(shown(s)).toEqual(['Take 1', 'Take 2', 'Take 3'])
    expect(s.right()).toBe('Take 3')
    expect(document.activeElement?.textContent).toContain('Take 3')
  })

  it('leaves the other take of two fine-tunes when one is dropped', async () => {
    const s = await show(
      view({
        takes: [
          take(2, { chosen: true }),
          take(3, { inGameAt: 1 }),
          take(4, { inGameAt: 2, fineTunedFrom: from(3) }),
          take(5, { fineTunedFrom: from(3) }),
        ],
      }),
      { chosenTake: 2, status: 'chosen' },
    )
    await s.click(s.container.querySelector<HTMLButtonElement>('[data-strip] button')!)
    expect(s.right()).toBe('Take 4')
    await s.click(s.button('Drop'))
    expect(shown(s)).toEqual(['Take 2', 'Take 5'])
    expect(s.right()).toBe('Take 5')
  })

  it('brings both neighbours of a dropped middle step back, and compares the one before', async () => {
    const s = await show(
      view({
        takes: [
          take(2, { chosen: true }),
          take(3),
          take(4, { inGameAt: 1, fineTunedFrom: from(3) }),
          take(5, { fineTunedFrom: from(4) }),
        ],
      }),
      { chosenTake: 2, status: 'chosen' },
    )
    // 4 was last in the game: 3 and 5 are its steps.
    expect(shown(s)).toEqual(['Take 2', 'Take 4'])
    await s.click(s.button('Drop'))
    expect(shown(s)).toEqual(['Take 2', 'Take 3', 'Take 5'])
    expect(s.right()).toBe('Take 3')
  })

  it('hides the same takes while the lock cannot be read, with the first sentence only', async () => {
    const s = await show(
      view({
        lockUnread: true,
        takes: [take(3, { inGameAt: 2 }), take(4, { inGameAt: 1, fineTunedFrom: from(3) })],
      }),
    )
    expect(shown(s)).toEqual(['Take 3'])
    expect(line(s)).toBe('Take 4 is not shown: it is a later step of Take 3.')
  })
})

describe('what the check found, on the takes', () => {
  const frame: Extract<CheckView, { state: 'found' }> = {
    state: 'found',
    waved: false,
    finds: [{ kind: 'frame' }],
  }

  it('marks the small take, and puts the note under both large pictures, the chosen one with its chips too', async () => {
    const s = await show(
      view({ takes: [take(1, { chosen: true, check: frame }), take(2, { check: frame })] }),
      { chosenTake: 1, status: 'chosen' },
    )
    const chips = (scope: string) =>
      [...s.container.querySelectorAll(`${scope} .chip-warn`)].map((c) => c.textContent)
    expect(chips('[data-side="left"]')).toEqual(['frame'])
    expect(chips('[data-side="right"]')).toEqual(['frame'])
    for (const side of ['left', 'right']) {
      const note = s.container.querySelector(`[data-side="${side}"] .take-check`)!
      expect(note.textContent).toContain('A frame or border round the picture.')
      expect(note.textContent).toContain('Not a problem')
    }
  })

  it('marks a take in the strip with a chip, and a take with nothing found with none', async () => {
    const s = await show(
      view({
        takes: [take(1, { check: frame }), take(2, { check: { ...frame, finds: [] } }), take(3)],
      }),
    )
    const thumbs = [...s.container.querySelectorAll('[data-strip] button')]
    expect(thumbs.map((t) => t.querySelectorAll('.chip-warn').length)).toEqual([1, 0, 0])
    expect(thumbs[0]!.textContent).toContain('frame')
  })

  it('says a take waits for the NVIDIA card in one faint line, with nothing to press', async () => {
    const s = await show(view({ takes: [take(1, { check: { state: 'no-card' } })] }))
    const note = s.container.querySelector('.take-check')!
    expect(note.textContent).toBe(
      'Not checked yet. It will be checked once the NVIDIA card is found.',
    )
    expect(note.className).toContain('faint')
    expect(note.querySelector('button')).toBeNull()
    expect(s.container.querySelector('[data-strip] .chip-warn')).toBeNull()
  })

  it('says in an amber line in Make takes that takes are not checked while the model is missing', async () => {
    const s = await show(
      view({
        takes: [take(1)],
        checker: { ok: false, message: 'The checking model is not on this computer.' },
      }),
    )
    expect(s.container.querySelector('.image-make .takes-missing')?.textContent).toBe(
      'Takes aren’t checked for lettering, frames and missing things: the checking model isn’t on this computer. Setup says how to download it.',
    )
    expect(s.container.querySelector('.take-check')).toBeNull()
    expect(
      (await show(view({ takes: [take(1)] }))).container.querySelector('.takes-missing'),
    ).toBeNull()
  })
})
