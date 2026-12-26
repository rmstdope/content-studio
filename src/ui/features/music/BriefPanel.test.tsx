import { afterAll, describe, expect, it } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import type { TrackRow } from '../../../core/music'
import { unregisterDom } from '../../../../test/dom'

// A DOM for this file only: React reads `window` when react-dom loads, so it is imported after.
GlobalRegistrator.register()
const { act, createElement } = await import('react')
const { createRoot } = await import('react-dom/client')
const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
const { BriefPanel } = await import('./BriefPanel')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const realFetch = globalThis.fetch
const cleanups: (() => void)[] = []
afterAll(async () => {
  cleanups.forEach((c) => c())
  globalThis.fetch = realFetch
  await unregisterDom()
})

const track: TrackRow = {
  id: 'hall',
  title: 'Hall',
  plays: null,
  brief: 'our lute',
  seconds: 30,
  bpm: null,
  key: null,
  game: { brief: 'the game’s new lute', seconds: 30, bpm: null, key: null },
  gameChanged: true,
  gameWas: 'the game’s old lute',
  status: 'not-chosen',
  changed: [],
  changes: [],
  chosenAt: null,
  current: { kind: 'none' },
  gameFile: null,
}

/** The Brief panel of `row`, with the requests it sends. */
function render(row: TrackRow) {
  const calls: { method: string; url: string; body: unknown }[] = []
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    calls.push({
      method: init?.method ?? 'GET',
      url,
      body: init?.body ? JSON.parse(String(init.body)) : null,
    })
    return Response.json({ ok: true })
  }) as typeof fetch
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  cleanups.push(() => act(() => root.unmount()))
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } })
  act(() =>
    root.render(
      createElement(
        QueryClientProvider,
        { client },
        createElement(BriefPanel, { track: row, kind: 'act', actName: 'Act I' }),
      ),
    ),
  )
  const notice = () => container.querySelector('[aria-label="The game\'s brief changed"]')
  const button = (name: string) =>
    [...(notice()?.querySelectorAll('button') ?? [])].find((b) => b.textContent === name)!
  return { container, calls, notice, button }
}

describe('a track whose brief the game changed', () => {
  it('says so with the game’s brief now, its brief still in force', () => {
    const { notice } = render(track)
    expect(notice()!.textContent).toContain("The game's brief changed since you changed yours.")
    expect(notice()!.textContent).toContain('the game’s new lute')
    // The bold sentence and the one after it are apart, so they read and copy as two.
    expect(notice()!.textContent).toContain('changed yours. Yours is still the one used.')
  })

  it('takes the game’s brief with Use the game’s', async () => {
    const { calls, button } = render(track)
    await act(async () => button("Use the game's").click())
    expect(calls[0]).toEqual({
      method: 'PATCH',
      url: '/api/music/tracks/hall',
      body: { brief: 'the game’s new lute' },
    })
  })

  it('keeps its own with Keep mine', async () => {
    const { calls, button } = render(track)
    await act(async () => button('Keep mine').click())
    expect(calls[0]).toMatchObject({ method: 'POST', url: '/api/music/tracks/hall/keep-mine' })
  })

  it('shows no notice while the game’s brief is the one the studio’s was written over', () => {
    expect(render({ ...track, gameChanged: false }).notice()).toBeNull()
  })
})

describe('the style added to a track', () => {
  const styled: TrackRow = {
    ...track,
    gameChanged: false,
    style: { game: 'folk', act: 'homely', actWords: 'homely', actOn: true, readable: true },
  }

  it('shows the game’s words and a ticked box with the act’s', () => {
    const { container } = render(styled)
    expect(container.textContent).toContain('Added from the style')
    expect(container.textContent).toContain('The whole game folk')
    expect(container.querySelector<HTMLInputElement>('input[type="checkbox"]')!.checked).toBe(true)
    expect(container.querySelector('a[href="#/music/style"]')!.textContent).toBe(
      'Change on the Style page',
    )
  })

  it('leaves the act’s words out at once', async () => {
    const { container, calls } = render(styled)
    await act(async () => container.querySelector<HTMLInputElement>('[type="checkbox"]')!.click())
    expect(calls[0]).toEqual({
      method: 'PUT',
      url: '/api/music/tracks/hall/act-style',
      body: { on: false },
    })
  })

  it('takes “Saved” away when the tick is changed again', async () => {
    const { container } = render(styled)
    const tick = () => container.querySelector<HTMLInputElement>('[type="checkbox"]')!
    await act(async () => tick().click())
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
    expect(container.querySelector('.saved')).not.toBeNull()
    globalThis.fetch = (async () => {
      throw new TypeError('gone')
    }) as unknown as typeof fetch
    await act(async () => tick().click())
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
    expect(container.textContent).toContain('Could not be saved.')
    expect(container.querySelector('.saved')).toBeNull()
  })

  it('says there is no style, or that it cannot be read', () => {
    const none = { game: '', act: '', actWords: '', actOn: true, readable: true }
    expect(render({ ...styled, style: none }).container.textContent).toContain(
      'Nothing: there is no style yet. Write one on the Style page',
    )
    expect(
      render({ ...styled, style: { ...none, readable: false } }).container.textContent,
    ).toContain(
      'The style cannot be read, so takes are made from the brief alone. See the Style page',
    )
  })
})
