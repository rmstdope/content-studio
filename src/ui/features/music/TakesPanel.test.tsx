import { afterAll, describe, expect, it } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import type { TrackRow } from '../../../core/music'
import type { MakingView, MusicTakesView } from '../../../core/musicTake'
import { unregisterDom } from '../../../../test/dom'

// A DOM for this file only: React reads `window` when react-dom loads, so it is imported after.
GlobalRegistrator.register()
const isOff = (element: Element) => element.getAttribute('aria-disabled') === 'true'
const { act, createElement } = await import('react')
const { createRoot } = await import('react-dom/client')
const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
const { TakesPanel } = await import('./TakesPanel')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const cleanups: (() => void)[] = []
afterAll(async () => {
  cleanups.forEach((c) => c())
  await unregisterDom()
})

const track: TrackRow = {
  id: 'hall',
  title: 'Lantern hall',
  plays: null,
  brief: 'A brief',
  seconds: 30,
  bpm: null,
  key: null,
  game: { brief: 'A brief', seconds: 30, bpm: null, key: null },
  gameChanged: false,
  gameWas: null,
  status: 'not-chosen',
  changed: [],
  changes: [],
  chosenAt: null,
  current: { kind: 'none' },
  gameFile: null,
}

/** The Takes panel's Stop button, with these takes being made. */
function stopButton(making: MakingView[], takes: MusicTakesView['takes'] = []) {
  const view: MusicTakesView = {
    ok: true,
    kind: 'loop',
    generator: { ok: true },
    defaultModel: 'balanced',
    models: [{ id: 'balanced', installed: true }],
    takes,
    making,
    failed: [],
    busy: false,
    chosen: { known: true, take: null },
  }
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } })
  client.setQueryData(['music-takes', 'hall'], view)
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  cleanups.push(() => act(() => root.unmount()))
  act(() =>
    root.render(
      createElement(
        QueryClientProvider,
        { client },
        createElement(TakesPanel, { track, lists: [] }),
      ),
    ),
  )
  return [...container.querySelectorAll('button')].find((b) => b.textContent === 'Stop')
}

describe('the Takes panel’s Stop', () => {
  it('says why it failed directly under the Takes header, above the takes', async () => {
    const realFetch = globalThis.fetch
    globalThis.fetch = (() =>
      Promise.reject(new TypeError('Failed to fetch'))) as unknown as typeof fetch
    cleanups.push(() => (globalThis.fetch = realFetch))
    const making = { n: 9, state: 'making' as const, elapsed: 1, expected: 4, paid: false }
    const stop = stopButton(
      [{ ...making, model: 'Balanced · XL turbo · 4B' }],
      [1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({
        n,
        file: `abc.${n}.wav`,
        seconds: 10,
        peaks: [0.5],
        earlier: false,
        model: 'Balanced · XL turbo · 4B',
      })),
    )!
    const panel = stop.closest('.takes-panel')!
    await act(async () => stop.click())
    // The refusal arrives on a later turn; waited for, up to a moment.
    for (let i = 0; i < 50 && !panel.querySelector('.adopt-error'); i++)
      await act(async () => new Promise((done) => setTimeout(done, 5)))
    const under = panel.querySelector('.takes-head')!.nextElementSibling
    expect(under?.matches('.adopt-error')).toBe(true)
    expect(under?.textContent).toBe(
      'The studio is not running. Start content-studio again in the terminal.',
    )
  })

  it('can stop the last take while it is being made, with none waiting', () => {
    expect(
      stopButton([
        {
          n: 1,
          state: 'making',
          elapsed: 20,
          model: 'Balanced · XL turbo · 4B',
          expected: 180,
          paid: false,
        },
      ])?.getAttribute('aria-disabled'),
    ).toBeNull()
  })

  it('can stop takes waiting behind the one being made', () => {
    const making: MakingView[] = [
      {
        n: 1,
        state: 'making',
        elapsed: 20,
        model: 'Balanced · XL turbo · 4B',
        expected: 180,
        paid: false,
      },
      {
        n: 2,
        state: 'waiting',
        elapsed: 0,
        model: 'Balanced · XL turbo · 4B',
        expected: 180,
        paid: false,
      },
    ]
    expect(isOff(stopButton(making)!)).toBe(false)
  })
})

