import { chosenOf } from '../../../core/lockRead'
import { afterAll, afterEach, describe, expect, it } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import type { FineTunesView } from '../../../core/imageFineTunes'
import type { CopyGroup } from '../../../core/imageCopy'
import type { PatchLike } from '../../../core/imagePatchLike'
import type { ImageRow } from '../../../core/images'
import type { DelayClock } from '../../delayClock'
import type { ProjectFailure } from '../../../services/workspace'

import { fakeFullScreen } from '../../../../test/fullScreen'
import { heldClock } from '../../../../test/heldClock'
import { drawnSize, SAME_SIZE } from '../../../../test/pictureSize'
import { LINE } from '../../../../test/studioStopped'
import { unregisterDom } from '../../../../test/dom'
import { valuesInEveryWindow } from '../../../../test/stylesheet'
import { settle } from '../../../../test/settle'

// A DOM for this file only: React reads `window` when react-dom loads, so it is imported after.
GlobalRegistrator.register()
// The key cap and the key follow the computer: these tests are a Mac's unless they say otherwise.
let platform = 'MacIntel'
Object.defineProperty(navigator, 'platform', { configurable: true, get: () => platform })
const isOff = (element: Element) => element.getAttribute('aria-disabled') === 'true'
const { act, createElement } = await import('react')
const { WhyTip } = await import('../../components/WhyTip')
const { createRoot } = await import('react-dom/client')
const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
const { FineTunePanel } = await import('./FineTunePanel')
const { pictureCaption } = await import('../../../core/pictureStanding')
const { JobOpenProvider } = await import('./ImageJobTabs')
const { IMAGES_LOCK_WHY } = await import('../../imagesText')
const { ImageBusyProvider } = await import('./ImageBusy')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const cleanups: (() => void)[] = []
// The clock the next panel's one-second guard runs on; none: the browser's.
let clock: DelayClock | undefined
const realFetch = globalThis.fetch
afterEach(() => {
  cleanups.splice(0).forEach((c) => c())
  globalThis.fetch = realFetch
  platform = 'MacIntel'
  clock = undefined
})
afterAll(unregisterDom)

const tune = (n: number, over: Partial<FineTunesView['tunes'][number]> = {}) => ({
  n,
  words: 'Add a cat',
  area: null,
  model: 'klein' as const,
  isNew: false,
  ...over,
})

const view = (over: Partial<FineTunesView> = {}): FineTunesView => ({
  ok: true,
  picture: { kind: 'take', n: 3, width: 1024, height: 576 },
  maker: { ok: true },
  models: { 'qwen-edit': 'whole', klein: 'whole' },
  tunes: [],
  making: [],
  failed: [],
  failedModels: [],
  ...over,
})

/** What a change answers: its status and body. */
type PostedAnswer = { status: number; body: unknown }

