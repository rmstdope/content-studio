import { afterAll, afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import type { EffectsSummary } from '../../../core/effects'
import type { MusicListSummary, TrackRow } from '../../../core/music'
import type { ProjectSummary } from '../../../core/summary'
import { unregisterDom } from '../../../../test/dom'
import type { WalkRoute } from '../../route'

// A DOM for this file only: React reads `window` when react-dom loads, so it is imported after.
GlobalRegistrator.register({ url: 'http://localhost/' })
const { act, createElement } = await import('react')
const { createRoot } = await import('react-dom/client')
const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
const { summarizeScenes } = await import('../../../core/scenes')
const { WalkView } = await import('./WalkView')
const { WhyTip } = await import('../../components/WhyTip')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const cleanups: (() => void)[] = []
afterAll(async () => {
  cleanups.forEach((c) => c())
  await unregisterDom()
})

/** Audio elements made, so a line's clip can be seen to play. */
class FakeAudio {
  static made: FakeAudio[] = []
  src = ''
  currentTime = 0
  duration = 100
  paused = true
  volume = 1
  constructor() {
    FakeAudio.made.push(this)
  }
  play() {
    if (failing.includes(this.src)) return Promise.reject(new Error('unreadable'))
    this.paused = false
    return Promise.resolve()
  }
  pause() {
    this.paused = true
  }
  addEventListener() {}
  removeEventListener() {}
}

const starts: boolean[] = []
let failing: string[] = []
let motion: unknown = { named: false }
let lines: { key: string; speaker: string; text: string; file: string | null }[] = []
beforeEach(() => {
  const tip = createRoot(document.createElement('div'))
  act(() => tip.render(createElement(WhyTip)))
  cleanups.push(() => act(() => tip.unmount()))
  starts.length = 0
  FakeAudio.made.length = 0
  lines = []
  motion = { named: false }
  failing = []
  globalThis.Audio = FakeAudio as unknown as typeof Audio
  globalThis.fetch = (async (path: string) => {
    if (path.startsWith('/api/parts/act1') && !path.includes('/clips/')) {
      return Response.json({ ok: true, part: { lines } })
    }
    if (failing.includes(path)) return new Response('no', { status: 500 })
    if (path === '/api/images/motion') return Response.json(motion)
    if (path === '/api/images/act1-store/takes') {
      return Response.json({
        takes: [{ n: 1, look: 'ok', held: null, why: null }],
        lookError: null,
      })
    }
    return new Response(new ArrayBuffer(4))
  }) as unknown as typeof fetch
  ;(globalThis as { AudioContext?: unknown }).AudioContext = class {
    currentTime = 0
    destination = {}
    decodeAudioData = async () => ({ duration: 2 })
    createGain = () => ({ gain: { value: 1 }, connect: (n: unknown) => n })
    createBufferSource = () => {
      const source = {
        buffer: null,
        loop: false,
        onended: null,
        connect: (n: unknown) => n,
        start: () => starts.push(source.loop),
        stop: () => {},
      }
      return source
    }
  }
})
afterEach(async () => {
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)))
  cleanups.splice(0).forEach((c) => c())
  document.body.innerHTML = ''
  window.history.replaceState(null, '', '#')
})

const take = { kind: 'take', take: 1, exists: true } as const
const track = (id: string, title: string, current: TrackRow['current'] = take) =>
  ({ id, title, current }) as TrackRow
const music: MusicListSummary[] = [
  {
    id: 'act1',
    kind: 'act',
    title: 'Act I: The Lantern',
    state: 'ok',
    tracks: [track('act1-store', 'General Store'), track('act1-forest', 'Forest Path')],
  } as MusicListSummary,
]
const effects = {
  status: 'ok',
  unreadable: 0,
  rows: [
    { id: 'shop-bell', name: 'shop-bell', loops: false, current: take },
    { id: 'wolf-howl', name: 'wolf-howl', loops: false, current: { kind: 'nothing' } },
  ],
} as unknown as EffectsSummary

const store = { id: 'act1-store', title: 'General store', states: ['plain'], triggers: [] }
const forest = { id: 'act1-forest', title: 'Forest path', states: [], triggers: [] }
const chapel = { id: 'act1-chapel', title: 'Village chapel', states: [], triggers: [] }

