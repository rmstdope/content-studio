import { afterAll, afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import type { ChosenEntry, GameImage } from '../../../core/images'
import type { LetteringState } from '../../../core/imageOverlay'
import type { ImageTakeView, ImageTakesView } from '../../../core/imageTakes'
import type { ProjectSummary } from '../../../core/summary'
import type { ImagesRoute } from '../../route'
import { unregisterDom } from '../../../../test/dom'

// A DOM for this file only: React reads `window` when react-dom loads, so it is imported after.
GlobalRegistrator.register()
const { act, createElement } = await import('react')
const { createRoot } = await import('react-dom/client')
const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
const { summarizeImages } = await import('../../../core/images')
const { ImagesView } = await import('./ImagesView')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const cleanups: (() => void)[] = []
afterEach(() => cleanups.splice(0).forEach((c) => c()))
afterAll(async () => {
  cleanups.forEach((c) => c())
  await unregisterDom()
})

const sent: { method: string; path: string; body: unknown }[] = []
beforeEach(() => {
  sent.length = 0
  globalThis.fetch = (async (path: string, init?: RequestInit) => {
    sent.push({
      method: init?.method ?? 'GET',
      path: String(path),
      body: init?.body ? JSON.parse(String(init.body)) : null,
    })
    return Response.json({ ok: true, laid: 2 })
  }) as unknown as typeof fetch
})

const lettering = { file: 'steam/lettering.png', x: 0.1, y: 0.2, width: 0.4, height: 0.5 }
const picture = (id: string, extra: Partial<GameImage> = {}): GameImage => ({
  id,
  title: id,
  description: 'a child',
  width: 320,
  height: 200,
  patches: [],
  areas: [],
  ...extra,
})
const images = [
  picture('header', { lettering }),
  picture('small', { lettering }),
  picture('icon', { disc: { colour: '#2f5488' } }),
  picture('hero'),
]

const chosen = (extra: Partial<ChosenEntry> = {}): ChosenEntry => ({
  words: 'a child',
  style: '',
  width: 320,
  height: 200,
  take: 3,
  ...extra,
})
const carried = (version: string): Partial<ChosenEntry> => ({
  laid: { lettering: { ...lettering, version } },
})

const ok: LetteringState = { status: 'ok', width: 1280, height: 412, version: 'v2' }

function summary(
  state: LetteringState,
  entries: Record<string, ChosenEntry> = {},
  ownList = false,
): ProjectSummary {
  const { images: summed } = summarizeImages({
    parts: [{ id: 'act1', title: 'Act I: Steam' }],
    lists: [
      {
        id: 'act1',
        title: ownList ? 'Steam' : 'Act I: Steam',
        ...(ownList && { ownList }),
        file: 'a1.json',
        state: { status: 'ok', images },
        canRefresh: true,
      },
    ],
    editsFile: 'content-studio/images/edits.json',
    style: null,
    edits: {},
    chosen: { read: true, entries },
    letterings: { 'steam/lettering.png': state },
  })
  return { name: 'P', images: summed, problems: [] } as unknown as ProjectSummary
}

const take = (n: number): ImageTakeView => ({
  n,
  width: 1024,
  height: 640,
  model: 'klein',
  earlier: false,
  isNew: false,
  look: 'ready',
  cropped: false,
  check: undefined,
})

function render(route: ImagesRoute, shown: ProjectSummary, takes: number[] = []) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } })
  client.setQueryData(['image-making'], {})
  const at = route.page === 'image' ? `/${route.image}` : '/'
  client.setQueryData([`image-notices`, `act1${at}`], {
    lookNotice: null,
    upscaleNotice: null,
    run: null,
  })
  if (route.page === 'image') {
    client.setQueryData(['image-takes', route.image], {
      ok: true,
      generator: { ok: true },
      projectModel: 'klein',
      models: ['klein', 'z-image-turbo', 'qwen-image'].map((id) => ({
        id,
        installed: true,
        download: 'whole',
        failed: false,
      })),
      takes: takes.map(take),
      making: [],
      failed: [],
      chosen: { known: true, take: takes[0] ?? null },
      lookError: null,
    } as unknown as ImageTakesView)
  }
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  cleanups.push(() => {
    act(() => root.unmount())
    container.remove()
  })
  const draw = (summary: ProjectSummary) =>
    act(() =>
      root.render(
        createElement(
          QueryClientProvider,
          { client },
          createElement(ImagesView, { summary, route }),
        ),
      ),
    )
  draw(shown)
  return Object.assign(container, { draw })
}

