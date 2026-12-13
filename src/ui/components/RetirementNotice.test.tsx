import { afterAll, describe, expect, it } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { LINE, unreached } from '../../../test/studioStopped'
import { unregisterDom } from '../../../test/dom'

import { studioAction } from '../studioStopped'
// A DOM for this file only: React reads `window` when react-dom loads, so it is imported after.
GlobalRegistrator.register()
const { act, createElement } = await import('react')
const { createRoot } = await import('react-dom/client')
const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
const { RetirementNotice } = await import('./RetirementNotice')
const { pressBlankThenEscape } = await import('../../../test/pressBlank')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

afterAll(unregisterDom)

describe('the s1 switch question', () => {
  it('sets the model names and the file name in the mono face', () => {
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    act(() =>
      root.render(
        createElement(
          QueryClientProvider,
          { client: new QueryClient() },
          createElement(RetirementNotice, {
            takes: ['draft', 'final'],
            file: 'content-studio.json',
            now: new Date('2026-10-26T00:00:00Z'),
            onNotNow: () => {},
          }),
        ),
      ),
    )
    act(() => {
      container.querySelector<HTMLButtonElement>('.notice-actions .btn-primary')!.click()
    })
    const mono = [...container.querySelectorAll('.confirm-effects .mono')].map((e) => e.textContent)
    expect(mono).toEqual(['s1', 's2.1-pro', 's1', 's2.1-pro', 'content-studio.json', 's1'])
    act(() => root.unmount())
  })

  it('closes on Escape after a press on a spot in the question that is not a control', () => {
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    act(() =>
      root.render(
        createElement(
          QueryClientProvider,
          { client: new QueryClient() },
          createElement(RetirementNotice, {
            takes: ['draft'],
            file: 'content-studio.json',
            now: new Date('2026-10-26T00:00:00Z'),
            onNotNow: () => {},
          }),
        ),
      ),
    )
    act(() => {
      container.querySelector<HTMLButtonElement>('.notice-actions .btn-primary')!.click()
    })
    act(() => pressBlankThenEscape(container.querySelector('.confirm h2')!))
    expect(container.querySelector('.confirm') === null).toBe(true)
    act(() => root.unmount())
  })
})

describe('the s1 switch with the studio stopped', () => {
  it('says the studio line alone, with Keep and Try again', async () => {
    const realFetch = globalThis.fetch
    globalThis.fetch = unreached
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    try {
      act(() =>
        root.render(
          createElement(
            QueryClientProvider,
            { client: new QueryClient() },
            createElement(RetirementNotice, {
              takes: ['draft'],
              file: 'content-studio.json',
              now: new Date('2026-10-26T00:00:00Z'),
              onNotNow: () => {},
            }),
          ),
        ),
      )
      act(() => {
        container.querySelector<HTMLButtonElement>('.notice-actions .btn-primary')!.click()
      })
      await act(async () => {
        container.querySelector<HTMLButtonElement>('.confirm .btn-primary')!.click()
      })
      for (let i = 0; i < 50 && !container.querySelector('[role="alert"]'); i++) {
        await act(() => new Promise((resolve) => setTimeout(resolve, 10)))
      }
      const box = container.querySelector('[role="alert"]')!
      expect(box.querySelector('.notice-text')!.textContent).toBe(LINE)
      expect([...box.querySelectorAll('button')].map((b) => b.textContent)).toEqual([
        'Keep s1 for now',
        'Try again',
      ])
      // The person is elsewhere by then: dropping the notice takes no focus from there.
      const elsewhere = document.createElement('button')
      container.append(elsewhere)
      elsewhere.focus()
      await act(async () => studioAction())
      expect(document.activeElement === elsewhere).toBe(true)
      expect(container.querySelector('[role="alert"]')).toBeNull()
      expect(container.textContent).not.toContain(LINE)
    } finally {
      act(() => root.unmount())
      globalThis.fetch = realFetch
    }
  })
})
