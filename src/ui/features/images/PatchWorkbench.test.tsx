import type { PatchedTake } from '../../../core/imagePatches'
import { chosenAmong, type Marked } from '../../../../test/chosen'
import { chosenOf } from '../../../core/lockRead'
import { EDIT_SETUP_LINE } from '../../../core/imageModels'
import { afterAll, afterEach, describe, expect, it } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import type { ImagePatchesView, PatchWorkView } from '../../../core/imagePatches'
import type { ImageRow, PatchRow } from '../../../core/images'
import { cssLength, valuesInEveryWindow } from '../../../../test/stylesheet'

import type { DelayClock } from '../../delayClock'
import { heldClock } from '../../../../test/heldClock'
import { drawnSize, SAME_SIZE } from '../../../../test/pictureSize'
import { fakeFullScreen } from '../../../../test/fullScreen'
import { unregisterDom } from '../../../../test/dom'
import { settle } from '../../../../test/settle'

// A DOM for this file only: React reads `window` when react-dom loads, so it is imported after.
GlobalRegistrator.register()
// The key cap and the key follow the computer: these tests are a Mac's unless they say otherwise.
let platform = 'MacIntel'
Object.defineProperty(navigator, 'platform', { configurable: true, get: () => platform })
const isOff = (element: Element) => element.getAttribute('aria-disabled') === 'true'
const { ImageBusyProvider } = await import('./ImageBusy')
const { act, createElement } = await import('react')
const { WhyTip } = await import('../../components/WhyTip')
const { createRoot } = await import('react-dom/client')
const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
const { GamePatchesPanel } = await import('./GamePatchesPanel')
const { JobOpenProvider } = await import('./ImageJobTabs')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const cleanups: (() => void)[] = []
/** The clock of the panel a test renders, when it holds time itself. */
let panelClock: DelayClock | undefined
const realFetch = globalThis.fetch
afterEach(() => {
  cleanups.splice(0).forEach((c) => c())
  globalThis.fetch = realFetch
  platform = 'MacIntel'
  panelClock = undefined
})
afterAll(unregisterDom)

const patchRow = (id: string, over: Partial<PatchRow> = {}): PatchRow => ({
  id,
  title: `Title of ${id}`,
  description: `Game words of ${id}`,
  words: `Game words of ${id}`,
  changed: false,
  gameChanged: false,
  gameWas: null,
  chosenOn: [],
  chosenOnGone: false,
  chosenArea: chosenOf(true, null),
  ...over,
})

const area = { x: 100, y: 50, width: 200, height: 200 }
const other = { x: 400, y: 300, width: 100, height: 80 }

const takeOf = (n: number, over: Partial<Marked<PatchWorkView['takes'][number]>> = {}) => ({
  n,
  area,
  earlier: false,
  isNew: false,
  look: 'ready' as const,
  model: 'klein' as const,
  kept: null,
  ...over,
})

const work = (id: string, over: Partial<PatchWorkView> = {}): PatchWorkView => ({
  id,
  takes: [],
  making: [],
  failed: [],
  oldLook: false,
  failedModels: [],
  chosen: chosenAmong(over.takes ?? []),
  ...over,
})

/** What a test says of the patches' view: the take the patches lie over, and an unread lock. */
type ViewOver = Partial<Omit<ImagePatchesView, 'chosen'>> & {
  take?: PatchedTake | null
  lockUnread?: boolean
}

const view = (
  patches: PatchWorkView[],
  {
    take = { n: 3, width: 1024, height: 576, cropped: false, trim: null },
    lockUnread = false,
    ...over
  }: ViewOver = {},
): ImagePatchesView => ({
  ok: true,
  chosen: chosenOf(!lockUnread, take),
  game: { width: 512, height: 288 },
  lookError: null,
  lookKey: 'k',
  remake: { earlier: {}, press: null, failedModels: [] },
  maker: { ok: true },
  models: { 'qwen-edit': 'whole', klein: 'whole' },
  patches,
  ...over,
})

/** What a test says of the image's row: its fields, and its take in the game as a number. */
type RowOver = Partial<ImageRow> & { chosenTake?: number | null }

/** The row's fields a test's words stand for. */
const rowFields = ({ chosenTake, ...fields }: RowOver): Partial<ImageRow> => ({
  chosen: chosenOf(true, chosenTake ?? null),
  look: { line: '', key: 'k', error: null },
  ...fields,
})

/**
 * Renders the panel of image `inn` over a server answering the patches `current()` and every
 * change `posted`; gives the element and the requests sent.
 */
async function render(
  patches: PatchRow[],
  current: () => ImagePatchesView,
  posted: { status: number; body: unknown } = { status: 200, body: { ok: true } },
  imageRow: RowOver = {},
  tabOpen = true,
  takes?: () => unknown,
  busy: string | null = null,
) {
  const sent: { method: string; path: string; body: unknown }[] = []
  globalThis.fetch = (async (path: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    if (method === 'GET')
      return Response.json(takes && path === '/api/images/inn/takes' ? await takes() : current())
    sent.push({ method, path, body: init?.body ? JSON.parse(String(init.body)) : null })
    return Response.json(posted.body, { status: posted.status })
  }) as unknown as typeof fetch
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  await act(async () => {
    root.render(
      createElement(
        QueryClientProvider,
        { client },
        createElement(WhyTip),
        createElement(
          ImageBusyProvider,
          { value: busy },
          createElement(
            JobOpenProvider,
            { value: tabOpen },
            createElement(GamePatchesPanel, {
              ...(panelClock && { clock: panelClock }),
              row: {
                id: 'inn',
                width: 1024,
                height: 576,
                areas: [],
                patches,
                ...rowFields(imageRow),
              } as ImageRow,
            }),
          ),
        ),
      ),
    )
  })
  await settle()
  cleanups.push(() => {
    act(() => root.unmount())
    host.remove()
  })
  return { host, sent, root, client, rerender: (row: RowOver) => renderRow(row) }
  function renderRow(row: RowOver) {
    return act(async () => {
      root.render(
        createElement(
          QueryClientProvider,
          { client },
          createElement(WhyTip),
          createElement(
            ImageBusyProvider,
            { value: busy },
            createElement(
              JobOpenProvider,
              { value: tabOpen },
              createElement(GamePatchesPanel, {
                row: {
                  id: 'inn',
                  width: 1024,
                  height: 576,
                  areas: [],
                  patches,
                  ...rowFields(row),
                } as ImageRow,
              }),
            ),
          ),
        ),
      )
    })
  }
}

/** Lets the page work until `element()` is on again, as a person waits to press it. */
async function untilOn(element: () => Element) {
  for (let i = 0; i < 100 && isOff(element()); i++) {
    await act(async () => await new Promise((r) => setTimeout(r, 5)))
  }
  expect(isOff(element())).toBe(false)
}

/** The words in an element, those of neighbouring elements told apart by a space. */
function words(node: Node): string {
  return node.nodeType === 3
    ? (node.textContent ?? '')
    : [...node.childNodes].map((child) => words(child)).join(' ')
}
const text = (el: Element | null | undefined) => (el ? words(el).replace(/\s+/g, ' ').trim() : '')
const rows = (host: Element) => [...host.querySelectorAll<HTMLButtonElement>('button.patch-pick')]
const button = (host: Element, name: string) =>
  [...host.querySelectorAll<HTMLButtonElement>('button')].find(
    // The keys a button shows are not part of its name.
    (b) => text(b).replace(/ [CDS]$/, '') === name,
  )
const stageOf = (host: Element): HTMLElement => {
  const stage = host.querySelector<HTMLElement>('.patch-stage')!
  stage.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1024, height: 576 }) as DOMRect
  stage.setPointerCapture = () => {}
  return stage
}
const pointer = (stage: Element, type: string, x: number, y: number) =>
  stage.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0 }))
async function drag(stage: Element, from: [number, number], to: [number, number]) {
  await act(async () => pointer(stage, 'pointerdown', ...from))
  await act(async () => pointer(stage, 'pointermove', ...to))
  await act(async () => pointer(stage, 'pointerup', ...to))
}
const key = (target: Element, name: string) =>
  act(async () => {
    target.dispatchEvent(
      new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }),
    )
  })
const thumbs = (host: Element) => [
  ...host.querySelectorAll<HTMLButtonElement>('button.patch-thumb'),
]
const open = async (host: Element, at = 0) => act(async () => rows(host)[at]!.click())
const heading = (host: Element) => text(host.querySelector('.patch-looking'))

describe('the list of the patches', () => {
  it('says how far each patch has come, after any “changed here” mark', async () => {
    const { host } = await render(
      [
        patchRow('a'),
        patchRow('b', { changed: true, words: 'Mine' }),
        patchRow('c'),
        patchRow('d'),
      ],
      () =>
        view([
          work('a'),
          work('b', { takes: [takeOf(1), takeOf(2)] }),
          work('c', { takes: [takeOf(1, { chosen: true }), takeOf(2), takeOf(3)] }),
          work('d', { takes: [takeOf(4)] }),
        ]),
      { body: { ok: true }, status: 200 },
      { width: 576, height: 1024 },
    )
    expect(rows(host).map((r) => text(r))).toEqual([
      'Title of a a no takes yet',
      'Title of b changed here b 2 takes',
      'Title of c c Take 1 chosen',
      'Title of d d 1 take',
    ])
  })
})

describe('an open patch with nothing to patch on', () => {
  it('asks to choose a take of the image first, with only the words field', async () => {
    const { host } = await render([patchRow('a')], () => view([work('a')], { take: null }))
    await open(host)
    expect(host.querySelector('textarea')).not.toBeNull()
    expect(text(host)).toContain(
      'Choose a take of the image first. Patches are painted onto the take the game shows.',
    )
    expect(host.querySelector('.patch-stage')).toBeNull()
    expect(button(host, 'Make 2 takes')).toBeUndefined()
  })

  it('says which take is not known, not to choose one, while the lock cannot be read', async () => {
    const { host } = await render([patchRow('a')], () =>
      view([work('a')], { take: null, lockUnread: true }),
    )
    await open(host)
    expect(text(host)).toContain(
      'Which take the game shows is not known until the images lock can be read; fix it, then reload.',
    )
    expect(text(host)).not.toContain('Choose a take of the image first')
  })

  it('says the picture is missing', async () => {
    const { host } = await render([patchRow('a')], () =>
      view([work('a')], { take: null, chosenLost: { take: 3, why: 'gone' } }),
    )
    await open(host)
    expect(text(host)).toContain(
      "The chosen take's picture is missing or cannot be read, so it cannot be patched.",
    )
    expect(host.querySelector('.patch-stage')).toBeNull()
  })

  it('has no Make and no tries of the old trial on the page', async () => {
    const { host } = await render([patchRow('a')], () => view([work('a')]))
    expect(text(host)).not.toContain('Try a patch of your own')
  })
})

