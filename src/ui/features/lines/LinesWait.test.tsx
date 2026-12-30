import { afterAll, afterEach, describe, expect, it } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import type { ReactElement } from 'react'
import { unregisterDom } from '../../../../test/dom'

// A DOM for this file only: React reads `window` when react-dom loads, so it is imported after.
GlobalRegistrator.register()
const { act, createElement } = await import('react')
const { createRoot } = await import('react-dom/client')
const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
const { LineTakes } = await import('./LineTakes')
const { GeneratePanel } = await import('./GeneratePanel')
const { LinesWaitBox } = await import('./LinesWaitBox')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const realFetch = globalThis.fetch
afterAll(unregisterDom)
afterEach(() => {
  globalThis.fetch = realFetch
  document.body.innerHTML = ''
})

const why = 'No NVIDIA card was found. Setup says what is missing.'
const full = `Lines can't be recorded yet. ${why}`
const memory = 'The NVIDIA card ran out of memory. Close other programs that use it,'

async function until(ready: () => boolean) {
  // Long enough for a running job to be asked after again (once a second).
  for (let i = 0; i < 300 && !ready(); i++) {
    await act(() => new Promise((resolve) => setTimeout(resolve, 10)))
  }
  expect(ready()).toBe(true)
}

async function show(
  element: ReactElement,
  answers: (path: string, init?: RequestInit) => Response,
) {
  globalThis.fetch = (async (path: string, init?: RequestInit) =>
    answers(path, init)) as unknown as typeof fetch
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(() =>
    root.render(
      createElement(
        QueryClientProvider,
        { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) },
        element,
      ),
    ),
  )
  const button = (name: string) =>
    [...container.querySelectorAll('button')].find((b) => b.textContent === name)
  return { container, root, button }
}

const offWhy = (button: HTMLButtonElement | undefined) =>
  button?.getAttribute('aria-description') ?? null

const plan = {
  keys: ['a'],
  weak: [],
  unmeasured: ['b'],
  unvoiced: ['c'],
  recheck: ['d'],
  missing: 1,
  drafted: 0,
  untracked: 0,
  stale: {},
  uncast: [],
  untranslated: 0,
  orphans: [],
  bytes: 10,
  cost: 0,
  ceiling: 0,
  model: 's2.1-pro-free',
  takes: 1,
  checked: true,
}

const models = { draft: 'm', final: 'm', finalStep: false, both: false }
const panel = () =>
  createElement(GeneratePanel, { partId: 'act1', language: null, speaker: null, models })

const job = (overrides: Record<string, unknown>) => ({
  id: 'j1',
  kind: 'record',
  part: 'act1',
  language: null,
  speaker: null,
  status: 'done',
  total: 12,
  done: 12,
  skipped: 0,
  failed: [],
  unchecked: [],
  stopped: false,
  unlike: 0,
  recording: [],
  removed: 0,
  removingOrphans: false,
  orphanError: null,
  startedAt: '2026-12-21T10:00:00Z',
  finishedAt: null,
  ...overrides,
})

describe('the red box of a narration page', () => {
  it('says lines cannot be recorded, why, and leads to Setup', async () => {
    const { container, root } = await show(createElement(LinesWaitBox), () =>
      Response.json({ why }),
    )
    await until(() => !!container.querySelector('.errbox'))
    expect(container.textContent).toContain("Lines can't be recorded yet.")
    expect(container.textContent).toContain(why)
    expect(container.querySelector('a')?.textContent).toBe('Open Setup')
    await act(() => root.unmount())
  })

  it('is not there when nothing is waited for', async () => {
    let asked = 0
    const { container, root } = await show(createElement(LinesWaitBox), () => {
      asked++
      return Response.json({ why: null })
    })
    await until(() => asked > 0)
    expect(container.textContent).toBe('')
    await act(() => root.unmount())
  })
})

