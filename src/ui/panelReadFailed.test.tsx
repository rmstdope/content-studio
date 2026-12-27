/** A panel that cannot read says which folder or file and why, in its little room (as-5ior). */
import { afterAll, afterEach, describe, expect, it } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { unregisterDom } from '../../test/dom'

// A DOM for this file only: React reads `window` when react-dom loads, so it is imported after.
GlobalRegistrator.register()
const { act, createElement } = await import('react')
const { createRoot } = await import('react-dom/client')
const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
const { LineTakes } = await import('./features/lines/LineTakes')
const { HeardComparison } = await import('./features/lines/HeardComparison')
const { DesignVoice } = await import('./features/audition/DesignVoice')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const realFetch = globalThis.fetch
afterAll(unregisterDom)
afterEach(() => {
  globalThis.fetch = realFetch
  document.body.innerHTML = ''
})

const WHY = 'content-studio/cache/line-takes: permission denied'

/** Draws `element` with every read failing, and waits for it to settle. */
async function draw(element: React.ReactElement) {
  globalThis.fetch = (async () =>
    Response.json(
      { error: { cause: 'permission denied', file: 'content-studio/cache/line-takes' } },
      { status: 500 },
    )) as unknown as typeof fetch
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  await act(async () => root.render(createElement(QueryClientProvider, { client }, element)))
  const settle = async () => {
    for (let i = 0; i < 5; i++) await act(() => new Promise<void>((r) => setTimeout(r, 5)))
  }
  await settle()
  return { host, settle, unmount: () => act(() => root.unmount()) }
}

const lines = (host: HTMLElement) =>
  [...host.querySelectorAll('.read-failed-line')].map((line) => line.textContent)

describe('a line’s takes', () => {
  it('are one red line under the row', async () => {
    const { host, unmount } = await draw(
      createElement(LineTakes, {
        partId: 'act1',
        lineKey: 'a',
        draftModel: 's2.1-pro',
        minAlike: 0.75,
        paceLimit: 1.5,
        playing: null,
        toggle: () => {},
      }),
    )
    expect(lines(host)).toEqual([`The takes could not be read: ${WHY}`])
    await unmount()
  })
})

describe('what Whisper heard', () => {
  it('is one red line under the take', async () => {
    const { host, unmount } = await draw(
      createElement(HeardComparison, { partId: 'act1', lineKey: 'a' }),
    )
    expect(lines(host)).toEqual([`What Whisper heard could not be read: ${WHY}`])
    await unmount()
  })
})

describe('designing a voice', () => {
  const what = `What the previews would say could not be read: ${WHY}`

  it('is one red line in the window, also where ElevenLabs cannot go on', async () => {
    const { host, settle, unmount } = await draw(
      createElement(DesignVoice, {
        characterId: 'narrator',
        name: 'Narrator',
        start: 'A calm, deep narrator',
        auditioning: false,
        onDone: () => {},
        onClose: () => {},
      }),
    )
    expect(lines(host)).toEqual([what])
    const eleven = host.querySelectorAll<HTMLInputElement>('input[type=radio]')[1]!
    await act(async () => eleven.click())
    const design = [...host.querySelectorAll('button')].find(
      (b) => b.textContent === 'Design voices…',
    )!
    await act(async () => design.click())
    await settle()
    expect(lines(host)).toEqual([what])
    expect(host.querySelector('.confirm .read-failed-line')).not.toBeNull()
    await unmount()
  })
})
