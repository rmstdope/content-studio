import { afterAll, describe, expect, it } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { unregisterDom } from '../../test/dom'

GlobalRegistrator.register()
const { act, createElement, useLayoutEffect, useRef } = await import('react')
const { createRoot } = await import('react-dom/client')
const { useKeepFocus } = await import('./useKeepFocus')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
afterAll(unregisterDom)

/** Cards that lose the focus when they are re-ordered, as a moved element can (`drop` makes it happen in the commit). */
function List({ order, drop = false }: { order: string[]; drop?: boolean }) {
  const root = useRef<HTMLDivElement | null>(null)
  useLayoutEffect(() => {
    if (drop) (document.activeElement as HTMLElement | null)?.blur()
  })
  const keep = useKeepFocus(root)
  return createElement(
    'div',
    { ref: root, onFocus: keep.onFocus, onBlur: keep.onBlur },
    order.map((id) => createElement('button', { key: id, id }, id)),
  )
}

describe('useKeepFocus', () => {
  it('gives the focus back to the control it was on after the cards are re-ordered', async () => {
    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)
    await act(async () => root.render(createElement(List, { order: ['a', 'b', 'c'] })))
    const b = host.querySelector<HTMLButtonElement>('#b')!
    await act(async () => b.focus())
    expect(document.activeElement).toBe(b)
    await act(async () => root.render(createElement(List, { order: ['c', 'b', 'a'], drop: true })))
    expect(document.activeElement).toBe(host.querySelector('#b'))
    await act(async () => root.unmount())
  })

  it('leaves the focus alone when the person took it away', async () => {
    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)
    await act(async () => root.render(createElement(List, { order: ['a', 'b'] })))
    await act(async () => host.querySelector<HTMLButtonElement>('#a')!.focus())
    await act(async () => (document.activeElement as HTMLElement).blur())
    await act(async () => root.render(createElement(List, { order: ['b', 'a'] })))
    expect(document.activeElement).toBe(document.body)
    await act(async () => root.unmount())
  })

  it('leaves the focus alone when another control has it', async () => {
    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)
    await act(async () => root.render(createElement(List, { order: ['a', 'b'] })))
    await act(async () => host.querySelector<HTMLButtonElement>('#a')!.focus())
    await act(async () => host.querySelector<HTMLButtonElement>('#b')!.focus())
    await act(async () => root.render(createElement(List, { order: ['b', 'a'] })))
    expect(document.activeElement).toBe(host.querySelector('#b'))
    await act(async () => root.unmount())
  })
})