function summary(
  state: 'ok' | 'missing' | 'invalid' | 'empty' = 'ok',
  tracks = state !== 'invalid',
): ProjectSummary {
  const scenes = summarizeScenes({
    acts: [
      {
        id: 'act1',
        title: 'Act I: The Lantern',
        canRefresh: true,
        mixFile: 'game/scenes/act1.mix.json',
        declarations:
          state === 'ok'
            ? { status: 'ok', scenes: [store, forest, chapel], problems: [] }
            : state === 'empty'
              ? { status: 'ok', scenes: [], problems: [] }
              : state === 'missing'
                ? { status: 'missing' }
                : { status: 'invalid', problems: [] },
        mix: {
          status: 'ok',
          badIds: new Set(),
          scenes: {
            'act1-store': {
              music: { track: 'act1-store', level: 1 },
              effects: [
                { id: 'shop-bell', play: { mode: 'once', afterSeconds: 1 }, level: 1 },
                { id: 'wolf-howl', play: { mode: 'once', afterSeconds: 1 }, level: 1 },
              ],
            },
            'act1-forest': { music: { track: 'act1-forest', level: 1 }, effects: [] },
            'act1-chapel': { music: { track: null, level: 1 }, effects: [] },
          },
        },
      },
    ],
    effects,
    music: tracks ? music : music.map((m) => ({ ...m, tracks: [] })),
  })
  return {
    scenes,
    images: null,
    languages: [{ id: 'en', name: 'English' }],
    characters: [{ id: 'narrator', name: 'Narrator' }],
  } as unknown as ProjectSummary
}

/** The summary with the images of act I: the store's picture with the chosen take, the forest's with none. */
function withImages(chosenStore: number | null, cut: object | null = null): ProjectSummary {
  const base = summary()
  const row = (id: string, take: number | null) => ({
    id,
    title: id === 'act1-store' ? 'The store' : 'The forest',
    width: 320,
    height: 200,
    patches: [],
    effects: {},
    chosen: { known: true, take },
    look: { line: '', key: 'k', error: null },
    cut,
  })
  return {
    ...base,
    images: {
      acts: [{ id: 'act1', rows: [row('act1-store', chosenStore), row('act1-forest', null)] }],
    },
  } as unknown as ProjectSummary
}

function render(route: WalkRoute, shown: ProjectSummary = summary()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  cleanups.push(() => act(() => root.unmount()))
  const show = (at: WalkRoute) =>
    act(() =>
      root.render(
        createElement(
          QueryClientProvider,
          { client },
          createElement(WalkView, { summary: shown, route: at }),
        ),
      ),
    )
  show(route)
  return { page: container, show }
}

const text = (node: Element | null | undefined) => node?.textContent?.replace(/\s+/g, ' ').trim()
/** Each thing of the row: its label and its value. */
const items = (page: HTMLElement) =>
  [...page.querySelectorAll('.walk-item')].map((i) => [
    text(i.querySelector('.walk-label')),
    text(i.querySelector('.walk-value')),
  ])
const flush = () => act(async () => new Promise((r) => setTimeout(r, 0)))
const press = (key: string, target: EventTarget = document.body) =>
  act(() => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
  })
const at = (place: string): WalkRoute => ({ view: 'walk', page: 'act', part: 'act1', place })
const playButton = (page: HTMLElement) =>
  page.querySelector<HTMLButtonElement>('.walk-play button')!

