import { afterAll, afterEach, describe, expect, it } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import type { TrackRow } from '../../../core/music'
import type { MusicTakesView, TakeView } from '../../../core/musicTake'
import { chosenAmong, type Marked } from '../../../../test/chosen'
import { unregisterDom } from '../../../../test/dom'

// A DOM for this file only: React reads `window` when react-dom loads, so it is imported after.
GlobalRegistrator.register()
const { act, createElement } = await import('react')
const { createRoot } = await import('react-dom/client')
const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
const { TakesPanel } = await import('./TakesPanel')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const realFetch = globalThis.fetch
const cleanups: (() => void)[] = []
afterEach(() => {
  globalThis.fetch = realFetch
  cleanups.splice(0).forEach((c) => c())
})
afterAll(unregisterDom)

const track: TrackRow = {
  id: 'hall',
  title: 'Hall',
  plays: null,
  brief: 'lute',
  seconds: 92,
  bpm: null,
  key: null,
  game: { brief: 'lute', seconds: 92, bpm: null, key: null },
  gameChanged: false,
  gameWas: null,
  status: 'chosen',
  changed: [],
  changes: [],
  chosenAt: '2026-01-01T00:00:00.000Z',
  current: { kind: 'take', take: 1, exists: true },
  gameFile: null,
}

const take = (n: number, over: Partial<Marked<TakeView>> = {}): Marked<TakeView> => ({
  n,
  file: `0123456789abcdef.${n}.wav`,
  seconds: 92,
  peaks: [0.5, 0.5],
  earlier: false,
  chosen: false,
  model: 'Balanced · XL turbo · 4B',
  modelId: 'balanced',
  ...over,
})

const ALL = ['balanced', 'quick', 'short', 'eleven'] as const

function render(
  over: Partial<MusicTakesView> & { takes: TakeView[] },
  saveBrief?: () => Promise<boolean> | null,
) {
  const view: MusicTakesView = {
    ok: true,
    kind: 'loop',
    generator: { ok: true },
    defaultModel: 'balanced',
    models: ALL.map((id) => ({ id, installed: true })),
    making: [],
    failed: [],
    busy: false,
    chosen: chosenAmong(over.takes),
    ...over,
  }
  const calls: { url: string; body: unknown }[] = []
  let answer: unknown = { ok: true }
  globalThis.fetch = ((url: string, init?: RequestInit) => {
    calls.push({ url: String(url), body: init?.body ? JSON.parse(String(init.body)) : null })
    return Promise.resolve(Response.json(answer))
  }) as typeof fetch
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } })
  client.setQueryData(['music-takes', 'hall'], view)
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
        { client },
        createElement(TakesPanel, { track, lists: [], saveBrief }),
      ),
    ),
  )
  const text = () => container.textContent!.replace(/\s+/g, ' ')
  const buttons = (label: string) =>
    [...container.querySelectorAll('button')].filter((b) => b.textContent!.trim() === label)
  const click = async (b: Element) => {
    await act(async () => (b as HTMLElement).click())
    await act(async () => void (await new Promise((r) => setTimeout(r, 5))))
  }
  const editor = () => container.querySelector('.like-editor')
  const answers = (value: unknown) => (answer = value)
  return { container, calls, text, buttons, click, editor, answers }
}

const press = (element: Element, key: string) =>
  act(() => void element.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true })))

