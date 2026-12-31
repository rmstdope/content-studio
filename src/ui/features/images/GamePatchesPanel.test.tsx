import { chosenAmong } from '../../../../test/chosen'
import { chosenOf } from '../../../core/lockRead'
import { CHOSEN_UNPATCHABLE } from '../../../core/chosenPicture'
import { afterAll, afterEach, describe, expect, it } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import type { ImageRow, PatchRow } from '../../../core/images'
import { unregisterDom } from '../../../../test/dom'

// A DOM for this file only: React reads `window` when react-dom loads, so it is imported after.
GlobalRegistrator.register()
const { act, createElement } = await import('react')
const { createRoot } = await import('react-dom/client')
const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
const { GamePatchesPanel } = await import('./GamePatchesPanel')
const { JobOpenProvider } = await import('./ImageJobTabs')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const cleanups: (() => void)[] = []
const realFetch = globalThis.fetch
afterEach(() => {
  cleanups.splice(0).forEach((c) => c())
  globalThis.fetch = realFetch
})
afterAll(unregisterDom)

const patch = (id: string, over: Partial<PatchRow> = {}): PatchRow => ({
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

/** What a test says of the patches' view. */
interface ViewOver {
  lockUnread?: boolean
  patches?: { id: string; takes: { n: number; chosen?: boolean; isNew?: boolean }[] }[]
}

/** Renders the panel for an image with these patches; `answer` is what saving answers. */
async function render(
  patches: PatchRow[],
  answer: { status: number; body: unknown } = { status: 200, body: { ok: true } },
  view: Record<string, unknown> | null = {},
  shape: {
    width?: number
    height?: number
    chosenTake?: number | null
    status?: ImageRow['status']
  } = {},
) {
  const sent: { method: string; path: string; body: unknown }[] = []
  globalThis.fetch = (async (path: string, init?: RequestInit) => {
    // The takes of the patches are PatchWorkbench.test's; here there is nothing to patch on.
    if (path.split('?')[0] === '/api/images/inn/patches') {
      // null: the patches never finish loading
      if (view === null) return new Promise<Response>(() => {})
      if (view.fails) {
        return Response.json({ error: { cause: 'permission denied' } }, { status: 500 })
      }
      const { lockUnread = false, patches: works = [], ...rest } = view as ViewOver
      return Response.json({
        ok: true,
        chosen: chosenOf(!lockUnread, null),
        remake: { earlier: {}, press: null, failedModels: [] },
        maker: { ok: true },
        models: { 'qwen-edit': 'whole', klein: 'whole' },
        patches: works.map((work) => ({ ...work, chosen: chosenAmong(work.takes) })),
        ...rest,
      })
    }
    sent.push({
      method: init?.method ?? 'GET',
      path,
      body: init?.body ? JSON.parse(String(init.body)) : null,
    })
    return Response.json(answer.body, { status: answer.status })
  }) as unknown as typeof fetch
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  /** Draws the page with the Patches tab open or not. */
  const draw = async (open: boolean) => {
    await act(async () => {
      root.render(
        createElement(
          QueryClientProvider,
          { client },
          createElement(
            JobOpenProvider,
            { value: open },
            createElement(GamePatchesPanel, {
              row: {
                id: 'inn',
                patches,
                look: { line: '', key: 'k', error: null },
                ...shape,
                chosen: chosenOf(shape.status !== 'unknown', shape.chosenTake ?? null),
              } as ImageRow,
            }),
          ),
        ),
      )
    })
  }
  await draw(true)
  // The patches' view is loaded after the first render.
  for (let i = 0; i < 3; i++) await act(async () => await new Promise((r) => setTimeout(r, 5)))
  cleanups.push(() => {
    act(() => root.unmount())
    host.remove()
  })
  /** Reads the patches again, after `view` was changed. */
  const reread = async () => {
    await act(async () => void (await client.invalidateQueries()))
    for (let i = 0; i < 3; i++) await act(async () => await new Promise((r) => setTimeout(r, 5)))
  }
  return { host, sent, draw, reread }
}

/**
 * Gives the patches' layout a width, which happy-dom, laying nothing out, never does, in a window
 * 900 px high. `to` changes it and tells the page the window was resized.
 */
function panelWidth(first: number) {
  let width = first
  const real = HTMLElement.prototype.getBoundingClientRect
  const height = window.innerHeight
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    return this.classList.contains('patches-layout') ? ({ width } as DOMRect) : real.call(this)
  }
  Object.assign(window, { innerHeight: 900 })
  cleanups.push(() => {
    HTMLElement.prototype.getBoundingClientRect = real
    Object.assign(window, { innerHeight: height })
  })
  return {
    /** Changes the width without the page hearing of it. */
    set: (next: number) => void (width = next),
    to: async (next: number) => {
      width = next
      await act(async () => void window.dispatchEvent(new Event('resize')))
    },
  }
}

const pickButtons = (host: Element) => [
  ...host.querySelectorAll<HTMLButtonElement>('button.patch-pick'),
]
const text = (el: Element | null) => el?.textContent?.replace(/\s+/g, ' ').trim() ?? ''

/** Types into a textarea and leaves it. */
async function reword(field: HTMLTextAreaElement, words: string) {
  const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
  await act(async () => {
    set.call(field, words)
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await act(async () => {
    field.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
    field.dispatchEvent(new Event('blur'))
  })
  for (let i = 0; i < 3; i++) await act(async () => await new Promise((r) => setTimeout(r, 5)))
}

describe('GamePatchesPanel', () => {
  describe('while the images lock cannot be read', () => {
    const two = () => [patch('a', { chosenOn: [1] }), patch('b')]
    const heading = (host: Element) =>
      text(host.querySelector('.patches-chips .label, .patches-side h3'))
    it('heads a wide picture’s chips with the count asked for and shows no dots', async () => {
      const { host } = await render(two(), undefined, { lockUnread: true }, { chosenTake: 1 })
      expect(heading(host)).toBe('Patches · 2')
      expect(host.querySelectorAll('.patch-pick .dot').length).toBe(0)
      expect(pickButtons(host).map((b) => text(b))).toEqual(['Title of a', 'Title of b'])
    })
    it('heads a tall picture’s list the same way', async () => {
      const shape = { chosenTake: 1, width: 600, height: 800 }
      const { host } = await render(two(), undefined, { lockUnread: true }, shape)
      expect(heading(host)).toBe('Patches · 2')
      expect(pickButtons(host).length).toBe(2)
      expect(host.querySelectorAll('.patch-pick-row .mono').length).toBe(2)
    })
    // Unread, the lock gives no take of the image as chosen, so a patch chosen on one looked dropped.
    it('says nothing of a patch to make again, on its chip or when opened', async () => {
      for (const shape of [{}, { width: 600, height: 800 }]) {
        const { host } = await render(two(), undefined, { lockUnread: true }, shape)
        expect(host.querySelectorAll('.patch-pick .chip-warn').length).toBe(0)
        expect(host.querySelector('.make-again-line')).toBeNull()
      }
    })
    // The list row can be older than the patches' own view: its unknown status says it too (as-b3od).
    it('follows a list row that says unknown though the patches read the lock', async () => {
      const shape = { chosenTake: 1, status: 'unknown' as const }
      const { host } = await render(two(), undefined, { lockUnread: false }, shape)
      expect(heading(host)).toBe('Patches · 2')
      expect(host.querySelectorAll('.patch-pick .dot').length).toBe(0)
      expect(host.querySelectorAll('.patch-pick .chip-warn').length).toBe(0)
    })
    it('says nothing of a patch to make again until the patches are loaded', async () => {
      const { host } = await render(two(), undefined, null, {})
      expect(host.querySelectorAll('.patch-pick .chip-warn').length).toBe(0)
      expect(host.querySelector('.make-again-line')).toBeNull()
    })
    it('marks the patch to make again and opens on its line when the lock is readable', async () => {
      const { host } = await render(two(), undefined, {}, {})
      expect(text(pickButtons(host)[0]!.querySelector('.chip-warn'))).toBe('Make again')
      expect(text(host.querySelector('.make-again-line'))).toBe(
        'Chosen on take 1 of the image, so the game does not show it now. Choose take 1 again to bring it back.',
      )
    })
    it('keeps the count of chosen and the dots when the lock is readable', async () => {
      const { host } = await render(two(), undefined, {}, { chosenTake: 1 })
      expect(heading(host)).toBe('Patches · 1 of 2 chosen')
      expect(host.querySelectorAll('.patch-pick .dot').length).toBe(2)
      expect(host.querySelectorAll('.patch-pick .dot.ok').length).toBe(1)
    })
  })
  it('says on the Patches line which patch the game does not show, until it is back (as-aj5u)', async () => {
    const lost = patch('bread-taken', { chosenOn: [1], notShown: true })
    const { host } = await render([lost], undefined, {}, { chosenTake: 1 })
    expect(text(host.querySelector('.remake-line'))).toBe(
      'The game does not show the patch “Title of bread-taken”, nor any patch lying on it, until you choose a new take of it.',
    )
    const back = await render(
      [patch('bread-taken', { chosenOn: [1] })],
      undefined,
      {},
      { chosenTake: 1 },
    )
    expect(back.host.querySelector('.remake-line')).toBeNull()
  })

  it('is not on the page for an image with no patches', async () => {
    const { host } = await render([])
    expect(host.innerHTML).toBe('')
  })

  it('opens the first patch on arrival, and lists every patch as a button that says which is open', async () => {
    const { host } = await render([patch('bread-taken'), patch('door-ajar')])
    expect(host.querySelector('section')!.getAttribute('aria-label')).toBe(
      'Patches the game asks for',
    )
    const picks = pickButtons(host)
    expect(picks.map((r) => r.getAttribute('aria-current'))).toEqual(['true', null])
    // Rows and pills alike wear the mark of the card you are on (as-u870).
    expect(picks.map((r) => r.classList.contains('mark-card'))).toEqual([true, true])
    expect(picks.map((r) => r.dataset.marked)).toEqual(['true', undefined])
    expect(host.querySelectorAll('textarea').length).toBe(1)
    expect(host.querySelector('textarea')!.value).toBe('Game words of bread-taken')
  })

  it('opens one patch at a time: another press swaps the open patch', async () => {
    const { host } = await render([patch('bread-taken'), patch('door-ajar')])
    await act(async () => pickButtons(host)[1]!.click())
    expect(pickButtons(host).map((r) => r.getAttribute('aria-current'))).toEqual([null, 'true'])
    expect(pickButtons(host).map((r) => r.dataset.marked)).toEqual([undefined, 'true'])
    expect(host.querySelectorAll('textarea').length).toBe(1)
    expect(host.querySelector('textarea')!.value).toBe('Game words of door-ajar')
    expect(text(host.querySelector('label'))).toBe('What should change')
    expect(text(host.querySelector('.field-tag'))).toBe('from the game')
  })

  it('lists the patches beside a portrait image: title, id and state, headed with how many are chosen', async () => {
    const { host } = await render(
      [patch('bread-taken', { chosenOn: [2] }), patch('door-ajar')],
      undefined,
      {
        patches: [
          { id: 'bread-taken', takes: [{ n: 1, chosen: true }], making: [], failed: [] },
          { id: 'door-ajar', takes: [], making: [], failed: [] },
        ],
      },
      { width: 600, height: 800, chosenTake: 2 },
    )
    expect(host.querySelector('.patches-chips')).toBeNull()
    const side = host.querySelector('.patches-side')!
    expect(text(side.querySelector('h3'))).toBe('Patches · 1 of 2 chosen')
    expect(pickButtons(host).map((r) => text(r))).toEqual([
      'Title of bread-takenbread-takenTake 1 chosen',
      'Title of door-ajardoor-ajarno takes yet',
    ])
  })

  it('marks a chip new while its patch has a take nobody has looked at', async () => {
    const works = [
      { id: 'bread-taken', takes: [{ n: 1, isNew: true }], making: [], failed: [] },
      { id: 'door-ajar', takes: [{ n: 1, isNew: false }], making: [], failed: [] },
    ]
    const view = { patches: works }
    const { host, reread } = await render(
      [patch('bread-taken', { chosenOn: [1] }), patch('door-ajar', { chosenOn: [1] })],
      undefined,
      view,
      { width: 320, height: 200, chosenTake: 2 },
    )
    const marked = () => pickButtons(host).map((r) => text(r.querySelector('.chip-new')))
    expect(host.querySelector('.patches-chips')).not.toBeNull()
    expect(marked()).toEqual(['new', ''])
    works[0]!.takes[0]!.isNew = false
    await reread()
    expect(marked()).toEqual(['', ''])
  })

  it('puts the patches as a row of chips above a landscape or square image, the id as the tip', async () => {
    for (const size of [
      { width: 800, height: 600 },
      { width: 600, height: 600 },
    ]) {
      const { host } = await render(
        [patch('bread-taken', { chosenOn: [2] }), patch('door-ajar')],
        undefined,
        {},
        { ...size, chosenTake: 2 },
      )
      expect(host.querySelector('.patches-side')).toBeNull()
      const bar = host.querySelector('.patches-chips')!
      expect(text(bar.querySelector('.label'))).toBe('Patches · 1 of 2 chosen')
      expect(pickButtons(host).map((r) => text(r))).toEqual([
        'Title of bread-taken',
        'Title of door-ajar',
      ])
      expect(pickButtons(host).map((r) => r.title)).toEqual(['bread-taken', 'door-ajar'])
      expect(pickButtons(host).map((r) => r.querySelector('.dot')?.className)).toEqual([
        'dot ok',
        'dot',
      ])
    }
  })

  describe('where the list of a portrait image’s patches sits (as-fuaz)', () => {
    const two = () => [patch('bread-taken'), patch('door-ajar')]
    const portrait = { width: 600, height: 800 }
    // A take far larger than a window 900 px high shows it: the window decides the picture's room.
    const taken = {
      chosen: chosenOf(true, { n: 2, width: 816, height: 1020, cropped: false }),
      game: portrait,
    }
    const beside = (host: Element) => host.querySelector('.patches-layout.patches-lefty') !== null

    it('is above, as chips, when the panel has no room for it and the whole picture', async () => {
      panelWidth(800)
      const { host } = await render(two(), undefined, taken, portrait)
      expect(beside(host)).toBe(false)
      expect(host.querySelector('.patches-side')).toBeNull()
      expect(text(host.querySelector('.patches-chips .label'))).toBe('Patches · 0 of 2 chosen')
      expect(pickButtons(host).map((r) => r.className)).toEqual([
        'patch-pick mark-card pchip',
        'patch-pick mark-card pchip',
      ])
    })

    it('is beside when there is room for both, judged from the chosen take’s pixels', async () => {
      // Room only for a take this small: from the image's shape alone the list would be above.
      panelWidth(500)
      const small = {
        chosen: chosenOf(true, { n: 2, width: 200, height: 250, cropped: false }),
        game: portrait,
      }
      const { host } = await render(two(), undefined, small, portrait)
      expect(beside(host)).toBe(true)
      expect(host.querySelector('.patches-side h3')).not.toBeNull()
    })

    it('moves as the window is resized, keeping the open patch, its words and the focus', async () => {
      const panel = panelWidth(1200)
      const { host } = await render(two(), undefined, taken, portrait)
      await act(async () => pickButtons(host)[1]!.click())
      const buttons = pickButtons(host)
      const words = host.querySelector('textarea')!
      buttons[1]!.focus()
      for (const [width, list] of [
        [600, false],
        [1200, true],
      ] as const) {
        await panel.to(width)
        expect(beside(host)).toBe(list)
        // The very same elements: nothing of the patch is made again, and focus stays.
        expect(pickButtons(host)[0]).toBe(buttons[0]!)
        expect(pickButtons(host)[1]).toBe(buttons[1]!)
        expect(document.activeElement).toBe(buttons[1]!)
        expect(host.querySelector('textarea')).toBe(words)
        expect(buttons[1]!.getAttribute('aria-current')).toBe('true')
      }
    })

    it('stays put while the tab is hidden and the panel has no width', async () => {
      const panel = panelWidth(600)
      const { host } = await render(two(), undefined, taken, portrait)
      await panel.to(0)
      expect(beside(host)).toBe(false)
    })

    it('is measured as the tab opens, before the observer says anything', async () => {
      const panel = panelWidth(0)
      const { host, draw } = await render(two(), undefined, taken, portrait)
      await draw(false)
      panel.set(600)
      await draw(true)
      expect(beside(host)).toBe(false)
    })

    it('moves when the panel changes width without the window doing so', async () => {
      let resized: () => void = () => {}
      const real = globalThis.ResizeObserver
      globalThis.ResizeObserver = class {
        constructor(callback: () => void) {
          resized = callback
        }
        observe() {}
        disconnect() {}
      } as unknown as typeof ResizeObserver
      cleanups.push(() => void (globalThis.ResizeObserver = real))
      let width = 1200
      const rect = HTMLElement.prototype.getBoundingClientRect
      HTMLElement.prototype.getBoundingClientRect = () => ({ width }) as DOMRect
      cleanups.push(() => void (HTMLElement.prototype.getBoundingClientRect = rect))
      const { host } = await render(two(), undefined, taken, portrait)
      expect(beside(host)).toBe(true)
      width = 500
      await act(async () => resized())
      expect(beside(host)).toBe(false)
    })
  })

  it('opens by itself, instead of the first, the patch whose game words changed', async () => {
    const { host } = await render([
      patch('bread-taken'),
      patch('door-ajar', { changed: true, gameChanged: true, gameWas: 'Old' }),
    ])
    expect(pickButtons(host).map((r) => r.getAttribute('aria-current'))).toEqual([null, 'true'])
  })

  it('marks a patch reworded here on its row in the list', async () => {
    const { host } = await render(
      [
        patch('bread-taken', {
          changed: true,
          words: 'Mine',
          gameWas: 'Game words of bread-taken',
        }),
      ],
      undefined,
      {},
      { width: 600, height: 800 },
    )
    expect(text(pickButtons(host)[0]!.querySelector('.game-patch-mark'))).toBe('changed here')
  })

  it('saves rewording when the field is left, shows Saved, and the game’s words', async () => {
    const { host, sent } = await render([patch('bread-taken')])
    await reword(host.querySelector('textarea')!, 'No bread at all')
    expect(sent).toEqual([
      {
        method: 'PATCH',
        path: '/api/images/inn/game-patches/bread-taken',
        body: { words: 'No bread at all' },
      },
    ])
    expect(text(host.querySelector('.saved'))).toBe('Saved')
  })

  it('marks a reworded patch on its closed row, and offers the game’s words back when open', async () => {
    const { host, sent } = await render([
      patch('bread-taken', { changed: true, words: 'Mine', gameWas: 'Game words of bread-taken' }),
    ])
    expect(text(host.querySelector('.field-tag'))).toBe("changed here · use the game's")
    expect(text(host.querySelector('.game-patch-body .muted'))).toBe(
      "The game's words: Game words of bread-taken",
    )
    await act(async () => host.querySelector<HTMLButtonElement>('.field-tag button')!.click())
    expect(sent[0]).toMatchObject({ body: { words: null } })
  })

  it('opens by itself a patch whose game words changed under the user’s, with the notice and both buttons', async () => {
    const { host, sent } = await render([
      patch('bread-taken'),
      patch('door-ajar', {
        changed: true,
        gameChanged: true,
        words: 'My door',
        description: 'New door words',
        gameWas: 'Old door words',
      }),
    ])
    expect(pickButtons(host).map((r) => r.getAttribute('aria-current'))).toEqual([null, 'true'])
    const notice = host.querySelector('.notice')!
    expect(text(notice.querySelector('strong'))).toBe(
      "The game changed this patch's words since you wrote your own.",
    )
    expect(notice.textContent).toContain('wrote your own. Your words')
    expect(text(notice)).toContain('Your words (used now)My door')
    expect(text(notice)).toContain("The game's new wordsNew door wordsBefore: Old door words")
    expect([...notice.querySelectorAll('button')].map((b) => text(b))).toEqual([
      "Use the game's",
      'Keep mine',
    ])
    expect(notice.querySelector('.btn-primary')?.textContent).toBe('Keep mine')
    await act(async () => notice.querySelectorAll('button')[1]!.click())
    expect(sent[0]).toEqual({
      method: 'POST',
      path: '/api/images/inn/game-patches/door-ajar/compare',
      body: { choice: 'keep' },
    })
  })

  it('settles with either button, keeps the patch open and moves focus to its field', async () => {
    const changed = patch('door-ajar', {
      changed: true,
      gameChanged: true,
      words: 'My door',
      gameWas: 'Old',
    })
    const { host, sent } = await render([changed])
    await act(async () => host.querySelector<HTMLButtonElement>('.btn:not(.btn-primary)')!.click())
    for (let i = 0; i < 3; i++) await act(async () => await new Promise((r) => setTimeout(r, 5)))
    expect(sent[0]).toEqual({
      method: 'POST',
      path: '/api/images/inn/game-patches/door-ajar/compare',
      body: { choice: 'game' },
    })
    expect(pickButtons(host)[0]!.getAttribute('aria-current')).toBe('true')
    expect(document.activeElement).toBe(host.querySelector('textarea'))
  })

  it('reports a compare that could not be saved', async () => {
    const { host } = await render(
      [patch('door-ajar', { changed: true, gameChanged: true, words: 'Mine', gameWas: 'Old' })],
      {
        status: 409,
        body: { ok: false, problems: [{ file: 'edits.json', path: '', message: 'nope' }] },
      },
    )
    await act(async () => host.querySelector<HTMLButtonElement>('.btn-primary')!.click())
    for (let i = 0; i < 3; i++) await act(async () => await new Promise((r) => setTimeout(r, 5)))
    expect(text(host.querySelector('.notice'))).toContain('nope')
  })

  it('reports a failed save under that patch’s field', async () => {
    const { host } = await render([patch('bread-taken')], {
      status: 409,
      body: {
        ok: false,
        problems: [
          { file: 'content-studio/images/edits.json', path: '', message: 'cannot be written' },
        ],
      },
    })
    await reword(host.querySelector('textarea')!, 'x')
    expect(text(host.querySelector('.game-patch-body'))).toContain('cannot be written')
    expect(host.querySelector('.saved')).toBeNull()
  })

  describe('overlapping chosen patches', () => {
    const at = (x: number) => ({ x, y: 0, width: 10, height: 10 })
    const three = () => [
      patch('bread-taken', { title: 'Bread taken', chosenArea: chosenOf(true, at(0)) }),
      patch('door-ajar', { title: 'Door ajar', chosenArea: chosenOf(true, at(5)) }),
      patch('fire-out', { title: 'Fire out', chosenArea: chosenOf(true, at(8)) }),
    ]
    const warning = (host: Element) =>
      host.querySelector('section[aria-label="Overlapping patches"]')

    it('warns above the list, between the explanation and the patches, naming the one pair', async () => {
      const { host } = await render(three().slice(0, 2))
      const notice = warning(host)!
      expect(notice.className).toContain('notice-warn')
      expect(text(notice.querySelector('strong'))).toBe(
        'Two chosen patches overlap: Bread taken and Door ajar.',
      )
      expect(text(notice.querySelector('.muted'))).toBe(
        'If the game shows both at once, one is drawn over the other where they meet.',
      )
      expect(notice.nextElementSibling?.className).toContain('patches-layout')
      expect(notice.querySelectorAll('button, a, [tabindex]').length).toBe(0)
    })
    it('lists every pair under a shorter heading, in the game’s order', async () => {
      const { host } = await render(three())
      const notice = warning(host)!
      expect(text(notice.querySelector('strong'))).toBe('Some chosen patches overlap.')
      expect([...notice.querySelectorAll('li')].map((li) => text(li))).toEqual([
        'Bread taken and Door ajar',
        'Bread taken and Fire out',
        'Door ajar and Fire out',
      ])
    })
    it('says nothing when no pair overlaps, or the patches are not loaded, the chosen picture is gone or the lock cannot be read', async () => {
      const apart = [
        patch('a', { chosenArea: chosenOf(true, at(0)) }),
        patch('b', { chosenArea: chosenOf(true, at(10)) }),
      ]
      expect(warning((await render(apart)).host)).toBeNull()
      expect(
        warning((await render(three(), undefined, { chosenLost: { take: 3, why: 'gone' } })).host),
      ).toBeNull()
      expect(warning((await render(three(), undefined, { lockUnread: true })).host)).toBeNull()
      expect(warning((await render(three(), undefined, null)).host)).toBeNull()
    })
    it('puts one amber line at the top of an open patch, naming each patch it overlaps', async () => {
      const { host } = await render(three())
      const first = () => text(host.querySelector('.game-patch-body .line-warn'))
      expect(first()).toBe('The chosen take overlaps Door ajar and Fire out.')
      await act(async () => pickButtons(host)[1]!.click())
      expect(first()).toBe('The chosen take overlaps Bread taken and Fire out.')
      expect(host.querySelectorAll('.game-patch-body .line-warn').length).toBe(1)
      const body = host.querySelector('.game-patch-body')!
      expect(
        body.querySelector('.line-warn')!.nextElementSibling?.querySelector('textarea'),
      ).not.toBeNull()
    })
    it('puts no line in an open patch that overlaps nothing', async () => {
      const { host } = await render([
        ...three().slice(0, 2),
        patch('far', { chosenArea: chosenOf(true, at(500)) }),
      ])
      await act(async () => pickButtons(host)[2]!.click())
      expect(host.querySelector('.line-warn')).toBeNull()
    })
  })
})

describe('a mark kept while the chosen take changes size', () => {
  const chosenSize = (n: number, side: number) =>
    chosenOf(true, { n, width: side, height: side, cropped: false })
  it('stays where it was drawn on the picture', async () => {
    const view: Record<string, unknown> = {
      chosen: chosenSize(1, 256),
      game: { width: 320, height: 320 },
      lookError: null,
      lookKey: null,
      patches: [{ id: 'a', takes: [], making: [], failed: [], failedModels: [], oldLook: false }],
    }
    const shape = { width: 320, height: 320, chosenTake: 1 }
    const { host, reread } = await render([patch('a')], undefined, view, shape)
    const link = [...host.querySelectorAll('button')].find((b) =>
      text(b).toLowerCase().startsWith('mark the whole picture'),
    )!
    await act(async () => link.click())
    const line = () => text(host.querySelector('.patch-mark-line'))
    expect(line()).toStartWith('The whole picture is marked.')
    Object.assign(view, { chosen: chosenSize(2, 512) })
    await reread()
    expect(line()).toStartWith('The whole picture is marked.')
  })
})

describe('patches that cannot be read', () => {
  it('have the box in place of the panel (as-5ior)', async () => {
    const { host } = await render([patch('sign')], undefined, { fails: true })
    expect(host.querySelector('.read-failed h2')?.textContent).toBe('The takes could not be read')
    expect(host.textContent).toContain('permission denied')
    expect(host.querySelector('.game-patches')).toBeNull()
  })
})

describe('GamePatchesPanel on a PC with no card', () => {
  const why = 'No NVIDIA card was found. Setup says what is missing.'
  const heading = "Patches can't be made yet."
  const message = `${heading} ${why}`
  const area = { x: 0, y: 0, width: 64, height: 64 }

  it('still says in the Remake line that the chosen take cannot be patched', async () => {
    const { host } = await render(
      [patch('sign', { paintedEarlier: 1 })],
      undefined,
      {
        maker: { ok: false, message, box: { heading, why } },
        chosenLost: { take: 2, why: 'unlisted' },
        lookError: null,
        remake: { earlier: { sign: area }, press: null, failedModels: [] },
        patches: [{ id: 'sign', takes: [], making: [], failed: [], failedModels: [] }],
      } as unknown as Record<string, unknown>,
      { chosenTake: 2 },
    )
    expect(host.querySelector('.remake')!.textContent).toContain(CHOSEN_UNPATCHABLE)
  })

  it('has the red box with Open Setup once, and turns off what would make takes', async () => {
    const { host } = await render(
      // The sign was painted on an earlier take, so it is offered for Remake.
      [patch('door-ajar'), patch('sign', { paintedEarlier: 1 })],
      undefined,
      {
        maker: { ok: false, message, box: { heading, why } },
        models: { 'qwen-edit': 'absent', klein: 'absent' },
        hidden: ['qwen-edit'],
        chosen: chosenOf(true, { n: 2, width: 320, height: 320, cropped: false }),
        game: { width: 320, height: 320 },
        lookError: null,
        lookKey: null,
        remake: { earlier: { sign: area }, press: null, failedModels: [] },
        patches: [
          {
            id: 'door-ajar',
            takes: [],
            making: [],
            failed: [{ n: 1, message: why, area, model: 'klein' }],
            failedModels: [],
            oldLook: false,
          },
          { id: 'sign', takes: [], making: [], failed: [], failedModels: [], oldLook: false },
        ],
      } as unknown as Record<string, unknown>,
      { chosenTake: 2 },
    )
    const boxes = [...host.querySelectorAll('.errbox')].map((b) => b.textContent)
    expect(boxes).toContain(`${heading}${why}Open Setup`)
    expect(boxes).toContain(`Take 1 could not be made.${why}Try again`)
    expect(host.querySelector('.errbox a')!.getAttribute('href')).toBe('#/setup')
    expect(host.querySelector('.takes-missing')).toBeNull()
    expect(host.textContent).not.toContain('Setup says how to download')
    const off = [...host.querySelectorAll('button, select')].filter((e) =>
      /^(Make \d|Remake|Try again)/.test(e.textContent ?? ''),
    )
    expect(off.length).toBeGreaterThan(2)
    // The menus too, Remake's as well as the open patch's.
    const menus = [...host.querySelectorAll('.edit-model select, select.takes-count')]
    expect(menus).toHaveLength(4)
    for (const control of [...off, ...menus]) {
      expect(control.getAttribute('aria-disabled')).toBe('true')
      expect(control.getAttribute('data-why')).toBe(message)
    }
  })
})
