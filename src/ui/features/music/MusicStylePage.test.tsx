import { afterAll, describe, expect, it } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import type { MusicSummary, TrackRow } from '../../../core/music'
import { unregisterDom } from '../../../../test/dom'

// A DOM for this file only: React reads `window` when react-dom loads, so it is imported after.
GlobalRegistrator.register()
const { act, createElement } = await import('react')
const { createRoot } = await import('react-dom/client')
const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
const { MusicStylePage } = await import('./MusicStylePage')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const realFetch = globalThis.fetch
const cleanups: (() => void)[] = []
afterAll(async () => {
  cleanups.forEach((c) => c())
  globalThis.fetch = realFetch
  await unregisterDom()
})

const row = (id: string, changed: TrackRow['changed'] = []) =>
  ({ id, title: id.toUpperCase(), changed }) as TrackRow

function music(rows: TrackRow[], over: Partial<NonNullable<MusicSummary['style']>> = {}) {
  return {
    lists: [
      {
        id: 'act1',
        kind: 'act' as const,
        title: 'Act I: The Lantern',
        state: 'ok' as const,
        tracks: rows,
        orphans: [],
        dropped: 0,
        canRefresh: false,
      },
    ],
    style: {
      game: 'folk',
      acts: [{ id: 'act1', title: 'Act I: The Lantern', words: '' }],
      readable: true,
      lockRead: true,
      ...over,
    },
  }
}

function render(summary: MusicSummary, answer: unknown = { ok: true }) {
  const calls: { method: string; url: string; body: unknown }[] = []
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    calls.push({
      method: init?.method ?? 'GET',
      url,
      body: init?.body ? JSON.parse(String(init.body)) : null,
    })
    return Response.json(answer)
  }) as typeof fetch
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  cleanups.push(() => {
    act(() => root.unmount())
    container.remove()
  })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } })
  const show = (next: MusicSummary) =>
    act(() =>
      root.render(
        createElement(
          QueryClientProvider,
          { client },
          createElement(MusicStylePage, { music: next }),
        ),
      ),
    )
  show(summary)
  const button = (name: string) =>
    [...container.querySelectorAll('button')].find((b) => b.textContent === name)!
  const press = async (name: string) => {
    await act(async () => button(name).click())
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
  }
  return { container, calls, button, press, show }
}

const older = () => music([row('a', ['style']), row('b', ['act style', 'brief']), row('c')])

describe('the music Style page', () => {
  it('says how many tracks are older than the style, by act', () => {
    const { container } = render(older())
    expect(container.textContent).toContain('2 tracks play a take made before this style.')
    expect(container.textContent).toContain('Act I 2')
    expect(container.querySelector('a[href="#/music/parts/act1?show=attention"]')).not.toBeNull()
  })

  it('has no amber box when nothing is older, and says how takes are made without any words', () => {
    const { container } = render(music([row('a')], { game: '' }))
    expect(container.querySelector('.warnbox')).toBeNull()
    expect(container.textContent).toContain(
      'Until there are words here or for an act, each track is made from its own brief alone.',
    )
  })

  it('asks before accepting, and Cancel writes nothing and gives focus back', async () => {
    const { container, calls, button, press } = render(older())
    await press('Accept all 2')
    expect(container.textContent).toContain('This cannot be undone.')
    expect(document.activeElement).toBe(button('Cancel'))
    await press('Cancel')
    expect(calls).toEqual([])
    expect(document.activeElement).toBe(button('Accept all 2'))
  })

  it('accepts the counted tracks and says what is still marked until Close', async () => {
    const { container, calls, press } = render(older(), {
      ok: true,
      accepted: ['a', 'b'],
      stillMarked: ['b'],
    })
    await press('Accept all 2')
    await press('Accept 2 tracks')
    expect(calls).toEqual([
      { method: 'POST', url: '/api/music/style/accept', body: { tracks: ['a', 'b'] } },
    ])
    expect(container.textContent).toContain('1 track now counts as up to date with this style.')
    expect(container.textContent).toContain('1 is still marked')
    expect(document.activeElement?.className).toContain('notice-ok')
    await press('Close')
    expect(document.activeElement?.textContent).toBe('Style')
    expect(container.querySelector('.notice-ok')).toBeNull()
  })

  it('keeps the question open with the reason when accepting fails', async () => {
    const { container, press } = render(older(), {
      ok: false,
      message: 'The music lock could not be read.',
    })
    await press('Accept all 2')
    await press('Accept 2 tracks')
    expect(container.querySelector('[role="alertdialog"]')!.textContent).toContain(
      'The music lock could not be read.',
    )
  })

  it('shows the problems when accepting fails on a file', async () => {
    const { container, press } = render(older(), {
      ok: false,
      file: 'content-studio.json',
      problems: [{ file: 'content-studio.json', path: '', message: 'not valid JSON' }],
    })
    await press('Accept all 2')
    await press('Accept 2 tracks')
    expect(container.querySelector('[role="alertdialog"]')!.textContent).toContain('not valid JSON')
  })

  it('forgets the question once nothing is older', async () => {
    const { container, press, show } = render(older())
    await press('Accept all 2')
    show(music([row('a')]))
    show(older())
    expect(container.querySelector('[role="alertdialog"]')).toBeNull()
    expect(container.textContent).toContain('Accept all 2')
  })

  it('cannot say which tracks were made in the style while the lock cannot be read', () => {
    const { container } = render(music([row('a', ['style'])], { lockRead: false }))
    expect(container.textContent).toContain(
      'Which tracks were made in this style is not known: the music lock could not be read.',
    )
    expect(container.querySelector('.warnbox button')).toBeNull()
  })

  it('shows a panel in place of the boxes while the style cannot be read', () => {
    const { container } = render(music([], { readable: false }))
    expect(container.textContent).toContain('The style cannot be read')
    expect(container.querySelector('textarea')).toBeNull()
  })

  it('holds a box to what can be saved', () => {
    const { container } = render(music([]))
    expect([...container.querySelectorAll('textarea')].map((box) => box.maxLength)).toEqual([
      2000, 2000,
    ])
  })

  it('saves a box as it is left, and says so', async () => {
    const { container, calls } = render(music([]))
    const box = container.querySelector('textarea')!
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
      set.call(box, 'brass')
      box.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => {
      box.focus()
      box.blur()
    })
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
    expect(calls).toEqual([
      { method: 'PUT', url: '/api/music/style', body: { part: null, text: 'brass' } },
    ])
    expect(container.textContent).toContain('Saved')
  })
})