describe('the Generate panel while lines wait', () => {
  it('greys what records or checks words, not the voice check', async () => {
    const { root, button } = await show(panel(), (path) => {
      if (path.startsWith('/api/line-checks')) return Response.json({ why })
      if (path.includes('/jobs/latest')) return Response.json(null)
      return Response.json({ ok: true, plan, parallel: 4 })
    })
    await until(() => offWhy(button('Generate')) === full)
    expect(offWhy(button('Measure 1 clip'))).toBe(full)
    expect(offWhy(button('Check 1 weak line again'))).toBe(full)
    expect(offWhy(button('Check 1 voice'))).toBeNull()
    await act(() => root.unmount())
  })
})

describe('the Generate panel after lines were not checked', () => {
  const finished = async (latest: ReturnType<typeof job>, started: unknown[] = []) => {
    // The job is shown only once it has been seen running.
    let seen = 0
    const shown = await show(panel(), (path, init) => {
      if (init?.method === 'POST') {
        started.push(JSON.parse(String(init.body)))
        return Response.json({ error: 'stop here' }, { status: 409 })
      }
      if (path.includes('/jobs/latest')) {
        return Response.json(seen++ === 0 ? job({ status: 'running', done: 0 }) : latest)
      }
      if (path.startsWith('/api/line-checks')) return Response.json({ why: null })
      return Response.json({ ok: true, plan, parallel: 4 })
    })
    await until(() => !!shown.button('Close'))
    return shown
  }

  it('counts them, lists each in amber and measures them', async () => {
    const started: unknown[] = []
    const unchecked = [{ key: 'elder-03', message: `${memory} then measure the clip.` }]
    const { container, root, button } = await finished(job({ unchecked }), started)
    expect(container.textContent).toContain('12 lines recorded · 1 not checked')
    expect(container.querySelector('.unchecked li')?.textContent).toBe(
      `elder-03: recorded, but not checked. ${memory} then measure the clip.`,
    )
    expect(container.textContent).toContain(
      'Measuring finds its word timings and whether it is weak, without new audio.',
    )
    await act(() => button('Measure 1 clip')!.click())
    await until(() => started.length === 1)
    expect(started[0]).toMatchObject({ kind: 'measure', keys: ['elder-03'] })
    await until(() => (container.textContent ?? '').includes('stop here'))
    await act(() => root.unmount())
  })

  it('says it stopped when the card was lost', async () => {
    const { container, root } = await finished(
      job({
        status: 'cancelled',
        stopped: true,
        done: 5,
        unchecked: [{ key: 'elder-03', message: 'No NVIDIA card was found.' }],
      }),
    )
    expect(container.querySelector('.label')?.textContent).toBe('Stopped')
    expect(container.textContent).toContain('5 of 12 lines')
    expect(container.textContent).toContain(
      '5 lines recorded · 1 not checked · the rest were left as they were',
    )
    await act(() => root.unmount())
  })
})

describe('a line’s takes on a PC', () => {
  const takes = () =>
    createElement(LineTakes, {
      partId: 'act1',
      lineKey: 'a',
      draftModel: 's2.1-pro',
      minAlike: 0.75,
      paceLimit: 1.5,
      playing: null,
      toggle: () => {},
    })

  it('greys Another take while lines wait', async () => {
    const { root, button } = await show(takes(), (path) =>
      path.startsWith('/api/line-checks')
        ? Response.json({ why })
        : Response.json({ ok: true, takes: [] }),
    )
    await until(() => offWhy(button('Another take')) === full)
    await act(() => root.unmount())
  })

  it('says why a take was not checked', async () => {
    const take = {
      id: 'a'.repeat(16),
      at: '2026-12-21T10:00:00Z',
      seconds: 1,
      heard: null,
      notChecked: 'The NVIDIA card ran out of memory.',
      alike: null,
      pace: null,
      current: true,
      changes: [],
    }
    const { container, root } = await show(takes(), (path) =>
      path.startsWith('/api/line-checks')
        ? Response.json({ why: null })
        : Response.json({ ok: true, takes: [take] }),
    )
    await until(() => (container.textContent ?? '').includes('Not checked.'))
    expect(container.textContent).toContain(
      'Not checked. The NVIDIA card ran out of memory. Using it makes it the line’s clip, which you can then measure.',
    )
    await act(() => root.unmount())
  })
})
