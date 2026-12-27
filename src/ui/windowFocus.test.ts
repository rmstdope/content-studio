/** Coming back to the window reads a failed read again (as-5ior). */
import { afterAll, afterEach, describe, expect, it } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { focusManager, QueryClient, QueryObserver } from '@tanstack/react-query'
import { unregisterDom } from '../../test/dom'
import { countWindowFocus, refetchIfFailed } from './windowFocus'

GlobalRegistrator.register()
afterAll(unregisterDom)
afterEach(() => focusManager.setEventListener(() => undefined))

const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 5))

/** A query that never reads on focus unless it failed, read once; `reads` counts its reads. */
async function watch(fail: boolean) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.mount()
  let reads = 0
  const observer = new QueryObserver(client, {
    queryKey: ['x'],
    staleTime: 60_000,
    refetchOnWindowFocus: refetchIfFailed,
    queryFn: async () => {
      reads++
      if (fail) throw new Error('unreadable')
      return reads
    },
  })
  const stop = observer.subscribe(() => {})
  await settled()
  return {
    reads: () => reads,
    end() {
      stop()
      client.unmount()
    },
  }
}

describe('the window getting focus', () => {
  it.each([
    [true, 2],
    [false, 1],
  ])('reads again a query that failed (%s), and no other', async (fail, reads) => {
    countWindowFocus()
    const query = await watch(fail)
    window.dispatchEvent(new window.Event('focus'))
    await settled()
    expect(query.reads()).toBe(reads)
    query.end()
  })
})
