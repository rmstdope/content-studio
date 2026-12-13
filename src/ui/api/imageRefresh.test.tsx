import { afterAll, describe, expect, it } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { unregisterDom } from '../../../test/dom'

// A DOM for this file only: React reads `window` when react-dom loads, so it is imported after.
GlobalRegistrator.register()
const { act, createElement } = await import('react')
const { createRoot } = await import('react-dom/client')
const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
const { useImageMaking, useImageTakes } = await import('./images')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
const realFetch = globalThis.fetch
afterAll(async () => {
  globalThis.fetch = realFetch
  await unregisterDom()
})

/**
 * Renders `useQueryHook` against a studio that answers `answers` in turn, reads once per answer,
 * and says after each read how many times the project had been asked for again.
 */
async function projectReads(useQueryHook: () => { refetch: () => unknown }, answers: unknown[]) {
  let at = 0
  globalThis.fetch = (async () => Response.json(answers[at])) as unknown as typeof fetch
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  let asked = 0
  const original = client.invalidateQueries.bind(client)
  client.invalidateQueries = ((filters: { queryKey?: unknown[] }) => {
    if (filters.queryKey?.[0] === 'project') asked++
    return original(filters as never)
  }) as typeof client.invalidateQueries
  let query!: { refetch: () => unknown }
  function Probe() {
    query = useQueryHook()
    return null
  }
  const root = createRoot(document.createElement('div'))
  const settle = () => act(async () => new Promise((done) => setTimeout(done, 10)))
  await act(async () => {
    root.render(createElement(QueryClientProvider, { client }, createElement(Probe)))
  })
  await settle()
  const seen = [asked]
  for (at = 1; at < answers.length; at++) {
    await act(async () => void (await query.refetch()))
    await settle()
    seen.push(asked)
  }
  await act(async () => root.unmount())
  return seen
}

const takes = (...looks: string[]) => ({
  takes: looks.map((look, i) => ({ n: i + 1, look })),
  making: [],
})

describe('the project is read again when a take lands, for the notices above the images', () => {
  it('on an image’s page, once a take has been brought or could not be', async () => {
    const seen = await projectReads(
      () => useImageTakes('inn'),
      [takes(), takes('bringing'), takes('missing'), takes('missing')],
    )
    expect(seen).toEqual([0, 0, 1, 1])
  })

  it('on an act’s page, once fewer takes are waiting or being made', async () => {
    const seen = await projectReads(useImageMaking, [
      { inn: { takes: 2 } },
      { inn: { takes: 2 } },
      { inn: { takes: 1 } },
      // still being upscaled: not landed yet
      { inn: { takes: 0, bringing: 1 } },
      {},
    ])
    expect(seen).toEqual([0, 0, 1, 1, 2])
  })
})