describe('a take whose model is loading', () => {
  const making = { expected: 105, paid: false, model: 'Balanced · XL turbo · 4B' }
  const takes: MakingView[] = [
    { ...making, n: 1, state: 'making', elapsed: 0, loading: true },
    { ...making, n: 2, state: 'waiting', elapsed: 0 },
  ]
  const cards = (views: MakingView[]) => [
    ...stopButton(views)!.closest('.takes-panel')!.querySelectorAll('.take-making'),
  ]

  it('says so, sweeps a bar with no amount, and says why it takes longer', () => {
    const [first, second] = cards(takes)
    expect(first!.textContent).toContain('loading the model, then about 2 min')
    const bar = first!.querySelector('[role="progressbar"]')!
    expect(bar.classList.contains('sweep')).toBe(true)
    expect(bar.getAttribute('aria-busy')).toBe('true')
    expect(bar.hasAttribute('aria-valuenow')).toBe(false)
    const words = document.getElementById(bar.getAttribute('aria-describedby')!)
    expect(words?.textContent).toBe('loading the model, then about 2 min')
    const text = first!.textContent!
    expect(text.indexOf('This take takes longer: the model has to load first.')).toBeLessThan(
      text.indexOf('Carry on listening'),
    )
    expect(second!.textContent).toContain('waiting')
    expect(second!.textContent).not.toContain('loading')
  })

  it('is back to today’s card once the model is loaded', () => {
    const [first] = cards([{ ...making, n: 1, state: 'making', elapsed: 0 }])
    expect(first!.textContent).toContain('making · about 2 min left')
    expect(first!.textContent).not.toContain('This take takes longer')
    const bar = first!.querySelector('[role="progressbar"]')!
    expect(bar.classList.contains('sweep')).toBe(false)
    expect(bar.hasAttribute('aria-busy')).toBe(false)
    expect(bar.querySelector('i')!.style.width).toBe('0%')
  })
})

/** The Takes panel of a track with these takes, its Make pressed and answered by `answer`. */
async function pressMake(count: number, answer: () => Promise<Response>) {
  const realFetch = globalThis.fetch
  globalThis.fetch = answer as unknown as typeof fetch
  cleanups.push(() => (globalThis.fetch = realFetch))
  const view: MusicTakesView = {
    ok: true,
    kind: 'loop',
    generator: { ok: true },
    defaultModel: 'balanced',
    models: [{ id: 'balanced', installed: true }],
    takes: Array.from({ length: count }, (_, i) => ({
      n: i + 1,
      file: `abc.${i + 1}.wav`,
      seconds: 10,
      peaks: [0.5],
      earlier: false,
      model: 'Balanced · XL turbo · 4B',
    })),
    making: [],
    failed: [],
    busy: false,
    chosen: { known: true, take: null },
  }
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } })
  client.setQueryData(['music-takes', 'hall'], view)
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  cleanups.push(() => act(() => root.unmount()))
  act(() =>
    root.render(
      createElement(
        QueryClientProvider,
        { client },
        createElement(TakesPanel, { track, lists: [] }),
      ),
    ),
  )
  const make = [...container.querySelectorAll('button')].find((b) =>
    /^Make \d/.test(b.textContent!),
  )!
  await act(async () => make.click())
  const panel = container.querySelector('.takes-panel')!
  // The answer arrives on a later turn; waited for, up to a moment.
  for (let i = 0; i < 50 && !panel.querySelector('.adopt-error, .problems'); i++)
    await act(async () => new Promise((done) => setTimeout(done, 5)))
  return { panel, under: panel.querySelector('.takes-head')!.nextElementSibling }
}

describe('the Takes panel’s Make', () => {
  const stopped = () => Promise.reject(new TypeError('Failed to fetch'))
  for (const [takes, when] of [
    [8, 'with takes'],
    [0, 'with no takes yet'],
  ] as const) {
    it(`says why it failed directly under the Takes header, ${when}`, async () => {
      const { under } = await pressMake(takes, stopped)
      expect(under?.matches('.adopt-error')).toBe(true)
      expect(under?.textContent).toBe(
        'The studio is not running. Start content-studio again in the terminal.',
      )
    })
  }

  it('shows the files’ problems directly under the Takes header', async () => {
    const { under } = await pressMake(3, async () =>
      Response.json(
        {
          ok: false,
          problems: [{ file: 'content-studio/music/lock.json', path: '', message: 'not JSON' }],
        },
        { status: 409 },
      ),
    )
    expect(under?.matches('.problems')).toBe(true)
    expect(under?.textContent).toContain('The takes could not be made')
  })
})