describe('More like this… on a track’s take', () => {
  it('is on every card and the take in the game, after the other buttons on the left', () => {
    const { buttons, container } = render({ takes: [take(1, { chosen: true }), take(2)] })
    expect(buttons('More like this…')).toHaveLength(2)
    const row = [...container.querySelector('.take')!.querySelectorAll('.take-row')].at(-1)!
    expect([...row.querySelectorAll('button')].map((b) => b.textContent)).toEqual([
      'Hear the seam',
      'More like this…',
      'Move…',
      'Drop',
      'Choose',
    ])
  })

  it('opens the choices in the card, Similar picked and focused, and closes on Cancel and Esc', async () => {
    const { buttons, click, editor, text, container } = render({ takes: [take(3)] })
    await click(buttons('More like this…')[0]!)
    expect(text()).toContain('More like Take 3')
    expect(text()).toContain('The same idea, with its own turns.')
    expect(document.activeElement?.textContent).toBe('Similar')
    expect(buttons('Choose')).toHaveLength(0)
    expect(buttons('Make 2 takes')).toHaveLength(1)
    press(document.activeElement!, 'ArrowLeft')
    expect(document.activeElement?.textContent).toBe('Close')
    expect(text()).toContain('Nearly the same, with small differences.')
    await click(buttons('Cancel')[0]!)
    expect(editor()).toBeNull()
    expect(document.activeElement?.textContent).toBe('More like this…')
    // The step holds while the page stays open.
    await click(buttons('More like this…')[0]!)
    expect(document.activeElement?.textContent).toBe('Close')
    press(container.querySelector('.like-editor')!, 'Escape')
    expect(editor()).toBeNull()
  })

  it('asks for takes like it, then closes', async () => {
    const { buttons, click, editor, calls } = render({ takes: [take(3)] })
    await click(buttons('More like this…')[0]!)
    await click(buttons('Looser')[0]!)
    await click(buttons('Make 2 takes')[0]!)
    expect(calls[0]!.url).toBe('/api/music/tracks/hall/takes')
    expect(calls[0]!.body).toEqual({
      count: 2,
      model: 'balanced',
      like: { file: take(3).file, closeness: 'looser' },
    })
    expect(editor()).toBeNull()
    expect(document.activeElement?.textContent).toBe('More like this…')
  })

  it('stays open and says why when the press fails', async () => {
    const { buttons, click, editor, answers, text } = render({ takes: [take(3)] })
    await click(buttons('More like this…')[0]!)
    answers({ ok: false, message: 'No takes were made: the list of takes could not be written.' })
    await click(buttons('Make 2 takes')[0]!)
    expect(editor()).not.toBeNull()
    expect(text()).toContain('No takes were started: the list of takes could not be written.')
  })

  it('can be closed while the Make at the top waits for the brief to be saved', async () => {
    const { buttons, click, editor, container } = render(
      { takes: [take(3)] },
      () => new Promise<boolean>(() => {}),
    )
    await click(buttons('More like this…')[0]!)
    await click(buttons('Make 2 more takes')[0]!)
    expect(buttons('Cancel')[0]!.getAttribute('aria-disabled')).toBeNull()
    expect(buttons('Make 2 takes')[0]!.getAttribute('aria-disabled')).toBe('true')
    press(container.querySelector('.like-editor')!, 'Escape')
    expect(editor()).toBeNull()
  })

  it('opens on the project’s model when the take’s can’t start from a take, and says so', async () => {
    const { buttons, click, text, container } = render({
      takes: [take(3, { model: 'Eleven Music', modelId: 'eleven', earlier: true })],
    })
    await click(buttons('More like this…')[0]!)
    expect(text()).toContain(
      'Eleven Music can’t start from a take, so these are made with Balanced.',
    )
    expect(text()).toContain(
      'Take 3 was made from an earlier brief. These follow the brief as it is now.',
    )
    const menu = container.querySelector<HTMLSelectElement>('.like-editor .takes-model')!
    expect(menu.value).toBe('balanced')
    const eleven = menu.querySelector<HTMLOptionElement>('option[value="eleven"]')!
    expect(eleven.textContent).toBe('Eleven Music — can’t start from a take')
    expect(eleven.disabled).toBe(true)
    // Too short for this track keeps its own reason.
    expect(menu.querySelector('option[value="short"]')!.textContent).toContain('this one is 1:32')
  })

  it('says a take was made from an earlier style, or brief and style', async () => {
    for (const [earlierOf, line] of [
      ['style', 'an earlier style. These follow the style as it is now.'],
      ['both', 'an earlier brief and style. These follow the brief and style as they are now.'],
    ] as const) {
      const { buttons, click, text } = render({ takes: [take(3, { earlier: true, earlierOf })] })
      await click(buttons('More like this…')[0]!)
      expect(text()).toContain(`Take 3 was made from ${line}`)
    }
  })

  it('is off while takes are being made, and when no model here can start from a take', () => {
    const busy = render({
      takes: [take(1)],
      making: [{ n: 2, state: 'making', elapsed: 1, expected: 9, model: 'Balanced', paid: false }],
    })
    expect(busy.buttons('More like this…')[0]!.getAttribute('data-why')).toBe(
      'Takes are being made for this track. Make more when they are done, or Stop.',
    )
    const none = render({ takes: [take(1)], models: [{ id: 'eleven', installed: true }] })
    expect(none.buttons('More like this…')[0]!.getAttribute('data-why')).toBe(
      'None of the models that can start from a take are on this computer. Setup says how to download one.',
    )
  })

  it('is off on the take in the game when its sound is missing', () => {
    const { buttons } = render({ takes: [take(2)], chosen: { known: true, take: 1 } })
    expect(buttons('More like this…')[0]!.getAttribute('data-why')).toBe(
      'The sound of Take 1 is missing, so nothing can be made from it.',
    )
  })

  it('closes when another take’s fades or choices are opened', async () => {
    const { buttons, click, container } = render({
      kind: 'stinger',
      takes: [take(1), take(2)],
    })
    await click(buttons('More like this…')[0]!)
    await click(buttons('More like this…')[0]!)
    expect(container.querySelectorAll('.like-editor')).toHaveLength(1)
    await click(buttons('Fades…')[0]!)
    expect(container.querySelector('.like-editor')).toBeNull()
  })
})

