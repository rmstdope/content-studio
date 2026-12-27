import { afterAll, afterEach, describe, expect, it } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import type { GenerationPlan } from '../../../core/generation'
import type { Problem } from '../../../core/project'
import { unregisterDom } from '../../../../test/dom'

// A DOM for this file only: React reads `window` when react-dom loads, so it is imported after.
GlobalRegistrator.register()
const { act, createElement } = await import('react')
const { createRoot } = await import('react-dom/client')
const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
const { GeneratePanel } = await import('./GeneratePanel')
const { ProblemScope, useBannerProblems } = await import('../../components/ProblemScope')

/** A banner above the panel that shows `problems`, as the page's own banners do. */
function Above({ problems }: { problems: Problem[] }) {
  useBannerProblems('above', problems)
  return null
}

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

afterAll(unregisterDom)

/** A plan of one line on Fish's free model and one with an ElevenLabs voice. */
const plan: GenerationPlan = {
  keys: ['a', 'b'],
  weak: [],
  unmeasured: [],
  recheck: [],
  unvoiced: [],
  drafted: 0,
  untracked: 0,
  missing: 2,
  stale: {},
  uncast: [],
  untranslated: 0,
  orphans: [],
  bytes: 6,
  model: 's2.1-pro-free',
  cost: 0,
  ceiling: 0,
  eleven: { keys: ['a'], model: 'eleven_v3', characters: 5, credits: 5, ceiling: 15 },
  takes: 3,
  final: false,
  checked: false,
}
const account = {
  tier: 'starter',
  charactersUsed: 2550,
  characterLimit: 30000,
  renewsAt: null,
  overage: 0,
  voiceSlots: { used: 0, limit: 10 },
}

/** Waits until `ready` holds, letting React and the stubbed studio answer meanwhile. */
async function until(ready: () => boolean) {
  for (let i = 0; i < 100 && !ready(); i++) {
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
  }
  expect(ready()).toBe(true)
}

describe('GeneratePanel, with lines on ElevenLabs', () => {
  const realFetch = globalThis.fetch
  afterEach(() => {
    globalThis.fetch = realFetch
    document.body.innerHTML = ''
  })

  it('shows what they take of the plan, and asks to use those credits before generating', async () => {
    const started: unknown[] = []
    globalThis.fetch = (async (path: string, init?: RequestInit) => {
      if (path.startsWith('/api/parts/act1/plan')) {
        return Response.json({ ok: true, plan, parallel: 4, elevenAccount: { ok: true, account } })
      }
      if (path.startsWith('/api/parts/act1/jobs') && init?.method === 'POST') {
        started.push(JSON.parse(String(init.body)))
        return Response.json({ error: 'stop here' }, { status: 409 })
      }
      return new Response('', { status: 404 })
    }) as unknown as typeof fetch
    const container = document.createElement('div')
    document.body.append(container)
    const page = createRoot(container)
    await act(() =>
      page.render(
        createElement(
          QueryClientProvider,
          { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) },
          createElement(GeneratePanel, {
            partId: 'act1',
            language: null,
            speaker: null,
            models: {
              draft: 's2.1-pro-free',
              final: 's2.1-pro-free',
              finalStep: false,
              both: false,
            },
          }),
        ),
      ),
    )
    await until(() => (container.textContent ?? '').includes('ElevenLabs · eleven_v3'))
    expect(container.textContent).toContain(
      'ElevenLabs · eleven_v3 · 5 characters of text · about 5 credits, at most 15 credits · 27,450 credits left on your plan',
    )
    const button = (label: string) =>
      [...container.querySelectorAll('button')].find((b) => b.textContent === label)
    await act(() => button('Generate')!.click())
    await until(() => button('Use up to 15 credits') !== undefined)
    expect(started).toEqual([])
    await act(() => button('Use up to 15 credits')!.click())
    await until(() => started.length === 1)
    expect(started[0]).toMatchObject({ keys: ['a', 'b'], confirmedCredits: 15 })
    expect(started[0]).not.toHaveProperty('confirmedCost')

    await act(() => page.unmount())
  })

  it('offers the final recording when only ElevenLabs’ stages differ, naming both models', async () => {
    globalThis.fetch = (async (path: string) =>
      path.startsWith('/api/parts/act1/plan')
        ? Response.json({ ok: true, plan, parallel: 4, elevenAccount: { ok: true, account } })
        : new Response('', { status: 404 })) as unknown as typeof fetch
    const container = document.createElement('div')
    document.body.append(container)
    const page = createRoot(container)
    await act(() =>
      page.render(
        createElement(
          QueryClientProvider,
          { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) },
          createElement(GeneratePanel, {
            partId: 'act1',
            language: null,
            speaker: null,
            models: {
              draft: 's2.1-pro-free · Eleven v3',
              final: 's2.1-pro-free · Multilingual v2',
              finalStep: true,
              both: true,
            },
          }),
        ),
      ),
    )
    const stages = () =>
      container.querySelector('[aria-label="Which recording"]')?.textContent ?? ''
    await until(() => stages() !== '')
    expect(stages()).toBe('Draft s2.1-pro-free · Eleven v3Final s2.1-pro-free · Multilingual v2')
    const final = [...container.querySelectorAll('input[type="radio"]')][1] as HTMLInputElement
    await act(() => final.click())
    await until(() => (container.textContent ?? '').includes('The final recording records'))
    expect(container.textContent).toContain(
      'The final recording records every line whose clip was not made with its voice’s final model yet; draft plans leave final clips alone.',
    )
    await act(() => page.unmount())
  })
})