describe('an open patch with no takes', () => {
  const none = () => view([work('a')])

  it('shows the chosen take of the image alone, the hint, Make off and the empty line', async () => {
    const { host } = await render([patchRow('a')], none)
    await open(host)
    expect(heading(host)).toBe('The chosen take of the image')
    const base = host.querySelector<HTMLImageElement>('img.patch-take')!
    expect(base.getAttribute('src')).toStartWith('/api/images/inn/takes/3/game')
    expect(host.querySelector('img.patch-over')).toBeNull()
    expect(text(host)).toContain(
      'Drag over the picture to mark what should change, or mark the whole picture ⌘A .',
    )
    expect(isOff(button(host, 'Make 2 takes')!)).toBe(true)
    expect(button(host, 'Make 2 takes')!.dataset.why).toBe(
      'This patch has no mark yet. Drag over the picture to mark where it goes.',
    )
    expect(text(host)).toContain(
      'No takes yet. Each take is a new try at this change, painted with the part of the picture around the mark in view.',
    )
    expect(text(host)).toContain('Takes')
    expect(text(host)).not.toContain('Takes ·')
  })

  it('draws the dashes when an area is marked, turns Make on and drops the hint', async () => {
    const { host } = await render([patchRow('a')], none)
    await open(host)
    await drag(stageOf(host), [100, 50], [300, 250])
    expect(host.querySelector('.patch-mark')).not.toBeNull()
    expect(isOff(button(host, 'Make 2 takes')!)).toBe(false)
    expect(text(host)).not.toContain('Drag over the picture')
  })

  it('warns beside a mark under 50 × 50, in amber, and says so after the drag', async () => {
    const { host } = await render([patchRow('a')], none)
    await open(host)
    await drag(stageOf(host), [100, 50], [136, 80])
    expect(host.querySelector('.patch-mark')!.classList.contains('patch-mark-small')).toBe(true)
    const tag = host.querySelector('.mark-tag')!
    expect(text(tag)).toBe(
      'Too small: 36 × 30. Make it at least 50 × 50, or the model may change nothing.',
    )
    expect(tag.getAttribute('data-side')).toBe('right')
    expect(tag.hasAttribute('tabindex')).toBe(false)
    expect(text(host.querySelector('.sr-only[aria-live]'))).toContain('Too small: 36 × 30.')
    // Make still works.
    expect(isOff(button(host, 'Make 2 takes')!)).toBe(false)
  })

  it('shows no tag for a mark of 50 × 50 or more, and drops it when the mark grows', async () => {
    const { host } = await render([patchRow('a')], none)
    await open(host)
    const stage = stageOf(host)
    await drag(stage, [100, 50], [136, 80])
    expect(host.querySelector('.mark-tag')).not.toBeNull()
    await drag(stage, [100, 50], [150, 100])
    expect(host.querySelector('.mark-tag')).toBeNull()
    expect(host.querySelector('.patch-mark')!.classList.contains('patch-mark-small')).toBe(false)
    expect(text(host.querySelector('.sr-only[aria-live]'))).toBe('')
  })

  it('flips the tag to the left of a mark at the picture’s right edge', async () => {
    const { host } = await render([patchRow('a')], none)
    await open(host)
    await drag(stageOf(host), [980, 100], [1024, 130])
    expect(host.querySelector('.mark-tag')!.getAttribute('data-side')).toBe('left')
  })

  it('flags a take that changed nothing or very little, in the strip and on its row', async () => {
    const { host } = await render([patchRow('a')], () =>
      view([
        work('a', {
          takes: [takeOf(1, { changed: 'little' }), takeOf(2, { changed: 'nothing' }), takeOf(3)],
        }),
      ]),
    )
    await open(host)
    const thumbs = [...host.querySelectorAll('.patch-thumb')]
    expect(thumbs.map((t) => text(t.querySelector('.change-badge')))).toEqual([
      'Changed very little',
      'Changed nothing',
      '',
    ])
    expect(thumbs[0]!.classList.contains('patch-thumb-flagged')).toBe(true)
    expect(thumbs[2]!.classList.contains('patch-thumb-flagged')).toBe(false)
    await act(async () => (thumbs[1] as HTMLElement).click())
    expect(thumbs.map((t) => t.classList.contains('mark-card'))).toEqual([true, true, true])
    expect(thumbs.map((t) => (t as HTMLElement).dataset.marked)).toEqual([
      undefined,
      'true',
      undefined,
    ])
    const row = host.querySelector('.patch-row')!
    expect(text(row.querySelector('.change-badge'))).toBe('Changed nothing')
    expect(text(row)).toContain('The model left the marked area as it was. Try a bigger mark.')
    await act(async () => (thumbs[0] as HTMLElement).click())
    expect(text(host.querySelector('.patch-row'))).toContain(
      'The model changed only a few specks. Try a bigger mark.',
    )
    await act(async () => (thumbs[2] as HTMLElement).click())
    expect(host.querySelector('.patch-row .change-badge')).toBeNull()
  })

  it('keeps a flagged take badge on one line in the wide strip, its columns as wide as the Fine-tune cards', async () => {
    const { host } = await render([patchRow('a')], () =>
      view([work('a', { takes: [takeOf(1, { changed: 'little' }), takeOf(2)] })]),
    )
    await open(host)
    const strip = host.querySelector('.patch-thumbs')!
    const fineTune = document.createElement('div')
    fineTune.className = 'fine-tune'
    const cards = fineTune.appendChild(document.createElement('div'))
    cards.className = 'patch-thumbs'
    // "Changed very little" is about 122 px on one line; the strip's 112-px columns wrapped it over the close-up.
    expect(valuesInEveryWindow(strip, 'grid-template-columns').at(-1)!.split(': ')[1]).toBe(
      valuesInEveryWindow(cards, 'grid-template-columns').at(-1)!.split(': ')[1],
    )
    expect(valuesInEveryWindow(strip.querySelector('.change-badge')!, 'white-space')).toContain(
      '.change-badge: nowrap',
    )
    // A column of a wide strip holds the badge's 10-px offset, its 122 px and as much again to the right.
    const columns = valuesInEveryWindow(strip, 'grid-template-columns').at(-1)!
    const least = /minmax\((.+), 1fr\)\)$/.exec(columns)![1]!
    expect(cssLength(least, { percent: 1200, vh: 900, ratio: 1 })).toBeGreaterThanOrEqual(142)
  })

  it('replaces the mark by a new drag, and keeps it through a click', async () => {
    const { host } = await render([patchRow('a')], none)
    await open(host)
    const stage = stageOf(host)
    await drag(stage, [100, 50], [300, 250])
    const style = () => (host.querySelector('.patch-mark') as HTMLElement).style.left
    expect(style()).toBe(`${(100 / 1024) * 100}%`)
    await drag(stage, [400, 300], [500, 380])
    expect(style()).toBe(`${(400 / 1024) * 100}%`)
    await drag(stage, [10, 10], [10, 10])
    expect(style()).toBe(`${(400 / 1024) * 100}%`)
  })

  it('stops the drag at the picture’s edges', async () => {
    const { host, sent } = await render([patchRow('a')], none)
    await open(host)
    await drag(stageOf(host), [900, 500], [2000, 2000])
    await act(async () => button(host, 'Make 2 takes')!.click())
    expect(sent[0]!.body).toEqual({
      count: 2,
      area: { x: 900, y: 500, width: 124, height: 76 },
      model: 'klein',
    })
  })

  it('asks for the chosen number of takes of the marked area', async () => {
    const { host, sent } = await render([patchRow('a')], none)
    await open(host)
    await drag(stageOf(host), [100, 50], [300, 250])
    const menu = host.querySelector<HTMLSelectElement>('select[aria-label="Number of new takes"]')!
    expect([...menu.options].map((o) => o.textContent)).toEqual([
      '1 take',
      ...Array.from({ length: 9 }, (_, i) => `${i + 2} takes`),
    ])
    expect(menu.value).toBe('2')
    const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!
    await act(async () => {
      set.call(menu, '10')
      menu.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await act(async () => button(host, 'Make 10 takes')!.click())
    expect(sent).toEqual([
      {
        method: 'POST',
        path: '/api/images/inn/patches/a/takes',
        body: { count: 10, area, model: 'klein' },
      },
    ])
  })

  it('keeps the mark through switching to another patch and back, per patch', async () => {
    const { host } = await render([patchRow('a'), patchRow('b')], () =>
      view([work('a'), work('b')]),
    )
    await open(host, 0)
    await drag(stageOf(host), [100, 50], [300, 250])
    await open(host, 1)
    expect(host.querySelector('.patch-mark')).toBeNull()
    await open(host, 0)
    expect(host.querySelectorAll('.patch-mark').length).toBe(1)
  })

  it('says the model is missing under Make, and leaves it off', async () => {
    const message = 'FLUX.2 klein 4B is not on this computer, and patches are made with it.'
    const { host } = await render([patchRow('a')], () =>
      view([work('a')], { maker: { ok: false, message } }),
    )
    await open(host)
    await drag(stageOf(host), [100, 50], [300, 250])
    expect(text(host)).toContain(message)
    expect(isOff(button(host, 'Make 2 takes')!)).toBe(true)
    expect(button(host, 'Make 2 takes')!.dataset.why).toBe(message)
  })

  it('leaves the way to Setup to the card box, where one stands', async () => {
    const shown = async (boxed: boolean) => {
      const why = 'No NVIDIA card was found. Setup says what is missing.'
      const { host } = await render([patchRow('a')], () =>
        view([work('a')], {
          maker: {
            ok: false,
            message: `Patches can't be made yet. ${why}`,
            ...(boxed && { box: { heading: "Patches can't be made yet.", why } }),
          },
          models: { 'qwen-edit': 'absent', klein: 'absent' },
        }),
      )
      await open(host)
      return text(host)
    }
    expect(await shown(false)).toContain(EDIT_SETUP_LINE)
    expect(await shown(true)).not.toContain(EDIT_SETUP_LINE)
  })
})

describe('an open patch with takes', () => {
  const made =
    (over: Partial<PatchWorkView> = {}) =>
    () =>
      view([
        work('a', {
          takes: [takeOf(1), takeOf(2, { chosen: true }), takeOf(3, { area: other })],
          ...over,
        }),
      ])

  it('opens on the chosen take, else the newest, with the heading and the chip', async () => {
    const { host } = await render([patchRow('a')], made())
    await open(host)
    expect(heading(host)).toBe('Looking at Take 2 FLUX.2 klein Chosen')
    expect(host.querySelector('img.patch-over')!.getAttribute('src')).toStartWith(
      '/api/images/inn/patches/a/takes/2/game',
    )
    const none = await render([patchRow('a')], () =>
      view([work('a', { takes: [takeOf(1), takeOf(2)] })]),
    )
    await open(none.host)
    expect(heading(none.host)).toBe('Looking at Take 2 FLUX.2 klein')
  })

  it('frames each take’s close-up on what that take keeps, the mark alone for the rest', async () => {
    const tall = { x: 150, y: 0, width: 40, height: 500 }
    const { host } = await render([patchRow('a')], () =>
      view([
        work('a', {
          takes: [takeOf(1, { kept: tall }), takeOf(2), takeOf(3, { kept: { ...area } })],
        }),
      ]),
    )
    await open(host)
    const ratios = [...host.querySelectorAll<HTMLElement>('.patch-thumb .patch-closeup')].map(
      (c) => c.style.aspectRatio,
    )
    // Take 1: the change runs the picture's height; widened from 300 x 576 to the tallest shape (here in the game's version, half the size).
    // Takes 2 and 3: the mark and a quarter round it, the same frame.
    expect(ratios).toEqual(['288 / 288', '150 / 150', '150 / 150'])
  })

  it('leaves the other close-ups as they were when a take lands, and frames a take still being made on the mark', async () => {
    const tall = { x: 150, y: 0, width: 40, height: 500 }
    let takes = [takeOf(1, { kept: tall })]
    const { host } = await render([patchRow('a')], () =>
      view([
        work('a', {
          takes,
          making:
            takes.length === 1
              ? [{ n: 2, state: 'making', elapsed: 1, expected: 15, area, model: 'klein' }]
              : [],
        }),
      ]),
    )
    await open(host)
    const ratios = () =>
      [...host.querySelectorAll<HTMLElement>('.patch-thumb .patch-closeup')].map(
        (c) => c.style.aspectRatio,
      )
    // The take being made is framed on the mark.
    expect(ratios()).toEqual(['288 / 288', '150 / 150'])
    takes = [
      takeOf(1, { kept: tall }),
      takeOf(2, { kept: { x: 100, y: 50, width: 300, height: 100 } }),
    ]
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0))
    })
    expect(ratios()[0]).toBe('288 / 288')
  })

  it('heads the takes with their count and explains how to look at one', async () => {
    const { host } = await render([patchRow('a')], made())
    await open(host)
    expect(text(host)).toContain('Takes · 3')
    expect(text(host)).toContain('Press a take, or use ← →, to lay it over the picture.')
    expect(thumbs(host).map((t) => text(t))).toEqual([
      'Take 1 FLUX.2 klein',
      'Take 2 Chosen FLUX.2 klein',
      'Take 3 FLUX.2 klein',
    ])
    expect(text(host)).not.toContain('No takes yet.')
  })

  it('lays a pressed take over the picture, makes its area the mark and hides the dashes when they agree', async () => {
    const { host } = await render([patchRow('a')], made())
    await open(host)
    await act(async () => thumbs(host)[2]!.click())
    expect(heading(host)).toBe('Looking at Take 3 FLUX.2 klein')
    expect(host.querySelector('.patch-mark')).toBeNull()
    await drag(stageOf(host), [10, 10], [200, 200])
    expect(host.querySelector('.patch-mark')).not.toBeNull()
    await act(async () => thumbs(host)[0]!.click())
    expect(host.querySelector('.patch-mark')).toBeNull()
  })

  it('takes the patch off and puts it back with the switch, the dashes showing while it is off', async () => {
    const { host } = await render([patchRow('a')], made())
    await open(host)
    await act(async () => thumbs(host)[0]!.click())
    expect(text(button(host, 'Patch off'))).toBe('Patch off S')
    await act(async () => button(host, 'Patch off')!.click())
    expect(host.querySelector('img.patch-over')).toBeNull()
    expect(host.querySelector('.patch-mark')).not.toBeNull()
    expect(heading(host)).toBe('Looking at Take 1 FLUX.2 klein')
    expect(button(host, 'Patch off')).toBeUndefined()
    await act(async () => button(host, 'Patch on')!.click())
    expect(host.querySelector('img.patch-over')).not.toBeNull()
    expect(host.querySelector('.patch-mark')).toBeNull()
  })

  it('offers Drop and Choose for a take that is not chosen, and Un-choose for the chosen one', async () => {
    const { host } = await render([patchRow('a')], made())
    await open(host)
    expect(button(host, 'Un-choose')).not.toBeUndefined()
    expect(button(host, 'Choose')).toBeUndefined()
    expect(button(host, 'Drop')).toBeUndefined()
    await act(async () => thumbs(host)[0]!.click())
    expect(button(host, 'Choose')).not.toBeUndefined()
    expect(button(host, 'Drop')).not.toBeUndefined()
    expect(button(host, 'Un-choose')).toBeUndefined()
    expect(text(host.querySelector('.patch-keys'))).toBe(
      '← → take · C choose · D drop · S patch off/on · ⌘A whole picture · F full screen',
    )
  })

  it('chooses and drops at once, with no question', async () => {
    const { host, sent } = await render([patchRow('a')], made())
    await open(host)
    await act(async () => thumbs(host)[0]!.click())
    await act(async () => button(host, 'Choose')!.click())
    await act(async () => button(host, 'Drop')!.click())
    expect(sent.map((s) => [s.method, s.path, s.body])).toEqual([
      ['POST', '/api/images/inn/patches/a/choose', { n: 1 }],
      ['DELETE', '/api/images/inn/patches/a/takes/1', null],
    ])
  })

  it('has the project reloaded after a choice, so the act’s row follows what was saved', async () => {
    const { host, client } = await render([patchRow('a')], made())
    client.setQueryData(['project'], {})
    await open(host)
    await act(async () => thumbs(host)[0]!.click())
    expect(client.getQueryState(['project'])?.isInvalidated).toBe(false)
    await act(async () => button(host, 'Choose')!.click())
    expect(client.getQueryState(['project'])?.isInvalidated).toBe(true)
  })

  it('leaves the project alone when a take is only marked as seen', async () => {
    const { host, client } = await render([patchRow('a')], made())
    client.setQueryData(['project'], {})
    await open(host)
    await act(async () => thumbs(host)[0]!.click())
    await settle()
    expect(client.getQueryState(['project'])?.isInvalidated).toBe(false)
  })

  it('asks before un-choosing, in the take’s row above the picture, and Cancel gives focus back', async () => {
    const { host, sent } = await render([patchRow('a')], made())
    await open(host)
    await act(async () => button(host, 'Un-choose')!.click())
    expect(host.querySelector('[role="alertdialog"]')).not.toBeNull()
    expect(text(host)).toContain('Un-choose take 2?')
    expect(text(host)).toContain(
      'The game shows the image without this patch until you choose another. Take 2 stays among the takes.',
    )
    // The question takes the row's place; the picture stays in view under it (as-uucl.3).
    const picture = host.querySelector('.patch-picture')!
    expect(picture.querySelector('.patch-stage')).not.toBeNull()
    expect(picture.previousElementSibling!.getAttribute('role')).toBe('alertdialog')
    expect(host.querySelector('.patch-looking')).toBeNull()
    expect(document.activeElement).toBe(
      button(host.querySelector('[role="alertdialog"]')!, 'Un-choose') ?? null,
    )
    await act(async () => button(host, 'Cancel')!.click())
    await settle()
    expect(host.querySelector('[role="alertdialog"]')).toBeNull()
    expect(sent).toEqual([])
    expect(document.activeElement).toBe(button(host, 'Un-choose') ?? null)
    await act(async () => button(host, 'Un-choose')!.click())
    await act(async () => button(host.querySelector('[role="alertdialog"]')!, 'Un-choose')!.click())
    expect(sent.map((s) => [s.method, s.path])).toEqual([
      ['POST', '/api/images/inn/patches/a/unchoose'],
    ])
  })

  /** The line right after the left column's controls, where Un-choose answers; '' if none. */
  const besideControls = (host: Element) => {
    const next = host.querySelector('.patch-row')?.nextElementSibling
    return next?.classList.contains('adopt-error') ? text(next) : ''
  }
  const unchooseAnswered = async (posted: { status: number; body: unknown }) => {
    const { host } = await render([patchRow('a')], made(), posted)
    await open(host)
    await act(async () => button(host, 'Un-choose')!.click())
    await act(async () => button(host.querySelector('[role="alertdialog"]')!, 'Un-choose')!.click())
    await settle()
    return host
  }

  it('moves focus without scrolling the page after an Un-choose is confirmed (as-uucl.3)', async () => {
    const { host } = await render([patchRow('a')], made())
    await open(host)
    await act(async () => button(host, 'Un-choose')!.click())
    const quiet: unknown[] = []
    const focus = HTMLElement.prototype.focus
    HTMLElement.prototype.focus = function (options?: FocusOptions) {
      quiet.push(options?.preventScroll)
      focus.call(this, options)
    }
    try {
      await act(async () =>
        button(host.querySelector('[role="alertdialog"]')!, 'Un-choose')!.click(),
      )
      await settle()
      expect(host.querySelector('[role="alertdialog"]')).toBeNull()
      expect(quiet.length).toBeGreaterThan(0)
      expect(quiet.every((q) => q === true)).toBe(true)
    } finally {
      HTMLElement.prototype.focus = focus
    }
  })

  it('shows a refused un-choose beside the Un-choose button, not in the side column', async () => {
    const reason = 'content-studio/cache/image-patches/inn/a/board.json could not be written.'
    const host = await unchooseAnswered({ status: 409, body: { ok: false, message: reason } })
    expect(text(host.querySelector('.patch-row .patch-controls'))).toContain('Un-choose')
    expect(besideControls(host)).toBe(reason)
    expect(text(host.querySelector('.patch-band'))).not.toContain(reason)
  })

  it('shows an un-choose that failed beside the Un-choose button, not in the side column', async () => {
    const host = await unchooseAnswered({ status: 500, body: {} })
    expect(besideControls(host)).toContain('answered 500')
    expect(text(host.querySelector('.patch-band'))).not.toContain('answered 500')
  })

  it('keeps a refused un-choose’s reason to the chosen take, not the take stepped to', async () => {
    const reason = 'content-studio/cache/image-patches/inn/a/board.json could not be written.'
    const host = await unchooseAnswered({ status: 409, body: { ok: false, message: reason } })
    const focus = thumbs(host)[1]!
    focus.focus()
    await key(focus, 'ArrowRight')
    expect(heading(host)).toBe('Looking at Take 3 FLUX.2 klein')
    expect(text(host)).not.toContain(reason)
  })

  it('marks a take that was made from earlier words, and one not yet looked at', async () => {
    const { host } = await render([patchRow('a')], () =>
      view([
        work('a', {
          takes: [takeOf(1, { earlier: true }), takeOf(2, { isNew: true }), takeOf(3)],
        }),
      ]),
    )
    await open(host)
    // Opens on the newest take, which is looked at; take 2 is not.
    expect(thumbs(host).map((t) => text(t))).toEqual([
      'Take 1 earlier words FLUX.2 klein',
      'Take 2 new FLUX.2 klein',
      'Take 3 FLUX.2 klein',
    ])
  })

  it('records that a take looked at is no longer new', async () => {
    const { host, sent } = await render([patchRow('a')], () =>
      view([work('a', { takes: [takeOf(1, { isNew: true })] })]),
    )
    await open(host)
    await settle()
    expect(sent.map((s) => [s.method, s.path])).toEqual([
      ['POST', '/api/images/inn/patches/a/takes/1/seen'],
    ])
  })

  it('shows the make button as “more” once there are takes', async () => {
    const { host } = await render([patchRow('a')], made())
    await open(host)
    expect(button(host, 'Make 2 more takes')).not.toBeUndefined()
  })

  it('does not move the picture when another take arrives, and gives it the new chip', async () => {
    let takes = [takeOf(1), takeOf(2)]
    const { host } = await render([patchRow('a')], () => view([work('a', { takes })]))
    await open(host)
    expect(heading(host)).toBe('Looking at Take 2 FLUX.2 klein')
    await act(async () => thumbs(host)[0]!.click())
    takes = [...takes, takeOf(3, { isNew: true })]
    // The page asks for the patches again when it makes or changes something.
    await act(async () => button(host, 'Drop')!.click())
    await settle()
    expect(heading(host)).toBe('Looking at Take 2 FLUX.2 klein')
  })
})