/** An audio element that plays at once, five seconds into a ten-second take. */
class FakeAudio {
  static made: FakeAudio[] = []
  src = ''
  loop = false
  currentTime = 0
  duration = 10
  volume = 1
  paused = true
  constructor() {
    FakeAudio.made.push(this)
  }
  play() {
    this.paused = false
    this.currentTime = 5
    return Promise.resolve()
  }
  pause() {
    this.paused = true
  }
  addEventListener() {}
  removeEventListener() {}
}

/** A Web Audio context that plays a ten-second loop, five seconds in, recording what it starts. */
class FakeContext {
  static started: { loop: boolean }[] = []
  currentTime = 5
  destination = {}
  async decodeAudioData() {
    return { duration: 10 }
  }
  createBufferSource() {
    const source = {
      buffer: null,
      loop: false,
      connect: (node: unknown) => node,
      start: () => FakeContext.started.push({ loop: source.loop }),
      stop() {},
    }
    return source
  }
  createGain() {
    return { gain: { value: 1 }, connect: (node: unknown) => node }
  }
}

/** The panel with one take of a track of this kind, its audio a fake. */
async function withTake(kind: 'loop' | 'stinger') {
  const realAudio = globalThis.Audio
  const realContext = globalThis.AudioContext
  const realFetch = globalThis.fetch
  globalThis.Audio = FakeAudio as unknown as typeof Audio
  globalThis.AudioContext = FakeContext as unknown as typeof AudioContext
  globalThis.fetch = (async () => new Response(new ArrayBuffer(8))) as unknown as typeof fetch
  FakeContext.started = []
  cleanups.push(() => {
    globalThis.Audio = realAudio
    globalThis.AudioContext = realContext
    globalThis.fetch = realFetch
  })
  const view: MusicTakesView = {
    ok: true,
    kind,
    generator: { ok: true },
    defaultModel: 'balanced',
    models: [{ id: 'balanced', installed: true }],
    takes: [
      {
        n: 1,
        file: 'abc.1.wav',
        seconds: 10,
        peaks: [0.5, 0.5, 0.5, 0.5],
        earlier: false,
        model: 'Balanced · XL turbo · 4B',
      },
    ],
    making: [],
    failed: [],
    busy: false,
    chosen: { known: true, take: null },
  }
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } })
  client.setQueryData(['music-takes', 'hall'], view)
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  cleanups.push(() => act(() => root.unmount()))
  act(() =>
    root.render(
      createElement(
        QueryClientProvider,
        { client },
        createElement(TakesPanel, { track, lists: [] }),
      ),
    ),
  )
  await act(async () => {})
  return container
}

describe('playing a take', () => {
  it('plays a loop round and round without a gap, with a line on its waveform where it is', async () => {
    const container = await withTake('loop')
    expect(container.querySelector('.wave .playhead')).toBeNull()
    await act(async () => {
      container.querySelector<HTMLButtonElement>('button[aria-label="Play take 1"]')!.click()
    })
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50))
    })
    expect(FakeContext.started).toEqual([{ loop: true }])
    expect(FakeAudio.made.at(-1)!.paused).toBe(true)
    const head = container.querySelector<HTMLElement>('.wave .playhead')
    expect(head?.style.left).toBe('0%')
  })

  it('plays a stinger once', async () => {
    const container = await withTake('stinger')
    await act(async () => {
      container.querySelector<HTMLButtonElement>('button[aria-label="Play take 1"]')!.click()
    })
    expect(FakeContext.started).toEqual([])
    expect(FakeAudio.made.at(-1)!.paused).toBe(false)
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50))
    })
    expect(container.querySelector<HTMLElement>('.wave .playhead')?.style.left).toBe('50%')
  })
})

