import { afterAll, afterEach, describe, expect, it } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { LINE, unreached } from '../../../test/studioStopped'
import { unregisterDom } from '../../../test/dom'
import { until } from '../../../test/until'
import type { ImageRow } from '../../core/images'
import type { EffectRow } from '../../core/effects'
import type { TrackRow } from '../../core/music'

// A DOM for this file only: React reads `window` when react-dom loads, so it is imported after.
GlobalRegistrator.register()
const { act, createElement } = await import('react')
const { createRoot } = await import('react-dom/client')
const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
const { TakesPanel } = await import('./music/TakesPanel')
const { EffectTakesPanel } = await import('./effects/EffectTakesPanel')
const { TakesSection } = await import('./images/TakesSection')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const realFetch = globalThis.fetch
const cleanups: (() => void)[] = []
afterEach(() => {
  globalThis.fetch = realFetch
  cleanups.splice(0).forEach((c) => c())
})
afterAll(unregisterDom)

/** Renders `panel` with no studio to read from, and returns the words once the studio line is in them. */
async function words(panel: ReturnType<typeof createElement>): Promise<string> {
  globalThis.fetch = unreached
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  cleanups.push(() => act(() => root.unmount()))
  act(() => root.render(createElement(QueryClientProvider, { client }, panel)))
  await until(() => expect(container.textContent).toContain(LINE))
  return container.textContent ?? ''
}

describe('a takes panel that cannot be read with the studio stopped', () => {
  it('says the studio line alone for a music track', async () => {
    const track = { id: 'hall', title: 'Lantern hall' } as TrackRow
    expect(await words(createElement(TakesPanel, { track, lists: [] }))).toBe(LINE)
  })

  it('says the studio line alone for a sound effect', async () => {
    const row = { id: 'chest-open', name: 'Chest open' } as EffectRow
    expect(await words(createElement(EffectTakesPanel, { row }))).toBe(LINE)
  })

  it('says the studio line alone for an image', async () => {
    const row = {
      id: 'inn',
      title: 'Inn',
      patches: [],
      areas: [],
      effects: {},
      sharedWith: [],
    } as unknown as ImageRow
    const shown = await words(createElement(TakesSection, { row, active: true, copyGroups: [] }))
    expect(shown).toContain(LINE)
    expect(shown).not.toContain('The takes could not be loaded.')
  })
})