describe('an act’s places', () => {
  it('opens on the first place, in the game’s list order, with the pager', () => {
    const { page } = render({ view: 'walk', page: null })
    expect(text(page.querySelector('.crumbs'))).toBe('Walk through · Act I')
    expect(text(page.querySelector('h1'))).toBe('General store')
    expect(text(page.querySelector('.pager-count'))).toBe('1 of 3')
    expect([...page.querySelectorAll('.walk-thumb')].map((a) => a.getAttribute('title'))).toEqual([
      'General store',
      'Forest path',
      'Village chapel',
    ])
    expect(page.querySelector('.walk-thumb[aria-current="location"]')?.getAttribute('title')).toBe(
      'General store',
    )
  })

  it('does not go round: the first place greys ‹ and the last greys ›', () => {
    const { page, show } = render(at('act1-store'))
    const [previous, next] = page.querySelectorAll<HTMLButtonElement>('.pager-btn')
    expect(previous!.getAttribute('aria-disabled')).toBe('true')
    expect(next!.getAttribute('aria-disabled')).toBeNull()
    show(at('act1-chapel'))
    const ends = page.querySelectorAll<HTMLButtonElement>('.pager-btn')
    expect(ends[0]!.getAttribute('aria-disabled')).toBeNull()
    expect(ends[1]!.getAttribute('aria-disabled')).toBe('true')
    window.location.hash = '#/walk/parts/act1?place=act1-chapel'
    press('ArrowRight')
    expect(window.location.hash).toBe('#/walk/parts/act1?place=act1-chapel')
  })

  it('steps with the arrow keys', () => {
    render(at('act1-store'))
    press('ArrowRight')
    expect(window.location.hash).toBe('#/walk/parts/act1?place=act1-forest')
  })
})

describe('what the player meets', () => {
  it('names the picture, music and scene', () => {
    const { page } = render(at('act1-store'))
    expect(items(page).slice(0, 3)).toEqual([
      ['Picture', 'Not in the game’s list'],
      ['Music', 'General Store'],
      ['Scene', '2 effects, 1 silent'],
    ])
  })

  it('says what is missing in its own spot', () => {
    const { page } = render(at('act1-chapel'))
    expect(items(page).slice(1, 3)).toEqual([
      ['Music', 'No music'],
      ['Scene', 'No effects'],
    ])
    expect(text(page.querySelector('.walk-words'))).toBe(
      'The game lists no picture for this place.',
    )
  })
})

describe('the sound', () => {
  it('opens silent with the hint for Space; Space plays, and stepping keeps playing', async () => {
    const { page, show } = render(at('act1-store'))
    expect(text(page.querySelector('.walk-hint'))).toBe(
      'Press Space to play. Every place you step to then plays by itself.',
    )
    expect(starts).toEqual([])
    press(' ')
    await flush()
    expect(playButton(page).getAttribute('aria-label')).toBe('Stop the place’s sound')
    expect(starts.length).toBeGreaterThan(0)
    expect(text(page.querySelector('.walk-hint'))).toBe(
      '← → step from place to place · Space plays and stops · L plays the next line',
    )
    show(at('act1-forest'))
    await flush()
    expect(playButton(page).getAttribute('aria-label')).toBe('Stop the place’s sound')
    press(' ')
    await flush()
    expect(playButton(page).getAttribute('aria-label')).toBe('Play the place’s sound')
  })

  it('leaves Space to a focused button or field', async () => {
    const { page } = render(at('act1-store'))
    const next = page.querySelector<HTMLButtonElement>('.pager-btn')!
    press(' ', next)
    await flush()
    expect(playButton(page).getAttribute('aria-label')).toBe('Play the place’s sound')
  })

  it('has nothing to play where nothing makes a sound, and says why', async () => {
    const { page } = render(at('act1-chapel'))
    const button = playButton(page)
    expect(button.getAttribute('aria-disabled')).toBe('true')
    expect(button.getAttribute('data-why')).toBe('Nothing in this place makes a sound yet.')
    expect(text(page.querySelector('.walk-hint'))).toBe('Nothing in this place makes a sound yet.')
    press(' ')
    await flush()
    expect(starts).toEqual([])
  })
})

describe('stepping while playing', () => {
  it('loads and plays the next place’s sound', async () => {
    const { show } = render(at('act1-store'))
    press(' ')
    await flush()
    await flush()
    const before = starts.length
    show(at('act1-forest'))
    await flush()
    await flush()
    expect(starts.length).toBeGreaterThan(before)
  })
})