describe('accepting what changed since the take was chosen', () => {
  function panel(
    changed: TrackRow['changed'],
    answer: unknown = { ok: true },
    changes: TrackRow['changes'] = [],
  ) {
    const view: MusicTakesView = {
      ok: true,
      kind: 'loop',
      generator: { ok: true },
      defaultModel: 'balanced',
      models: [{ id: 'balanced', installed: true }],
      takes: [],
      making: [],
      failed: [],
      busy: false,
      chosen: { known: true, take: null },
    }
    const calls: string[] = []
    const realFetch = globalThis.fetch
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      calls.push(`${init?.method ?? 'GET'} ${url}`)
      return Response.json(answer, { status: (answer as { ok: boolean }).ok ? 200 : 409 })
    }) as typeof fetch
    cleanups.push(() => (globalThis.fetch = realFetch))
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, enabled: false } },
    })
    client.setQueryData(['music-takes', 'hall'], view)
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    cleanups.push(() => act(() => root.unmount()))
    const changedTrack: TrackRow = { ...track, status: 'changed', changed, changes }
    act(() =>
      root.render(
        createElement(
          QueryClientProvider,
          { client },
          createElement(TakesPanel, { track: changedTrack, lists: [] }),
        ),
      ),
    )
    const box = container.querySelector('.warnbox')!
    const accept = [...box.querySelectorAll('button')].find((b) => b.textContent === 'Accept')
    return { box, accept, calls }
  }

  it('offers Accept for a changed brief, tempo or key, which keeps the chosen take', async () => {
    const { box, accept, calls } = panel(['brief', 'tempo'])
    expect(box.textContent).toContain('or Accept to count the chosen take as up to date.')
    await act(async () => accept!.click())
    expect(calls).toContain('POST /api/music/tracks/hall/accept')
  })

  it('says what changed, old and new, with the changed words marked, and a space before the advice', () => {
    const { box } = panel(['brief', 'tempo'], { ok: true }, [
      { name: 'the brief', was: 'a calm harbour', now: 'a stormy harbour', wording: true },
      { name: 'the tempo', was: '72', now: '84 BPM' },
    ])
    expect(box.textContent).toContain(
      'Changed since its take was chosen: the brief, “a calm harbour” → “a stormy harbour”, and the tempo, 72 → 84 BPM. The game plays the chosen take',
    )
    expect([...box.querySelectorAll('mark')].map((m) => m.textContent)).toEqual(['calm', 'stormy'])
  })

  it('says why when Accept could not read the project', async () => {
    const { box, accept } = panel(['brief'], {
      ok: false,
      file: 'content-studio.json',
      problems: [{ file: 'content-studio.json', path: '', message: 'not JSON' }],
    })
    await act(async () => accept!.click())
    // The answer arrives on a later turn; waited for, up to a moment.
    for (let i = 0; i < 50 && !box.textContent!.includes('could not be read'); i++)
      await act(async () => new Promise((done) => setTimeout(done, 5)))
    expect(box.textContent).toContain('The project file could not be read, so nothing was changed.')
  })

  it('offers no Accept when the length changed, and says it needs a new take', () => {
    const { box, accept } = panel(['brief', 'length'])
    expect(accept).toBeUndefined()
    expect(box.textContent).toContain('A changed length needs a new take.')
  })
})