const text = (node: Element | null | undefined) => node?.textContent?.replace(/\s+/g, ' ').trim()
const list: ImagesRoute = { view: 'images', page: 'act', part: 'act1' }
/** Lets a mutation go out and its answer come back. */
const flush = () => act(async () => new Promise((resolve) => setTimeout(resolve, 10)))
const page = (image: string): ImagesRoute => ({ view: 'images', page: 'image', image })
const button = (host: HTMLElement, label: string) =>
  [...host.querySelectorAll('button')].find((b) => b.textContent === label)

describe('the list of pictures that carry the name', () => {
  it('counts the waiting ones apart, chips them and says which file is missing', () => {
    const host = render(
      list,
      summary({ status: 'missing' }, { header: chosen(), small: chosen(), hero: chosen() }),
    )
    expect(text(host.querySelector('.page-header .muted'))).toContain(
      '1 of 4 finished, 2 waiting for the lettering.',
    )
    expect(text(host.querySelector('.images-lettering'))).toBe(
      "The name is laid on 2 pictures from steam/lettering.png, which isn't there yet. Put the lettering there, with nothing behind it.",
    )
    expect(host.querySelector('.images-lettering')!.classList.contains('notice-warn')).toBe(true)
    const chips = [...host.querySelectorAll('.images-status .chip')].map((c) => c.textContent)
    expect(chips.filter((c) => c === 'waiting for the lettering')).toHaveLength(2)
    expect(sent).toEqual([])
  })

  it('says it of a list of no act as agreed', () => {
    const host = render(
      list,
      summary({ status: 'missing' }, { header: chosen(), small: chosen(), hero: chosen() }, true),
    )
    expect(text(host.querySelector('.page-header .muted'))).toBe(
      'The images Steam asks for. 1 of 4 finished, 2 waiting for the lettering.',
    )
  })

  it('says the file’s own size once it is usable, and has the waiting ones laid', async () => {
    const host = render(list, summary(ok, { header: chosen() }))
    expect(text(host.querySelector('.images-lettering'))).toBe(
      'The name is laid on 2 pictures from steam/lettering.png, 1280 × 412.',
    )
    expect(host.querySelector('.images-lettering')!.classList.contains('notice-warn')).toBe(false)
    await flush()
    expect(sent).toEqual([{ method: 'POST', path: '/api/images/lettering', body: { old: false } }])
  })

  it('says why an unreadable or solid lettering is not used', () => {
    expect(
      text(render(list, summary({ status: 'unreadable' })).querySelector('.images-lettering')),
    ).toBe(
      "The name is laid on 2 pictures from steam/lettering.png, which can't be read as a picture. Save it there as a PNG with nothing behind the name.",
    )
    expect(
      text(render(list, summary({ status: 'solid' })).querySelector('.images-lettering')),
    ).toBe(
      'The name is laid on 2 pictures from steam/lettering.png, which has a solid background. Save it with nothing behind the name.',
    )
  })

  it('says the lettering changed, chips the old ones and lays the new one on the press', async () => {
    const host = render(
      list,
      summary(ok, { header: chosen(carried('v1')), small: chosen(carried('v1')) }),
    )
    expect(text(host.querySelector('.images-old-lettering'))).toContain(
      'The lettering changed. 2 pictures in the game still carry the old one.',
    )
    const chips = [...host.querySelectorAll('.images-status .chip')].map((c) => c.textContent)
    expect(chips.filter((c) => c === 'old lettering')).toHaveLength(2)
    expect(sent).toEqual([])
    await act(async () => button(host, 'Lay the new lettering on 2 pictures')!.click())
    await flush()
    expect(sent[0]).toEqual({
      method: 'POST',
      path: '/api/images/lettering',
      body: { act: 'act1', old: true },
    })
    // The project read again: they carry the new one now, and the chips are gone.
    host.draw(summary(ok, { header: chosen(carried('v2')), small: chosen(carried('v2')) }))
    expect(host.querySelector('.images-old-lettering')).toBeNull()
    expect(host.textContent).not.toContain('old lettering')
    expect(text(host.querySelector('.images-laid'))).toBe('Laid the new lettering on 2 pictures.')
  })

  it('writes one picture in the singular', () => {
    const host = render(list, summary(ok, { header: chosen(carried('v1')) }))
    expect(text(host.querySelector('.images-old-lettering'))).toContain(
      '1 picture in the game still carries the old one.',
    )
    expect(button(host, 'Lay the new lettering on 1 picture')).toBeDefined()
  })
})

