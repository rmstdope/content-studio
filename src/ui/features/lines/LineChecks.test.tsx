import { afterAll, describe, expect, it } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { unregisterDom } from '../../../../test/dom'
import type { LineState } from '../../../core/planner'

GlobalRegistrator.register()
const { act, createElement } = await import('react')
const { createRoot } = await import('react-dom/client')
const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
const { LineChecks } = await import('./LineChecks')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

afterAll(unregisterDom)

const line = (overrides: Partial<LineState>) =>
  ({
    key: 'a',
    speaker: 'mira',
    heard: 1,
    alike: 0.61,
    pace: { state: 'ok', ratio: 1, seconds: 2.7, usualSeconds: 2.7, recorded: 20 },
    ...overrides,
  }) as LineState

async function show(
  state: LineState,
  castTake: string | null,
  toggle = (_id: string, _url: string) => {},
) {
  globalThis.fetch = (async (_url: unknown) =>
    Response.json({ ok: true, heard: null })) as typeof fetch
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(() =>
    root.render(
      createElement(
        QueryClientProvider,
        { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) },
        createElement(LineChecks, {
          partId: 'act1',
          line: state,
          minHeard: 0.9,
          minAlike: 0.75,
          paceLimit: 1.5,
          castTake,
          clip: '/clips/a.mp3',
          playing: null,
          toggle,
        }),
      ),
    ),
  )
  return container
}

describe('LineChecks', () => {
  it('shows the three checks, the failing one in the weak colour, with the numbers', async () => {
    const container = await show(line({}), 'f'.repeat(16))
    const rows = [...container.querySelectorAll('.check-row')]
    expect(rows.map((r) => r.querySelector('dt')!.textContent)).toEqual(['Voice', 'Pace', 'Words'])
    expect(rows[0]!.className).toContain('check-weak')
    expect(rows[0]!.textContent).toContain("Doesn't sound like Mira's cast voice.")
    expect(rows[0]!.textContent).toContain('61% alike; 75% or more passes.')
    expect(rows[1]!.className).toContain('check-ok')
    expect(rows[2]!.textContent).toContain('All heard.')
  })

  it('plays the line and its cast voice, one at a time', async () => {
    const played: string[] = []
    const container = await show(line({}), 'f'.repeat(16), (_id, url) => played.push(url))
    const buttons = [...container.querySelectorAll<HTMLButtonElement>('.check-play')]
    expect(buttons.map((b) => b.textContent!.trim())).toEqual(['This line', "Mira's cast voice"])
    await act(() => buttons[1]!.click())
    expect(played).toEqual([`/api/takes/${'f'.repeat(16)}.mp3`])
  })

  it('offers no cast voice to play when it has no take, and says why', async () => {
    const container = await show(line({ alike: null }), null)
    expect(container.querySelectorAll('.check-play')).toHaveLength(0)
    expect(container.textContent).toContain("Can't compare: Mira's cast voice has no take")
  })
})