describe('the lines', () => {
  const rec = (key: string, text: string, file: string | null = `${key}.mp3`) => ({
    key,
    speaker: 'narrator',
    text,
    file,
  })

  it('offers the recorded lines that name the place, then the next, then the first', async () => {
    lines = [
      rec('1', 'You walk into the General store.'),
      rec('2', 'Nothing here.'),
      rec('3', 'The general store smells of tea.'),
    ]
    const { page } = render(at('act1-store'))
    await flush()
    await flush()
    const line = () => text(page.querySelector('.walk-line'))
    expect(line()).toContain('“You walk into the General store.”')
    expect(line()).toContain('Line 1 of 2 · Narrator')
    expect(line()).not.toContain('No recorded line names this place')
    press('l')
    await flush()
    expect(FakeAudio.made.at(-1)!.paused).toBe(false)
    expect(FakeAudio.made.at(-1)!.src).toContain('/api/parts/act1/clips/1.mp3')
  })

  it('says so when no line names the place and offers others of the act', async () => {
    lines = [rec('1', 'Hello there.')]
    const { page } = render(at('act1-forest'))
    await flush()
    await flush()
    const line = text(page.querySelector('.walk-line'))
    expect(line).toContain('No recorded line names this place')
    expect(line).toContain('From elsewhere in Act I · Narrator')
  })

  it('says when no line is recorded', async () => {
    lines = [rec('1', 'Hello there.', null)]
    const { page } = render(at('act1-forest'))
    await flush()
    await flush()
    expect(items(page)[3]).toEqual(['Line', 'No lines recorded in Act I yet'])
  })
})

describe('as agreed', () => {
  const rec = (key: string, text: string) => ({
    key,
    speaker: 'narrator',
    text,
    file: `${key}.mp3`,
  })
  const line = (page: HTMLElement) => page.querySelector<HTMLElement>('.walk-line')!

  it('says a line that cannot be played, and clears it at the next press', async () => {
    lines = [rec('1', 'The general store.'), rec('2', 'The general store again.')]
    failing = ['/api/parts/act1/clips/1.mp3']
    const { page } = render(at('act1-store'))
    await flush()
    await flush()
    press('l')
    await flush()
    await flush()
    expect(text(line(page).querySelector('.walk-fail'))).toBe('Couldn’t be played')
    expect(text(line(page))).toContain('“The general store.”')
    press('l')
    await flush()
    expect(line(page).querySelector('.walk-fail')).toBeNull()
    expect(text(line(page))).toContain('Line 2 of 2 · Narrator')
  })

  it.each([
    ['another language is chosen', { ...at('act1-store'), language: 'sv' }],
    ['the place is stepped away from', at('act1-forest')],
  ])('drops a line’s failure when %s', async (_, next) => {
    lines = [rec('1', 'The general store.')]
    failing = ['/api/parts/act1/clips/1.mp3']
    const { page, show } = render(at('act1-store'))
    await flush()
    await flush()
    press('l')
    await flush()
    await flush()
    expect(line(page).querySelector('.walk-fail')).not.toBeNull()
    show(next as WalkRoute)
    await flush()
    expect(line(page).querySelector('.walk-fail')).toBeNull()
  })

  it('offers lines from elsewhere without counting them', async () => {
    lines = [rec('1', 'Hello there.'), rec('2', 'Goodbye.')]
    const { page } = render(at('act1-forest'))
    await flush()
    await flush()
    expect(text(line(page))).not.toContain('Line 1 of')
    expect(text(line(page))).toContain('No recorded line names this place')
    expect(text(line(page))).toContain('From elsewhere in Act I · Narrator')
    expect(text(line(page))).toContain('“Hello there.”')
  })

  it('draws each thing’s own words as the link, with the line’s ▶ before its words', async () => {
    lines = [rec('1', 'The general store.')]
    const { page } = render(at('act1-store'))
    await flush()
    await flush()
    const links = [...page.querySelectorAll('.walk-value a')].map((a) => [
      text(a),
      a.getAttribute('href'),
    ])
    expect(links).toEqual([
      ['General Store', '#/music/tracks/act1-store'],
      ['2 effects, 1 silent', '#/scenes/parts/act1?scene=act1-store'],
      ['“The general store.”', '#/parts/act1/lines?line=1'],
    ])
    expect(page.querySelector('.walk-label a')).toBeNull()
    expect(line(page).firstElementChild?.tagName).toBe('BUTTON')
  })

  it('links the line in the language it is offered in', async () => {
    lines = [rec('1', 'The general store.')]
    const { page } = render({ ...at('act1-store'), language: 'sv' } as WalkRoute)
    await flush()
    await flush()
    expect(line(page).querySelector('.walk-value a')!.getAttribute('href')).toBe(
      '#/parts/act1/lines?language=sv&line=1',
    )
  })

  it('links “No music” to the scene, where the music is chosen', () => {
    const { page } = render(at('act1-chapel'))
    expect(page.querySelectorAll('.walk-value a')[0]!.getAttribute('href')).toBe(
      '#/scenes/parts/act1?scene=act1-chapel',
    )
  })

  it('greys the line’s ▶ when no line is recorded', async () => {
    const { page } = render(at('act1-forest'))
    await flush()
    const button = line(page).querySelector('button')!
    expect(button.getAttribute('aria-disabled')).toBe('true')
    expect(button.getAttribute('data-why')).toBe('No lines recorded in Act I yet')
  })

  it('has ▶ in the accent colour until the place’s sound is first played', async () => {
    const { page } = render(at('act1-store'))
    expect(playButton(page).classList.contains('walk-go')).toBe(true)
    press(' ')
    await flush()
    press(' ')
    await flush()
    expect(playButton(page).classList.contains('walk-go')).toBe(false)
    const silent = render(at('act1-chapel'))
    expect(playButton(silent.page).classList.contains('walk-go')).toBe(false)
  })
})