describe('keys inside a patch', () => {
  const made = () =>
    view([
      work('a', { takes: [takeOf(1), takeOf(2, { chosen: true }), takeOf(3, { area: other })] }),
    ])

  it('step the takes with ← and →, stopping at the ends', async () => {
    const { host } = await render([patchRow('a')], made)
    await open(host)
    const focus = thumbs(host)[1]!
    focus.focus()
    await key(focus, 'ArrowRight')
    expect(heading(host)).toBe('Looking at Take 3 FLUX.2 klein')
    // The mark steps too, and only one take wears it (as-u870).
    expect(thumbs(host).map((t) => t.dataset.marked)).toEqual([undefined, undefined, 'true'])
    await key(focus, 'ArrowRight')
    expect(heading(host)).toBe('Looking at Take 3 FLUX.2 klein')
    await key(focus, 'ArrowLeft')
    await key(focus, 'ArrowLeft')
    await key(focus, 'ArrowLeft')
    expect(heading(host)).toBe('Looking at Take 1 FLUX.2 klein')
  })

  it('take the focus along from the clicked take, so only one take has a ring (as-solo)', async () => {
    const { host } = await render([patchRow('a')], made)
    await open(host)
    const clicked = thumbs(host)[1]!
    await act(async () => {
      clicked.focus()
      clicked.click()
    })
    await key(clicked, 'ArrowRight')
    expect(document.activeElement).toBe(thumbs(host)[2]!)
    await key(thumbs(host)[2]!, 'ArrowLeft')
    expect(document.activeElement).toBe(thumbs(host)[1]!)
  })

  it('leave the focus where it is when it is not on a take (as-solo)', async () => {
    const { host } = await render([patchRow('a')], made)
    await open(host)
    const chip = rows(host)[0]!
    chip.focus()
    await key(chip, 'ArrowLeft')
    expect(heading(host)).toBe('Looking at Take 1 FLUX.2 klein')
    expect(document.activeElement).toBe(chip)
  })

  it('choose with C, drop with D, and turn the patch off and on with S', async () => {
    const { host, sent } = await render([patchRow('a')], made)
    await open(host)
    const focus = thumbs(host)[0]!
    await key(focus, 'ArrowLeft')
    await key(focus, 'c')
    await key(focus, 'd')
    expect(sent.map((s) => [s.method, s.path])).toEqual([
      ['POST', '/api/images/inn/patches/a/choose'],
      ['DELETE', '/api/images/inn/patches/a/takes/1'],
    ])
    // The dropped take has left the page: focus is on the one looked at now.
    expect(document.activeElement).toBe(thumbs(host)[0]!)
    await key(document.activeElement!, 's')
    expect(host.querySelector('img.patch-over')).toBeNull()
    await key(document.activeElement!, 'S')
    expect(host.querySelector('img.patch-over')).not.toBeNull()
  })

  it('are heard on the patch’s chip just clicked (as-g12t)', async () => {
    const { host, sent } = await render([patchRow('a')], made)
    const chip = rows(host)[0]!
    await act(async () => {
      chip.focus()
      chip.click()
    })
    await key(chip, 's')
    expect(host.querySelector('img.patch-over')).toBeNull()
    await key(chip, 's')
    await key(chip, 'ArrowLeft')
    expect(heading(host)).toStartWith('Looking at Take 1')
    await key(chip, 'c')
    await untilOn(() => button(host, 'Choose')!)
    await key(chip, 'd')
    expect(sent.map((s) => [s.method, s.path])).toEqual([
      ['POST', '/api/images/inn/patches/a/choose'],
      ['DELETE', '/api/images/inn/patches/a/takes/1'],
    ])
  })

  it('are not heard while the Patches tab is closed', async () => {
    const { host, sent } = await render([patchRow('a')], made, undefined, {}, false)
    await key(document.body, 'ArrowLeft')
    await key(document.body, 'c')
    expect(sent).toEqual([])
    expect(heading(host)).toBe('Looking at Take 2 FLUX.2 klein Chosen')
  })

  it('do nothing while typing in the words field', async () => {
    const { host, sent } = await render([patchRow('a')], made)
    await open(host)
    const field = host.querySelector('textarea')!
    await key(field, 'ArrowLeft')
    await key(field, 'd')
    await key(field, 's')
    expect(heading(host)).toBe('Looking at Take 2 FLUX.2 klein Chosen')
    expect(host.querySelector('img.patch-over')).not.toBeNull()
    expect(sent).toEqual([])
  })

  it('are heard anywhere on the page, before anything in the patch is pressed', async () => {
    const { sent } = await render([patchRow('a')], made)
    await key(document.body, 'ArrowLeft')
    await key(document.body, 'c')
    expect(sent.map((s) => [s.method, s.path])).toEqual([
      ['POST', '/api/images/inn/patches/a/choose'],
    ])
  })
})

describe('keys and focus around the question and Make', () => {
  const made = () => view([work('a', { takes: [takeOf(1, { chosen: true }), takeOf(2)] })])

  it('do nothing while the Un-choose question is open', async () => {
    const { host, sent } = await render([patchRow('a')], made)
    await open(host)
    await act(async () => button(host, 'Un-choose')!.click())
    const cancel = button(host, 'Cancel')!
    await key(cancel, 'd')
    await key(cancel, 'c')
    await key(cancel, 'ArrowLeft')
    expect(sent).toEqual([])
    expect(text(host)).toContain('Un-choose take 1?')
  })

  it('puts focus on the take looked at when Make is pressed', async () => {
    const { host } = await render([patchRow('a')], made)
    await open(host)
    await drag(stageOf(host), [100, 50], [300, 250])
    await act(async () => button(host, 'Make 2 more takes')!.click())
    await settle()
    expect(document.activeElement).toBe(thumbs(host)[0] ?? null)
  })

  it('reloads the patches and the fine-tunes when a take of the image is chosen, dropped or un-chosen', async () => {
    const { useChooseImageTake } = await import('../../api')
    const client = new QueryClient()
    const asked: unknown[] = []
    client.invalidateQueries = (async (filters: { queryKey?: unknown }) => {
      asked.push(filters.queryKey)
    }) as typeof client.invalidateQueries
    globalThis.fetch = (async () => Response.json({ ok: true })) as unknown as typeof fetch
    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)
    let choose: ReturnType<typeof useChooseImageTake> | undefined
    const Probe = () => {
      choose = useChooseImageTake('inn')
      return null
    }
    await act(async () => {
      root.render(createElement(QueryClientProvider, { client }, createElement(Probe)))
    })
    cleanups.push(() => {
      act(() => root.unmount())
      host.remove()
    })
    await act(async () => {
      choose!.mutate(2)
    })
    await settle()
    expect(asked).toContainEqual(['image-patches', 'inn'])
    // The fine-tunes belong to the picture in the game, which a choice changes.
    expect(asked).toContainEqual(['image-fine-tunes', 'inn'])
  })
})

describe('takes being made and failed', () => {
  it('shows a take waiting, with the Stop button, and turns Make off', async () => {
    const { host, sent } = await render([patchRow('a')], () =>
      view([
        work('a', {
          takes: [takeOf(1)],
          making: [
            { n: 2, state: 'waiting', elapsed: 0, expected: 15, area, model: 'klein' },
            { n: 3, state: 'making', elapsed: 5, expected: 15, area, model: 'klein' },
          ],
        }),
      ]),
    )
    await open(host)
    expect(text(host)).toContain('Takes · 1')
    const waiting = host.querySelectorAll('.patch-thumb-making')
    expect([...waiting].map((w) => text(w).replace(/ making.*$/, ''))).toEqual([
      'Take 2 FLUX.2 klein waiting',
      'Take 3 FLUX.2 klein',
    ])
    expect(host.querySelectorAll('[role="progressbar"]').length).toBe(2)
    expect(isOff(button(host, 'Make 2 more takes')!)).toBe(true)
    await act(async () => button(host, 'Stop')!.click())
    expect(sent.map((s) => [s.method, s.path])).toEqual([
      ['POST', '/api/images/inn/patches/a/stop'],
    ])
  })

  it('puts focus on Make once Stop has ended the takes', async () => {
    let stopped = false
    const { host } = await render([patchRow('a')], () =>
      view([
        work('a', {
          takes: [takeOf(1)],
          making: stopped
            ? []
            : [{ n: 2, state: 'making', elapsed: 5, expected: 15, area, model: 'klein' }],
        }),
      ]),
    )
    await open(host)
    await drag(stageOf(host), [100, 50], [300, 250])
    stopped = true
    await act(async () => button(host, 'Stop')!.click())
    await settle()
    expect(document.activeElement).toBe(button(host, 'Make 2 more takes')!)
  })

  it('shows a take that could not be made, with the others kept, and tries it again', async () => {
    const { host, sent } = await render([patchRow('a')], () =>
      view([
        work('a', {
          takes: [takeOf(1)],
          failed: [
            { n: 4, message: 'The image generator ran out of memory.', area, model: 'klein' },
          ],
        }),
      ]),
    )
    await open(host)
    const box = host.querySelector('.errbox')!
    expect(text(box)).toContain('Take 4 could not be made.')
    expect(text(box)).toContain('The image generator ran out of memory. Your other takes are kept.')
    await act(async () => button(box, 'Try again')!.click())
    expect(sent.map((s) => [s.method, s.path, s.body])).toEqual([
      ['POST', '/api/images/inn/patches/a/takes', { retry: 4 }],
    ])
  })

  it('shows a take that could not be made in the controls band under the words, in view without scrolling (as-uucl.3)', async () => {
    const message =
      'content-studio/cache/image-patches/inn/a/1.png could not be written. Your other takes are kept.'
    const { host } = await render([patchRow('a')], () =>
      view([work('a', { takes: [takeOf(2)], failed: [{ n: 1, message, area, model: 'klein' }] })]),
    )
    await open(host)
    const words = host.querySelector('.patch-band-words')!
    expect(text(words.querySelector(':scope > .errbox'))).toContain('Take 1 could not be made.')
    expect(host.querySelector('.patch-takes .errbox')).toBeNull()
  })

  it('moves focus without scrolling the page after Choose, Drop and Un-choose (as-uucl.3)', async () => {
    const { host } = await render([patchRow('a')], () =>
      view([work('a', { takes: [takeOf(1), takeOf(2, { chosen: true })] })]),
    )
    await open(host)
    await act(async () => thumbs(host)[0]!.click())
    const quiet: unknown[] = []
    const focus = HTMLElement.prototype.focus
    HTMLElement.prototype.focus = function (options?: FocusOptions) {
      quiet.push(options?.preventScroll)
      focus.call(this, options)
    }
    try {
      await act(async () => button(host, 'Choose')!.click())
      await settle()
      await act(async () => button(host, 'Drop')!.click())
      await settle()
      expect(quiet.length).toBeGreaterThan(0)
      expect(quiet.every((q) => q === true)).toBe(true)
    } finally {
      HTMLElement.prototype.focus = focus
    }
  })

  it('does not promise other takes when there are none', async () => {
    const { host } = await render([patchRow('a')], () =>
      view([work('a', { failed: [{ n: 1, message: 'Out of memory.', area, model: 'klein' }] })]),
    )
    await open(host)
    expect(text(host.querySelector('.errbox'))).not.toContain('Your other takes are kept.')
  })

  it('shows a refusal of Make in the patch', async () => {
    const { host } = await render([patchRow('a')], () => view([work('a')]), {
      status: 409,
      body: { ok: false, message: 'Takes of this patch are being made.' },
    })
    await open(host)
    await drag(stageOf(host), [100, 50], [300, 250])
    await act(async () => button(host, 'Make 2 takes')!.click())
    await settle()
    expect(text(host)).toContain('Takes of this patch are being made.')
  })
})

/** Presses a key with Command or Control held; whether the page took it from the browser. */
async function chord(target: Element, name: string, held: 'metaKey' | 'ctrlKey' = 'metaKey') {
  const event = new KeyboardEvent('keydown', {
    key: name,
    [held]: true,
    bubbles: true,
    cancelable: true,
  })
  await act(async () => {
    target.dispatchEvent(event)
  })
  return event.defaultPrevented
}
const markStyle = (host: Element) => {
  const mark = host.querySelector<HTMLElement>('.patch-mark')
  return mark && [mark.style.left, mark.style.top, mark.style.width, mark.style.height]
}
const WHOLE = ['0%', '0%', '100%', '100%']
const markLine = (host: Element) => text(host.querySelector('.patch-mark-line'))

describe('marking the whole picture on a patch (as-bt1m.2)', () => {
  const none = () => view([work('a')])
  const LINK = 'mark the whole picture'
  const ALONE = 'Mark the whole picture'
  const WHOLE_LINE = 'The whole picture is marked. Drag on it to mark only part.'
  const wholeArea = { x: 0, y: 0, width: 1024, height: 576 }

  it('marks it by the link, says dragging marks part, focuses Make and makes over it', async () => {
    const { host, sent } = await render([patchRow('a')], none)
    await open(host)
    expect(button(host, LINK)!.getAttribute('aria-keyshortcuts')).toBe('Meta+A')
    await act(async () => button(host, LINK)!.click())
    expect(markStyle(host)).toEqual(WHOLE)
    expect(markLine(host)).toBe(WHOLE_LINE)
    expect(button(host, LINK)).toBeUndefined()
    expect(button(host, ALONE)).toBeUndefined()
    expect(button(host, 'Clear the mark')).toBeUndefined()
    expect(document.activeElement).toBe(button(host, 'Make 2 takes') ?? null)
    await act(async () => button(host, 'Make 2 takes')!.click())
    expect(sent[0]!.body).toMatchObject({ area: wholeArea })
  })

  it('shows the link alone for a dragged part', async () => {
    const { host } = await render([patchRow('a')], none)
    await open(host)
    await drag(stageOf(host), [100, 50], [300, 250])
    expect(markLine(host)).toBe('Mark the whole picture ⌘A')
    await act(async () => button(host, ALONE)!.click())
    expect(markStyle(host)).toEqual(WHOLE)
    await drag(stageOf(host), [100, 50], [300, 250])
    expect(markLine(host)).toBe('Mark the whole picture ⌘A')
  })

  it('marks the model’s whole picture in the game’s version too', async () => {
    const { host, sent } = await render([patchRow('a')], () =>
      view([work('a')], { game: { width: 300, height: 300 } }),
    )
    await open(host)
    await act(async () => button(host, LINK)!.click())
    expect(markStyle(host)).toEqual(WHOLE)
    await act(async () => button(host, 'Make 2 takes')!.click())
    expect(sent[0]!.body).toMatchObject({ area: wholeArea })
  })

  it('never warns that it is too small', async () => {
    const { host } = await render([patchRow('a')], () =>
      view([work('a')], {
        take: { n: 3, width: 40, height: 600, cropped: false, trim: null },
        game: { width: 40, height: 600 },
      }),
    )
    await open(host)
    await act(async () => button(host, LINK)!.click())
    expect(host.querySelector('.mark-tag')).toBeNull()
    expect(host.querySelector('.patch-mark-small')).toBeNull()
  })

  it('is marked by ⌘A from anywhere on the page, but not while typing in the words', async () => {
    const { host } = await render([patchRow('a')], none)
    await open(host)
    expect(await chord(host.querySelector('textarea')!, 'a')).toBe(false)
    expect(markStyle(host)).toBeNull()
    expect(await chord(document.body, 'a')).toBe(true)
    expect(markStyle(host)).toEqual(WHOLE)
  })

  it('is marked by ⌘A with focus inside the patch', async () => {
    const { host } = await render([patchRow('a')], none)
    await open(host)
    await chord(host.querySelector('select.takes-count')!, 'a')
    expect(markStyle(host)).toEqual(WHOLE)
  })

  it('is Ctrl+A off a Mac, in the cap and the keys line too', async () => {
    platform = 'Linux x86_64'
    const { host } = await render([patchRow('a')], none)
    await open(host)
    expect(text(button(host, LINK)!.nextElementSibling)).toBe('Ctrl+A')
    expect(text(host.querySelector('.patch-keys'))).toEndWith(
      '· Ctrl+A whole picture · F full screen',
    )
    expect(await chord(document.body, 'a', 'metaKey')).toBe(false)
    expect(await chord(document.body, 'a', 'ctrlKey')).toBe(true)
    expect(markStyle(host)).toEqual(WHOLE)
  })

  it('has no link and no key without a chosen take', async () => {
    const { host } = await render([patchRow('a')], () => view([work('a')], { take: null }))
    await open(host)
    expect(button(host, LINK)).toBeUndefined()
    expect(await chord(document.body, 'a')).toBe(false)
  })

  it('has no link and no key while what the patch lies on shows no picture', async () => {
    const { host } = await render(
      [
        patchRow('a', {
          over: 'b',
          problem: { kind: 'unknown', text: 'It lies on nothing.', rowText: 'Lies on nothing.' },
        }),
      ],
      none,
    )
    await open(host)
    expect(host.querySelector('.patch-stage')).toBeNull()
    expect(button(host, LINK)).toBeUndefined()
    expect(text(host)).toContain('Drag over the picture to mark what should change.')
    expect(await chord(document.body, 'a')).toBe(false)
  })

  it('moves focus off a link the key takes away', async () => {
    const { host } = await render([patchRow('a')], none)
    await open(host)
    button(host, LINK)!.focus()
    await chord(button(host, LINK)!, 'a')
    expect(document.activeElement).toBe(button(host, 'Make 2 takes') ?? null)
  })

  it('leaves ⌘A alone while the tab is closed', async () => {
    const { host } = await render([patchRow('a')], none, undefined, {}, false)
    await open(host)
    expect(await chord(document.body, 'a')).toBe(false)
    expect(markStyle(host)).toBeNull()
  })

  it('forgets the mark with the page, as a dragged one', async () => {
    const first = await render([patchRow('a')], none)
    await open(first.host)
    await act(async () => button(first.host, LINK)!.click())
    cleanups.splice(0).forEach((c) => c())
    const again = await render([patchRow('a')], none)
    await open(again.host)
    expect(markStyle(again.host)).toBeNull()
  })

  describe('on a tied patch', () => {
    const bucket = {
      id: 'bucket',
      title: 'Bucket',
      placed: true,
      box: { x: 100, y: 100, width: 200, height: 150 },
      boxes: {},
      elsewhere: [],
      elsewhereGone: false,
    }
    const tied = () => [patchRow('a', { area: 'bucket' })]
    const areas = (box: boolean) => ({
      areas: [box ? bucket : { ...bucket, placed: false, box: null }],
    })

    it('goes from the area’s mark to the whole picture and back', async () => {
      const { host } = await render(tied(), none, undefined, areas(true))
      await open(host)
      await act(async () => button(host, LINK)!.click())
      expect(markStyle(host)).toEqual(WHOLE)
      expect(markLine(host)).toBe('The whole picture is marked. Back to “Bucket”')
      expect(document.activeElement).toBe(button(host, 'Back to “Bucket”') ?? null)
      await act(async () => button(host, 'Back to “Bucket”')!.click())
      expect(markStyle(host)).not.toEqual(WHOLE)
      expect(button(host, LINK)).toBeDefined()
    })

    it('offers Back to the area and the link for a dragged part', async () => {
      const { host } = await render(tied(), none, undefined, areas(true))
      await open(host)
      await drag(stageOf(host), [400, 300], [500, 380])
      expect(markLine(host)).toBe('Back to “Bucket” Mark the whole picture ⌘A')
    })

    it('has nothing to go back to when the area has no place', async () => {
      const { host } = await render(tied(), none, undefined, areas(false))
      await open(host)
      await act(async () => button(host, LINK)!.click())
      expect(markLine(host)).toBe(WHOLE_LINE)
      expect(isOff(button(host, 'Make 2 takes')!)).toBe(false)
      await drag(stageOf(host), [400, 300], [500, 380])
      expect(markLine(host)).toBe('Mark the whole picture ⌘A')
    })
  })
})