describe('a picture’s page', () => {
  it('names what is laid on, under its title', () => {
    expect(text(render(page('header'), summary(ok)).querySelector('.images-look-line'))).toBe(
      '320 × 200 · full colour · the name laid on',
    )
    const icon = render(page('icon'), summary(ok))
    expect(text(icon.querySelector('.images-look-line'))).toBe(
      '320 × 200 · full colour · in a disc on #2f5488',
    )
    expect(icon.querySelector<HTMLElement>('.laid-swatch')!.style.background).toBe('#2f5488')
    expect(text(render(page('hero'), summary(ok)).querySelector('.images-look-line'))).toBe(
      '320 × 200 · full colour',
    )
  })

  it('outlines where the name goes on every take, and waits, while the lettering is missing', () => {
    const host = render(
      page('header'),
      summary({ status: 'missing' }, { header: chosen() }),
      [3, 5],
    )
    expect(text(host.querySelector('.image-lettering'))).toBe(
      "The lettering isn't in the game's folder yet (steam/lettering.png). You can still choose a take: it goes into the game once the lettering is there.",
    )
    const slots = [...host.querySelectorAll<HTMLElement>('.image-stage .name-slot')]
    expect(slots.map(text)).toEqual(['The name goes here', 'The name goes here'])
    expect([slots[0]!.style.left, slots[0]!.style.top, slots[0]!.style.width]).toEqual([
      '10%',
      '20%',
      '40%',
    ])
    const left = host.querySelector('[data-side="left"] .take-row')
    expect(text(left)).toContain('Chosen · Take 3 · waiting for the lettering')
    expect(text(left)).not.toContain('In the game')
    // The game has nothing of it yet: what is shown is the take, as the game will get it.
    expect(host.querySelector('[data-side="left"] img')!.getAttribute('src')).toContain(
      '/takes/3/game',
    )
  })

  it('has no outline once the box is unticked, and keeps the amber line', () => {
    const host = render(page('header'), summary({ status: 'missing' }, { header: chosen() }), [3])
    act(() => host.querySelector<HTMLInputElement>('.image-tools-foot input')!.click())
    expect(host.querySelector('.name-slot')).toBeNull()
    expect(host.querySelector('.image-lettering')).not.toBeNull()
  })

  it('says why a lettering that cannot be read, or is solid, is not used', () => {
    expect(
      text(
        render(page('header'), summary({ status: 'unreadable' })).querySelector('.image-lettering'),
      ),
    ).toBe(
      "The lettering in steam/lettering.png can't be read as a picture. You can still choose a take: it goes into the game once the lettering can be read.",
    )
    expect(
      text(render(page('header'), summary({ status: 'solid' })).querySelector('.image-lettering')),
    ).toBe(
      'The lettering in steam/lettering.png has a solid background, so it would hide the painting. Save it with nothing behind the name; until then, chosen takes wait.',
    )
  })

  it('has no outline over a game picture that already carries the name', () => {
    const host = render(
      page('header'),
      summary({ status: 'missing' }, { header: chosen(carried('v1')) }),
      [3, 5],
    )
    expect(host.querySelector('[data-side="left"] .name-slot')).toBeNull()
    expect(host.querySelector('[data-side="right"] .name-slot')).not.toBeNull()
  })

  it('still says a waiting picture is out of date, with its Accept', () => {
    const host = render(
      page('header'),
      summary({ status: 'missing' }, { header: chosen({ words: 'older words' }) }),
      [3],
    )
    expect(button(host, 'Accept')).toBeDefined()
    expect(host.textContent).toContain('The chosen image stays until you choose another.')
  })

  it('has no line or outline while the lettering is usable, or for a picture without the name', () => {
    const named = render(page('header'), summary(ok, { header: chosen(carried('v2')) }), [3])
    expect(named.querySelector('.image-lettering')).toBeNull()
    expect(named.querySelector('.name-slot')).toBeNull()
    expect(text(named.querySelector('[data-side="left"] .take-row'))).toContain(
      'In the game · Take 3',
    )
    const icon = render(page('icon'), summary({ status: 'missing' }, { icon: chosen() }), [3])
    expect(icon.querySelector('.image-lettering')).toBeNull()
    expect(icon.querySelector('.name-slot')).toBeNull()
  })
})