describe('an act with no places', () => {
  it('says the game has not listed them, and links to the Scenes page', () => {
    // The act has music, but a scene list not yet written is not an empty one: no music stands in.
    const { page } = render({ view: 'walk', page: 'act', part: 'act1' }, summary('missing'))
    expect(text(page.querySelector('.scene-notice strong'))).toBe(
      'The game hasn’t listed its places in Act I yet.',
    )
    expect(text(page.querySelector('.scene-notice .muted'))).toBe(
      'Refresh from the game on Act I’s Scenes page, then come back.',
    )
    expect(page.querySelector('.scene-notice a')?.getAttribute('href')).toBe('#/scenes/parts/act1')
    expect([...page.querySelectorAll('button')].map((b) => b.textContent)).not.toContain(
      'Refresh from the game',
    )
  })

  it('walks the music list when the game names no scenes at all', () => {
    const { page } = render({ view: 'walk', page: null }, summary('empty'))
    expect(text(page.querySelector('h1'))).toBe('General Store')
    expect(text(page.querySelector('.pager-count'))).toBe('1 of 2')
    expect(items(page)[2]).toEqual(['Scene', 'No scene'])
  })

  it('says the list is empty, or cannot be read', () => {
    const empty = render({ view: 'walk', page: null }, summary('empty', false)).page
    expect(text(empty.querySelector('.scene-notice strong'))).toBe(
      'The game lists no places in Act I.',
    )
    const bad = render({ view: 'walk', page: null }, summary('invalid')).page
    expect(text(bad.querySelector('.scene-notice strong'))).toBe(
      'The places in Act I cannot be read; see the problems above.',
    )
  })
})