describe('a patch tied to a named area', () => {
  const bucket = {
    id: 'bucket',
    title: 'Bucket',
    placed: true,
    box: { x: 100, y: 100, width: 200, height: 150 },
    boxes: {},
    elsewhere: [],
    elsewhereGone: false,
  }
  const unplaced = { ...bucket, placed: false, box: null }
  const grown = { left: `${((100 - 24) / 1024) * 100}%`, width: `${((200 + 48) / 1024) * 100}%` }
  const tied = () => [patchRow('a', { area: 'bucket' })]
  const none = () => view([work('a')])
  const markLeft = (host: Element) =>
    (host.querySelector('.patch-mark') as HTMLElement | null)?.style.left
  const LINE =
    'Marked from the named area “Bucket”, with a little room around it. Drag over the picture to change it, or mark the whole picture ⌘A .'
  const NOPLACE =
    '“Bucket” has no place yet. Mark it under Named areas and this patch starts there, drag over the picture to mark this patch by hand, or mark the whole picture ⌘A .'
  const HINT = 'Drag over the picture to mark what should change'

  it('opens marked at the area grown by the feather, with the line, Make on and no hint', async () => {
    const { host } = await render(tied(), none, undefined, { areas: [bucket] })
    await open(host)
    const mark = host.querySelector<HTMLElement>('.patch-mark')!
    expect(mark.style.left).toBe(grown.left)
    expect(mark.style.width).toBe(grown.width)
    expect(text(host)).toContain(LINE)
    expect(text(host)).not.toContain(HINT)
    expect(isOff(button(host, 'Make 2 takes')!)).toBe(false)
    expect(button(host, 'Back to “Bucket”')).toBeUndefined()
  })

  it('measures the mark on the picture the game gets from a cut take (as-8svs)', async () => {
    const trim = { x: 20, y: 20, width: 900, height: 540 }
    const take = { n: 3, width: 1024, height: 576, cropped: false, trim }
    const { host, sent } = await render(tied(), () => view([work('a')], { take }), undefined, {
      areas: [bucket],
    })
    await open(host)
    await act(async () => button(host, 'Make 2 takes')!.click())
    // The 900 × 506 of the cut in the image's shape, from (20, 37), with the feather round it.
    expect(sent[0]!.body).toMatchObject({ area: { x: 84, y: 101, width: 224, height: 180 } })
  })

  it('makes takes of the grown mark', async () => {
    const { host, sent } = await render(tied(), none, undefined, { areas: [bucket] })
    await open(host)
    await act(async () => button(host, 'Make 2 takes')!.click())
    expect(sent[0]!.body).toEqual({
      count: 2,
      area: { x: 76, y: 76, width: 248, height: 198 },
      model: 'klein',
    })
  })

  it('puts the line and the button before the number menu, so Tab reaches them first', async () => {
    const { host } = await render(tied(), none, undefined, { areas: [bucket] })
    await open(host)
    const line = [...host.querySelectorAll('p, span')].find((e) => text(e) === LINE)!
    const menu = host.querySelector('select.takes-count')!
    expect(line.compareDocumentPosition(menu) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('replaces the line by Back to the area once dragged; the button restores it and focuses Make', async () => {
    const { host } = await render(tied(), none, undefined, { areas: [bucket] })
    await open(host)
    await drag(stageOf(host), [400, 300], [500, 380])
    expect(markLeft(host)).toBe(`${(400 / 1024) * 100}%`)
    expect(text(host)).not.toContain(LINE)
    const back = button(host, 'Back to “Bucket”')!
    await act(async () => back.click())
    expect(markLeft(host)).toBe(grown.left)
    expect(text(host)).toContain(LINE)
    expect(button(host, 'Back to “Bucket”')).toBeUndefined()
    expect(document.activeElement).toBe(button(host, 'Make 2 takes') ?? null)
  })

  it('shows the no-place line, Make off, and a hand mark with no button, when the area is not placed', async () => {
    const { host } = await render(tied(), none, undefined, { areas: [unplaced] })
    await open(host)
    expect(host.querySelector('.patch-mark')).toBeNull()
    expect(text(host)).toContain(NOPLACE)
    expect(text(host)).not.toContain(HINT)
    expect(isOff(button(host, 'Make 2 takes')!)).toBe(true)
    expect(button(host, 'Make 2 takes')!.dataset.why).toBe(
      '“Bucket” has no place yet. Mark it under Named areas, or drag over the picture to mark this patch.',
    )
    await drag(stageOf(host), [400, 300], [500, 380])
    expect(isOff(button(host, 'Make 2 takes')!)).toBe(false)
    expect(button(host, 'Back to “Bucket”')).toBeUndefined()
    expect(text(host)).not.toContain(NOPLACE)
  })

  it('follows the area while the mark is not the person’s own: placed, moved, cleared', async () => {
    const r = await render(tied(), none, undefined, { areas: [unplaced] })
    await open(r.host)
    await r.rerender({ areas: [bucket] })
    expect(markLeft(r.host)).toBe(grown.left)
    expect(text(r.host)).toContain(LINE)
    await r.rerender({ areas: [{ ...bucket, box: { x: 300, y: 100, width: 200, height: 150 } }] })
    expect(markLeft(r.host)).toBe(`${((300 - 24) / 1024) * 100}%`)
    await r.rerender({ areas: [unplaced] })
    expect(r.host.querySelector('.patch-mark')).toBeNull()
    expect(text(r.host)).toContain(NOPLACE)
    expect(isOff(button(r.host, 'Make 2 takes')!)).toBe(true)
  })

  it('keeps the person’s own mark when the area moves, offering Back to the new place; clearing removes the button', async () => {
    const r = await render(tied(), none, undefined, { areas: [bucket] })
    await open(r.host)
    await drag(stageOf(r.host), [400, 300], [500, 380])
    await r.rerender({ areas: [{ ...bucket, box: { x: 300, y: 100, width: 200, height: 150 } }] })
    expect(markLeft(r.host)).toBe(`${(400 / 1024) * 100}%`)
    await act(async () => button(r.host, 'Back to “Bucket”')!.click())
    expect(markLeft(r.host)).toBe(`${((300 - 24) / 1024) * 100}%`)
    await drag(stageOf(r.host), [400, 300], [500, 380])
    await r.rerender({ areas: [unplaced] })
    expect(markLeft(r.host)).toBe(`${(400 / 1024) * 100}%`)
    expect(button(r.host, 'Back to “Bucket”')).toBeUndefined()
  })

  it('makes a pressed take’s area the person’s own mark, even when it is the same place', async () => {
    const same = { x: 76, y: 76, width: 248, height: 198 }
    const made = () => view([work('a', { takes: [takeOf(1, { area: same }), takeOf(2)] })])
    const r = await render(tied(), made, undefined, { areas: [bucket] })
    await open(r.host)
    await act(async () => thumbs(r.host)[0]!.click())
    expect(text(r.host)).toContain(LINE)
    expect(button(r.host, 'Back to “Bucket”')).toBeUndefined()
    await r.rerender({ areas: [{ ...bucket, box: { x: 300, y: 100, width: 200, height: 150 } }] })
    // The mark stayed where it was, so the line is gone and the way back is offered.
    expect(text(r.host)).not.toContain(LINE)
    expect(button(r.host, 'Back to “Bucket”')).toBeDefined()
    await act(async () => thumbs(r.host)[1]!.click())
    expect(button(r.host, 'Back to “Bucket”')).toBeDefined()
  })

  it('starts from the area again when coming back to a patch with takes and no mark', async () => {
    const made = () => view([work('a', { takes: [takeOf(1)] })])
    const { host } = await render(tied(), made, undefined, { areas: [bucket] })
    await open(host)
    expect(markLeft(host)).toBe(grown.left)
    expect(text(host)).toContain(LINE)
    expect(isOff(button(host, 'Make 2 more takes')!)).toBe(false)
  })

  it('reads as before for a patch with no tie', async () => {
    const plain = await render([patchRow('a')], none, undefined, { areas: [bucket] })
    await open(plain.host)
    expect(text(plain.host)).toContain(HINT)
    expect(plain.host.querySelector('.patch-mark')).toBeNull()
  })

  it('says nothing of the area without a picture', async () => {
    const gone = await render(
      tied(),
      () => view([work('a')], { take: null, chosenLost: { take: 3, why: 'gone' } }),
      undefined,
      {
        areas: [bucket],
      },
    )
    await open(gone.host)
    expect(text(gone.host)).not.toContain('Marked from')
    expect(text(gone.host)).not.toContain('has no place yet')
  })

  it('keeps the mark and the line, with Make off, while the model is missing', async () => {
    const { host } = await render(
      tied(),
      () => view([work('a')], { maker: { ok: false, message: 'No model.' } }),
      undefined,
      { areas: [bucket] },
    )
    await open(host)
    expect(markLeft(host)).toBe(grown.left)
    expect(text(host)).toContain(LINE)
    expect(isOff(button(host, 'Make 2 takes')!)).toBe(true)
  })

  it('steps the dashes aside, with the line and Make on, for a take that covers the same place', async () => {
    const same = { x: 76, y: 76, width: 248, height: 198 }
    const made = () => view([work('a', { takes: [takeOf(1, { area: same })] })])
    const { host } = await render(tied(), made, undefined, { areas: [bucket] })
    await open(host)
    expect(host.querySelector('.patch-mark')).toBeNull()
    expect(text(host)).toContain(LINE)
    expect(isOff(button(host, 'Make 2 more takes')!)).toBe(false)
  })

  it('stops the mark at the picture’s edge for an area on it', async () => {
    const edge = { ...bucket, box: { x: 0, y: 0, width: 100, height: 100 } }
    const { host, sent } = await render(tied(), none, undefined, { areas: [edge] })
    await open(host)
    await act(async () => button(host, 'Make 2 takes')!.click())
    expect(sent[0]!.body).toEqual({
      count: 2,
      area: { x: 0, y: 0, width: 124, height: 124 },
      model: 'klein',
    })
  })

  it('puts focus on the heading when Back is pressed with Make off', async () => {
    const { host } = await render(
      tied(),
      () => view([work('a')], { maker: { ok: false, message: 'No model.' } }),
      undefined,
      { areas: [bucket] },
    )
    await open(host)
    await drag(stageOf(host), [400, 300], [500, 380])
    await act(async () => button(host, 'Back to “Bucket”')!.click())
    await settle()
    expect(document.activeElement).toBe(host.querySelector('.patch-looking .lbl'))
  })
})

describe('what the game gets', () => {
  const one =
    (over: Partial<PatchWorkView> = {}, more: ViewOver = {}) =>
    () =>
      view([work('a', over), work('b')], more)
  const box = (host: Element, at = 0) =>
    [...host.querySelectorAll<HTMLInputElement>('.patch-takes input[type=checkbox]')][at]!
  const caption = (host: Element) => text(host.querySelector('.patch-picture + .faint'))

  it('has a box in the Takes heading, ticked, also before any takes exist', async () => {
    const { host } = await render([patchRow('a')], one())
    await open(host)
    expect(text(box(host).closest('label'))).toBe('What the game gets')
    expect(box(host).checked).toBe(true)
    expect(text(host.querySelector('.patch-takes-head'))).toContain('Takes')
  })

  it('shows the game’s version at the game’s size when ticked and the model’s picture when not', async () => {
    const { host } = await render([patchRow('a')], one({ takes: [takeOf(1, { chosen: true })] }))
    await open(host)
    expect(host.querySelector('img.patch-take')!.getAttribute('src')).toStartWith(
      '/api/images/inn/takes/3/game?v=',
    )
    expect(host.querySelector('img.patch-over')!.getAttribute('src')).toStartWith(
      '/api/images/inn/patches/a/takes/1/game?v=',
    )
    expect(caption(host)).toBe('512 × 288')
    await act(async () => box(host).click())
    expect(host.querySelector('img.patch-take')!.getAttribute('src')).toBe(
      '/api/images/inn/takes/3',
    )
    expect(host.querySelector('img.patch-over')!.getAttribute('src')).toBe(
      '/api/images/inn/patches/a/takes/1',
    )
    expect(caption(host)).toBe('1024 × 576')
  })

  it('asks for the picture again when what is laid on it or its edges change (as-gexo)', async () => {
    const window = { x: 1, y: 1, width: 10, height: 10 }
    const src = async (row: object, state: 'cut' | 'kept') => {
      const { host } = await render(
        [patchRow('a')],
        one({ takes: [takeOf(1, { chosen: true })] }),
        undefined,
        row,
        true,
        () => ({
          takes: [{ n: 3, look: 'ready', edges: { state, window } }],
          making: [],
          lookError: null,
        }),
      )
      await open(host)
      return host.querySelector('img.patch-take')!.getAttribute('src')
    }
    const plain = await src({}, 'cut')
    expect(await src({ laidOn: { ask: { kind: 'disc', colour: '#fff' } } }, 'cut')).not.toBe(plain)
    expect(await src({}, 'kept')).not.toBe(plain)
  })

  it('says the picture under a patch is a JPEG when the game names it one (as-lnbi)', async () => {
    const { host } = await render(
      [patchRow('a')],
      one({ takes: [takeOf(1, { chosen: true })] }),
      undefined,
      { gameFile: { file: 'steam/icon.jpeg', exists: false } },
    )
    await open(host)
    expect(caption(host)).toBe('512 × 288 · JPEG')
    await act(async () => box(host).click())
    expect(caption(host)).toBe('1024 × 576')
  })

  it('says no JPEG while the game’s version is not there to show (as-lnbi)', async () => {
    const { host } = await render(
      [patchRow('a')],
      one({ takes: [takeOf(1, { look: 'bringing' })] }),
      undefined,
      { gameFile: { file: 'steam/icon.jpg', exists: false } },
    )
    await open(host)
    expect(caption(host)).toBe('512 × 288')
  })

  it('says the model’s picture is cropped to fit when it has another shape', async () => {
    const { host } = await render(
      [patchRow('a')],
      one(
        {},
        {
          take: { n: 3, width: 1024, height: 640, cropped: true, trim: null },
          game: { width: 640, height: 400 },
        },
      ),
    )
    await open(host)
    await act(async () => box(host).click())
    expect(caption(host)).toBe('1024 × 640 · cropped to fit')
  })

  it('changes only the patch it sits in, and keeps its state when another patch is opened and this one again', async () => {
    const { host } = await render([patchRow('a'), patchRow('b')], one())
    await open(host, 0)
    await act(async () => box(host).click())
    expect(box(host).checked).toBe(false)
    await open(host, 1)
    expect(box(host).checked).toBe(true)
    await open(host, 0)
    expect(box(host).checked).toBe(false)
  })

  it('puts the mark on the same place of either version', async () => {
    const { host } = await render([patchRow('a')], one())
    await open(host)
    await drag(stageOf(host), [100, 50], [300, 250])
    const ticked = (host.querySelector('.patch-mark') as HTMLElement).style.left
    await act(async () => box(host).click())
    expect((host.querySelector('.patch-mark') as HTMLElement).style.left).toBe(ticked)
  })

  it('draws a mark reaching past the part the game shows on the edges of the game’s version', async () => {
    const { host } = await render(
      [patchRow('a')],
      one(
        {},
        {
          take: { n: 3, width: 1024, height: 576, cropped: true, trim: null },
          game: { width: 640, height: 400 },
        },
      ),
    )
    await open(host)
    await drag(stageOf(host), [2, 2], [1022, 574])
    const mark = host.querySelector('.patch-mark') as HTMLElement
    expect(mark.style.left).toBe('0%')
    expect(mark.style.width).toBe('100%')
  })

  it('says a take is being brought, and turns Choose off, ticked or not', async () => {
    const { host } = await render(
      [patchRow('a')],
      one({ takes: [takeOf(1, { look: 'bringing' })] }),
    )
    await open(host)
    expect(text(host.querySelector('.look-empty'))).toBe("Bringing to the game's look…")
    expect(isOff(button(host, 'Choose')!)).toBe(true)
    await act(async () => box(host).click())
    expect(host.querySelector('.look-empty')).toBeNull()
    expect(isOff(button(host, 'Choose')!)).toBe(true)
  })

  it('says a take has not been brought', async () => {
    const { host } = await render([patchRow('a')], one({ takes: [takeOf(1, { look: 'missing' })] }))
    await open(host)
    expect(text(host.querySelector('.look-empty'))).toBe("Not brought to the game's look yet.")
  })

  it('says what to fix when the style cannot be read, and will not choose', async () => {
    const { host } = await render(
      [patchRow('a')],
      one({ takes: [takeOf(1)] }, { lookError: "Can't bring this take to the game's look: x." }),
    )
    await open(host)
    expect(text(host.querySelector('.look-empty-err'))).toBe(
      "Can't bring this take to the game's look: x.",
    )
    expect(text(host)).toContain('Fix the style to choose this take.')
    expect(isOff(button(host, 'Choose')!)).toBe(true)
    expect(isOff(button(host, 'Drop')!)).toBe(false)
  })

  it('wears “Old look” in the list and above the picture of a chosen patch in an old look', async () => {
    const { host } = await render(
      [patchRow('a')],
      one({ takes: [takeOf(1, { chosen: true, look: 'old' })], oldLook: true }),
      { body: { ok: true }, status: 200 },
      { width: 576, height: 1024 },
    )
    expect(text(rows(host)[0])).toContain('Take 1 chosen Old look')
    expect(heading(host)).toBe('Looking at Take 1 FLUX.2 klein Chosen Old look')
  })
})

describe('an old game picture made for another shape (as-tcn8)', () => {
  const wait = (host: Element) => host.querySelector('.patch-picture .game-wait')
  const box = (host: Element) =>
    host.querySelector<HTMLInputElement>('.patch-takes input[type=checkbox]')!
  const sources = (host: Element) =>
    [...host.querySelectorAll('.patch-bench img')].map((i) => i.getAttribute('src')!.split('?')[0])
  const open3 = async (
    base: object,
    patch: Partial<Marked<PatchWorkView['takes'][number]>> = {},
  ) => {
    const made = await render(
      [patchRow('a')],
      () => view([work('a', { takes: [takeOf(1, { chosen: true, ...patch })] })]),
      undefined,
      {},
      true,
      () => ({ ok: true, lookError: null, takes: [{ n: 3, look: 'ready', ...base }] }),
    )
    await open(made.host)
    return made
  }

  it('shows the message in the picture’s place, with nothing to draw on, and the model’s on asking', async () => {
    const { host } = await open3({ look: 'old', reshaped: true })
    expect(text(wait(host)!)).toContain("The game's picture was made for another size.")
    expect(host.querySelector('.patch-stage')).toBeNull()
    expect(sources(host)).toEqual([])
    await act(async () => wait(host)!.querySelector('button')!.click())
    await settle()
    expect(box(host).checked).toBe(false)
    expect(document.activeElement).toBe(box(host))
    expect(wait(host)).toBeNull()
    expect(sources(host)).toContain('/api/images/inn/takes/3')
  })

  it('says it is being brought while the new picture is made', async () => {
    const { host } = await open3({ look: 'bringing', held: 'old', reshaped: true })
    expect(text(wait(host)!)).toContain("Bringing to the game's look…")
    expect(sources(host)).toEqual([])
  })

  it('does so for a patch take laid over the picture, until it is taken off', async () => {
    const { host } = await open3({}, { look: 'old', reshaped: true })
    expect(text(wait(host)!)).toContain("The game's picture was made for another size.")
    await key(host.querySelector('.patch-bench')!, 's')
    expect(wait(host)).toBeNull()
    expect(sources(host)).toContain('/api/images/inn/takes/3/game')
  })

  it('shows no game picture of the image’s take before the takes have said what it is', async () => {
    const { host } = await render(
      [patchRow('a')],
      () => view([work('a')]),
      undefined,
      {},
      true,
      () => new Promise(() => {}),
    )
    await open(host)
    expect(sources(host)).toEqual([])
  })

  it('asks for the picture at a new address once an old one has been brought again', async () => {
    let look = 'old'
    const { host, client } = await render(
      [patchRow('a')],
      () => view([work('a')]),
      undefined,
      {},
      true,
      () => ({ ok: true, lookError: null, takes: [{ n: 3, look }] }),
    )
    await open(host)
    const src = () => host.querySelector('img.patch-take')!.getAttribute('src')
    const old = src()
    look = 'ready'
    await act(async () => await client.invalidateQueries({ queryKey: ['image-takes'] }))
    await settle()
    expect(src()).not.toBe(old)
  })

  it('keeps showing an old picture of the same shape', async () => {
    const { host } = await open3({ look: 'old' })
    expect(wait(host)).toBeNull()
    expect(sources(host)).toContain('/api/images/inn/takes/3/game')
  })
})

describe('Make pressed straight after typing the words (as-d3b)', () => {
  /** An open patch with an area marked, whose words saves wait until `release` is called. */
  async function typedAndLeft(answer: () => Response) {
    const { host, sent } = await render([patchRow('a')], () => view([work('a')]))
    await open(host)
    await drag(stageOf(host), [100, 50], [300, 250])
    const served = globalThis.fetch
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    globalThis.fetch = (async (path: string, init?: RequestInit) => {
      if (init?.method !== 'PATCH') return served(path, init)
      sent.push({ method: 'PATCH', path, body: JSON.parse(String(init.body)) })
      await held
      return answer()
    }) as unknown as typeof fetch
    const field = host.querySelector('textarea')!
    const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
    await act(async () => {
      set.call(field, 'snowy winter night')
      field.dispatchEvent(new Event('input', { bubbles: true }))
    })
    // The press of the mouse leaves the field; the click comes before anything has rendered.
    await act(async () => {
      field.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
      button(host, 'Make 2 takes')!.click()
    })
    await settle()
    return { host, sent, release }
  }
  const madeIn = (sent: { method: string; path: string }[]) =>
    sent.filter((s) => s.method === 'POST' && s.path.endsWith('/takes'))

  it('asks for the takes only once the words are saved', async () => {
    const { sent, release } = await typedAndLeft(() => Response.json({ ok: true }))
    expect(sent.map((s) => s.method)).toEqual(['PATCH'])
    await act(async () => release())
    await settle()
    expect(sent.map((s) => s.method)).toEqual(['PATCH', 'POST'])
    expect(madeIn(sent)).toHaveLength(1)
  })

  it('keeps Make off while it waits, so a second press asks for nothing more', async () => {
    const { host, sent, release } = await typedAndLeft(() => Response.json({ ok: true }))
    expect(isOff(button(host, 'Make 2 takes')!)).toBe(true)
    await act(async () => button(host, 'Make 2 takes')!.click())
    await act(async () => release())
    await settle()
    expect(madeIn(sent)).toHaveLength(1)
  })

  it('makes nothing when the words could not be saved, and says why', async () => {
    const { host, sent, release } = await typedAndLeft(() =>
      Response.json({
        ok: false,
        problems: [{ file: 'edits.json', path: 'words', message: 'Too long' }],
      }),
    )
    await act(async () => release())
    await settle()
    expect(madeIn(sent)).toEqual([])
    expect(text(host)).toContain('Too long')
    expect(isOff(button(host, 'Make 2 takes')!)).toBe(false)
  })

  it('tries the words again on the next press, and makes takes only once they are saved', async () => {
    const answers = [false, false, true]
    const { host, sent, release } = await typedAndLeft(() => {
      const ok = answers.shift()!
      return Response.json(
        ok
          ? { ok }
          : { ok, problems: [{ file: 'edits.json', path: 'words', message: 'Too long' }] },
      )
    })
    await act(async () => release())
    await settle()
    expect(sent.map((s) => s.method)).toEqual(['PATCH'])
    // Focus has moved off the field, so this press leaves nothing and only Make can save the words.
    await act(async () => button(host, 'Make 2 takes')!.click())
    await settle()
    expect(sent.map((s) => s.method)).toEqual(['PATCH', 'PATCH'])
    expect(text(host)).toContain('Too long')
    await act(async () => button(host, 'Make 2 takes')!.click())
    await settle()
    expect(sent.map((s) => s.method)).toEqual(['PATCH', 'PATCH', 'PATCH', 'POST'])
    expect(sent[2]!.body).toEqual({ words: 'snowy winter night' })
  })

  it('makes nothing when the save itself failed', async () => {
    const { host, sent, release } = await typedAndLeft(() => new Response('', { status: 500 }))
    await act(async () => release())
    await settle()
    expect(madeIn(sent)).toEqual([])
    expect(isOff(button(host, 'Make 2 takes')!)).toBe(false)
  })
})

describe('the model of new takes', () => {
  const MODEL = 'select[aria-label="Model for new takes"]'
  const COUNT = 'select[aria-label="Number of new takes"]'
  const both = { 'qwen-edit': 'whole', klein: 'whole' } as const
  const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!
  const menuOf = (host: Element, at = 0) =>
    host.querySelectorAll<HTMLSelectElement>(MODEL)[at] as HTMLSelectElement
  const pick = (menu: HTMLSelectElement, value: string) =>
    act(async () => {
      set.call(menu, value)
      menu.dispatchEvent(new Event('change', { bubbles: true }))
    })
  const withModels = (
    patches: PatchWorkView[],
    models: ImagePatchesView['models'] = both,
    over: ViewOver = {},
  ) => view(patches, { models, ...over })

  it('has one menu above the count, offering the two models, on klein', async () => {
    const { host } = await render([patchRow('a')], () => withModels([work('a')]))
    await open(host)
    const menu = menuOf(host)
    expect([...menu.options].map((o) => o.textContent)).toEqual([
      'FLUX.2 klein 4B — a guess: about 20 s a take',
      'Qwen Image Edit — a guess: about 8 min a take',
    ])
    expect(menu.value).toBe('klein')
    // Closed, a face that can wrap shows the chosen entry's short form.
    expect(menu.closest('.menu-face')!.firstElementChild!.textContent).toBe(
      'FLUX.2 klein — a guess: about 20 s a take',
    )
    expect(menu.options[0]!.hasAttribute('label')).toBe(false)
    const count = host.querySelector(COUNT)!
    expect(menu.compareDocumentPosition(count) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // On a line of its own: not inside the row of the count, Make and Stop.
    expect(menu.closest('.patch-make')).toBeNull()
  })

  it('makes the takes with the model it is on', async () => {
    const { host, sent } = await render([patchRow('a')], () => withModels([work('a')]))
    // The reload after a press is slow, as it can be: Make is off until it has come back.
    const answer = globalThis.fetch
    globalThis.fetch = (async (path: string, init?: RequestInit) => {
      if ((init?.method ?? 'GET') === 'GET') await new Promise((r) => setTimeout(r, 30))
      return answer(path, init)
    }) as unknown as typeof fetch
    await open(host)
    await drag(stageOf(host), [100, 50], [300, 250])
    await act(async () => button(host, 'Make 2 takes')!.click())
    await untilOn(() => button(host, 'Make 2 takes')!)
    await pick(menuOf(host), 'qwen-edit')
    await act(async () => button(host, 'Make 2 takes')!.click())
    expect(sent.map((s) => (s.body as { model: string }).model)).toEqual(['klein', 'qwen-edit'])
  })

  it('keeps one pick per patch, across switching to another patch and back', async () => {
    const { host } = await render([patchRow('a'), patchRow('b')], () =>
      withModels([work('a'), work('b')]),
    )
    await open(host, 0)
    await pick(menuOf(host), 'qwen-edit')
    await open(host, 1)
    expect(host.querySelectorAll(MODEL)).toHaveLength(1)
    expect(menuOf(host).value).toBe('klein')
    await open(host, 0)
    expect(menuOf(host).value).toBe('qwen-edit')
  })

  it('starts on Qwen when klein is not here and Qwen is', async () => {
    const { host } = await render([patchRow('a')], () =>
      withModels([work('a')], { 'qwen-edit': 'whole', klein: 'absent' }),
    )
    await open(host)
    await drag(stageOf(host), [100, 50], [300, 250])
    expect(menuOf(host).value).toBe('qwen-edit')
    expect(isOff(button(host, 'Make 2 takes')!)).toBe(false)
  })

  for (const qwen of ['absent', 'partial'] as const) {
    it(`starts on klein with no line about Qwen when Qwen is ${qwen}`, async () => {
      const { host } = await render([patchRow('a')], () =>
        withModels([work('a')], { 'qwen-edit': qwen, klein: 'whole' }),
      )
      await open(host)
      await drag(stageOf(host), [100, 50], [300, 250])
      expect(menuOf(host).value).toBe('klein')
      expect(text(host)).not.toContain('so these takes use')
      expect(text(host)).not.toContain('Setup says how')
      expect(isOff(button(host, 'Make 2 takes')!)).toBe(false)
    })
  }

  it('says a picked model is not on this computer, turns Make off and points to Setup', async () => {
    const { host, sent } = await render([patchRow('a')], () =>
      withModels([work('a')], { 'qwen-edit': 'absent', klein: 'whole' }),
    )
    await open(host)
    await drag(stageOf(host), [100, 50], [300, 250])
    await pick(menuOf(host), 'qwen-edit')
    expect(text(menuOf(host).closest('.edit-model'))).toContain('not on this computer')
    expect(text(host)).toContain('Setup says how to download it.')
    expect(text(host)).not.toContain('so these takes use FLUX.2 klein')
    expect(isOff(button(host, 'Make 2 takes')!)).toBe(true)
    expect(sent).toEqual([])
  })

  it('says a download is incomplete', async () => {
    const { host } = await render([patchRow('a')], () =>
      withModels([work('a')], { 'qwen-edit': 'partial', klein: 'whole' }),
    )
    await open(host)
    await pick(menuOf(host), 'qwen-edit')
    expect(text(menuOf(host).closest('.edit-model'))).toContain('download incomplete')
  })

  it('warns that the last take failed, under the menu and in the open list', async () => {
    const { host } = await render([patchRow('a')], () =>
      withModels([work('a', { failedModels: ['qwen-edit'] })]),
    )
    await open(host)
    expect(text(menuOf(host).closest('.edit-model'))).toContain('last take failed')
    expect(menuOf(host).options[0]!.textContent).toBe(
      'FLUX.2 klein 4B — a guess: about 20 s a take',
    )
    expect(menuOf(host).options[1]!.textContent).toBe(
      'Qwen Image Edit — a guess: about 8 min a take — last take failed',
    )
  })

  it('turns the menu, count and Make off while takes are made, and names the model of each', async () => {
    const { host } = await render([patchRow('a'), patchRow('b')], () =>
      withModels([
        work('a', {
          takes: [takeOf(1)],
          making: [
            { n: 2, state: 'making', elapsed: 60, expected: 360, area, model: 'qwen-edit' },
            { n: 3, state: 'waiting', elapsed: 0, expected: 360, area, model: 'qwen-edit' },
          ],
        }),
        work('b'),
      ]),
    )
    await open(host, 0)
    expect(isOff(menuOf(host))).toBe(true)
    expect(menuOf(host).dataset.why).toBe(
      'Takes are being made for this patch. Change this when they are done, or Stop.',
    )
    const making = host.querySelectorAll('.patch-thumb-making')
    expect(text(making[0])).toContain('Take 2 Qwen Image Edit making · about 5 min left')
    expect(text(making[1])).toContain('Take 3 Qwen Image Edit waiting')
    expect(button(host, 'Stop')).not.toBeUndefined()
    await open(host, 1)
    expect(isOff(menuOf(host))).toBe(false)
    expect(menuOf(host).dataset.why).toBeUndefined()
  })

  it('names the model under each take and beside Looking at; an old take reads FLUX.2 klein', async () => {
    const { host } = await render([patchRow('a')], () =>
      withModels([
        work('a', { takes: [takeOf(1), takeOf(2, { model: 'qwen-edit', chosen: true })] }),
      ]),
    )
    await open(host)
    const [first, second] = thumbs(host)
    expect(text(first)).toBe('Take 1 FLUX.2 klein')
    expect(text(second)).toContain('Take 2 Chosen Qwen Image Edit')
    expect(heading(host)).toContain('Take 2')
    expect(heading(host)).toContain('Qwen Image Edit')
    // Pressing a take lays it over the picture and leaves the menu alone.
    await act(async () => first!.click())
    expect(heading(host)).toContain('FLUX.2 klein')
    await act(async () => second!.click())
    expect(heading(host)).toContain('Qwen Image Edit')
    expect(menuOf(host).value).toBe('klein')
  })

  it('makes a failed take again with the model that failed, and is off when it is no longer here', async () => {
    const failed = [{ n: 4, message: 'out of memory.', area, model: 'qwen-edit' as const }]
    const here = await render([patchRow('a')], () => withModels([work('a', { failed })]))
    await open(here.host)
    // The menu is on klein; Try again still uses the model that failed.
    expect(menuOf(here.host).value).toBe('klein')
    await act(async () => button(here.host, 'Try again')!.click())
    expect(here.sent).toEqual([
      { method: 'POST', path: '/api/images/inn/patches/a/takes', body: { retry: 4 } },
    ])
    const gone = await render([patchRow('a')], () =>
      withModels([work('a', { failed })], { 'qwen-edit': 'absent', klein: 'whole' }),
    )
    await open(gone.host)
    expect(isOff(button(gone.host, 'Try again')!)).toBe(true)
  })

  it('does not hear the patch keys typed in the menu', async () => {
    const { host, sent } = await render([patchRow('a')], () =>
      withModels([work('a', { takes: [takeOf(1), takeOf(2)] })]),
    )
    await open(host)
    await key(menuOf(host), 'c')
    await key(menuOf(host), 'ArrowLeft')
    expect(sent).toEqual([])
  })

  it('leaves the Remake menu on klein whatever a patch is picked on', async () => {
    const { host } = await render(
      [patchRow('a', { chosenOn: [3] })],
      () =>
        withModels([work('a')], both, {
          remake: { earlier: { a: area }, press: null, failedModels: [] },
        }),
      undefined,
      { chosenTake: 4 },
    )
    await open(host)
    await pick(menuOf(host), 'qwen-edit')
    const remake = host.querySelector<HTMLSelectElement>(
      'select[aria-label="Model for the new takes of each patch"]',
    )!
    expect(remake.value).toBe('klein')
    await pick(remake, 'qwen-edit')
    expect(menuOf(host).value).toBe('qwen-edit')
    await pick(menuOf(host), 'klein')
    expect(remake.value).toBe('qwen-edit')
  })

  it('has no menu with no chosen take of the image', async () => {
    const { host } = await render([patchRow('a')], () =>
      withModels([work('a')], both, { take: null }),
    )
    await open(host)
    expect(host.querySelector(MODEL)).toBeNull()
  })
})

describe('the three parts of an open patch', () => {
  const made = () => view([work('a', { takes: [takeOf(1), takeOf(2, { chosen: true })] })])

  for (const { what, width, height, game, cut } of SAME_SIZE) {
    it(`draws ${what} at the size Fine-tune and Named areas draw it (as-5068)`, async () => {
      const { host } = await render([patchRow('a')], () =>
        view([work('a', { takes: [takeOf(1)] })], {
          take: { n: 3, width, height, cropped: false, trim: null },
          game,
        }),
      )
      const box = host.querySelector<HTMLElement>('.patch-picture')!
      expect(box.classList.contains('whole-in-view')).toBe(true)
      expect(drawnSize(box)).toEqual([...cut])
    })
  }

  // The shapes a picture comes in: portrait, landscape, and the game's whole frame.
  for (const [what, size] of [
    ['a portrait picture', { width: 816, height: 1024 }],
    ['a landscape picture', { width: 1024, height: 640 }],
  ] as const) {
    it(`shows ${what} in the game’s shape, with no measured frame (as-uucl.3)`, async () => {
      const { host } = await render([patchRow('a')], () =>
        view([work('a', { takes: [takeOf(1), takeOf(2, { chosen: true })] })], {
          take: { n: 3, ...size, cropped: false, trim: null },
          game: { width: 320, height: 200 },
        }),
      )
      const box = host.querySelector<HTMLElement>('.patch-picture')!
      expect(box.querySelector('.patch-stage')).not.toBeNull()
      expect(box.style.aspectRatio).toBe('320 / 200')
      expect(host.querySelector('.fit-shape, .fit-picture')).toBeNull()
    })
  }

  it('shows the game’s shape, or the take’s once What the game gets is unticked, as wide either way (as-fuaz)', async () => {
    const { host } = await render([patchRow('a')], () =>
      view([work('a', { takes: [takeOf(1)] })], {
        take: { n: 3, width: 816, height: 1024, cropped: true, trim: null },
        game: { width: 160, height: 200 },
      }),
    )
    await open(host)
    const box = () => host.querySelector<HTMLElement>('.patch-picture')!
    // How wide the box is drawn, whatever the rule makes of it.
    const width = () => [box().style.getPropertyValue('--picture-ratio'), box().style.maxWidth]
    const ticked = width()
    expect(box().style.aspectRatio).toBe('160 / 200')
    await act(async () =>
      host.querySelector<HTMLInputElement>('.patch-takes input[type=checkbox]')!.click(),
    )
    expect(box().style.aspectRatio).toBe('816 / 1024')
    expect(width()).toEqual(ticked)
  })

  it('gives the placeholder the box the picture will take (as-uucl.3)', async () => {
    const { host } = await render([patchRow('a')], () =>
      view([work('a', { takes: [takeOf(1, { look: 'bringing' })] })], {
        take: { n: 3, width: 1024, height: 640, cropped: false, trim: null },
        game: { width: 320, height: 200 },
      }),
    )
    await open(host)
    const box = host.querySelector<HTMLElement>('.patch-picture')!
    expect(box.classList.contains('whole-in-view')).toBe(true)
    expect(box.style.aspectRatio).toBe('320 / 200')
    expect(box.querySelector('.look-empty')).not.toBeNull()
  })

  it('lays the controls band, the take’s row, the picture and the takes one under another (as-uucl.3)', async () => {
    const { host } = await render([patchRow('a')], made)
    const bench = host.querySelector('.patch-bench')!
    expect([...bench.children].map((c) => c.className)).toEqual([
      'patch-band',
      'patch-bench-left',
      'patch-takes',
    ])
    const [band, stage, strip] = [...bench.children]
    expect(text(band!.querySelector('.patch-title'))).toBe('Title of a')
    expect(band!.querySelector('textarea')).not.toBeNull()
    expect(band!.querySelector('select[aria-label="Number of new takes"]')).not.toBeNull()
    expect(band!.querySelector('.patch-keys')).not.toBeNull()
    expect([...stage!.children].map((c) => c.className.split(' ')[0])).toEqual([
      'patch-row',
      'patch-picture',
      'faint',
    ])
    expect(text(strip!.querySelector('h3'))).toBe('Takes · 2')
    expect(strip!.querySelectorAll('button.patch-thumb').length).toBe(2)
  })

  it('puts Patch off, Drop and Choose with their keys in the take’s row above the picture, the keys line in the band', async () => {
    const { host } = await render([patchRow('a')], made)
    await act(async () => thumbs(host)[0]!.click())
    const row = host.querySelector('.patch-row')!
    const under = row.querySelector('.patch-controls')!
    expect([...under.querySelectorAll('button')].map((b) => text(b))).toEqual([
      'Patch off S',
      'Drop D',
      'Choose C',
    ])
    expect(text(row.querySelector('.patch-looking'))).toContain('Looking at Take 1')
    expect(row.nextElementSibling!.classList.contains('patch-picture')).toBe(true)
    expect(host.querySelector('.patch-band .patch-keys')).not.toBeNull()
  })

  it('turns the patch off and on with S as well as with its button', async () => {
    const { host } = await render([patchRow('a')], made)
    await key(host.querySelector('.patch-bench')!, 's')
    expect(button(host, 'Patch on')).not.toBeUndefined()
    await key(host.querySelector('.patch-bench')!, 's')
    expect(button(host, 'Patch off')).not.toBeUndefined()
  })
})

describe('a patch on top of another (as-evwv)', () => {
  const vines = patchRow('vines', { title: 'Vines cut', chosenOn: [3] })
  const stick = (over: Partial<PatchRow> = {}) =>
    patchRow('stick', { title: 'Stick', over: 'vines', overTitle: 'Vines cut', ...over })
  const onTop = (under: { id: string; n: number | null }[], takes = [takeOf(1)]) =>
    view([
      work('vines', { takes: [takeOf(1, { chosen: true }), takeOf(3)] }),
      work('stick', { takes, under }),
    ])
  const stickTake = (over: object = {}) => takeOf(1, { under: { patch: 'vines', n: 1 }, ...over })
  const openStick = async (host: Element) => act(async () => rows(host)[1]!.click())

  it('follows the chip’s title with its dim “· on …”', async () => {
    const { host } = await render(
      [vines, stick()],
      () => onTop([{ id: 'vines', n: 1 }]),
      undefined,
      {
        chosenTake: 3,
      },
    )
    expect(text(rows(host)[1])).toBe('Stick · on Vines cut')
    expect(text(rows(host)[0])).toBe('Vines cut')
  })

  it('says what the open patch is painted on, lays it in the picture and names it in the captions', async () => {
    const { host } = await render(
      [vines, stick()],
      () => onTop([{ id: 'vines', n: 1 }], [stickTake({ chosen: true })]),
      undefined,
      { chosenTake: 3 },
    )
    await openStick(host)
    expect(text(host.querySelector('.game-patch-body'))).toContain(
      'The game asks for this on top of Vines cut, so it is painted on Vines cut’s chosen take (take 1).',
    )
    const stage = host.querySelector('.patch-stage')!
    expect([...stage.querySelectorAll('img')].map((i) => i.getAttribute('src'))[1]).toContain(
      '/api/images/inn/patches/vines/takes/1/game',
    )
    expect(text(host.querySelector('.patch-bench-left'))).toContain(
      'Stick, painted on Vines cut (take 1) on the image’s take',
    )
    expect(heading(host)).toContain('on Vines cut take 1')
    // Patch off takes away only the open patch: the patch underneath stays laid in.
    await key(host.querySelector('.patch-bench')!, 's')
    expect(host.querySelectorAll('.patch-stage img').length).toBe(2)
  })

  it('asks for the picture underneath again once it is brought to the look (as-ytjr)', async () => {
    const underneath = async (look: 'bringing' | 'ready' | 'old') => {
      const { host } = await render(
        [vines, stick()],
        () =>
          view([
            work('vines', { takes: [takeOf(1, { chosen: true, look })] }),
            work('stick', { takes: [stickTake()], under: [{ id: 'vines', n: 1 }] }),
          ]),
        undefined,
        { chosenTake: 3 },
      )
      await openStick(host)
      return [...host.querySelectorAll('.patch-stage img')][1]!.getAttribute('src')
    }
    expect(await underneath('old')).not.toBe(await underneath('ready'))
  })

  it('shows no picture or close-up with an old one of another shape underneath (as-tcn8)', async () => {
    const { host } = await render(
      [vines, stick()],
      () =>
        view([
          work('vines', { takes: [takeOf(1, { chosen: true, look: 'old', reshaped: true })] }),
          work('stick', { takes: [stickTake()], under: [{ id: 'vines', n: 1 }] }),
        ]),
      undefined,
      { chosenTake: 3 },
    )
    await openStick(host)
    expect(text(host.querySelector('.patch-picture .game-wait'))).toContain(
      "The game's picture was made for another size.",
    )
    expect(host.querySelectorAll('.patch-bench img').length).toBe(0)
  })

  it('labels the picture with the chosen take laid in when the patch has no take yet', async () => {
    const { host } = await render(
      [vines, stick()],
      () => onTop([{ id: 'vines', n: 1 }], []),
      undefined,
      { chosenTake: 3 },
    )
    await openStick(host)
    expect(heading(host)).toBe('The chosen take of the image, with Vines cut’s chosen take laid in')
  })

  it('says the patch underneath has no chosen take, turns Make off and shows the empty box instead of the picture', async () => {
    const { host } = await render(
      [vines, stick()],
      () => onTop([{ id: 'vines', n: null }], []),
      undefined,
      {
        chosenTake: 3,
      },
    )
    await openStick(host)
    const body = text(host.querySelector('.game-patch-body'))
    expect(body).toContain(
      'The game asks for this on top of Vines cut, which has no chosen take yet. Choose a take of Vines cut first.',
    )
    expect(text(host.querySelector('.patch-blocked'))).toBe(
      'Nothing to paint on yet: Vines cut has no chosen take. Open Vines cut and choose one; Stick is then painted over it.',
    )
    expect(isOff(button(host, 'Make 2 takes')!)).toBe(true)
    expect(host.querySelector('.patch-stage')).toBeNull()
  })

  it('hears no key on a patch with nothing to be painted on', async () => {
    const { host, sent } = await render(
      [vines, stick()],
      () => onTop([{ id: 'vines', n: null }]),
      undefined,
      { chosenTake: 3 },
    )
    await openStick(host)
    await key(document.body, 'c')
    await key(document.body, 'd')
    expect(sent).toEqual([])
  })

  it('says exactly what is wrong when the game’s ask cannot be followed, and makes nothing', async () => {
    const problem = {
      kind: 'unknown' as const,
      text: 'The game asks for this on top of “rope”, which is not one of this image’s patches. Fix the game’s list, then Refresh from the game.',
      rowText: 'the game asks for it on top of “rope”',
    }
    const { host } = await render(
      [vines, stick({ over: 'rope', overTitle: 'rope', problem })],
      () => view([work('vines'), work('stick')]),
      undefined,
      { chosenTake: 3 },
    )
    await openStick(host)
    expect(text(host.querySelector('.game-patch-body'))).toContain(problem.text)
    expect(text(rows(host)[1])).toBe('Stick · on rope')
    expect(text(host.querySelector('.patch-blocked'))).toBe(
      'No takes can be made until the game’s list is fixed.',
    )
    expect(isOff(button(host, 'Make 2 takes')!)).toBe(true)
  })

  it('marks a chosen take painted on something else as one to make again, and says on what', async () => {
    const { host } = await render(
      [vines, stick({ stale: { title: 'Vines cut', n: 1 } })],
      () => onTop([{ id: 'vines', n: 3 }], [stickTake()]),
      undefined,
      { chosenTake: 3 },
    )
    expect(text(rows(host)[1])).toContain('Make again')
    await openStick(host)
    expect(text(host.querySelector('.game-patch-body'))).toContain(
      'Painted on take 1 of Vines cut, so the game does not show it now. Make a new one here.',
    )
    // Its old take stays in the strip, captioned with what it was painted on.
    expect(text(thumbs(host)[0])).toContain('on Vines cut take 1')
  })

  it('asks before the patch underneath changes its take, naming what lies on it', async () => {
    const lower = patchRow('vines', {
      title: 'Vines cut',
      chosenOn: [3],
      carries: { 1: ['stick'] },
    })
    const upper = stick({ chosenOn: [3] })
    const { host, sent } = await render(
      [lower, upper],
      () => onTop([{ id: 'vines', n: 1 }], [stickTake({ chosen: true })]),
      undefined,
      { chosenTake: 3 },
    )
    await act(async () => thumbs(host)[1]!.click())
    await act(async () => button(host, 'Choose')!.click())
    const ask = text(host.querySelector('.patch-bench-left'))
    expect(ask).toContain('Choose take 3?')
    expect(ask).toContain(
      '1 chosen patch was painted on take 1 of Vines cut: Stick. The game will stop showing it until you make a new one.',
    )
    expect(ask).toContain('Choosing take 1 again brings it back.')
    expect(sent).toEqual([])
    // The keys rest while it is asked: D would otherwise swap the question for one about dropping.
    await key(document.body, 'd')
    expect(text(host.querySelector('.patch-bench-left'))).toBe(ask)
    await act(async () => button(host, 'Choose take 3')!.click())
    expect(sent.map((s) => s.path)).toEqual(['/api/images/inn/patches/vines/choose'])
  })
})

describe('a patch take action while the studio is stopped', () => {
  const stopped = 'The studio is not running. Start content-studio again in the terminal.'
  const stopStudio = () => {
    globalThis.fetch = (async () => {
      throw new TypeError('Failed to fetch')
    }) as unknown as typeof fetch
  }
  const errors = (host: Element) => [...host.querySelectorAll('.adopt-error')].map((e) => text(e))
  const takes = () =>
    view([work('a', { takes: [takeOf(1), takeOf(2)], chosen: chosenOf(true, 2) })])

  for (const action of ['Make 2 more takes', 'Choose', 'Drop']) {
    it(`says so after ${action}`, async () => {
      const { host } = await render([patchRow('a')], takes)
      await open(host)
      await act(async () => thumbs(host)[0]!.click())
      if (action === 'Make 2 more takes') {
        await drag(stageOf(host), [100, 50], [300, 250])
      }
      stopStudio()
      await act(async () => button(host, action)!.click())
      await settle()
      expect(errors(host)).toEqual([stopped])
    })
  }

  it('keeps looking at the take whose Drop could not be sent', async () => {
    const { host } = await render([patchRow('a')], takes)
    await open(host)
    await act(async () => thumbs(host)[0]!.click())
    stopStudio()
    await act(async () => button(host, 'Drop')!.click())
    await settle()
    expect(heading(host)).toContain('Take 1')
    expect(document.activeElement).toBe(thumbs(host)[0]!)
  })

  it('keeps looking at the take whose Drop the studio refused', async () => {
    const { host } = await render([patchRow('a')], takes, {
      status: 409,
      body: { ok: false, message: 'Not that one.' },
    })
    await open(host)
    await act(async () => thumbs(host)[0]!.click())
    await act(async () => button(host, 'Drop')!.click())
    await settle()
    expect(heading(host)).toContain('Take 1')
    expect(errors(host)).toEqual(['Not that one.'])
    expect(document.activeElement).toBe(thumbs(host)[0]!)
  })

  it('says so after an Un-choose', async () => {
    const { host } = await render([patchRow('a')], takes)
    await open(host)
    await act(async () => button(host, 'Un-choose')!.click())
    stopStudio()
    await act(async () => button(host.querySelector('[role="alertdialog"]')!, 'Un-choose')!.click())
    await settle()
    expect(errors(host)).toEqual([stopped])
  })

  it('says so after a Stop', async () => {
    const making = () =>
      view([
        work('a', {
          making: [{ n: 3, state: 'making', elapsed: 5, expected: 25, area, model: 'klein' }],
        }),
      ])
    const { host } = await render([patchRow('a')], making)
    await open(host)
    stopStudio()
    await act(async () => button(host, 'Stop')!.click())
    await settle()
    expect(errors(host)).toEqual([stopped])
  })
})

describe('the Patches tab’s picture in full screen (as-mrxj)', () => {
  const full = async () => {
    const screen = fakeFullScreen()
    cleanups.push(screen.restore)
    const press = async (name: string, more: KeyboardEventInit = {}) =>
      act(async () => {
        ;(document.activeElement ?? document.body).dispatchEvent(
          new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...more }),
        )
      })
    await press('f')
    const overlay = () => document.querySelector<HTMLElement>('.look-full')
    const pictures = () =>
      [...(overlay()?.querySelectorAll('img') ?? [])].map((i) =>
        i.getAttribute('src')!.replace(/\?.*/, '').replace('/api/images/inn/', ''),
      )
    const lines = () => [...overlay()!.querySelectorAll('.patch-full-row')].map((r) => text(r))
    const panel = () => text(overlay()!.querySelector('.patch-full-panel'))
    const head = () => text(overlay()!.querySelector('.patch-full-head strong'))
    const press_ = async (name: string) =>
      act(async () => {
        ;[...overlay()!.querySelectorAll<HTMLButtonElement>('button')]
          .find((b) => text(b) === name || b.getAttribute('aria-label') === name)!
          .click()
      })
    return { screen, press, click: press_, overlay, pictures, lines, panel, head }
  }
  const three = [
    patchRow('a', { title: 'Vines cut' }),
    patchRow('b', { title: 'Door open' }),
    patchRow('c', { title: 'Lamp lit' }),
  ]
  const boards = () =>
    view([
      work('a', { takes: [takeOf(1, { chosen: true }), takeOf(2), takeOf(3)] }),
      work('b', { takes: [takeOf(1), takeOf(2)] }),
      work('c', { takes: [] }),
    ])
  const chooses = (sent: { method: string; path: string; body: unknown }[]) =>
    sent.filter((r) => r.method !== 'GET' && !r.path.endsWith('/seen'))

  it('asks for the picture again when what is laid on it or its edges change (as-gexo)', async () => {
    const window = { x: 1, y: 1, width: 10, height: 10 }
    const src = async (row: object, state: 'cut' | 'kept') => {
      const { host } = await render(three, boards, undefined, row, true, () => ({
        takes: [{ n: 3, look: 'ready', edges: { state, window } }],
        making: [],
        lookError: null,
      }))
      await open(host)
      const f = await full()
      const src = f.overlay()!.querySelector('img')!.getAttribute('src')
      await f.press('f')
      cleanups.splice(0).forEach((c) => c())
      return src
    }
    const plain = await src({}, 'cut')
    expect(plain).toStartWith('/api/images/inn/takes/3/game?v=')
    expect(await src({ laidOn: { ask: { kind: 'disc', colour: '#fff' } } }, 'cut')).not.toBe(plain)
    expect(await src({}, 'kept')).not.toBe(plain)
  })

  it('opens with the tab’s patch picked and every chosen patch laid over the picture', async () => {
    const { host } = await render(three, boards, undefined, { title: 'The inn at night' })
    await open(host)
    const f = await full()
    expect(f.pictures()).toEqual(['takes/3/game', 'patches/a/takes/1/game'])
    expect(f.head()).toBe('The inn at night')
    expect(f.lines()).toEqual([
      'Vines cut ‹ Take 1 of 3 › Chosen',
      'Door open take 2 · not chosen',
      'Lamp lit no takes yet',
    ])
    expect(f.panel()).toContain('↑ ↓ patch · ← → take · Space on/off · C choose · H hide · F close')
    expect(f.overlay()!.querySelector('[aria-label="Previous take"]')).not.toBeNull()
  })

  it('leaves the focus on the take stepped to there, once closed (as-solo)', async () => {
    const { host } = await render(three, boards)
    await open(host)
    await act(async () => {
      thumbs(host)[2]!.focus()
      thumbs(host)[2]!.click()
    })
    const f = await full()
    await f.press('ArrowLeft')
    await f.press('f')
    await settle()
    expect(document.activeElement).toBe(thumbs(host)[1]!)
  })

  it('steps through all takes, wrapping, and switches patches on, without changing anything', async () => {
    const { host, sent } = await render(three, boards)
    await open(host)
    const f = await full()
    await f.press('ArrowLeft')
    expect(f.pictures()).toEqual(['takes/3/game', 'patches/a/takes/3/game'])
    await f.press('ArrowDown')
    // The patch left goes back to its chosen take.
    expect(f.pictures()).toEqual(['takes/3/game', 'patches/a/takes/1/game'])
    await f.press(' ')
    expect(f.pictures()).toEqual([
      'takes/3/game',
      'patches/a/takes/1/game',
      'patches/b/takes/2/game',
    ])
    await f.press(' ', { repeat: true })
    expect(f.pictures()).toHaveLength(3)
    await f.press(' ')
    await f.press('ArrowRight')
    expect(f.pictures().at(-1)).toBe('patches/b/takes/1/game')
    await f.press('ArrowDown')
    await f.press('ArrowDown')
    expect(f.lines()[2]).toBe('Lamp lit No takes yet. Make them on the Patches tab.')
    expect(isOff(f.overlay()!.querySelector('input[aria-label="Lamp lit"]')!)).toBe(true)
    await f.press('c')
    await f.press(' ')
    expect(chooses(sent)).toEqual([])
  })

  it('switches and picks with the mouse: a title picks, a tick switches', async () => {
    const { host } = await render(three, boards)
    await open(host)
    const f = await full()
    await f.click('Door open')
    expect(f.lines()[1]).toStartWith('Door open ‹ Take 2 of 2 ›')
    await act(async () =>
      f.overlay()!.querySelector<HTMLInputElement>('input[aria-label="Vines cut"]')!.click(),
    )
    expect(f.pictures()).toEqual(['takes/3/game'])
    expect(f.lines()[1]).toStartWith('Door open ‹')
  })

  it('folds to one line that follows the keys', async () => {
    const { host } = await render(three, boards)
    await open(host)
    const f = await full()
    await f.press('h')
    expect(f.head()).toBe('Vines cut · Take 1 of 3 · on · chosen')
    expect(f.lines()).toEqual([])
    await f.press('ArrowRight')
    await f.press(' ')
    expect(f.head()).toBe('Vines cut · Take 2 of 3 · off')
    await f.press('ArrowDown')
    await f.press('ArrowDown')
    expect(f.head()).toBe('Lamp lit · no takes yet')
    await f.click('Show')
    expect(f.lines()).toHaveLength(3)
  })

  it('chooses with C, and only that', async () => {
    let chosen = 1
    const now = () =>
      view([work('a', { takes: [takeOf(1), takeOf(2)], chosen: chosenOf(true, chosen) })])
    const { host, sent } = await render([three[0]!], now)
    await open(host)
    const f = await full()
    await f.press('c')
    expect(chooses(sent)).toEqual([])
    await f.press('ArrowRight')
    chosen = 2
    await f.press('c')
    await settle()
    expect(chooses(sent)).toEqual([
      { method: 'POST', path: '/api/images/inn/patches/a/choose', body: { n: 2 } },
    ])
    expect(f.lines()).toEqual(['Vines cut ‹ Take 2 of 2 › Chosen'])
  })

  it('says why a choice was refused under the patch, and opens a hidden panel for it', async () => {
    const { host } = await render(three, boards, {
      status: 409,
      body: { ok: false, message: 'Take 2 was painted on another take. Make a new one here.' },
    })
    await open(host)
    const f = await full()
    await f.press('ArrowRight')
    await f.press('h')
    await f.press('c')
    await settle()
    expect(f.panel()).toContain('Take 2 was painted on another take. Make a new one here.')
    await f.press('ArrowRight')
    expect(f.panel()).not.toContain('painted on another take')
  })

  const carrying = (chosen: number) => ({
    ...patchRow('a', { title: 'Vines cut', chosenOn: [3] }),
    carries: { [chosen]: ['c'] },
  })
  const lit = patchRow('c', { title: 'Lamp lit', chosenOn: [3], over: 'a', overTitle: 'Vines cut' })

  it('asks first where other patches lie on the take, and F then chooses nothing', async () => {
    const { host, sent } = await render(
      [carrying(1), lit],
      () =>
        view([
          work('a', { takes: [takeOf(1, { chosen: true }), takeOf(2)] }),
          work('c', { takes: [takeOf(1, { chosen: true })] }),
        ]),
      undefined,
      { chosenTake: 3 },
    )
    await open(host)
    const f = await full()
    await f.press('ArrowRight')
    await f.press('h')
    await f.press('c')
    expect(f.panel()).toContain('Choose take 2?')
    expect(f.panel()).toContain('1 chosen patch was painted on take 1 of Vines cut: Lamp lit.')
    expect(f.panel()).toContain('Choosing take 1 again brings it back.')
    expect(text(document.activeElement)).toBe('Choose take 2')
    // Only Tab, Enter and Space work in the question.
    await f.press('ArrowDown')
    expect(f.panel()).toContain('Choose take 2?')
    await f.press('Escape')
    expect(f.overlay()).toBeNull()
    expect(chooses(sent)).toEqual([])
  })

  it('leaves a take not ready out, says so under it, and has Choose off', async () => {
    const { host } = await render(three, () =>
      view([
        work('a', { takes: [takeOf(1, { chosen: true }), takeOf(2, { look: 'bringing' })] }),
        work('b', { takes: [takeOf(1, { chosen: true })] }),
        work('c'),
      ]),
    )
    await open(host)
    const f = await full()
    await f.press('ArrowRight')
    expect(f.pictures()).toEqual(['takes/3/game', 'patches/b/takes/1/game'])
    expect(f.lines()[0]).toContain("Bringing to the game's look…")
    expect(
      isOff([...f.overlay()!.querySelectorAll('button')].find((b) => text(b) === 'Choose')!),
    ).toBe(true)
  })

  it('shows the warnings under the picked patch only', async () => {
    const { host } = await render(
      [
        patchRow('a', { title: 'Vines cut', chosenArea: chosenOf(true, area) }),
        patchRow('b', { title: 'Door open', chosenArea: chosenOf(true, area) }),
      ],
      () =>
        view([
          work('a', { takes: [takeOf(1, { chosen: true })] }),
          work('b', { takes: [takeOf(1, { chosen: true })] }),
        ]),
      undefined,
      { chosenTake: 3 },
    )
    await open(host)
    const f = await full()
    expect(f.lines()[0]).toContain('The chosen take overlaps Door open.')
    expect(f.lines()[1]).toBe('Door open take 1 · chosen')
  })

  it('shows the dashed mark for two seconds, also on a patch that is off', async () => {
    const time = heldClock()
    panelClock = time.clock
    const { host } = await render(three, boards)
    await open(host)
    const f = await full()
    const mark = () => f.overlay()!.querySelector('.patch-mark')
    expect(mark()).not.toBeNull()
    await time.pass(2000)
    expect(mark()).toBeNull()
    await f.press('ArrowDown')
    expect(mark()).not.toBeNull()
    await time.pass(1999)
    expect(mark()).not.toBeNull()
    await time.pass(1)
    expect(mark()).toBeNull()
  })

  it('steps with ‹ and ›, and marks a take laid over the picture seen', async () => {
    const { host, sent } = await render([three[0]!], () =>
      view([work('a', { takes: [takeOf(1, { chosen: true }), takeOf(2, { isNew: true })] })]),
    )
    await open(host)
    const f = await full()
    const seen = () => sent.filter((r) => r.path.endsWith('/seen')).map((r) => r.path)
    expect(seen()).toEqual([])
    await f.click('Next take')
    expect(f.lines()[0]).toContain('Take 2 of 2')
    expect(seen()).toEqual(['/api/images/inn/patches/a/takes/2/seen'])
    await f.click('Previous take')
    expect(f.lines()[0]).toContain('Take 1 of 2')
    expect(chooses(sent)).toEqual([])
  })

  it('chooses with the button, which reads Choosing… until saved and takes no second press', async () => {
    const { host, sent } = await render([three[0]!], () =>
      view([work('a', { takes: [takeOf(1, { chosen: true }), takeOf(2)] })]),
    )
    await open(host)
    const f = await full()
    await f.press('ArrowRight')
    const answered = globalThis.fetch
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    globalThis.fetch = (async (path: string, init?: RequestInit) => {
      const response = await answered(path, init)
      // The patches read after the choice is held back.
      if ((init?.method ?? 'GET') === 'GET' && path.includes('/patches')) await held
      return response
    }) as unknown as typeof fetch
    await f.click('Choose')
    await settle()
    expect(f.lines()[0]).toContain('Choosing…')
    await f.press('c')
    expect(chooses(sent)).toHaveLength(1)
    await act(async () => release())
    await settle()
    expect(f.lines()[0]).not.toContain('Choosing…')
  })

  it('goes back to the take on Cancel in the question', async () => {
    const { host, sent } = await render(
      [carrying(1), lit],
      () =>
        view([
          work('a', { takes: [takeOf(1, { chosen: true }), takeOf(2)] }),
          work('c', { takes: [takeOf(1, { chosen: true })] }),
        ]),
      undefined,
      { chosenTake: 3 },
    )
    await open(host)
    const f = await full()
    await f.press('ArrowRight')
    await f.press('c')
    await f.click('Cancel')
    expect(f.panel()).not.toContain('Choose take 2?')
    expect(f.lines()[0]).toContain('Take 2 of 2')
    expect(chooses(sent)).toEqual([])
  })

  it('leaves the tab on the patch picked last, at its take and on or off', async () => {
    const { host } = await render(three, boards)
    await open(host)
    const f = await full()
    await f.press('ArrowDown')
    await f.press('ArrowLeft')
    await f.press(' ')
    await f.press('f')
    await settle()
    expect(f.overlay()).toBeNull()
    expect(text(host.querySelector('.patch-title'))).toBe('Door open')
    expect(heading(host)).toStartWith('Looking at Take 1')
    expect(button(host, 'Patch on')).toBeDefined()
    expect(document.activeElement).toBe(rows(host)[1]!)
  })

  it('closes on the browser’s Esc and returns focus to where it was', async () => {
    const { host } = await render(three, boards)
    await open(host)
    rows(host)[0]!.focus()
    const f = await full()
    await act(async () => f.screen.leaveByEsc())
    expect(f.overlay()).toBeNull()
    expect(document.activeElement).toBe(rows(host)[0]!)
  })

  it('does nothing, and does not list F, with no take of the image to patch', async () => {
    const { host } = await render([patchRow('a')], () => view([work('a')], { take: null }))
    await open(host)
    const f = await full()
    expect(f.overlay()).toBeNull()
    expect(text(host)).not.toContain('full screen')
  })

  it('stands the tab’s message on black where the image cannot be shown, and keeps the panel', async () => {
    const { host } = await render(three, boards, undefined, {}, true, () => ({
      ok: true,
      lookError: null,
      takes: [{ n: 3, look: 'old', reshaped: true }],
    }))
    await open(host)
    const f = await full()
    expect(f.pictures()).toEqual([])
    expect(text(f.overlay()!.querySelector('.look-full-says'))).toContain(
      "The game's picture was made for another size.",
    )
    expect(f.lines()).toHaveLength(3)
  })
})

describe('while a fine-tune is put in the game (as-bypv)', () => {
  const busyWhy = 'Fine-tune 2 is being put in the game. Wait for it to finish.'

  it('has the patch’s Make, Drop, Choose and Un-choose off, and the keys do nothing', async () => {
    const { host, sent } = await render(
      [patchRow('a')],
      () => view([work('a', { takes: [takeOf(1), takeOf(2, { chosen: true })] })]),
      undefined,
      {},
      true,
      undefined,
      busyWhy,
    )
    await open(host)
    const offNames = () =>
      [...host.querySelectorAll('button')]
        .filter((b) => b.dataset.why === busyWhy)
        .map((b) => b.textContent)
    expect(offNames()).toContain('Make 2 more takes')
    expect(offNames()).toContain('Un-choose')
    await act(async () => {
      for (const key of ['c', 'd'])
        host
          .querySelector('img.patch-take')!
          .dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
    })
    expect(sent.filter((r) => !r.path.endsWith('/seen'))).toEqual([])
  })
})

describe('a patch that is to look like another image', () => {
  const like = { image: 'cat', title: 'Patches', state: 'ready' as const, take: 5 }
  const madeLike = { image: 'cat', title: 'Patches', take: 5 }
  const select = (host: Element) =>
    host.querySelector<HTMLSelectElement>('select[aria-label="Model for new takes"]')!
  const makeButton = (host: Element) =>
    [...host.querySelectorAll('button')].find((b) => /^Make \d/.test(b.textContent!))!
  const whys = (el: Element) => (el as HTMLElement).dataset.why
  const mine = (over: Partial<PatchWorkView>) => () =>
    view([work('a', { like, takes: [takeOf(1, { like: madeLike })], ...over })])

  it('greys Qwen Image Edit and makes with klein', async () => {
    const { host } = await render([patchRow('a')], mine({}))
    const qwen = [...select(host).options].find((o) => o.value === 'qwen-edit')!
    expect(qwen.textContent).toBe('Qwen Image Edit — paints from words only')
    expect(qwen.disabled).toBe(true)
    expect(select(host).value).toBe('klein')
    expect(text(host)).not.toContain('Moved from Qwen Image Edit')
  })

  it('moves a menu that stood on Qwen Image Edit, and says so', async () => {
    const onlyQwen = () =>
      view([work('a', { like })], { models: { 'qwen-edit': 'whole', klein: 'absent' } })
    const { host } = await render([patchRow('a')], onlyQwen)
    expect(select(host).value).toBe('klein')
    expect(text(host)).toContain('Moved from Qwen Image Edit, which paints from words only.')
    expect(whys(makeButton(host))).toContain('FLUX.2 klein')
    // Under the menu, giving its column no width, so the words box keeps its own (as-8ouf).
    const line = host.querySelector('.patch-moved')!
    expect(line.previousElementSibling).toBe(select(host).closest('.edit-model'))
    expect(valuesInEveryWindow(line, 'contain').at(-1)).toEndWith(': inline-size')
    expect(valuesInEveryWindow(line, 'align-self').at(-1)).toEndWith(': stretch')
    expect(valuesInEveryWindow(line, 'max-width')).toEqual([])
  })

  it('leaves Make off with the reason while the image has no picture', async () => {
    const { host } = await render(
      [patchRow('a')],
      mine({ like: { ...like, state: 'none', take: null } }),
      undefined,
      { chosenTake: 3 },
    )
    expect(whys(makeButton(host))).toBe(
      'Patches has no take in the game, so there is nothing to look like. Change the image, or remove it.',
    )
  })

  it('says on each card and beside the take looked at what it was made to look like', async () => {
    const { host } = await render(
      [patchRow('a')],
      mine({
        takes: [
          takeOf(1, { like: { ...madeLike, earlier: true } }),
          takeOf(2),
          takeOf(3, { like: madeLike }),
        ],
        making: [
          {
            n: 4,
            state: 'waiting',
            elapsed: 0,
            expected: 14,
            area,
            model: 'klein',
            like: { title: 'Patches' },
          },
        ],
      }),
    )
    const cards = thumbs(host).map((c) => text(c))
    expect(cards[0]).toContain('like Patches · an earlier take of it')
    expect(cards[1]).not.toContain('like Patches')
    expect(cards[2]).toContain('like Patches')
    expect(text(host.querySelector('.patch-thumb-making'))).toContain('like Patches')
    await act(async () => thumbs(host)[0]!.click())
    expect(heading(host)).toContain('FLUX.2 klein · like Patches · Take 5 · an earlier take of it')
    expect(host.querySelector('.patch-looking img')!.getAttribute('src')).toBe(
      '/api/images/cat/takes/5',
    )
    await act(async () => thumbs(host)[1]!.click())
    expect(heading(host)).not.toContain('like')
  })

  it('posts klein when the menu had stood on Qwen', async () => {
    let picked = false
    const later = () => view([work('a', { ...(picked && { like }) })])
    const { host, sent, client } = await render([patchRow('a')], later, undefined, {
      chosenTake: 3,
    })
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!
      set.call(select(host), 'qwen-edit')
      select(host).dispatchEvent(new Event('change', { bubbles: true }))
    })
    await act(async () => void (await drag(stageOf(host), [10, 10], [200, 150])))
    picked = true
    await act(async () => void (await client.invalidateQueries()))
    await settle()
    expect(text(host)).toContain('Moved from Qwen Image Edit')
    await act(async () => makeButton(host).click())
    await settle()
    expect((sent.find((r) => r.method === 'POST')!.body as { model: string }).model).toBe('klein')
  })

  it('shows the small picture again for the next take after one had none', async () => {
    const { host } = await render(
      [patchRow('a')],
      mine({
        takes: [takeOf(1, { like: madeLike }), takeOf(2, { like: { ...madeLike, take: 8 } })],
      }),
    )
    await act(async () => thumbs(host)[0]!.click())
    const picture = () => host.querySelector<HTMLImageElement>('.patch-looking img')!
    await act(async () => void picture().dispatchEvent(new Event('error')))
    expect(picture().hidden).toBe(true)
    // The test DOM loads no picture, so the new one is told apart by being its own element.
    const hidden = picture()
    await act(async () => thumbs(host)[1]!.click())
    expect(picture()).not.toBe(hidden)
    expect(picture().getAttribute('src')).toBe('/api/images/cat/takes/8')
  })

  it('holds Make while a picked image is being saved', async () => {
    const { host } = await render([patchRow('a')], mine({}), undefined, { chosenTake: 3 })
    await act(async () => void (await drag(stageOf(host), [10, 10], [200, 150])))
    globalThis.fetch = (() => new Promise(() => {})) as unknown as typeof fetch
    const remove = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Remove')!
    await act(async () => remove.click())
    await settle()
    expect(whys(makeButton(host))).toBe('Wait for the current change to finish.')
  })

  it('stays on the page as the image gets and loses its take in the game', async () => {
    let take: PatchedTake | null = null
    const { host, client } = await render([patchRow('a')], () =>
      view([work('a', { like, takes: [takeOf(1, { like: madeLike })] })], { take }),
    )
    const answers = async (next: PatchedTake | null) => {
      take = next
      await act(async () => void (await client.invalidateQueries()))
      await settle()
    }
    expect(text(host)).toContain('Choose a take of the image first.')
    await answers({ n: 3, width: 1024, height: 576, cropped: false, trim: null })
    expect(thumbs(host)).toHaveLength(1)
    await answers(null)
    expect(text(host)).toContain('Choose a take of the image first.')
  })

  it('leaves Try again off with the reason of the image the failed take was asked with', async () => {
    const failed = [
      {
        n: 2,
        message: 'boom',
        area,
        model: 'klein' as const,
        like: { ...like, state: 'missing' as const },
      },
    ]
    const { host } = await render([patchRow('a')], mine({ like: undefined, failed }))
    const retry = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Try again')!
    expect(whys(retry)).toBe(
      'The picture of Patches is missing, so there is nothing to look like. Change the image, or remove it.',
    )
  })
})

