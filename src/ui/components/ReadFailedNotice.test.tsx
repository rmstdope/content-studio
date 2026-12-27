/** The amber box and the red line for a read that failed (as-5ior). */
import { afterAll, describe, expect, it } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { unregisterDom } from '../../../test/dom'
import { ReadFailed } from '../api/core'
import { StudioStopped, STUDIO_STOPPED } from '../studioStopped'
import type { ReadState } from './ReadFailedNotice'

GlobalRegistrator.register()
const { act, createElement } = await import('react')
const { createRoot } = await import('react-dom/client')
const { ProjectUnreadFile, Read, ReadFailedBox, ReadFailedLine, useFirstReadError } =
  await import('./ReadFailedNotice')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
afterAll(unregisterDom)

const error = new ReadFailed('permission denied', 'content-studio/cache/music-takes')

/** The text the element draws, with the project read's unreadable file as `projectFile`. */
async function draw(element: React.ReactElement, projectFile?: string) {
  const host = document.createElement('div')
  const root = createRoot(host)
  await act(async () =>
    root.render(createElement(ProjectUnreadFile.Provider, { value: projectFile }, element)),
  )
  const drawn = host.cloneNode(true) as HTMLElement
  await act(() => root.unmount())
  return drawn
}

const what = 'The takes could not be read'
const lines = (host: HTMLElement) =>
  [...host.querySelectorAll('h2, p')].map((element) => element.textContent)

describe('a read with nothing to show', () => {
  it('has the box: heading, folder and reason, and that it is read again', async () => {
    const host = await draw(createElement(ReadFailedBox, { what, error, shown: false }))
    expect(lines(host)).toEqual([
      what,
      'content-studio/cache/music-takes: permission denied',
      'The studio reads it again when you come back to this window.',
    ])
    expect(host.querySelector('section')?.getAttribute('role')).toBe('alert')
    expect(host.querySelector('button')).toBeNull()
  })

  it('is still said when the project’s box names the same folder', async () => {
    const host = await draw(createElement(ReadFailedBox, { what, error, shown: false }), error.file)
    expect(lines(host)).toHaveLength(3)
  })
})

describe('a read that fails under content already shown', () => {
  it('says "again" and what is still shown', async () => {
    const host = await draw(createElement(ReadFailedBox, { what, error, shown: true }))
    expect(lines(host)).toEqual([
      `${what} again`,
      'content-studio/cache/music-takes: permission denied',
      'What you see is from the last time it could be read.',
    ])
  })

  it('is left to the project’s box when that names the same folder', async () => {
    const host = await draw(createElement(ReadFailedBox, { what, error, shown: true }), error.file)
    expect(host.textContent).toBe('')
  })
})

describe('a studio that stopped', () => {
  it.each([true, false])('says its one line, with no box (shown: %s)', async (shown) => {
    const host = await draw(
      createElement(ReadFailedBox, {
        what,
        error: new StudioStopped(),
        shown,
        sayStopped: true,
      }),
    )
    expect(host.textContent).toBe(STUDIO_STOPPED)
    expect(host.querySelector('section')).toBeNull()
  })
})

describe('a studio that stops under a panel', () => {
  it('is left to the panel’s own actions', async () => {
    const host = await draw(
      createElement(ReadFailedBox, { what, error: new StudioStopped(), shown: true }),
    )
    expect(host.textContent).toBe('')
  })
})

describe('the red line', () => {
  it('says what, where and why', async () => {
    const host = await draw(createElement(ReadFailedLine, { what, error }))
    expect(host.querySelector('.adopt-error')?.textContent).toBe(
      `${what}: content-studio/cache/music-takes: permission denied`,
    )
  })

  it('says only the studio line when it stopped', async () => {
    const host = await draw(createElement(ReadFailedLine, { what, error: new StudioStopped() }))
    expect(host.textContent).toBe(STUDIO_STOPPED)
  })
})

describe('a failed read that is tried again', () => {
  it('keeps its box until the try ends, and loses it when the read works', async () => {
    const host = document.createElement('div')
    const root = createRoot(host)
    const render = (query: ReadState) =>
      act(async () =>
        root.render(
          createElement(Read<string>, {
            query: query as never,
            what,
            loading: 'Loading…',
            children: (data: string) => data,
          }),
        ),
      )
    await render({ data: undefined, error, isFetching: false })
    await render({ data: undefined, error: null, isFetching: true })
    expect(host.querySelector('h2')?.textContent).toBe(what)
    await render({ data: 'the takes', error: null, isFetching: false })
    expect(host.textContent).toBe('the takes')
    await act(() => root.unmount())
  })
})

describe('one box over several reads', () => {
  function First({ queries }: { queries: ReadState[] }) {
    const first = useFirstReadError(...queries)
    return createElement('p', null, first && `${first.error.message} ${first.shown}`)
  }

  it('says the failure with nothing to show before one over what is shown', async () => {
    const queries = [
      { data: 1, error: new Error('again'), isFetching: false },
      { data: undefined, error: new Error('never read'), isFetching: false },
    ]
    const host = await draw(createElement(First, { queries }))
    expect(host.textContent).toBe('never read false')
  })
})