describe('the Takes panel on a Linux PC', () => {
  const time = { seconds: 77, perSecond: 0 }
  const models = (noCard?: true): MusicTakesView['models'] => [
    { id: 'balanced', installed: true, time, ...(noCard && { noCard }) },
    { id: 'careful', installed: true, time, ...(noCard && { noCard }) },
    { id: 'quick', installed: false, cannotRun: true },
    { id: 'quickest', installed: false, cannotRun: true },
    { id: 'short', installed: false, cannotRun: true },
    { id: 'shortest', installed: false, cannotRun: true },
    { id: 'eleven', installed: true },
  ]
  function panel(over: Partial<MusicTakesView>) {
    const view: MusicTakesView = {
      ok: true,
      kind: 'loop',
      generator: { ok: true },
      defaultModel: 'careful',
      models: models(),
      takes: [],
      making: [],
      failed: [],
      busy: false,
      chosen: { known: true, take: null },
      ...over,
    }
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, enabled: false } },
    })
    client.setQueryData(['music-takes', 'hall'], view)
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    cleanups.push(() => act(() => root.unmount()))
    act(() =>
      root.render(
        createElement(
          QueryClientProvider,
          { client },
          createElement(TakesPanel, { track, lists: [] }),
        ),
      ),
    )
    const menu = container.querySelector<HTMLSelectElement>('select[aria-label$="for new takes"]')!
    const button = (start: string) =>
      [...container.querySelectorAll('button')].find((b) => b.textContent?.startsWith(start))!
    const line = () => container.querySelector('.takes-missing')?.textContent
    return { container, menu, button, line, client, view }
  }

  it('lists only what the PC runs, with its times', () => {
    const page = panel({})
    expect([...page.menu.options].map((o) => o.value)).toEqual(['balanced', 'careful', 'eleven'])
    expect(page.menu.options[0]!.textContent).toContain('a take')
    expect(page.container.textContent).toContain('about 1¼ minutes each')
    expect(page.line()).toBeUndefined()
    expect(isOff(page.button('Make'))).toBe(false)
  })

  it('greys what waits for the card, says so, and turns Make off', () => {
    const page = panel({ models: models(true) })
    const [balanced, careful, eleven] = [...page.menu.options]
    expect([balanced!.disabled, careful!.disabled, eleven!.disabled]).toEqual([true, true, false])
    expect(careful!.textContent).toBe(
      'Careful · XL sft · 4B — about 1¼ min a take — needs the NVIDIA card',
    )
    expect(careful!.getAttribute('label')).toBe('Careful — needs the NVIDIA card')
    expect(page.line()).toBe(
      'Careful needs the NVIDIA card, and none was found. Pick another model for these takes, or see Setup for what is missing.',
    )
    expect(isOff(page.button('Make'))).toBe(true)
  })

  it('says which model stands in for one the PC can’t run', () => {
    const page = panel({ defaultModel: 'balanced', standsFor: 'quick' })
    expect(page.line()).toBe(
      "Quick, the project's music model, can't run on this computer, so these takes use Balanced.",
    )
    expect(isOff(page.button('Make'))).toBe(false)
  })

  it('keeps Try again off while the card is not found', () => {
    const failed = {
      n: 2,
      message: 'No NVIDIA card was found. Setup says what is missing.',
      model: 'Careful · XL sft · 4B',
      modelId: 'careful' as const,
    }
    expect(isOff(panel({ failed: [failed] }).button('Try again'))).toBe(false)
    const page = panel({ models: models(true), failed: [{ ...failed, needsCard: true }] })
    expect(isOff(page.button('Try again'))).toBe(true)
  })

  it('says the card is missing in "More like this" when it goes while that is open', async () => {
    const take = {
      n: 1,
      file: 'loop-1.wav',
      seconds: 60,
      peaks: [1],
      modelId: 'careful' as const,
      model: 'Careful · XL sft · 4B',
      earlier: false,
    }
    const page = panel({ takes: [take] })
    await act(async () => page.button('More like this…').click())
    await act(async () => {
      page.client.setQueryData(['music-takes', 'hall'], {
        ...page.view,
        models: models(true),
      })
      await new Promise((r) => setTimeout(r, 10))
    })
    const reasons = [...page.container.querySelectorAll('[data-why]')].map((e) =>
      e.getAttribute('data-why'),
    )
    expect(reasons.join(' ')).not.toContain('Setup says how to download')
    expect(reasons).toContain('No NVIDIA card was found. Setup says what is missing.')
  })

  it('greys what needs git, says so above Make, and keeps Try again off', () => {
    const without = models().map((m) => (m.id === 'eleven' ? m : { ...m, noGit: true as const }))
    const failed = {
      n: 2,
      message: 'git was not found.',
      model: 'Careful · XL sft · 4B',
      modelId: 'careful' as const,
      needsGit: true as const,
    }
    const page = panel({ models: without, failed: [failed] })
    const [balanced, careful, eleven] = [...page.menu.options]
    expect([balanced!.disabled, careful!.disabled, eleven!.disabled]).toEqual([true, true, false])
    expect(careful!.getAttribute('label')).toBe('Careful — needs git')
    expect(page.line()).toBe(
      'Careful needs git, which was not found. Pick another model for these takes, or see Setup for what is missing.',
    )
    expect(isOff(page.button('Make'))).toBe(true)
    expect(page.button('Try again').getAttribute('data-why')).toBe(
      'git was not found. Setup says what is missing.',
    )
  })

  it('says music cannot be made, with the way to Setup', () => {
    const page = panel({
      models: models(true).filter((m) => m.id !== 'eleven'),
      generator: {
        ok: false,
        message: 'No NVIDIA card was found.',
        fix: 'Setup says what is missing.',
      },
    })
    const box = page.container.querySelector('.errbox')!
    expect(box.querySelector('strong')!.textContent).toBe("Music can't be made yet.")
    expect(box.textContent).toContain('No NVIDIA card was found. Setup says what is missing.')
    expect(box.querySelector('a')!.textContent).toBe('Open Setup')
  })
})