/** Keeps every DELETE unanswered until the test answers it: what is on the page meanwhile. */
function holdDrops() {
  const inner = globalThis.fetch
  const held: { path: string; answer: (status: number, body: unknown) => Promise<void> }[] = []
  globalThis.fetch = (async (path: string, init?: RequestInit) => {
    if (init?.method !== 'DELETE') return inner(path, init)
    return new Promise<Response>((resolve) =>
      held.push({
        path: String(path),
        answer: async (status, body) => {
          await act(async () => resolve(Response.json(body, { status })))
          await settle()
        },
      }),
    )
  }) as unknown as typeof fetch
  return held
}

describe('a patch take dropped with D leaves the page at once (as-6lvp)', () => {
  const made = () => view([work('a', { takes: [takeOf(1), takeOf(2), takeOf(3)] })])
  const opened = async () => {
    const page = await render([patchRow('a')], made)
    await open(page.host)
    return { ...page, held: holdDrops() }
  }

  it('goes before the studio has answered, and D on the next one is heard meanwhile', async () => {
    const { host, held } = await opened()
    await key(document.body, 'd')
    expect(thumbs(host)).toHaveLength(2)
    expect(heading(host)).toStartWith('Looking at Take 2')
    await key(document.body, 'd')
    expect(thumbs(host)).toHaveLength(1)
    expect(heading(host)).toStartWith('Looking at Take 1')
    expect(held.map((h) => h.path)).toEqual([
      '/api/images/inn/patches/a/takes/3',
      '/api/images/inn/patches/a/takes/2',
    ])
  })

  it('stays gone while a read made before the deletion was done still lists it', async () => {
    const { host, held } = await opened()
    await key(document.body, 'd')
    await key(document.body, 'd')
    await held[0]!.answer(200, { ok: true })
    expect(thumbs(host)).toHaveLength(1)
  })

  it('comes back, looked at again, with the reason when the deletion is refused', async () => {
    const { host, held } = await opened()
    await key(document.body, 'd')
    await held[0]!.answer(409, { ok: false, message: 'That take is not on the board.' })
    expect(thumbs(host)).toHaveLength(3)
    expect(heading(host)).toStartWith('Looking at Take 3')
    expect(text(host)).toContain('That take is not on the board.')
  })

  it('says why under the strip it comes back to, not above the picture (as-je02)', async () => {
    const { host, held } = await opened()
    await key(document.body, 'd')
    await held[0]!.answer(409, { ok: false, message: 'That take is not on the board.' })
    const line = host.querySelector('.patch-takes + .drop-failed')!
    expect(text(line)).toBe('That take is not on the board.')
    expect(line.getAttribute('role')).toBe('alert')
    expect(text(host.querySelector('.patch-band')!)).not.toContain('not on the board')
  })

  it.each(['Make 2 more takes', 'Try again', 'Stop'])(
    'takes the reason away on %s (as-je02)',
    async (press) => {
      const { host } = await render([patchRow('a')], () =>
        view([
          work('a', {
            takes: [takeOf(1)],
            making:
              press === 'Stop'
                ? [{ n: 3, state: 'making', elapsed: 5, expected: 25, area, model: 'klein' }]
                : [],
            failed:
              press === 'Try again'
                ? [{ n: 4, message: 'Out of memory.', area, model: 'klein' }]
                : [],
          }),
        ]),
      )
      await open(host)
      // Make is off until something is marked.
      await drag(stageOf(host), [100, 50], [300, 250])
      const held = holdDrops()
      await key(document.body, 'd')
      await held[0]!.answer(409, { ok: false, message: 'Not that one.' })
      expect(host.querySelector('.drop-failed')).not.toBeNull()
      const make = button(host, press)!
      expect(isOff(make)).toBe(false)
      await act(async () => make.click())
      await settle()
      expect(host.querySelector('.drop-failed')).toBeNull()
    },
  )

  it('says under the strip that the request failed (as-je02)', async () => {
    const { host, held } = await opened()
    await key(document.body, 'd')
    await held[0]!.answer(500, { error: { file: 'board.json', cause: 'permission denied' } })
    expect(text(host.querySelector('.patch-takes + .drop-failed')!)).toContain(
      'board.json: permission denied',
    )
  })

  it('comes back with the file and the reason when the studio could not write', async () => {
    const { host, held } = await opened()
    await key(document.body, 'd')
    await held[0]!.answer(500, { error: { file: 'board.json', cause: 'permission denied' } })
    expect(thumbs(host)).toHaveLength(3)
    expect(text(host)).toContain('board.json: permission denied')
  })

  it('says why when an earlier one of two fails after the later was pressed', async () => {
    const { host, held } = await opened()
    await key(document.body, 'd')
    await key(document.body, 'd')
    await held[0]!.answer(409, { ok: false, message: 'That take is not on the board.' })
    await held[1]!.answer(200, { ok: true })
    expect(thumbs(host)).toHaveLength(2)
    expect(heading(host)).toStartWith('Looking at Take 1')
    expect(text(host)).toContain('That take is not on the board.')
  })

  it('has Drop on for the next one while the first is still on its way', async () => {
    const { host, held } = await opened()
    await act(async () => button(host, 'Drop')!.click())
    await act(async () => button(host, 'Drop')!.click())
    expect(held).toHaveLength(2)
  })

  it('stays gone on coming back to the patch, and still says why it failed', async () => {
    const two = () =>
      view([work('a', { takes: [takeOf(1), takeOf(2), takeOf(3)] }), work('b', { takes: [] })])
    const { host } = await render([patchRow('a'), patchRow('b')], two)
    await open(host)
    const held = holdDrops()
    await key(document.body, 'd')
    await open(host, 1)
    await open(host, 0)
    await settle()
    expect(thumbs(host)).toHaveLength(2)
    await open(host, 1)
    await held[0]!.answer(409, { ok: false, message: 'That take is not on the board.' })
    expect(text(host)).not.toContain('That take is not on the board.')
    await open(host, 0)
    await settle()
    expect(thumbs(host)).toHaveLength(3)
    expect(text(host)).toContain('That take is not on the board.')
  })

  it('is left out of full screen too', async () => {
    await opened()
    await key(document.body, 'd')
    const screen = fakeFullScreen()
    cleanups.push(screen.restore)
    await key(document.body, 'f')
    await settle()
    expect(text(document.querySelector('.look-full'))).toContain('Take 2 of 2')
  })
})