describe('GeneratePanel, when generation cannot be planned', () => {
  const realFetch = globalThis.fetch
  afterEach(() => {
    globalThis.fetch = realFetch
    document.body.innerHTML = ''
  })

  const cast = {
    file: 'content-studio/narration/cast.json',
    path: 'speakers.narrator.voice',
    message: 'speakers.narrator.voice must be text (it is a number)',
  }
  const cues = {
    file: 'content-studio/narration/act1.edits.json',
    path: '',
    message: 'is not JSON',
  }

  /** Renders the panel over a plan that fails with `problems`, the page having shown `shown`. */
  async function failedPlan(problems: Problem[], shown: Problem[]) {
    globalThis.fetch = (async (path: string) =>
      path.startsWith('/api/parts/act1/plan')
        ? Response.json({ ok: false, problems })
        : new Response('', { status: 404 })) as unknown as typeof fetch
    const container = document.createElement('div')
    document.body.append(container)
    const page = createRoot(container)
    await act(() =>
      page.render(
        createElement(
          QueryClientProvider,
          { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) },
          createElement(
            ProblemScope,
            null,
            createElement(Above, { problems: shown }),
            createElement(GeneratePanel, {
              partId: 'act1',
              language: null,
              speaker: null,
              models: {
                draft: 's2.1-pro-free',
                final: 's2.1-pro-free',
                finalStep: false,
                both: false,
              },
            }),
          ),
        ),
      ),
    )
    await until(() => !(container.textContent ?? '').includes('Planning'))
    return { container, page }
  }

  it('does not repeat a problem the page already shows above it', async () => {
    const { container, page } = await failedPlan([cast, cues], [cast, cues])
    expect(container.textContent).not.toContain(cast.message)
    expect(container.textContent).not.toContain(cues.message)
    expect(container.textContent).toContain(
      'Generation cannot be planned until the problems above are fixed.',
    )
    await act(() => page.unmount())
  })

  it('still lists a problem the page does not show', async () => {
    const { container, page } = await failedPlan([cast, cues], [cast])
    expect(container.textContent).toContain('Generation cannot be planned')
    expect(container.textContent).toContain(cues.message)
    expect(container.textContent).not.toContain(cast.message)
    expect(container.textContent).not.toContain('until the problems above are fixed')
    await act(() => page.unmount())
  })
})

