import { afterAll, describe, expect, it } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { unregisterDom } from '../../../test/dom'

// A DOM for this file only: React reads `window` when react-dom loads, so it is imported after.
GlobalRegistrator.register()
const { act, createElement } = await import('react')
const { createRoot } = await import('react-dom/client')
const { ChangedBox } = await import('./ChangedBox')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

afterAll(unregisterDom)

type Accept = Parameters<typeof ChangedBox>[0]['accept']

function show(canAccept: boolean, accept: Partial<Accept> = {}, mutate = () => {}) {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  act(() =>
    root.render(
      createElement(ChangedBox, {
        changes: [{ name: 'the size', was: 'a', now: 'b' }],
        advice: 'Do this.',
        canAccept,
        accept: { isPending: false, error: null, mutate, ...accept },
        wait: 'Wait.',
        unaccepted: 'Nothing was accepted.',
      }),
    ),
  )
  return { container, unmount: () => act(() => root.unmount()) }
}

describe('the box saying what changed since a take was chosen', () => {
  it('says the changes and the advice, with no Accept when the change cannot be accepted', () => {
    const { container, unmount } = show(false)
    expect(container.querySelector('strong')?.textContent).toBe(
      'Changed since its take was chosen: the size, a → b.',
    )
    expect(container.textContent).toContain('Do this.')
    expect(container.querySelector('button')).toBeNull()
    unmount()
  })

  it('keeps saying why Accept was refused once the change can no longer be accepted', () => {
    const { container, unmount } = show(false, {
      data: { ok: false, message: 'Needs a new take.' },
    })
    expect(container.querySelector('button')).toBeNull()
    expect(container.querySelector('.adopt-error')?.textContent).toBe('Needs a new take.')
    unmount()
  })

  it('runs the accept on a press of Accept', () => {
    let pressed = 0
    const { container, unmount } = show(true, {}, () => pressed++)
    act(() => container.querySelector('button')!.click())
    expect(pressed).toBe(1)
    unmount()
  })

  it('says why a refused Accept was, with the fallback when none is given', () => {
    const refused = show(true, { data: { ok: false, message: 'Too long.' } })
    // Failure lines show only for the newest pressed action; alone, every line shows.
    expect(refused.container.querySelector('.adopt-error')?.textContent).toBe('Too long.')
    refused.unmount()
    const bare = show(true, { data: { ok: false } })
    expect(bare.container.querySelector('.adopt-error')?.textContent).toBe('Nothing was accepted.')
    bare.unmount()
  })

  it('greys Accept with its reason while an accept is running', () => {
    const { container, unmount } = show(true, { isPending: true })
    const button = container.querySelector('button')!
    expect(button.getAttribute('aria-disabled')).toBe('true')
    expect(button.getAttribute('data-why')).toBe('Wait.')
    unmount()
  })
})