describe('the picture', () => {
  it('asks for the strip’s picture at a versioned address too (as-gexo)', async () => {
    const { page } = render(at('act1-store'), withImages(1))
    await flush()
    const thumb = page.querySelector<HTMLImageElement>('.walk-thumb img')!
    expect(thumb.getAttribute('src')).toStartWith('/api/images/act1-store/takes/1/game?v=')
  })

  it('asks for the strip’s picture again once its worn edges are kept or cut off (as-ph80)', async () => {
    const thumb = async (cut: object | null) => {
      const { page } = render(at('act1-store'), withImages(1, cut))
      await flush()
      return page.querySelector('.walk-thumb img')!.getAttribute('src')
    }
    const cut = await thumb({ x: 1, y: 1, width: 10, height: 10 })
    expect(cut).not.toBe(await thumb(null))
  })

  it('shows the chosen take in the game’s version, still when the game names no renderer', async () => {
    const { page } = render(at('act1-store'), withImages(1))
    await flush()
    await flush()
    const picture = page.querySelector<HTMLImageElement>('.walk-stage img')!
    expect(picture.getAttribute('src')).toStartWith('/api/images/act1-store/takes/1/game?v=')
    expect(page.querySelector('.walk-note')).toBeNull()
    expect(items(page)[0]).toEqual(['Picture', 'The store'])
    expect(page.querySelector('.walk-picture a')?.getAttribute('href')).toBe(
      '#/images/items/act1-store?from=act1',
    )
  })

  it('shows it still with an amber note when the game’s movement cannot be loaded', async () => {
    motion = { named: true, ok: false, file: 'motion.ts', message: 'no' }
    const { page } = render(at('act1-store'), withImages(1))
    await flush()
    await flush()
    expect(page.querySelector('.walk-stage img')).not.toBeNull()
    expect(text(page.querySelector('.walk-note'))).toBe(
      'Shown still: the game’s movement can’t be loaded.',
    )
  })

  it('says none is chosen yet, with a way to make one', () => {
    const { page } = render(at('act1-forest'), withImages(1))
    expect(text(page.querySelector('.walk-words'))).toBe(
      'No picture chosen yet.Make one on its page',
    )
    expect(page.querySelector('.walk-words a')?.getAttribute('href')).toBe(
      '#/images/items/act1-forest?from=act1',
    )
    expect(items(page)[0]).toEqual(['Picture', 'None chosen yet'])
  })

  it('says when the picture cannot be read', async () => {
    const { page } = render(at('act1-store'), withImages(1))
    await flush()
    await flush()
    act(() => {
      page.querySelector('.walk-stage img')!.dispatchEvent(new Event('error'))
    })
    expect(text(page.querySelector('.walk-words'))).toBe(
      'The game’s picture is missing or cannot be read.Open its page',
    )
  })
})

describe('what cannot be played', () => {
  it('says so on the thing that failed, and the rest still plays', async () => {
    failing = ['/api/music/tracks/act1-store/current']
    const { page } = render(at('act1-store'))
    press(' ')
    await flush()
    await flush()
    expect(text(page.querySelectorAll('.walk-item')[1])).toContain('Couldn’t be played')
    expect(text(page.querySelectorAll('.walk-item')[2])).not.toContain('couldn’t be played')
    expect(playButton(page).getAttribute('aria-label')).toBe('Stop the place’s sound')
  })

  it('counts the effects that failed', async () => {
    failing = ['/api/effects/shop-bell/current']
    const { page } = render(at('act1-store'))
    press(' ')
    await flush()
    await flush()
    expect(text(page.querySelectorAll('.walk-item')[2])).toContain('1 couldn’t be played')
  })
})

describe('the keys', () => {
  it('leave L to a field and play a line otherwise, and stepping away stops it', async () => {
    lines = [{ key: '1', speaker: 'narrator', text: 'In the General store.', file: '1.mp3' }]
    const { page, show } = render(at('act1-store'))
    await flush()
    await flush()
    const field = document.createElement('input')
    document.body.append(field)
    press('l', field)
    expect(FakeAudio.made.filter((a) => !a.paused)).toEqual([])
    press('l')
    await flush()
    expect(FakeAudio.made.filter((a) => !a.paused).length).toBe(1)
    show(at('act1-forest'))
    await flush()
    expect(FakeAudio.made.filter((a) => !a.paused)).toEqual([])
    expect(page.querySelector('.walk-line button')?.getAttribute('aria-label')).toBe(
      'Play the line',
    )
  })
})

describe('more than one language', () => {
  it('has a switch that keeps the place', () => {
    const shown = summary()
    ;(shown as unknown as { languages: unknown }).languages = [
      { id: 'en', name: 'English' },
      { id: 'sv', name: 'Svenska' },
    ]
    const { page } = render(at('act1-forest'), shown)
    const tabs = [
      ...page.querySelectorAll<HTMLElement>('.page-header [role="tab"], .page-header button'),
    ]
    const sv = tabs.find((t) => t.textContent?.includes('Svenska'))!
    act(() => sv.click())
    expect(window.location.hash).toBe('#/walk/parts/act1?place=act1-forest&language=sv')
  })

  it('has none for a game with one language', () => {
    const { page } = render(at('act1-forest'))
    expect(page.textContent).not.toContain('Svenska')
    expect(page.querySelector('.lang-tabs, [role="tablist"]')).toBeNull()
  })
})