describe('GeneratePanel, checking voices', () => {
  const realFetch = globalThis.fetch
  afterEach(() => {
    globalThis.fetch = realFetch
    document.body.innerHTML = ''
  })

  const models = { draft: 's2.1-pro-free', final: 's2.1-pro-free', finalStep: false, both: false }
  const job = (overrides: Record<string, unknown>) => ({
    id: 'j1',
    kind: 'voice',
    part: 'act1',
    language: null,
    speaker: null,
    status: 'running',
    total: 812,
    done: 120,
    skipped: 0,
    failed: [],
    unlike: 0,
    recording: ['act4-0a1f', 'act4-0a22'],
    removed: 0,
    removingOrphans: false,
    orphanError: null,
    startedAt: '2026-12-21T10:00:00Z',
    finishedAt: null,
    ...overrides,
  })

  async function show(answers: (path: string, init?: RequestInit) => Response) {
    globalThis.fetch = (async (path: string, init?: RequestInit) =>
      answers(path, init)) as unknown as typeof fetch
    const container = document.createElement('div')
    document.body.append(container)
    const page = createRoot(container)
    await act(() =>
      page.render(
        createElement(
          QueryClientProvider,
          { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) },
          createElement(GeneratePanel, { partId: 'act1', language: null, speaker: null, models }),
        ),
      ),
    )
    return { container, page }
  }

  it('offers to check the voices never checked, without new audio, and starts the job', async () => {
    const started: unknown[] = []
    const unvoiced = Array.from({ length: 812 }, (_, i) => `k${i}`)
    const { container, page } = await show((path, init) => {
      if (path.startsWith('/api/parts/act1/plan')) {
        return Response.json({ ok: true, plan: { ...plan, eleven: null, unvoiced }, parallel: 4 })
      }
      if (path.includes('/jobs/latest')) return Response.json(null)
      if (path.startsWith('/api/parts/act1/jobs') && init?.method === 'POST') {
        started.push(JSON.parse(String(init.body)))
        return Response.json({ error: 'stop here' }, { status: 409 })
      }
      return new Response('', { status: 404 })
    })
    await until(() => (container.textContent ?? '').includes('Check 812 voices'))
    expect(container.textContent).toContain(
      '812 lines whose voice was never checked. Checking compares each with its cast voice, without new audio.',
    )
    const button = [...container.querySelectorAll('button')].find(
      (b) => b.textContent === 'Check 812 voices',
    )!
    await act(() => button.click())
    await until(() => started.length === 1)
    expect(started[0]).toMatchObject({ kind: 'voice', keys: unvoiced })
    await act(() => page.unmount())
  })

  it('shows the progress of the voices checked, then what it found', async () => {
    let latest = job({})
    const { container, page } = await show((path) => {
      if (path.includes('/jobs/latest')) return Response.json(latest)
      if (path.startsWith('/api/parts/act1/plan')) {
        return Response.json({ ok: true, plan, parallel: 4 })
      }
      return new Response('', { status: 404 })
    })
    await until(() => (container.textContent ?? '').includes('Checking voices'))
    expect(container.textContent).toContain('120 of 812')
    expect(container.textContent).toContain('Checking act4-0a1f, act4-0a22')
    expect([...container.querySelectorAll('button')].map((b) => b.textContent)).toContain('Cancel')
    latest = job({ status: 'done', done: 812, recording: [], unlike: 3 })
    await until(() => (container.textContent ?? '').includes('Checked voices'))
    expect(container.textContent).toContain('812 voices checked · 3 not like their cast voice')
    expect([...container.querySelectorAll('button')].map((b) => b.textContent)).toContain('Close')
    await act(() => page.unmount())
  })
})

describe('GeneratePanel, when a folder cannot be read', () => {
  const realFetch = globalThis.fetch
  afterEach(() => {
    globalThis.fetch = realFetch
    document.body.innerHTML = ''
  })

  it('names the folder and why, not the route or the status (as-cx6m)', async () => {
    globalThis.fetch = (async () =>
      Response.json(
        { error: { cause: 'permission denied', file: 'audio/music' } },
        { status: 500 },
      )) as unknown as typeof fetch
    const container = document.createElement('div')
    document.body.append(container)
    const page = createRoot(container)
    await act(() =>
      page.render(
        createElement(
          QueryClientProvider,
          { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) },
          createElement(GeneratePanel, {
            partId: 'act1',
            language: null,
            speaker: null,
            models: { draft: 's1', final: 's1', finalStep: false, both: false },
          }),
        ),
      ),
    )
    await until(() => (container.textContent ?? '').includes('could not be planned'))
    expect(container.querySelector('h2')?.textContent).toBe('The recording could not be planned')
    expect(container.textContent).toContain('audio/music: permission denied')
    expect(container.textContent).not.toContain('answered')
    expect(container.querySelector('code')?.textContent).toBe('audio/music')
    await act(() => page.unmount())
  })

  it('says the same when pressing Generate meets it (as-gpig)', async () => {
    const free = { draft: 's2.1-pro-free', final: 's2.1-pro-free', finalStep: false, both: false }
    globalThis.fetch = (async (path: string, init?: RequestInit) => {
      if (path.startsWith('/api/parts/act1/plan')) {
        return Response.json({ ok: true, plan: { ...plan, eleven: null }, parallel: 4 })
      }
      if (path.includes('/jobs/latest')) return Response.json(null)
      if (init?.method === 'POST') {
        return Response.json(
          { error: { cause: 'permission denied', file: 'audio/music' } },
          { status: 500 },
        )
      }
      return new Response('', { status: 404 })
    }) as unknown as typeof fetch
    const container = document.createElement('div')
    document.body.append(container)
    const page = createRoot(container)
    await act(() =>
      page.render(
        createElement(
          QueryClientProvider,
          { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) },
          createElement(GeneratePanel, {
            partId: 'act1',
            language: null,
            speaker: null,
            models: free,
          }),
        ),
      ),
    )
    const generate = () =>
      [...container.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Generate'))
    await until(() => !!generate())
    await act(() => generate()!.click())
    await until(() => (container.textContent ?? '').includes('permission denied'))
    expect(container.querySelector('.adopt-error')?.textContent).toBe(
      'audio/music: permission denied',
    )
    await act(() => page.unmount())
  })
})