/** Renders the panel of image `inn` over a server answering `current()` and every change `posted`. */
async function render(
  current: () => FineTunesView | ProjectFailure,
  postedAs: PostedAnswer | ((path: string) => PostedAnswer) = { status: 200, body: { ok: true } },
  takes: () => unknown = () => ({}),
  open = true,
  image: { width: number; height: number } = { width: 1024, height: 576 },
  extra: {
    row?: () => Partial<ImageRow>
    onRemake?: () => void
    busy?: () => string | null
    ownList?: true
    /** The images to look like, and how the picked one stands. */
    groups?: CopyGroup[]
    like?: () => PatchLike
  } = {},
) {
  const sent: { method: string; path: string; body: unknown }[] = []
  globalThis.fetch = (async (path: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    if (method === 'GET')
      return Response.json(
        String(path).includes('/fine-tunes/like?')
          ? extra.like?.()
          : String(path).endsWith('/fine-tunes')
            ? current()
            : String(path).endsWith('/takes')
              ? takes()
              : {},
      )
    sent.push({
      method,
      path: String(path),
      body: init?.body ? JSON.parse(String(init.body)) : null,
    })
    const posted = typeof postedAs === 'function' ? postedAs(String(path)) : postedAs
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
          { value: extra.busy?.() ?? null },
          createElement(
            JobOpenProvider,
            { value: open },
            createElement(FineTunePanel, {
              // Read again on every rendering, so a test can change what the row says.
              row: Object.defineProperties(
                { id: 'inn', ...image, ownList: extra.ownList } as ImageRow,
                {
                  chosen: { get: () => extra.row?.().chosen ?? chosenOf(true, 3) },
                  patches: { get: () => extra.row?.().patches ?? [] },
                },
              ),
              clock,
              onRemake: extra.onRemake,
              ...(extra.groups && { copyGroups: extra.groups }),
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
  return { host, sent, client }
}

/** The words in an element, those of neighbouring elements told apart by a space. */
function words(node: Node): string {
  return node.nodeType === 3
    ? (node.textContent ?? '')
    : [...node.childNodes].map((child) => words(child)).join(' ')
}
const text = (el: Element | null | undefined) => (el ? words(el).replace(/\s+/g, ' ').trim() : '')
const button = (host: Element, name: string) =>
  [...host.querySelectorAll<HTMLButtonElement>('button')].find((b) => text(b) === name)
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
async function type(box: HTMLTextAreaElement, value: string) {
  await act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
    set.call(box, value)
    box.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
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
const markLine = (host: Element) => text(host.querySelector('.fine-words > .muted'))
const wordsBox = (host: Element) => host.querySelector<HTMLTextAreaElement>('textarea')!
const cards = (host: Element) => [...host.querySelectorAll<HTMLElement>('.fine-card')]

describe('the states of the panel', () => {
  it('says the takes could not be loaded when the board cannot be fetched', async () => {
    const { host } = await render(() => {
      throw new Error('the server went away')
    })
    expect(text(host.querySelector('.read-failed h2'))).toBe('The takes could not be read')
    expect(text(host)).toContain('the server went away')
  })

  it('says the studio line alone when the board is asked of no studio', async () => {
    const { host } = await render(() => {
      throw new TypeError('Failed to fetch')
    })
    expect(text(host)).toBe(LINE)
  })

  it('says the takes could not be listed, naming the file and the problem, when the board cannot be read', async () => {
    const file = 'content-studio/cache/image-fine-tunes/inn/board.json'
    const { host } = await render(() => ({
      ok: false,
      file,
      problems: [{ file, path: '', message: 'not valid JSON' }],
    }))
    expect(text(host)).toBe(`The takes could not be listed ${file} : not valid JSON`)
    expect(host.querySelector('textarea')).toBeNull()
  })

  it('says only that there is no picture when there is none', async () => {
    const { host } = await render(() => view({ picture: { kind: 'none' } }))
    expect(text(host)).toBe(
      "Fine-tune the picture There's no picture to fine-tune yet. Make takes and choose one, then change it here.",
    )
    expect(host.querySelector('textarea')).toBeNull()
  })

  it('says the chosen take’s picture is lost, not that none is chosen (as-wg6u)', async () => {
    const { host } = await render(() =>
      view({ picture: { kind: 'none', chosenLost: { take: 2, why: 'gone' } } }),
    )
    expect(text(host)).toBe(
      'Fine-tune the picture The studio has lost the picture of take 2, so it can’t be fine-tuned. In Make, choose another take or make new ones.',
    )
    expect(host.querySelector('textarea')).toBeNull()
  })

  it('shows the picture, the form and no fine-tunes yet, with Make off until there are words', async () => {
    const { host } = await render(() => view())
    expect(host.querySelector('h2')?.textContent).toBe('Fine-tune the picture')
    expect(text(host)).toContain('In the game · Take 3')
    expect(text(host)).toContain('No fine-tunes yet. Describe a change and make a few.')
    expect(text(host)).toContain(
      'Drag on the picture to change only part of it, or mark the whole picture ⌘A . With no mark the whole picture is painted again.',
    )
    expect(wordsBox(host).placeholder).toBe('Say what to add, remove or change')
    expect(isOff(button(host, 'Make 4 fine-tunes')!)).toBe(true)
    await type(wordsBox(host), 'Add a black cat')
    expect(isOff(button(host, 'Make 4 fine-tunes')!)).toBe(false)
    expect(host.querySelectorAll('select.takes-count option')).toHaveLength(10)
  })

  for (const { what, width, height, game, drawn } of SAME_SIZE) {
    it(`draws ${what} at the size Patches and Named areas draw it (as-5068)`, async () => {
      const { host } = await render(
        () => view({ picture: { kind: 'take', n: 3, width, height } }),
        undefined,
        undefined,
        undefined,
        game,
      )
      expect(drawnSize(host.querySelector<HTMLElement>('.patch-stage')!)).toEqual([...drawn])
    })
  }

  for (const [what, picture] of [
    ['a portrait picture', { kind: 'take', n: 3, width: 160, height: 200 }],
    ['a landscape picture', { kind: 'take', n: 3, width: 320, height: 200 }],
    ['the game’s whole image', { kind: 'game', width: 1024, height: 576 }],
  ] as const) {
    it(`shows ${what} in its own shape, with no measured frame, under every control (as-uucl.2)`, async () => {
      const { host } = await render(() => view({ picture }))
      const stage = host.querySelector<HTMLElement>('.patch-stage')!
      expect(stage.style.aspectRatio).toBe(`${picture.width} / ${picture.height}`)
      // No measured frame: the stylesheet caps it to the window's height (as-bt1m.1).
      expect(stage.classList.contains('fit-shape')).toBe(false)
      expect(stage.closest('.fit-picture')).toBeNull()
      // Top to bottom: the band, the bar, the picture, the strip; nothing beside the picture.
      const order = [...host.querySelector('.fine-job')!.children].map((c) => c.className)
      expect(order).toEqual([
        'fine-band',
        'fine-bar',
        'patch-stage fine-picture whole-in-view',
        'fine-strip',
      ])
    })
  }

  it('names the game’s own image when no take is chosen', async () => {
    const { host } = await render(() =>
      view({ picture: { kind: 'game', width: 1024, height: 576 } }),
    )
    expect(text(host)).toContain("In the game · the game's own image")
    expect(host.querySelector('img.patch-take')?.getAttribute('src')).toBe(
      '/api/images/inn/fine-tunes/base',
    )
  })

  it('keeps Make off, with the line under the menu, when the model is not on this computer', async () => {
    const { host } = await render(() =>
      view({ models: { 'qwen-edit': 'absent', klein: 'absent' } }),
    )
    await type(wordsBox(host), 'Add a cat')
    expect(isOff(button(host, 'Make 4 fine-tunes')!)).toBe(true)
    expect(text(host)).toContain('Setup says how to download it.')
  })
})

describe('marking the whole picture (as-bt1m.2)', () => {
  const LINK = 'mark the whole picture'
  const WHOLE_LINE = 'The whole picture is marked: only what changes is kept. Clear the mark'

  it('is offered in the line under the words, with its key, while there is no mark', async () => {
    const { host } = await render(() => view())
    expect(markLine(host)).toBe(
      'Drag on the picture to change only part of it, or mark the whole picture ⌘A . With no mark the whole picture is painted again.',
    )
    const link = button(host, LINK)!
    expect(link.getAttribute('aria-keyshortcuts')).toBe('Meta+A')
    expect(link.nextElementSibling?.tagName).toBe('KBD')
    expect(button(host, 'Clear the mark')).toBeUndefined()
  })

  it('marks it by the link, says only changes are kept, focuses Clear, and makes over it', async () => {
    const { host, sent } = await render(() => view())
    await act(async () => button(host, LINK)!.click())
    expect(markStyle(host)).toEqual(WHOLE)
    expect(markLine(host)).toBe(WHOLE_LINE)
    expect(button(host, LINK)).toBeUndefined()
    expect(document.activeElement).toBe(button(host, 'Clear the mark') ?? null)
    await type(wordsBox(host), 'Make it night')
    await act(async () => button(host, 'Make 4 fine-tunes')!.click())
    expect(sent[0]!.body).toMatchObject({ area: { x: 0, y: 0, width: 1024, height: 576 } })
  })

  it('goes back to no mark with Clear the mark', async () => {
    const { host } = await render(() => view())
    await act(async () => button(host, LINK)!.click())
    await act(async () => button(host, 'Clear the mark')!.click())
    expect(markStyle(host)).toBeNull()
    expect(button(host, LINK)).toBeDefined()
  })

  it('offers both the link and Clear the mark for a part, which the link or a drag replace', async () => {
    const { host } = await render(() => view())
    await drag(stageOf(host), [100, 50], [300, 250])
    expect(markLine(host)).toBe(
      'Drag on the picture to change only part of it, or mark the whole picture ⌘A . Clear the mark',
    )
    await act(async () => button(host, LINK)!.click())
    expect(markStyle(host)).toEqual(WHOLE)
    await drag(stageOf(host), [100, 50], [300, 250])
    expect(markStyle(host)![0]).not.toBe('0%')
    expect(button(host, LINK)).toBeDefined()
  })

  it('reads a drag from edge to edge as the whole picture', async () => {
    const { host } = await render(() => view())
    await drag(stageOf(host), [0, 0], [1024, 576])
    expect(markLine(host)).toBe(WHOLE_LINE)
  })

  it('never warns that it is too small', async () => {
    const { host } = await render(() =>
      view({ picture: { kind: 'take', n: 3, width: 40, height: 600 } }),
    )
    await act(async () => button(host, LINK)!.click())
    expect(host.querySelector('.mark-tag')).toBeNull()
    expect(host.querySelector('.patch-mark-small')).toBeNull()
  })

  it('is marked by ⌘A from anywhere on the page, taken from the browser', async () => {
    const { host } = await render(() => view())
    expect(await chord(document.body, 'a')).toBe(true)
    expect(markStyle(host)).toEqual(WHOLE)
  })

  it('moves focus off a link the key takes away', async () => {
    const { host } = await render(() => view())
    button(host, LINK)!.focus()
    await chord(button(host, LINK)!, 'a')
    expect(document.activeElement).toBe(button(host, 'Clear the mark') ?? null)
  })

  it('leaves ⌘A to the words while typing in them', async () => {
    const { host } = await render(() => view())
    expect(await chord(wordsBox(host), 'a')).toBe(false)
    expect(markStyle(host)).toBeNull()
  })

  it('is marked by ⌘A with the count menu focused: nothing is being typed', async () => {
    const { host } = await render(() => view())
    await chord(host.querySelector('select.takes-count')!, 'a')
    expect(markStyle(host)).toEqual(WHOLE)
  })

  it('is Ctrl+A off a Mac, and says so', async () => {
    platform = 'Win32'
    const { host } = await render(() => view())
    expect(text(button(host, LINK)!.nextElementSibling)).toBe('Ctrl+A')
    expect(await chord(document.body, 'a', 'metaKey')).toBe(false)
    expect(markStyle(host)).toBeNull()
    expect(await chord(document.body, 'a', 'ctrlKey')).toBe(true)
    expect(markStyle(host)).toEqual(WHOLE)
  })

  it('leaves ⌘A alone while the tab is closed', async () => {
    const { host } = await render(() => view(), undefined, undefined, false)
    expect(await chord(document.body, 'a')).toBe(false)
    expect(markStyle(host)).toBeNull()
  })

  it('leaves ⌘A alone with no picture to mark', async () => {
    const { host } = await render(() => view({ picture: { kind: 'none' } }))
    expect(await chord(document.body, 'a')).toBe(false)
    expect(button(host, LINK)).toBeUndefined()
  })

  it('belongs to the picture it was marked on', async () => {
    let n = 3
    const { host, client } = await render(() =>
      view({ picture: { kind: 'take', n, width: 1024, height: 576 } }),
    )
    await act(async () => button(host, LINK)!.click())
    n = 4
    await act(async () => await client.invalidateQueries())
    await settle()
    expect(markStyle(host)).toBeNull()
  })
})

describe('making fine-tunes', () => {
  it('asks for the words, the count, the model and no area', async () => {
    const { host, sent } = await render(() => view())
    await type(wordsBox(host), 'Add a black cat')
    await act(async () => button(host, 'Make 4 fine-tunes')!.click())
    expect(sent).toEqual([
      {
        method: 'POST',
        path: '/api/images/inn/fine-tunes',
        body: { count: 4, words: 'Add a black cat', area: null, model: 'klein' },
      },
    ])
  })

  it('marks an area by dragging, says so, asks with it, and clears it', async () => {
    const { host, sent } = await render(() => view())
    await drag(stageOf(host), [100, 50], [300, 250])
    expect(host.querySelector('.patch-mark')).not.toBeNull()
    await type(wordsBox(host), 'Add a cat')
    await act(async () => button(host, 'Make 4 fine-tunes')!.click())
    expect(sent[0]!.body).toMatchObject({ area: { x: 100, y: 50, width: 200, height: 200 } })
    await act(async () => button(host, 'Clear the mark')!.click())
    expect(host.querySelector('.patch-mark')).toBeNull()
    expect(button(host, 'Clear the mark')).toBeUndefined()
  })

  it('warns beside a mark under 50 × 50 on the fine-tune tab, and never without a mark', async () => {
    const { host } = await render(() => view())
    expect(host.querySelector('.mark-tag')).toBeNull()
    await drag(stageOf(host), [100, 50], [136, 80])
    expect(host.querySelector('.patch-mark')!.classList.contains('patch-mark-small')).toBe(true)
    expect(text(host.querySelector('.mark-tag'))).toBe(
      'Too small: 36 × 30. Make it at least 50 × 50, or the model may change nothing.',
    )
    expect(text(host.querySelector('.sr-only[aria-live]'))).toContain('Too small: 36 × 30.')
    await drag(stageOf(host), [100, 50], [300, 250])
    expect(host.querySelector('.mark-tag')).toBeNull()
  })

  it('flags a fine-tune that changed nothing or very little, on its card and on the row', async () => {
    const { host } = await render(() =>
      view({
        tunes: [tune(1, { changed: 'nothing' }), tune(2, { changed: 'little' }), tune(3)],
      }),
    )
    const cards = [...host.querySelectorAll('.fine-card')]
    expect(cards.map((c) => text(c.querySelector('.change-badge')))).toEqual([
      'Changed nothing',
      'Changed very little',
      '',
    ])
    expect(cards.map((c) => c.classList.contains('patch-thumb-flagged'))).toEqual([
      true,
      true,
      false,
    ])
    await act(async () => (cards[0]!.querySelector('.fine-card-pick') as HTMLElement).click())
    // The whole card wears the mark, not the button inside it (as-u870).
    expect(cards.map((c) => c.classList.contains('mark-card'))).toEqual([true, true, true])
    expect(cards.map((c) => (c as HTMLElement).dataset.marked)).toEqual([
      'true',
      undefined,
      undefined,
    ])
    const bar = host.querySelector('.fine-bar')!
    expect(text(bar.querySelector('.change-badge'))).toBe('Changed nothing')
    expect(text(bar)).toContain('The model left the marked area as it was. Try a bigger mark.')
    await act(async () => (cards[2]!.querySelector('.fine-card-pick') as HTMLElement).click())
    expect(host.querySelector('.fine-bar .change-badge')).toBeNull()
  })

  it('shows what is being made or waiting, with a time left, and Stop stops them all', async () => {
    const { host, sent } = await render(() =>
      view({
        making: [
          { n: 1, state: 'making', elapsed: 5, expected: 25, model: 'klein' },
          { n: 2, state: 'waiting', elapsed: 0, expected: 25, model: 'klein' },
        ],
      }),
    )
    expect(text(host)).toContain('Being made… Fine-tune 1 · making, about 20 s left')
    expect(text(host)).toContain('Waiting Fine-tune 2 · waiting')
    expect(host.querySelector('[role=progressbar]')).not.toBeNull()
    await act(async () => button(host, 'Stop')!.click())
    expect(sent[0]).toMatchObject({ method: 'POST', path: '/api/images/inn/fine-tunes/stop' })
  })

  it('puts Stop under the card being made, which stops only that one; waiting cards have no buttons', async () => {
    const { host, sent } = await render(() =>
      view({
        making: [
          { n: 1, state: 'making', elapsed: 5, expected: 25, model: 'klein' },
          { n: 2, state: 'waiting', elapsed: 0, expected: 25, model: 'klein' },
        ],
      }),
    )
    const makingCard = host.querySelector('.patch-thumb-making')!
    expect(text(makingCard.querySelector('.patch-making-pic')!)).toBe('Being made…')
    expect(
      text(host.querySelectorAll('.patch-thumb-making')[1]!.querySelector('.patch-making-pic')!),
    ).toBe('Waiting')
    expect(text(makingCard)).toBe('Being made… Fine-tune 1 · making, about 20 s left Stop')
    expect(host.querySelectorAll('.patch-thumb-making button')).toHaveLength(1)
    await act(async () => makingCard.querySelector('button')!.click())
    expect(sent[0]).toMatchObject({ method: 'DELETE', path: '/api/images/inn/fine-tunes/1' })
    // The shared Stop beside Make fine-tunes still stops them all.
    await act(async () => button(host.querySelector('.patch-make')!, 'Stop')!.click())
    expect(sent[1]).toMatchObject({ method: 'POST', path: '/api/images/inn/fine-tunes/stop' })
  })

  it('moves focus to the words box after a card’s Stop when nothing is left', async () => {
    const { host } = await render(() =>
      view({ making: [{ n: 1, state: 'making', elapsed: 5, expected: 25, model: 'klein' }] }),
    )
    await act(async () =>
      host.querySelector<HTMLButtonElement>('.patch-thumb-making button')!.click(),
    )
    await settle()
    expect(document.activeElement).toBe(host.querySelector('textarea'))
  })

  it('shows a failed one with its reason and makes it again, or drops it', async () => {
    const { host, sent } = await render(() =>
      view({
        failed: [
          {
            n: 4,
            message: 'FLUX.2 klein ran out of memory.',
            words: 'x',
            area: null,
            model: 'klein',
          },
        ],
      }),
    )
    expect(text(host)).toContain('Fine-tune 4 FLUX.2 klein ran out of memory.')
    await act(async () => button(host, 'Try again')!.click())
    expect(sent[0]!.body).toEqual({ retry: 4 })
    await act(async () => button(host, 'Drop')!.click())
    expect(sent[1]).toMatchObject({ method: 'DELETE', path: '/api/images/inn/fine-tunes/4' })
  })
})

describe('the form', () => {
  it('draws What to change as the studio’s text box, like the prompt on Make (as-2fyn)', async () => {
    const { host } = await render(() => view())
    // `brief-input` is the class of the prompt box on Make (`WordsField`).
    expect(wordsBox(host).className).toBe('brief-input')
  })

  it('has its labels above its fields, the model label visible', async () => {
    const { host } = await render(() => view())
    const form = host.querySelector('.fine-band')!
    const labels = [...form.querySelectorAll('.lbl')].map((l) => text(l))
    expect(labels).toEqual(['What to change', 'Model for new takes'])
    const box = form.querySelector('textarea')!
    expect(box.closest('label')!.firstElementChild!.className).toContain('lbl')
  })

  it('grows the words box with the words', async () => {
    const { host } = await render(() => view())
    const box = host.querySelector('textarea')!
    Object.defineProperty(box, 'scrollHeight', { configurable: true, get: () => 180 })
    await type(box, 'a very long description '.repeat(20))
    expect(box.style.height).toBe('180px')
  })
})

describe('the card Stop and the words box, in detail', () => {
  it('keeps the height the person dragged the box to', async () => {
    const { host } = await render(() => view())
    const box = host.querySelector('textarea')!
    Object.defineProperty(box, 'scrollHeight', { configurable: true, get: () => 180 })
    Object.defineProperty(box, 'clientHeight', { configurable: true, get: () => 400 })
    box.style.height = '400px'
    await type(box, 'short')
    expect(box.style.height).toBe('400px')
  })

  it('moves focus to the next fine-tune being made after a card’s Stop', async () => {
    let dropped = false
    const { host } = await render(() =>
      view({
        making: dropped
          ? [{ n: 2, state: 'making', elapsed: 1, expected: 25, model: 'klein' }]
          : [
              { n: 1, state: 'making', elapsed: 5, expected: 25, model: 'klein' },
              { n: 2, state: 'waiting', elapsed: 0, expected: 25, model: 'klein' },
            ],
      }),
    )
    dropped = true
    await act(async () =>
      host.querySelector<HTMLButtonElement>('.patch-thumb-making button')!.click(),
    )
    await settle()
    expect(document.activeElement).toBe(host.querySelector('.patch-thumb-making button'))
  })
})

/** Looks at the fine-tune on card `i` and presses Choose. */
async function choose(host: Element, i: number) {
  await act(async () => cards(host)[i]!.querySelector('button')!.click())
  await act(async () => button(host, 'Choose C')!.click())
}

describe('looking at, dropping and using fine-tunes', () => {
  const ready = () => view({ tunes: [tune(1), tune(2, { isNew: true }), tune(3)] })

  it('shows each as a card, new ones with the chip, and lays one over the picture when pressed', async () => {
    const { host } = await render(ready)
    expect(cards(host).map((c) => text(c))).toEqual([
      'Fine-tune 1',
      'Fine-tune 2 new',
      'Fine-tune 3',
    ])
    // The newest is looked at to begin with.
    expect(text(host)).toContain('with Fine-tune 3 over it')
    await act(async () => cards(host)[0]!.querySelector('button')!.click())
    expect(text(host)).toContain('with Fine-tune 1 over it')
    expect(host.querySelector('img.patch-over')?.getAttribute('src')).toBe(
      '/api/images/inn/fine-tunes/1',
    )
    expect(cards(host)[0]!.dataset.marked).toBe('true')
  })

  it('records that one has been looked at', async () => {
    const { sent } = await render(() => view({ tunes: [tune(1, { isNew: true })] }))
    expect(sent).toEqual([
      { method: 'POST', path: '/api/images/inn/fine-tunes/1/seen', body: null },
    ])
  })

  it('steps with the arrow keys, turns the fine-tune off and on with S, and drops with D', async () => {
    const { host, sent } = await render(ready)
    const pick = cards(host)[1]!.querySelector('button')!
    await act(async () => pick.click())
    await key(pick, 'ArrowRight')
    expect(text(host)).toContain('with Fine-tune 3 over it')
    // The mark steps too, and only one card wears it (as-u870).
    expect(cards(host).map((c) => c.dataset.marked)).toEqual([undefined, undefined, 'true'])
    await key(pick, 'ArrowLeft')
    await key(pick, 'ArrowLeft')
    expect(text(host)).toContain('with Fine-tune 1 over it')
    expect(host.querySelector('img.patch-over')).not.toBeNull()
    await key(pick, 's')
    expect(host.querySelector('img.patch-over')).toBeNull()
    await key(pick, 's')
    await key(pick, 'd')
    expect(sent.filter((s) => s.method === 'DELETE')).toEqual([
      { method: 'DELETE', path: '/api/images/inn/fine-tunes/1', body: null },
    ])
  })

  it('takes the focus along from the clicked card with the arrows, so only one has a ring (as-solo)', async () => {
    const { host } = await render(ready)
    const picks = () => cards(host).map((c) => c.querySelector('button')!)
    const clicked = picks()[1]!
    await act(async () => {
      clicked.focus()
      clicked.click()
    })
    await key(clicked, 'ArrowRight')
    expect(document.activeElement).toBe(picks()[2]!)
    await key(picks()[2]!, 'ArrowLeft')
    expect(document.activeElement).toBe(picks()[1]!)
  })

  describe('the line after Choose counts the take as up to date', () => {
    const changes: Record<string, object> = {
      'the style': { name: 'the style', was: 'muted', now: 'bright', wording: true },
      'the size': { name: 'the size', was: '1280×720', now: '1920×1080' },
    }
    const used = ({ behind = [], ...rest }: { behind?: string[]; [key: string]: unknown }) => ({
      status: 200,
      body: {
        ok: true,
        take: 4,
        from: 3,
        carried: { areas: 0, patches: 0 },
        behind,
        behindChanges: behind.map((b) => changes[b]),
        actStyleChange: null,
        accepted: false,
        ...rest,
      },
    })
    // The sentences as they are copied and read out: the marked words add no spaces.
    const line = (host: Element) => host.querySelector('[role=status] .notice-text')!.textContent
    const STYLE = 'the image style, “muted” → “bright”'

    it('says what was counted, and Undo accept puts it back out of date', async () => {
      const { host, sent } = await render(ready, (p) =>
        p.endsWith('/unaccept')
          ? { status: 200, body: { ok: true } }
          : used({ accepted: true, behind: ['the style'] }),
      )
      await choose(host, 1)
      await settle()
      expect(line(host)).toBe(
        `Take 4 is in the game now. Counted as up to date with ${STYLE}, which changed after Take 3 was made.`,
      )
      expect(button(host, 'Undo accept')).toBeDefined()
      expect([...host.querySelectorAll('mark')].map((m) => m.textContent)).toEqual([
        'muted',
        'bright',
      ])
      await act(async () => button(host, 'Undo accept')!.click())
      await settle()
      expect(sent.some((s) => s.path === '/api/images/inn/unaccept')).toBe(true)
      expect(line(host)).toBe(`Take 4 is in the game now. Left out of date: ${STYLE}.`)
      expect(button(host, 'Undo accept')).toBeUndefined()
    })

    it('says the studio line alone when Undo accept reaches no studio', async () => {
      const { host } = await render(ready, (p) => {
        if (p.endsWith('/unaccept')) throw new TypeError('Failed to fetch')
        return used({ accepted: true, behind: ['the style'] })
      })
      await choose(host, 1)
      await settle()
      await act(async () => button(host, 'Undo accept')!.click())
      await settle()
      expect(host.querySelector('.adopt-error')?.textContent).toBe(LINE)
    })

    it('keeps Undo accept and says why in red when it failed', async () => {
      const { host } = await render(ready, (p) =>
        p.endsWith('/unaccept')
          ? { status: 409, body: { ok: false, message: 'Nothing was accepted for this take.' } }
          : used({ accepted: true, behind: ['the style'] }),
      )
      await choose(host, 1)
      await settle()
      await act(async () => button(host, 'Undo accept')!.click())
      await settle()
      expect(line(host)).toContain(`Counted as up to date with ${STYLE}`)
      expect(host.querySelector('.adopt-error')?.textContent).toBe(
        'It could not be put back out of date: Nothing was accepted for this take.',
      )
      expect(button(host, 'Undo accept')).not.toBeNull()
    })

    it('says a changed size was not accepted, with no Undo accept', async () => {
      const { host } = await render(ready, () => used({ behind: ['the style', 'the size'] }))
      await choose(host, 1)
      await settle()
      expect(line(host)).toBe(
        'Take 4 is in the game now. It is still out of date: the size, 1280×720 → 1920×1080, bring it to the look to settle it.',
      )
      expect(button(host, 'Undo accept')).toBeUndefined()
    })

    it('says why in red when the take went in but the accept failed', async () => {
      const { host } = await render(ready, () =>
        used({ behind: ['the style'], acceptFailed: 'The images lock could not be read.' }),
      )
      await choose(host, 1)
      await settle()
      expect(host.querySelector('.adopt-error')?.textContent).toBe(
        'It could not be counted as up to date: The images lock could not be read.',
      )
      expect(line(host)).toContain(
        `It is out of date for ${STYLE}; Accept is at the top of the page.`,
      )
    })

    it('adds nothing when nothing was behind', async () => {
      const { host } = await render(ready, () => used({}))
      await choose(host, 1)
      await settle()
      expect(line(host)!.trim()).toBe('Take 4 is in the game now.')
    })
  })

  describe('patches painted on an earlier take (as-v0bh)', () => {
    const patchOf = (title: string, over: object = {}) =>
      ({
        id: title,
        title,
        chosenOn: [4],
        chosenOnGone: false,
        ...over,
      }) as unknown as ImageRow['patches'][number]
    const after = (patches: ImageRow['patches'], onRemake?: () => void) => {
      let used = false
      return render(
        () =>
          view(
            used
              ? { picture: { kind: 'take', n: 4, width: 1024, height: 576 } }
              : { tunes: [tune(1), tune(2)] },
          ),
        () => {
          used = true
          return {
            status: 200,
            body: {
              ok: true,
              take: 4,
              from: 3,
              carried: { areas: 0, patches: 2 },
              behind: [],
              accepted: false,
            },
          }
        },
        () => ({}),
        true,
        { width: 1024, height: 576 },
        { row: () => (used ? { chosen: chosenOf(true, 4), patches } : {}), onRemake },
      )
    }

    it('says so under the green line, and offers to make them again', async () => {
      let asked = 0
      const { host } = await after(
        [patchOf('Bread taken', { paintedEarlier: 3 }), patchOf('Fire out', { paintedEarlier: 3 })],
        () => asked++,
      )
      await choose(host, 1)
      await settle()
      expect(text(host.querySelector('[role=status] .line-warn'))).toBe(
        'They were painted on Take 3, so their own colours may not match the new picture.',
      )
      await act(async () => button(host, 'Make them again…')!.click())
      expect(asked).toBe(1)
    })

    it('names only those counted', async () => {
      const { host } = await after([
        patchOf('Bread taken', { paintedEarlier: 3 }),
        patchOf('Fire out'),
      ])
      await choose(host, 1)
      await settle()
      expect(text(host.querySelector('[role=status] .line-warn'))).toBe(
        'Bread taken was painted on Take 3, so its own colours may not match the new picture.',
      )
      expect(button(host, 'Make it again…')).not.toBeUndefined()
    })

    it('says nothing more when no patch is counted', async () => {
      const { host } = await after([patchOf('Bread taken'), patchOf('Fire out')])
      await choose(host, 1)
      await settle()
      expect(host.querySelector('[role=status] .line-warn')).toBeNull()
      expect(button(host, 'Make them again…')).toBeUndefined()
    })
  })

  it('uses one at once, says what came along, empties the words, and Close puts the line away', async () => {
    const { host, sent } = await render(ready, {
      status: 200,
      body: {
        ok: true,
        take: 4,
        from: 3,
        carried: { areas: 3, patches: 1 },
        behind: [],
        actStyleChange: null,
        accepted: false,
      },
    })
    await type(wordsBox(host), 'leftover words')
    await choose(host, 1)
    await settle()
    expect(sent.filter((s) => s.path.endsWith('/use'))).toEqual([
      { method: 'POST', path: '/api/images/inn/fine-tunes/use', body: { n: 2 } },
    ])
    expect(text(host.querySelector('[role=status]'))).toBe(
      'Take 4 is in the game now. Its 3 named areas and 1 chosen patch came along from Take 3. Close',
    )
    expect(wordsBox(host).value).toBe('')
    expect(document.activeElement).not.toBe(wordsBox(host))
    await act(async () => button(host, 'Close')!.click())
    expect(host.querySelector('[role=status]')).toBeNull()
  })

  it('keeps the came-along line on the new take, and puts it away when another take is chosen', async () => {
    let served = ready()
    const { host, client } = await render(() => served, {
      status: 200,
      body: {
        ok: true,
        take: 4,
        from: 3,
        carried: { areas: 3, patches: 1 },
        behind: [],
        actStyleChange: null,
        accepted: false,
      },
    })
    await choose(host, 1)
    await settle()
    const follow = async (n: number) => {
      served = view({ picture: { kind: 'take', n, width: 1024, height: 576 } })
      await act(async () => {
        await client.invalidateQueries({ queryKey: ['image-fine-tunes', 'inn'] })
      })
      await settle()
    }
    await follow(4)
    expect(host.querySelector('[role=status]')).not.toBeNull()
    await follow(2)
    expect(host.querySelector('[role=status]')).toBeNull()
    await follow(3)
    expect(host.querySelector('[role=status]')).toBeNull()
  })

  it('says why when a use is refused, and keeps the fine-tunes', async () => {
    const { host } = await render(ready, {
      status: 409,
      body: { ok: false, message: 'The images lock could not be read.' },
    })
    await choose(host, 1)
    await settle()
    expect(text(host)).toContain('The images lock could not be read.')
    expect(cards(host)).toHaveLength(3)
  })
})

describe('a late click meant for Stop', () => {
  const making = [
    { n: 1, state: 'making' as const, elapsed: 5, expected: 25, model: 'klein' as const },
  ]
  const finish = async (client: {
    invalidateQueries: (o: { queryKey: string[] }) => Promise<void>
  }) => {
    await act(async () => {
      await client.invalidateQueries({ queryKey: ['image-fine-tunes', 'inn'] })
    })
    await settle()
  }
  const JUST = 'Just finished — a moment…'

  it('keeps Choose and Drop off for one second on a card that turns ready, then turns them on', async () => {
    const time = heldClock()
    clock = time.clock
    let served = view({ making })
    const { host, sent, client } = await render(() => served, {
      status: 200,
      body: {
        ok: true,
        take: 4,
        from: 3,
        carried: { areas: 0, patches: 0 },
        behind: [],
        actStyleChange: null,
        accepted: false,
      },
    })
    served = view({ tunes: [tune(1)], making: [] })
    await finish(client)
    const buttons = [button(host, 'Choose C')!, button(host, 'Drop D')!]
    expect(buttons.map(isOff)).toEqual([true, true])
    expect(buttons.map((b) => b.getAttribute('data-why'))).toEqual([JUST, JUST])
    await act(async () => buttons[0]!.click())
    await key(buttons[0]!, 'd')
    expect(sent).toEqual([])
    await time.pass(999)
    expect(buttons.map(isOff)).toEqual([true, true])
    await time.pass(1)
    expect(buttons.map(isOff)).toEqual([false, false])
    await act(async () => buttons[0]!.click())
    await settle()
    expect(sent).toMatchObject([{ path: '/api/images/inn/fine-tunes/use', body: { n: 1 } }])
  })

  it('writes Choose’s key in the accent button’s own ink, not as a faint note', async () => {
    const { host } = await render(() => view({ tunes: [tune(1)], making: [] }))
    const choose = button(host, 'Choose C')!
    expect(choose.classList.contains('btn-primary')).toBe(true)
    expect(choose.querySelector('.faint')).toBeNull()
    expect(choose.querySelector('.btn-key')!.textContent).toBe('C')
  })

  it('gives each card its own second, and leaves cards ready at load on', async () => {
    let served = view({ tunes: [tune(1)], making: [{ ...making[0]!, n: 2 }] })
    const { host, client } = await render(() => served)
    expect(isOff(button(host, 'Choose C')!)).toBe(false)
    served = view({ tunes: [tune(1), tune(2)], making: [] })
    await finish(client)
    // Fine-tune 1 is the one looked at, and was ready at load; Fine-tune 2 has just turned ready.
    expect(isOff(button(host, 'Choose C')!)).toBe(false)
    await act(async () => cards(host)[1]!.querySelector('button')!.click())
    expect(isOff(button(host, 'Choose C')!)).toBe(true)
    await act(async () => cards(host)[0]!.querySelector('button')!.click())
    expect(isOff(button(host, 'Choose C')!)).toBe(false)
  })

  it('turns a card on at its own second', async () => {
    const time = heldClock()
    clock = time.clock
    let served = view({ making: [making[0]!, { ...making[0]!, n: 2 }] })
    const { host, client } = await render(() => served)
    served = view({ tunes: [tune(1)], making: [{ ...making[0]!, n: 2 }] })
    await finish(client)
    await time.pass(400)
    served = view({ tunes: [tune(1), tune(2)], making: [] })
    await finish(client)
    const chooseOff = () => isOff(button(host, 'Choose C')!)
    await act(async () => cards(host)[1]!.querySelector('button')!.click())
    expect(chooseOff()).toBe(true)
    await time.pass(600)
    // Card 1's second is over, card 2 finished 400 ms later and is still settling.
    expect(chooseOff()).toBe(true)
    await act(async () => cards(host)[0]!.querySelector('button')!.click())
    expect(chooseOff()).toBe(false)
    await act(async () => cards(host)[1]!.querySelector('button')!.click())
    await time.pass(399)
    expect(chooseOff()).toBe(true)
    await time.pass(1)
    expect(chooseOff()).toBe(false)
  })

  it('does nothing on Enter in the dimmed second', async () => {
    let served = view({ making })
    const { host, sent, client } = await render(() => served)
    served = view({ tunes: [tune(1)], making: [] })
    await finish(client)
    await key(button(host, 'Choose C')!, 'Enter')
    expect(sent).toEqual([])
  })
})

/** An image's takes, as the page reads them: `chain` lists [n, fine-tuned from, words]. */
const takesView = (
  chosen: number | null,
  chain: [number, number | null | undefined, string?][],
  { lockUnread, ...over }: Record<string, unknown> = {},
) => ({
  ok: true,
  chosen: chosenOf(!lockUnread, chosen),
  generator: { ok: true },
  projectModel: 'klein',
  models: [],
  making: [],
  failed: [],
  lookError: null,
  takes: chain.map(([n, from, words]) => ({
    n,
    width: 1024,
    height: 576,
    model: 'klein',
    earlier: false,
    isNew: false,
    look: 'ready',
    cropped: false,
    ...(from !== undefined ? { fineTunedFrom: { take: from, words: words ?? '' } } : {}),
  })),
  ...over,
})
/** Opens the History popover when it is closed. */
const openHistory = async (host: Element) => {
  if (!host.querySelector('.history-popover'))
    await act(async () => host.querySelector<HTMLButtonElement>('.history-button')!.click())
}
const steps = (host: Element) =>
  [...host.querySelectorAll('.history-step')].map((step) => text(step))
const CHAIN: [number, number | null | undefined, string?][] = [
  [3, undefined],
  [7, 3, 'Add a rowing boat by the pier'],
  [8, 7, 'Light the lighthouse lamp'],
]

describe('the screen: Choose, the count and the keys', () => {
  const ready = () =>
    view({
      picture: { kind: 'take', n: 8, width: 1024, height: 576 },
      tunes: [tune(1), tune(2, { isNew: true })],
    })

  it('has Choose, Drop and Before / after under the picture, and no Use this', async () => {
    const { host } = await render(ready)
    expect(button(host, 'Use this')).toBeUndefined()
    expect(button(host, 'Choose C')).toBeDefined()
    expect(button(host, 'Drop D')).toBeDefined()
    expect(button(host, 'Before / after S')).toBeDefined()
    expect(text(host.querySelector('.fine-strip'))).toContain('Fine-tunes')
  })

  it('counts 1 to 10, starting at 4, and says so on the button', async () => {
    const { host } = await render(() => view())
    expect(host.querySelectorAll('select.takes-count option')).toHaveLength(10)
    expect(host.querySelector<HTMLSelectElement>('select.takes-count')!.value).toBe('4')
    expect(button(host, 'Make 4 fine-tunes')).toBeDefined()
    await type(wordsBox(host), 'Add a cat')
    await act(async () => button(host, 'Make 4 fine-tunes')!.click())
  })

  it('writes the hint and the heading "What to change"', async () => {
    const { host } = await render(() => view())
    expect(text(host)).toContain(
      'Drag on the picture to change only part of it, or mark the whole picture ⌘A . With no mark the whole picture is painted again.',
    )
    expect(text(host)).toContain('What to change')
  })

  it('chooses with C and drops with D, S flicks, ← → step, with focus anywhere', async () => {
    const { host, sent } = await render(ready, {
      status: 200,
      body: {
        ok: true,
        take: 9,
        from: 8,
        carried: { areas: 0, patches: 0 },
        behind: [],
        actStyleChange: null,
        accepted: false,
      },
    })
    await settle()
    await key(document.body, 'ArrowLeft')
    expect(host.querySelector('img.patch-over')?.getAttribute('src')).toBe(
      '/api/images/inn/fine-tunes/1',
    )
    await key(document.body, 's')
    expect(host.querySelector('img.patch-over')).toBeNull()
    await key(document.body, 's')
    await key(document.body, 'c')
    await settle()
    expect(sent.filter((s) => s.path.endsWith('/use'))).toEqual([
      { method: 'POST', path: '/api/images/inn/fine-tunes/use', body: { n: 1 } },
    ])
    await key(document.body, 'd')
    expect(sent.at(-1)).toMatchObject({ method: 'DELETE', path: '/api/images/inn/fine-tunes/2' })
  })

  it('undoes with Z right after a choose, without clicking out of the words box', async () => {
    const { host, sent } = await render(
      ready,
      {
        status: 200,
        body: {
          ok: true,
          take: 9,
          from: 8,
          carried: { areas: 0, patches: 0 },
          behind: [],
          actStyleChange: null,
          accepted: false,
        },
      },
      () => takesView(8, CHAIN),
    )
    await settle()
    await key(document.body, 'c')
    await settle()
    expect(document.activeElement).not.toBe(wordsBox(host))
    await key(document.activeElement ?? document.body, 'z')
    await settle()
    expect(sent.filter((s) => s.path === '/api/images/inn/choose')).toEqual([
      { method: 'POST', path: '/api/images/inn/choose', body: { n: 7 } },
    ])
  })

  it('hears no key while its tab is not the open one', async () => {
    const { sent } = await render(ready, undefined, undefined, false)
    await key(document.body, 'd')
    await key(document.body, 'c')
    expect(sent.filter((s) => s.method !== 'POST' || !s.path.endsWith('/seen'))).toEqual([])
  })

  it('leaves the keys alone while typing, and with Command held', async () => {
    const { host, sent } = await render(ready)
    await key(wordsBox(host), 'd')
    await act(async () =>
      document.body.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'd', metaKey: true, bubbles: true }),
      ),
    )
    expect(sent.filter((s) => s.method === 'DELETE')).toEqual([])
  })
})

describe('History and Undo', () => {
  const picture = (n: number) => ({ kind: 'take' as const, n, width: 1024, height: 576 })

  it('lists the chain oldest first as a line of steps, the one in the game marked', async () => {
    const { host } = await render(
      () => view({ picture: picture(8) }),
      undefined,
      () => takesView(8, CHAIN),
    )
    expect(text(host.querySelector('.history-button'))).toBe('History (3) ▾')
    expect(host.querySelector('.history-popover')).toBeNull()
    await openHistory(host)
    expect(text(host.querySelector('.history-button'))).toBe('History (3) ▴')
    expect(steps(host)).toEqual([
      'Take 3 · made from the prompt',
      'Take 7 · “Add a rowing boat by the pier”',
      'Take 8 · in the game · “Light the lighthouse lamp”',
    ])
    expect(host.querySelector('.history-step[data-now="true"]')).not.toBeNull()
    expect(button(host, 'Undo: back to Take 7 Z')).toBeDefined()
  })

  it('chooses the earlier take with Undo and with Z, as an ordinary choose', async () => {
    const { host, sent } = await render(
      () => view({ picture: picture(8) }),
      undefined,
      () => takesView(8, CHAIN),
    )
    await act(async () => button(host, 'Undo: back to Take 7 Z')!.click())
    await settle()
    expect(sent).toEqual([{ method: 'POST', path: '/api/images/inn/choose', body: { n: 7 } }])
    await key(document.body, 'z')
    await settle()
    expect(sent[1]).toEqual({ method: 'POST', path: '/api/images/inn/choose', body: { n: 7 } })
  })

  it('puts the came-along line away when Undo chooses another take', async () => {
    let served = view({ picture: picture(3), tunes: [tune(1)] })
    let chosen = 3
    const { host, client } = await render(
      () => served,
      {
        status: 200,
        body: {
          ok: true,
          take: 4,
          from: 3,
          carried: { areas: 0, patches: 0 },
          behind: [],
          actStyleChange: null,
          accepted: false,
        },
      },
      () =>
        takesView(chosen, [
          [3, undefined],
          [4, 3, 'Put a loaf on the table'],
        ]),
    )
    await choose(host, 0)
    await settle()
    expect(text(host.querySelector('[role=status]'))).toContain('Take 4 is in the game now.')
    served = view({ picture: picture(4), tunes: [tune(1)] })
    chosen = 4
    await act(async () => {
      await client.invalidateQueries()
    })
    await settle()
    served = view({ picture: picture(3), tunes: [tune(1)] })
    chosen = 3
    await act(async () => button(host, 'Undo: back to Take 3 Z')!.click())
    await settle()
    expect(host.querySelector('[role=status]')).toBeNull()
  })

  it('names no stale take after C chooses and Z undoes, the views following the server', async () => {
    let chosen = 1
    const { host, sent } = await render(
      () => view({ picture: picture(chosen), tunes: [tune(1)] }),
      {
        status: 200,
        body: {
          ok: true,
          take: 6,
          from: 1,
          carried: { areas: 0, patches: 0 },
          behind: [],
          actStyleChange: null,
          accepted: false,
        },
      },
      () =>
        takesView(chosen, [
          [1, undefined],
          [6, 1, 'Add a cat'],
        ]),
    )
    // Look at fine-tune 1, then choose it with C rather than the Choose button.
    await act(async () => cards(host)[0]!.querySelector('button')!.click())
    chosen = 6
    await key(document.body, 'c')
    await settle()
    expect(text(host.querySelector('[role=status]'))).toContain('Take 6 is in the game now.')
    chosen = 1
    await key(document.body, 'z')
    await settle()
    expect(sent[1]).toEqual({ method: 'POST', path: '/api/images/inn/choose', body: { n: 1 } })
    await openHistory(host)
    expect(steps(host)[0]).toContain('Take 1 · in the game')
    expect(text(host.querySelector('[role=status]'))).not.toContain('Take 6 is in the game now.')
  })

  it('puts the came-along line away when the source take is chosen elsewhere, after the new take was shown', async () => {
    let served = view({ picture: picture(3), tunes: [tune(1)] })
    const { host, client } = await render(() => served, {
      status: 200,
      body: {
        ok: true,
        take: 4,
        from: 3,
        carried: { areas: 0, patches: 0 },
        behind: [],
        actStyleChange: null,
        accepted: false,
      },
    })
    await choose(host, 0)
    await settle()
    const follow = async (n: number) => {
      served = view({ picture: picture(n), tunes: [tune(1)] })
      await act(async () => {
        await client.invalidateQueries({ queryKey: ['image-fine-tunes', 'inn'] })
      })
      await settle()
    }
    await follow(4)
    expect(host.querySelector('[role=status]')).not.toBeNull()
    await follow(3)
    expect(host.querySelector('[role=status]')).toBeNull()
  })

  it('keeps the steps after the one in the game, dimmed, and clicking one chooses it', async () => {
    const { host, sent } = await render(
      () => view({ picture: picture(7) }),
      undefined,
      () => takesView(7, CHAIN),
    )
    await openHistory(host)
    const later = host.querySelectorAll<HTMLElement>('.history-step')[2]!
    expect(later.dataset.after).toBe('true')
    await act(async () => later.querySelector('button')!.click())
    await settle()
    expect(sent[0]).toMatchObject({ path: '/api/images/inn/choose', body: { n: 8 } })
  })

  it('has one step and no Undo for a take made from the prompt', async () => {
    const { host } = await render(
      () => view({ picture: picture(3) }),
      undefined,
      () => takesView(3, [[3, undefined]]),
    )
    expect(text(host.querySelector('.history-button'))).toBe('History (1) ▾')
    await openHistory(host)
    expect(steps(host)).toEqual(['Take 3 · in the game · made from the prompt'])
    expect(button(host, 'Undo: back to Take 3 Z')).toBeUndefined()
    expect(text(host)).not.toContain('Undo')
  })

  it('shows the game’s own image as its one step when no take is chosen', async () => {
    const { host } = await render(
      () => view({ picture: { kind: 'game', width: 1024, height: 576 } }),
      undefined,
      () => takesView(null, [[1, undefined]]),
    )
    await openHistory(host)
    expect(steps(host)).toEqual(["The game's own image"])
  })

  it('turns the steps and Undo off while the style needs fixing, with the reason', async () => {
    const { host, sent } = await render(
      () => view({ picture: picture(8) }),
      undefined,
      () => takesView(8, CHAIN, { lookError: 'The style is broken.' }),
    )
    const undo = button(host, 'Undo: back to Take 7 Z')!
    expect(isOff(undo)).toBe(true)
    expect(undo.getAttribute('data-why')).toBe(
      'The style needs fixing first. Fix it to choose this take.',
    )
    await act(async () => undo.click())
    await key(document.body, 'z')
    expect(sent).toEqual([])
  })

  it('says nothing yet while the takes do not have the chosen take', async () => {
    const { host } = await render(
      () => view({ picture: picture(9) }),
      undefined,
      () => takesView(8, CHAIN),
    )
    expect(host.querySelector('.history-button')).toBeNull()
    expect(text(host)).not.toContain("The game's own image")
  })

  it('turns Choose, the steps and Undo off with the lock unreadable, with its reason', async () => {
    const { host, sent } = await render(
      () => view({ picture: picture(8), tunes: [tune(1)] }),
      undefined,
      () => takesView(8, CHAIN, { lockUnread: true }),
    )
    await act(async () => await new Promise((r) => setTimeout(r, 50)))
    const off = [button(host, 'Choose C')!, button(host, 'Undo: back to Take 7 Z')!]
    expect(off.map(isOff)).toEqual([true, true])
    expect(off[1]!.getAttribute('data-why')).toBe(IMAGES_LOCK_WHY)
    await act(async () => off[1]!.click())
    await key(document.body, 'z')
    await key(document.body, 'c')
    expect(sent).toEqual([])
  })

  it('turns the steps off while a choose is being saved', async () => {
    const { host, sent } = await render(
      () => view({ picture: picture(8) }),
      undefined,
      () => takesView(8, CHAIN),
    )
    // The save of the first choose does not answer until it is let go.
    const fast = globalThis.fetch
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    globalThis.fetch = (async (path: string, init?: RequestInit) => {
      if (init?.method === 'POST') await held
      return fast(path, init)
    }) as typeof fetch
    await act(async () => button(host, 'Undo: back to Take 7 Z')!.click())
    await key(document.body, 'z')
    await act(async () => button(host, 'Undo: back to Take 7 Z')!.click())
    release()
    await settle()
    expect(sent.filter((s) => s.path.endsWith('/choose'))).toHaveLength(1)
  })

  it('chooses a step from the popover, which then closes with focus on the button', async () => {
    const { host, sent } = await render(
      () => view({ picture: picture(8) }),
      undefined,
      () => takesView(8, CHAIN),
    )
    await openHistory(host)
    expect(document.activeElement?.closest('.history-step')?.getAttribute('data-now')).toBe('true')
    await act(async () => host.querySelector<HTMLElement>('.history-pick')!.click())
    await settle()
    expect(sent[0]).toMatchObject({ path: '/api/images/inn/choose', body: { n: 3 } })
    expect(host.querySelector('.history-popover')).toBeNull()
    expect(document.activeElement).toBe(host.querySelector('.history-button'))
  })

  it('shows no History while the steps are not known, and the same words as before in Undo', async () => {
    const { host } = await render(() => view({ picture: picture(8) }))
    expect(host.querySelector('.history-button')).toBeNull()
    expect(text(host)).not.toContain('Undo')
  })

  it('moves focus without scrolling the page after Make and after Drop', async () => {
    const { host } = await render(() => view({ tunes: [tune(1), tune(2)] }))
    const quiet: unknown[] = []
    const focus = HTMLElement.prototype.focus
    HTMLElement.prototype.focus = function (options?: FocusOptions) {
      quiet.push(options?.preventScroll)
      focus.call(this, options)
    }
    try {
      await type(wordsBox(host), 'Add a cat')
      await act(async () => button(host, 'Make 4 fine-tunes')!.click())
      await settle()
      expect(quiet.length).toBeGreaterThan(0)
      expect(quiet.every((q) => q === true)).toBe(true)
      quiet.length = 0
      await act(async () => button(host, 'Drop D')!.click())
      await settle()
      expect(quiet.length).toBeGreaterThan(0)
      expect(quiet.every((q) => q === true)).toBe(true)
    } finally {
      HTMLElement.prototype.focus = focus
    }
  })

  it('turns the steps in the popover off with the reason while the style needs fixing or the lock is unreadable', async () => {
    for (const [over, why] of [
      [
        { lookError: 'The style is broken.' },
        'The style needs fixing first. Fix it to choose this take.',
      ],
      [{ lockUnread: true }, IMAGES_LOCK_WHY],
    ] as const) {
      const { host } = await render(
        () => view({ picture: picture(8) }),
        undefined,
        () => takesView(8, CHAIN, over),
      )
      await openHistory(host)
      const picks = [...host.querySelectorAll<HTMLElement>('.history-pick')]
      expect(picks.length).toBe(2)
      expect(picks.every(isOff)).toBe(true)
      expect(picks.every((p) => p.getAttribute('data-why') === why)).toBe(true)
    }
  })
})

describe('a fine-tune action while the studio is stopped', () => {
  const stopped = 'The studio is not running. Start content-studio again in the terminal.'
  const stopStudio = () => {
    globalThis.fetch = (async () => {
      throw new TypeError('Failed to fetch')
    }) as unknown as typeof fetch
  }
  const errors = (host: Element) => [...host.querySelectorAll('.adopt-error')].map((e) => text(e))
  const ready = () => view({ tunes: [tune(1), tune(2)] })

  it('says so after Make', async () => {
    const { host } = await render(() => view())
    await type(wordsBox(host), 'Add a black cat')
    stopStudio()
    await act(async () => button(host, 'Make 4 fine-tunes')!.click())
    await settle()
    expect(errors(host)).toEqual([stopped])
  })

  it('says so after a Stop', async () => {
    const { host } = await render(() =>
      view({ making: [{ n: 1, state: 'making', elapsed: 5, expected: 25, model: 'klein' }] }),
    )
    stopStudio()
    await act(async () => button(host, 'Stop')!.click())
    await settle()
    expect(errors(host)).toEqual([stopped])
  })

  it('says so after a Drop', async () => {
    const { host } = await render(ready)
    const pick = cards(host)[0]!.querySelector('button')!
    await act(async () => pick.click())
    stopStudio()
    await key(pick, 'd')
    await settle()
    expect(errors(host)).toEqual([stopped])
  })

  it('keeps looking at the fine-tune whose Drop could not be sent', async () => {
    const { host } = await render(ready)
    const pick = cards(host)[0]!.querySelector('button')!
    await act(async () => pick.click())
    stopStudio()
    await key(pick, 'd')
    await settle()
    expect(cards(host)[0]!.dataset.marked).toBe('true')
    // The card came back as a new one.
    expect(document.activeElement).toBe(cards(host)[0]!.querySelector('button'))
  })

  it('keeps looking at the fine-tune whose Drop the studio refused', async () => {
    const { host } = await render(ready, {
      status: 409,
      body: { ok: false, message: 'Not that one.' },
    })
    const pick = cards(host)[0]!.querySelector('button')!
    await act(async () => pick.click())
    await key(pick, 'd')
    await settle()
    expect(cards(host)[0]!.dataset.marked).toBe('true')
    expect(errors(host)).toEqual(['Not that one.'])
    // The card came back as a new one.
    expect(document.activeElement).toBe(cards(host)[0]!.querySelector('button'))
  })

  it('says so after a Use', async () => {
    const { host } = await render(ready)
    stopStudio()
    await choose(host, 0)
    await settle()
    expect(errors(host)).toEqual([stopped])
  })
})

describe('the Fine-tune tab’s picture in full screen (as-zz1t)', () => {
  const full = async () => {
    const screen = fakeFullScreen()
    cleanups.push(screen.restore)
    const press = (name: string) => key(document.body, name)
    await press('f')
    const overlay = () => document.querySelector('.look-full')
    const pictures = () =>
      [...(overlay()?.querySelectorAll('img') ?? [])].map((i) => i.getAttribute('src'))
    const name = () => overlay()?.querySelector('.look-full-name')?.textContent ?? null
    return { press, overlay, pictures, name }
  }

  it('lists F before Before / after, and lays the fine-tune over its picture with the mark', async () => {
    const { host, sent } = await render(() => view({ tunes: [tune(1), tune(2)] }))
    expect(text(host.querySelector('.fine-buttons'))).toStartWith('F full screen Before / after')
    await drag(stageOf(host), [10, 10], [500, 300])
    const screen = await full()
    expect(screen.pictures()).toEqual(['/api/images/inn/takes/3', '/api/images/inn/fine-tunes/2'])
    expect(screen.overlay()!.querySelector('.patch-mark')).not.toBeNull()
    expect(screen.name()).toBe('Fine-tune 2')
    await screen.press('ArrowLeft')
    expect(screen.name()).toBe('Fine-tune 1')
    expect(screen.pictures()[1]).toBe('/api/images/inn/fine-tunes/1')
    await screen.press('c')
    await screen.press('d')
    await screen.press('z')
    expect(screen.pictures()).toHaveLength(2)
    expect(sent.filter((s) => s.path.endsWith('/use'))).toEqual([])
    await screen.press('Escape')
    expect(cards(host)[0]!.dataset.marked).toBe('true')
  })

  it('gives the focus back to the card stepped to, not the one it was on (as-solo)', async () => {
    const { host } = await render(() => view({ tunes: [tune(1), tune(2)] }))
    const picks = () => cards(host).map((c) => c.querySelector('button')!)
    picks()[1]!.focus()
    const screen = await full()
    await screen.press('ArrowLeft')
    await screen.press('Escape')
    expect(document.activeElement).toBe(picks()[0]!)
  })

  it('switches between before and after on S, naming it each time (as-o7g9)', async () => {
    const { host } = await render(() => view({ tunes: [tune(2)] }))
    const screen = await full()
    await screen.press('s')
    expect(screen.pictures()).toEqual(['/api/images/inn/takes/3'])
    expect(screen.name()).toBe('Fine-tune 2 · before')
    await screen.press('s')
    expect(screen.pictures()).toHaveLength(2)
    expect(screen.name()).toBe('Fine-tune 2')
    await screen.press('s')
    await screen.press('Escape')
    expect(text(host.querySelector('[aria-pressed]'))).toContain('Before / after')
    expect(host.querySelector('[aria-pressed="false"]')).not.toBeNull()
  })

  it('does nothing on S with no fine-tune made (as-o7g9)', async () => {
    await render(() => view({ tunes: [] }))
    const screen = await full()
    await screen.press('s')
    expect(screen.pictures()).toHaveLength(1)
    expect(screen.name()).toBe('Take 3')
  })

  it('says it is showing the picture before the fine-tune', async () => {
    await render(() => view({ tunes: [tune(2)] }))
    await key(document.body, 's')
    const screen = await full()
    expect(screen.pictures()).toEqual(['/api/images/inn/takes/3'])
    expect(screen.name()).toBe('Fine-tune 2 · before')
  })

  it.each([
    [{ kind: 'take' as const, n: 4, width: 1024, height: 576 }, 'Take 4'],
    [{ kind: 'game' as const, width: 1024, height: 576 }, 'The game’s own image'],
  ])('shows the picture in the game while none is made: %o', async (picture, name) => {
    await render(() => view({ picture }))
    const screen = await full()
    expect(screen.pictures()).toHaveLength(1)
    expect(screen.name()).toBe(name.replace('’', "'"))
  })

  it('does nothing, and does not list F, with no picture', async () => {
    const { host } = await render(() => view({ picture: { kind: 'none' } }))
    const screen = await full()
    expect(screen.overlay()).toBeNull()
    expect(text(host)).not.toContain('full screen')
  })
})

describe('choosing a fine-tune while others are being made (as-bypv)', () => {
  const making = (n: number) => ({
    n,
    state: 'waiting' as const,
    elapsed: 0,
    expected: 30,
    model: 'klein' as const,
  })
  const question = (host: Element) => host.querySelector('[role="alertdialog"]')
  const used = { status: 200, body: { ok: false, message: 'no' } }
  const three = () => view({ tunes: [tune(1), tune(2)], making: [making(3), making(4)] })

  it('asks in place of the Drop and Choose row, with the safe button focused', async () => {
    const { host, sent } = await render(three, used)
    await act(async () => button(host, 'Choose C')!.click())
    await settle()
    expect(text(question(host))).toContain('Choose Fine-tune 2 now?')
    expect(text(question(host))).toContain(
      'Fine-tunes 3 and 4 are still being made. They will be stopped and lost. Fine-tune 1 goes too: choosing one clears the others.',
    )
    expect(button(host, 'Choose C')).toBeUndefined()
    expect(document.activeElement).toBe(button(host, 'Keep making them')!)
    for (const name of ['c', 'd', 'z']) await key(document.body, name)
    expect(sent.filter((s) => !s.path.endsWith('/seen'))).toEqual([])
  })

  it('goes back on Esc with focus on Choose, and nothing is sent', async () => {
    const { host, sent } = await render(three, used)
    await key(document.body, 'c')
    await settle()
    await key(document.body, 'Escape')
    await settle()
    expect(question(host)).toBeNull()
    expect(document.activeElement).toBe(button(host, 'Choose C')!)
    expect(sent.filter((s) => s.path.endsWith('/use'))).toEqual([])
  })

  it('chooses on agreeing', async () => {
    const { host, sent } = await render(three, used)
    await act(async () => button(host, 'Choose C')!.click())
    await act(async () => button(host, 'Choose Fine-tune 2')!.click())
    await settle()
    expect(sent.find((s) => s.path.endsWith('/use'))?.body).toEqual({ n: 2 })
    expect(question(host)).toBeNull()
  })

  it('follows those that finish while it is open', async () => {
    let now = three()
    const { host, client } = await render(() => now, used)
    await act(async () => button(host, 'Choose C')!.click())
    now = view({ tunes: [tune(1), tune(2), tune(3)], making: [making(4)] })
    await act(async () => client.invalidateQueries())
    await settle()
    expect(text(question(host))).toContain(
      'Fine-tune 4 is still being made. It will be stopped and lost. Fine-tunes 1 and 3 go too',
    )
    now = view({ tunes: [tune(1), tune(2), tune(3), tune(4)] })
    await act(async () => client.invalidateQueries())
    await settle()
    expect(text(question(host))).toContain(
      'Fine-tunes 3 and 4 are finished now. They will be lost.',
    )
    expect(button(host, 'Keep them')).toBeDefined()
  })

  it('asks nothing with none being made', async () => {
    const { host, sent } = await render(() => view({ tunes: [tune(1)] }), used)
    await act(async () => button(host, 'Choose C')!.click())
    await settle()
    expect(question(host)).toBeNull()
    expect(sent.find((s) => s.path.endsWith('/use'))).toBeDefined()
  })
})

describe('while a fine-tune is put in the game (as-bypv)', () => {
  const why = 'Fine-tune 1 is being put in the game. Wait for it to finish.'
  const reason = (element: Element | undefined) => element?.getAttribute('data-why')

  it('turns off what would change the image, with the reason, and leaves looking and writing', async () => {
    const { host, sent } = await render(
      () => view({ tunes: [tune(1), tune(2)] }),
      undefined,
      undefined,
      undefined,
      undefined,
      { busy: () => why },
    )
    await type(wordsBox(host), 'Add a lamp')
    for (const name of ['Make 4 fine-tunes', 'Choose C', 'Drop D'])
      expect([name, reason(button(host, name))]).toEqual([name, why])
    expect(reason(host.querySelector('select.takes-count') ?? undefined)).toBe(why)
    expect(isOff(button(host, 'Before / after S')!)).toBe(false)
    for (const name of ['c', 'd', 'z']) await key(document.body, name)
    expect(sent.filter((s) => !s.path.endsWith('/seen'))).toEqual([])
  })

  const answer = {
    ok: true as const,
    take: 4,
    from: 3,
    carried: { areas: 0, patches: 0 },
    behind: [],
    behindChanges: [],
    actStyleChange: null,
    actName: '',
    actStyleNames: null,
    accepted: false,
  }

  it('shows the green line to a page that watched it, though it did not ask', async () => {
    let now = view({ using: { id: 'a', n: 1, step: { kind: 'size' } } })
    const { host, client } = await render(() => now)
    expect(host.querySelector('.came-notice')).toBeNull()
    now = view({
      picture: { kind: 'take', n: 4, width: 1024, height: 576 },
      used: { id: 'a', from: 'take-3', answer },
    })
    await act(async () => client.invalidateQueries())
    await settle()
    expect(text(host.querySelector('.came-notice'))).toContain('Take 4 is in the game now.')
  })

  it('never says a picture of a list of no act is in the game (as-6v26)', async () => {
    let now = view({ using: { id: 'a', n: 1, step: { kind: 'size' } } })
    const { host, client } = await render(
      () => now,
      undefined,
      () =>
        takesView(4, [
          [3, undefined],
          [4, 3, 'Light the lamp'],
        ]),
      undefined,
      undefined,
      { ownList: true },
    )
    now = view({
      picture: { kind: 'take', n: 4, width: 1024, height: 576 },
      used: { id: 'a', from: 'take-3', answer },
    })
    await act(async () => client.invalidateQueries())
    await settle()
    expect(text(host.querySelector('.came-notice'))).toContain('Take 4 is chosen now.')
    await openHistory(host)
    expect(steps(host)[1]).toBe('Take 4 · chosen · “Light the lamp”')
    expect(host.textContent).not.toContain('in the game')
  })

  it('keeps the words written after Choose, and clears those that were there', async () => {
    for (const touched of [false, true]) {
      let release = () => {}
      const held = new Promise<void>((resolve) => (release = resolve))
      const { host } = await render(() => view({ tunes: [tune(1)] }))
      const served = globalThis.fetch
      globalThis.fetch = (async (path: string, init?: RequestInit) => {
        if (!String(path).endsWith('/use')) return served(path, init)
        await held
        return Response.json(answer)
      }) as unknown as typeof fetch
      await type(wordsBox(host), 'Add a lamp')
      await act(async () => button(host, 'Choose C')!.click())
      if (touched) await type(wordsBox(host), 'Add two lamps')
      release()
      await settle()
      expect(wordsBox(host).value).toBe(touched ? 'Add two lamps' : '')
    }
  })

  it('gives the green line once, so a late read of the put leaves Undo accept undone', async () => {
    const using = view({ using: { id: 'a', n: 1, step: { kind: 'size' } } })
    const done = view({
      picture: { kind: 'take', n: 4, width: 1024, height: 576 },
      used: {
        id: 'a',
        from: 'take-3',
        answer: { ...answer, accepted: true, behind: ['the words'] },
      },
    })
    let now = using
    const { host, client } = await render(() => now, { status: 200, body: { ok: true } })
    const read = async (next: typeof now) => {
      now = next
      await act(async () => client.invalidateQueries())
      await settle()
    }
    await read(done)
    await act(async () => button(host, 'Undo accept')!.click())
    await settle()
    expect(button(host, 'Undo accept')).toBeUndefined()
    await read(using)
    await read(done)
    expect(button(host, 'Undo accept')).toBeUndefined()
  })
})

describe('the big picture’s caption (as-pann)', () => {
  it('speaks of the game for an act’s picture, and not for one of a list of no act', () => {
    const take = { kind: 'take', n: 2 } as Parameters<typeof pictureCaption>[1]
    expect(pictureCaption({}, take)).toBe('Take 2 — the picture in the game now')
    expect(pictureCaption({ ownList: true }, take)).toBe('Take 2 — the chosen picture now')
  })
})

describe('fine-tunes that look like another image (as-10n5)', () => {
  const groups: CopyGroup[] = [
    {
      id: 'a',
      title: 'Act I',
      images: [
        { id: 'hut', title: 'Hut', take: 2, size: '64 × 64', cropped: false, scaled: false },
        { id: 'cat', title: 'Patches', take: 5, size: '64 × 64', cropped: false, scaled: false },
      ],
    },
  ]
  const ready: PatchLike = { image: 'cat', title: 'Patches', state: 'ready', take: 5 }
  const LINK = 'Make it look like another image…'
  const dialog = () => document.querySelector('[role="dialog"]')
  const named = (name: string) =>
    [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === name)!
  const click = async (el: Element) => {
    await act(async () => void (el as HTMLElement).click())
    await settle()
  }
  const panel = (
    current: () => FineTunesView = () => view(),
    like: () => PatchLike = () => ready,
    posted?: PostedAnswer,
  ) => render(current, posted, undefined, true, undefined, { groups, like })
  /** Picks Patches in the window. */
  const pick = async (host: Element) => {
    await click(button(host, LINK)!)
    await click(dialog()!.querySelector('[data-image="cat"]')!)
    await click(named('Use this image'))
  }

  it('offers the link under the words, above the line about marking', async () => {
    const { host } = await panel()
    const column = [...host.querySelector('.fine-words')!.children].map((c) => text(c))
    expect(column[1]).toBe(LINK)
    expect(column[2]).toContain('Drag on the picture')
  })

  it('greys the link with the reason when no other image has a picture', async () => {
    const { host } = await render(() => view(), undefined, undefined, true, undefined, {
      groups: [],
    })
    expect(isOff(button(host, LINK)!)).toBe(true)
    expect(text(host.querySelector('.patch-like'))).toContain('No other image has a picture yet.')
  })

  it('opens the window with its own title, first group and foot', async () => {
    const { host } = await panel()
    await type(wordsBox(host), 'Make the cat by the fountain Patches.')
    await click(button(host, LINK)!)
    expect(text(dialog())).toContain('What should it look like?')
    expect(text(dialog())).toContain('Named in your words')
    await click(dialog()!.querySelector('[data-image="cat"]')!)
    expect(text(dialog())).toContain(
      'Patches · Take 5: new fine-tunes are painted to look like it.',
    )
  })

  it('shows the pick as a line, and sends it with the make', async () => {
    const { host, sent } = await panel()
    await type(wordsBox(host), 'Change the cat.')
    await pick(host)
    expect(text(host.querySelector('.patch-like'))).toBe(
      'Looks like Patches Take 5, in the game Change… Remove',
    )
    expect(document.activeElement).toBe(button(host, 'Change…')!)
    await click(button(host, 'Make 4 fine-tunes')!)
    expect(sent.at(-1)!.body).toEqual({
      count: 4,
      words: 'Change the cat.',
      area: null,
      model: 'klein',
      like: 'cat',
    })
  })

  it('sends no likeness after Remove, and gives focus to the link', async () => {
    const { host, sent } = await panel()
    await type(wordsBox(host), 'Change the cat.')
    await pick(host)
    await click(button(host, 'Remove')!)
    expect(document.activeElement).toBe(button(host, LINK)!)
    await click(button(host, 'Make 4 fine-tunes')!)
    expect(sent.at(-1)!.body).not.toHaveProperty('like')
  })

  it('greys Qwen Image Edit while an image is picked, and says it moved', async () => {
    const { host } = await panel()
    const menu = () => host.querySelector<HTMLSelectElement>('select.takes-model')!
    await act(async () => {
      menu().value = 'qwen-edit'
      menu().dispatchEvent(new Event('change', { bubbles: true }))
    })
    await pick(host)
    expect(menu().value).toBe('klein')
    expect(text(host)).toContain('Moved from Qwen Image Edit, which paints from words only.')
    expect(menu().querySelector('option[value="qwen-edit"]')!.hasAttribute('disabled')).toBe(true)
    // Under the menu's row, giving the column no width, so the words box keeps its own (as-8ouf).
    const line = host.querySelector('.patch-moved')!
    expect(line.previousElementSibling).toBe(menu().closest('.fine-controls'))
    expect(line.parentElement!.className).toBe('fine-side')
    expect(valuesInEveryWindow(line, 'contain').at(-1)).toEndWith(': inline-size')
    expect(valuesInEveryWindow(line, 'text-align').at(-1)).toEndWith(': left')
    await click(button(host, 'Remove')!)
    expect(menu().value).toBe('qwen-edit')
    expect(menu().querySelector('option[value="qwen-edit"]')!.hasAttribute('disabled')).toBe(false)
  })

  it('keeps Make off, with the reason, when the picked image has no picture', async () => {
    const { host } = await panel(
      () => view(),
      () => ({ ...ready, state: 'none', take: null }),
    )
    await type(wordsBox(host), 'Change the cat.')
    await pick(host)
    expect(text(host.querySelector('.patch-like'))).toContain(
      'Patches has no take in the game now. Choose one there, change the image, or remove it.',
    )
    expect(isOff(button(host, 'Make 4 fine-tunes')!)).toBe(true)
    expect(isOff(button(host, 'Change…')!)).toBe(false)
    expect(isOff(button(host, 'Remove')!)).toBe(false)
  })

  it('keeps Change… and Remove off while they are made, with this tab’s words', async () => {
    let making = false
    const { host } = await panel(() =>
      view({
        making: making
          ? [
              {
                n: 1,
                state: 'waiting',
                elapsed: 0,
                expected: 9,
                model: 'klein',
                like: { title: 'Patches' },
              },
            ]
          : [],
      }),
    )
    await type(wordsBox(host), 'Change the cat.')
    await pick(host)
    making = true
    await click(button(host, 'Make 4 fine-tunes')!)
    for (const name of ['Change…', 'Remove']) expect(isOff(button(host, name)!)).toBe(true)
    expect(text(host.querySelector('.fine-strip'))).toContain('like Patches')
  })

  it('says on the cards and over the picture what a fine-tune was made to look like', async () => {
    const like = { image: 'cat', title: 'Patches', take: 5 }
    const { host } = await panel(() =>
      view({
        tunes: [tune(1), tune(2, { like: { ...like, earlier: true } })],
        failed: [
          {
            n: 3,
            message: 'boom',
            words: 'x',
            area: null,
            model: 'klein',
            like: { image: 'cat', title: 'Patches', state: 'none', take: null },
          },
        ],
      }),
    )
    const [first, second] = cards(host)
    expect(text(first!)).not.toContain('like')
    expect(text(second!)).toContain('like Patches · an earlier take of it')
    expect(text(host.querySelector('.fine-caption'))).toContain(
      '· like Patches · Take 5 · an earlier take of it',
    )
    expect(host.querySelector('.fine-caption img')!.getAttribute('src')).toContain('cat')
    const failed = host.querySelector('.fine-strip .errbox')!
    expect(text(failed)).toContain('like Patches')
    expect(isOff(button(failed, 'Try again')!)).toBe(true)
  })

  it('says why the picked image could not be read, on the line and as Make’s reason', async () => {
    const file = 'content-studio/images/lock.json'
    const { host } = await panel(
      () => view(),
      () =>
        ({
          ok: false,
          file,
          problems: [{ file, path: '', message: 'permission denied' }],
        }) as unknown as PatchLike,
    )
    await type(wordsBox(host), 'Change the cat.')
    await pick(host)
    expect(text(host.querySelector('.read-failed-line'))).toBe(
      `Patches could not be read : ${file} : permission denied`,
    )
    // It claims no take of the image, and Remove still works.
    expect(text(host.querySelector('.patch-like-name'))).toBe('Patches')
    const make = button(host, 'Make 4 fine-tunes')!
    expect(isOff(make)).toBe(true)
    await act(async () => make.focus())
    expect(document.body.textContent).toContain('Patches could not be read.')
    expect(isOff(button(host, 'Remove')!)).toBe(false)
  })

  it('rests the tab’s keys while the window is open', async () => {
    const { host, sent } = await panel(() => view({ tunes: [tune(1)] }))
    await click(button(host, LINK)!)
    // A key from outside the window, which keeps its own from the page: focus lost to the page.
    await key(document.body, 'd')
    await key(document.body, 'c')
    await settle()
    expect(sent).toEqual([])
  })

  it('clears the pick with the words when a fine-tune is chosen', async () => {
    const answer = {
      ok: true,
      take: 4,
      from: 3,
      carried: { areas: 0, patches: 0 },
      behind: [],
      behindChanges: [],
      actStyleChange: null,
      actName: 'Act I',
      actStyleNames: null,
      accepted: false,
    }
    const { host } = await panel(
      () => view({ tunes: [tune(1)] }),
      () => ready,
      { status: 200, body: answer },
    )
    await type(wordsBox(host), 'Change the cat.')
    await pick(host)
    await click(button(host, 'Choose C')!)
    expect(wordsBox(host).value).toBe('')
    expect(button(host, LINK)).toBeDefined()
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

describe('a fine-tune dropped with D leaves the page at once (as-6lvp)', () => {
  const ready = () => view({ tunes: [tune(1), tune(2), tune(3)] })
  const names = (host: Element) => cards(host).map((c) => text(c))

  it('goes before the studio has answered, and D on the next one is heard meanwhile', async () => {
    const { host } = await render(ready)
    const held = holdDrops()
    await key(document.body, 'd')
    expect(names(host)).toEqual(['Fine-tune 1', 'Fine-tune 2'])
    expect(text(host)).toContain('with Fine-tune 2 over it')
    await key(document.body, 'd')
    expect(names(host)).toEqual(['Fine-tune 1'])
    expect(held.map((h) => h.path)).toEqual([
      '/api/images/inn/fine-tunes/3',
      '/api/images/inn/fine-tunes/2',
    ])
  })

  it('stays gone while a read made before the deletion was done still lists it', async () => {
    const { host } = await render(ready)
    const held = holdDrops()
    await key(document.body, 'd')
    await key(document.body, 'd')
    await held[0]!.answer(200, { ok: true })
    expect(names(host)).toEqual(['Fine-tune 1'])
  })

  it('comes back, looked at again, with the reason when the deletion is refused', async () => {
    const { host } = await render(ready)
    const held = holdDrops()
    await key(document.body, 'd')
    await held[0]!.answer(409, { ok: false, message: 'That fine-tune is not on the board.' })
    expect(names(host)).toEqual(['Fine-tune 1', 'Fine-tune 2', 'Fine-tune 3'])
    expect(text(host)).toContain('with Fine-tune 3 over it')
    expect(text(host)).toContain('That fine-tune is not on the board.')
  })

  it('says why under the strip it comes back to, not above the picture (as-je02)', async () => {
    const { host } = await render(ready)
    const held = holdDrops()
    await key(document.body, 'd')
    await held[0]!.answer(409, { ok: false, message: 'That fine-tune is not on the board.' })
    const line = host.querySelector('.fine-strip + .drop-failed')!
    expect(text(line)).toBe('That fine-tune is not on the board.')
    expect(line.getAttribute('role')).toBe('alert')
    expect(text(host.querySelector('.fine-band')!)).not.toContain('not on the board')
  })

  it('takes the reason away when more are made (as-je02)', async () => {
    const { host } = await render(ready)
    const held = holdDrops()
    await key(document.body, 'd')
    await held[0]!.answer(409, { ok: false, message: 'Not that one.' })
    await type(host.querySelector('textarea')!, 'Add a dog')
    await act(async () => button(host, 'Make 4 fine-tunes')!.click())
    expect(host.querySelector('.drop-failed')).toBeNull()
  })

  it.each(['Try again', 'Stop'])('takes the reason away on %s (as-je02)', async (press) => {
    const { host } = await render(() =>
      view({
        tunes: [tune(1)],
        making: [{ n: 4, state: 'making', elapsed: 1, expected: 20, model: 'klein' }],
        failed: [{ n: 5, message: 'Out of memory.', words: 'x', area: null, model: 'klein' }],
      }),
    )
    const held = holdDrops()
    await key(document.body, 'd')
    await held[0]!.answer(409, { ok: false, message: 'Not that one.' })
    expect(host.querySelector('.drop-failed')).not.toBeNull()
    const within = press === 'Stop' ? host.querySelector('.patch-make')! : host
    await act(async () => button(within, press)!.click())
    await settle()
    expect(host.querySelector('.drop-failed')).toBeNull()
  })

  it('says under the strip that the request failed (as-je02)', async () => {
    const { host } = await render(ready)
    const held = holdDrops()
    await key(document.body, 'd')
    await held[0]!.answer(500, { error: { file: 'board.json', cause: 'permission denied' } })
    expect(text(host.querySelector('.fine-strip + .drop-failed')!)).toContain(
      'board.json: permission denied',
    )
  })

  it('comes back with the file and the reason when the studio could not write', async () => {
    const { host } = await render(ready)
    const held = holdDrops()
    await key(document.body, 'd')
    await held[0]!.answer(500, { error: { file: 'board.json', cause: 'permission denied' } })
    expect(names(host)).toEqual(['Fine-tune 1', 'Fine-tune 2', 'Fine-tune 3'])
    expect(text(host)).toContain('board.json: permission denied')
  })

  it('says why when an earlier one of two fails after the later was pressed', async () => {
    const { host } = await render(ready)
    const held = holdDrops()
    await key(document.body, 'd')
    await key(document.body, 'd')
    await held[0]!.answer(409, { ok: false, message: 'That fine-tune is not on the board.' })
    await held[1]!.answer(200, { ok: true })
    expect(names(host)).toEqual(['Fine-tune 1', 'Fine-tune 3'])
    // The page stays on what has been looked at since.
    expect(text(host)).toContain('with Fine-tune 1 over it')
    expect(text(host)).toContain('That fine-tune is not on the board.')
  })

  it('has Drop on for the next one while the first is still on its way', async () => {
    const { host } = await render(ready)
    const held = holdDrops()
    await act(async () => button(host, 'Drop D')!.click())
    await act(async () => button(host, 'Drop D')!.click())
    expect(held).toHaveLength(2)
  })

  it('says why the drop was refused, not why an earlier Make was', async () => {
    const { host } = await render(ready, {
      status: 409,
      body: { ok: false, message: 'No room to make more.' },
    })
    await type(host.querySelector('textarea')!, 'Add a dog')
    await act(async () => button(host, 'Make 4 fine-tunes')!.click())
    await settle()
    expect(text(host)).toContain('No room to make more.')
    const held = holdDrops()
    await key(document.body, 'd')
    await held[0]!.answer(409, { ok: false, message: 'That fine-tune is not on the board.' })
    expect(text(host)).toContain('That fine-tune is not on the board.')
  })

  it('keeps Make off until the studio has stopped the only one being made', async () => {
    const { host } = await render(() =>
      view({ making: [{ n: 4, state: 'making', elapsed: 1, expected: 20, model: 'klein' }] }),
    )
    await type(host.querySelector('textarea')!, 'Add a dog')
    holdDrops()
    await act(async () =>
      host.querySelector<HTMLButtonElement>('.patch-thumb-making button')!.click(),
    )
    expect(host.querySelector('.patch-thumb-making')).toBeNull()
    expect(isOff(button(host, 'Make 4 fine-tunes')!)).toBe(true)
  })

  it('leaves the focus in the words box when a drop fails while it is typed in', async () => {
    const { host } = await render(ready)
    const held = holdDrops()
    await key(document.body, 'd')
    const box = host.querySelector('textarea')!
    await act(async () => box.focus())
    await held[0]!.answer(409, { ok: false, message: 'Not that one.' })
    expect(document.activeElement).toBe(box)
  })
  it('still says why a Make on its way was refused, after a drop meanwhile', async () => {
    const { host } = await render(ready)
    const inner = globalThis.fetch
    let refuse = async () => {}
    globalThis.fetch = (async (path: string, init?: RequestInit) => {
      if (init?.method !== 'POST') return inner(path, init)
      return new Promise<Response>((resolve) => {
        refuse = async () => {
          const body = { ok: false, message: 'No room to make more.' }
          await act(async () => resolve(Response.json(body, { status: 409 })))
          await settle()
        }
      })
    }) as unknown as typeof fetch
    await type(host.querySelector('textarea')!, 'Add a dog')
    await act(async () => button(host, 'Make 4 fine-tunes')!.click())
    await settle()
    await key(document.body, 'd')
    expect(isOff(button(host, 'Make 4 fine-tunes')!)).toBe(true)
    await refuse()
    expect(text(host)).toContain('No room to make more.')
  })

  it('lets a later Choose’s refusal stand where an earlier drop’s reason was', async () => {
    const { host } = await render(ready, {
      status: 409,
      body: { ok: false, message: 'Not while it is busy.' },
    })
    const held = holdDrops()
    await key(document.body, 'd')
    await held[0]!.answer(409, { ok: false, message: 'Not that one.' })
    await key(document.body, 'c')
    await settle()
    expect(text(host)).toContain('Not while it is busy.')
  })
})

describe('FineTunePanel on a PC with no uv', () => {
  const why = 'uv is not on the PATH. Setup says what is missing.'
  const heading = "Fine-tunes can't be made yet."
  const message = `${heading} ${why}`

  it('has the red box with Open Setup once, turns Make off, and lists klein alone', async () => {
    const { host } = await render(() =>
      view({
        maker: { ok: false, message, box: { heading, why } },
        models: { 'qwen-edit': 'absent', klein: 'absent' },
        hidden: ['qwen-edit'],
      }),
    )
    const box = host.querySelector('.errbox')!
    expect(box.textContent).toBe(`${heading}${why}Open Setup`)
    expect(box.querySelector('a')!.getAttribute('href')).toBe('#/setup')
    expect(host.textContent!.split(heading)).toHaveLength(2)
    expect(host.querySelector('.takes-missing')).toBeNull()
    expect(host.textContent).not.toContain('Setup says how to download')
    const make = button(host, 'Make 4 fine-tunes')!
    expect(make.getAttribute('aria-disabled')).toBe('true')
    expect(make.getAttribute('data-why')).toBe(message)
    expect(
      [...host.querySelectorAll<HTMLOptionElement>('.edit-model option')].map((o) => o.value),
    ).toEqual(['klein'])
  })

  it("keeps a failed read's box as far from what is under it as the red box", async () => {
    let gone = false
    const { host, client } = await render(() => {
      if (gone) throw new Error('the server went away')
      return view({})
    })
    gone = true
    await act(async () => client.invalidateQueries())
    await settle()
    const box = host.querySelector('.fine-tune > .read-failed')!
    expect(valuesInEveryWindow(box, 'margin-bottom')).toEqual(['.fine-tune > .read-failed: 20px'])
  })

  it('keeps the red box as far from what is under it as the Make tab does', async () => {
    const { host } = await render(() =>
      view({ maker: { ok: false, message, box: { heading, why } } }),
    )
    const box = host.querySelector('.errbox')!
    expect(valuesInEveryWindow(box, 'margin-bottom')).toEqual(['.fine-tune > .errbox: 20px'])
  })
})