describe('where a take came from', () => {
  const source = take(1)
  const made = (like: NonNullable<TakeView['like']>) => take(2, { like })

  it('plays the source, and only while it is here', async () => {
    const here = render({
      takes: [source, made({ n: 1, closeness: 'similar', state: 'here', file: source.file })],
    })
    expect(here.buttons('▶ like Take 1 · similar')).toHaveLength(1)
    const gone = render({ takes: [made({ n: 3, closeness: 'close', state: 'dropped' })] })
    expect(gone.text()).toContain('like Take 3, since dropped · close')
    expect(gone.container.querySelector('.like-origin')).toBeNull()
  })

  it('is a plain line on a take being made, and names the source of one that failed', () => {
    const { text, buttons, container } = render({
      takes: [source],
      making: [
        {
          n: 2,
          state: 'making',
          elapsed: 1,
          expected: 9,
          model: 'Balanced',
          paid: false,
          like: { n: 1, closeness: 'similar', state: 'here', file: source.file },
        },
      ],
      failed: [
        {
          n: 6,
          message: 'Out of memory.',
          model: 'Balanced',
          modelId: 'balanced',
          like: { n: 3, closeness: 'similar', state: 'dropped' },
        },
      ],
    })
    expect(container.querySelector('.take-making')!.textContent).toContain('like Take 1 · similar')
    expect(container.querySelector('.like-origin')).toBeNull()
    expect(text()).toContain('Take 6, like Take 3, could not be made.')
    expect(buttons('Try again')[0]!.getAttribute('data-why')).toBe(
      'Take 3 is no longer here, so this take cannot be made again.',
    )
  })
})

describe('More like this… on a Linux PC without git', () => {
  const noGit = { installed: true, noGit: true as const }

  it('switches from a model that needs git, saying why', async () => {
    const { buttons, click, text } = render({
      takes: [take(3)],
      models: [
        { id: 'balanced', ...noGit },
        { id: 'quick', installed: true },
      ],
    })
    await click(buttons('More like this…')[0]!)
    expect(text()).toContain('Balanced needs git, so these are made with Quick.')
  })

  it('is off for want of git when no model can make one', () => {
    const { buttons } = render({ takes: [take(3)], models: [{ id: 'balanced', ...noGit }] })
    expect(buttons('More like this…')[0]!.getAttribute('data-why')).toBe(
      'git was not found. Setup says what is missing.',
    )
  })
})
