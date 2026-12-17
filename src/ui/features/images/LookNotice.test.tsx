import { afterAll, afterEach, describe, expect, it } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { unregisterDom } from '../../../../test/dom'
import type { ImageNotices } from '../../../core/imageTakes'

// A DOM for this file only: React reads `window` when react-dom loads, so it is imported after.
GlobalRegistrator.register()
const { act, createElement } = await import('react')
const { createRoot } = await import('react-dom/client')
const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
const { LookNotice } = await import('./LookNotice')
const { noticesEvery } = await import('../../api/images')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
const realFetch = globalThis.fetch
const cleanups: (() => Promise<void>)[] = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup()
})
afterAll(async () => {
  globalThis.fetch = realFetch
  await unregisterDom()
})

const nothing: ImageNotices = { lookNotice: null, upscaleNotice: null, run: null }
const waiting: ImageNotices = { ...nothing, upscaleNotice: { count: 1, download: [] } }
const looks: ImageNotices = {
  ...nothing,
  lookNotice: { count: 2, takesOnly: 0, changed: ['its palette'] },
}

/** The studio's answers to the notices, held until the test gives one. */
function studio() {
  const asked: ((answer: ImageNotices | 'failed') => void)[] = []
  globalThis.fetch = ((path: string) =>
    new Promise<Response>((done) => {
      if (path !== '/api/images/notices') return done(Response.json({ ok: true }))
      asked.push((answer) =>
        done(answer === 'failed' ? new Response('', { status: 500 }) : Response.json(answer)),
      )
    })) as unknown as typeof fetch
  /** Answers every read still waiting. */
  const answer = async (given: ImageNotices | 'failed') => {
    await settle()
    await act(async () => asked.splice(0).forEach((a) => a(given)))
    await settle()
  }
  return { asked, answer }
}

const settle = () => act(async () => new Promise<void>((done) => setTimeout(done, 10)))

/** Mounts the notices of one page; `leave` takes them down and `go` moves to another page. */
function mount(
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
  page = 'act1/',
) {
  const container = document.createElement('div')
  const root = createRoot(container)
  const go = async (to: string) => {
    await act(async () =>
      root.render(
        createElement(QueryClientProvider, { client }, createElement(LookNotice, { page: to })),
      ),
    )
  }
  let left = false
  const leave = async () => {
    if (left) return
    left = true
    await act(async () => root.unmount())
    await settle()
  }
  cleanups.push(leave)
  const text = () => (container.textContent ?? '').replace(/\s+/g, ' ').trim()
  const button = (label: string) =>
    [...container.querySelectorAll('button')].find((b) => b.textContent === label)
  const reread = () =>
    act(async () => {
      void client.refetchQueries({ queryKey: ['image-notices'] })
    })
  return { client, go, open: () => go(page), leave, text, button, reread }
}

const WAITING = 'Waiting to be upscaled.'
const FAILED = "Couldn't check whether every take has reached the game."

describe('the notices above an act’s images', () => {
  it('show nothing until checked, also on coming back to the page', async () => {
    const answers = studio()
    const first = mount()
    await first.open()
    expect(first.text()).toBe('')
    await answers.answer(waiting)
    expect(first.text()).toContain(WAITING)
    await first.leave()

    const again = mount(first.client)
    await again.open()
    expect(again.text()).toBe('')
    await answers.answer(nothing)
    expect(again.text()).toBe('')
  })

  it('show nothing on another page until that page’s own check is back', async () => {
    const answers = studio()
    const page = mount()
    await page.open()
    await answers.answer(waiting)
    await page.go('act1/inn')
    expect(page.text()).toBe('')
    await answers.answer(looks)
    expect(page.text()).toContain("The game's look changed")
    await page.go('act1/')
    expect(page.text()).toBe('')
  })

  it('name a patch the game does not show, and promise nothing (as-8mbj)', async () => {
    const answers = studio()
    const page = mount()
    await page.open()
    await answers.answer({
      ...looks,
      lookNotice: { ...looks.lookNotice!, unshown: ['Bread taken'] },
    })
    expect(page.text()).toContain('The game does not show the patch “Bread taken”')
    expect(page.text()).not.toContain('Nothing needs making again.')
  })

  it('name a patch that needs a new take before Bring all, and promise nothing (as-omjl)', async () => {
    const answers = studio()
    const page = mount()
    await page.open()
    await answers.answer({
      ...looks,
      lookNotice: { ...looks.lookNotice!, needTake: ['Bread taken'] },
    })
    expect(page.text()).toContain('The patch “Bread taken” needs a new take')
    expect(page.text()).not.toContain('Nothing needs making again.')
  })

  it('name an image that needs a new take before Bring all, and promise nothing (as-e82d)', async () => {
    const answers = studio()
    const page = mount()
    await page.open()
    await answers.answer({
      ...looks,
      lookNotice: { ...looks.lookNotice!, needImageTake: ['Lantern hall'] },
    })
    expect(page.text()).toContain('The image “Lantern hall” needs a new take')
    expect(page.text()).not.toContain('Nothing needs making again.')
  })

  it('change when a later reading of the disk differs', async () => {
    const answers = studio()
    const page = mount()
    await page.open()
    await answers.answer({ ...nothing, upscaleNotice: { count: 1, download: ['curl x'] } })
    expect(page.text()).toContain('Waiting for the upscaler.')
    expect(page.button('Bring them to the game')).toBeUndefined()
    await page.reread()
    expect(page.text()).toContain('Waiting for the upscaler.')
    await answers.answer(waiting)
    expect(page.text()).toContain(WAITING)
    expect(page.button('Bring them to the game')).toBeDefined()
  })

  it('give way to one line with Try again when the check fails', async () => {
    const answers = studio()
    const page = mount()
    await page.open()
    await answers.answer(waiting)
    await page.reread()
    await answers.answer('failed')
    expect(page.text()).toBe(`${FAILED}Try again`)
    const tryAgain = () => page.button('Try again')!
    expect(tryAgain().getAttribute('aria-disabled')).toBeNull()

    await act(async () => tryAgain().click())
    await settle()
    expect(page.text()).toBe(`${FAILED}Try again`)
    expect(tryAgain().getAttribute('aria-disabled')).toBe('true')
    await answers.answer('failed')
    expect(page.text()).toBe(`${FAILED}Try again`)

    await act(async () => tryAgain().click())
    await answers.answer(waiting)
    expect(page.text()).toContain(WAITING)
    expect(page.text()).not.toContain(FAILED)
  })

  it('keep the line while Try again checks a page that never had an answer', async () => {
    const answers = studio()
    const page = mount()
    await page.open()
    await answers.answer('failed')
    expect(page.text()).toBe(`${FAILED}Try again`)
    await act(async () => page.button('Try again')!.click())
    await settle()
    expect(page.text()).toBe(`${FAILED}Try again`)
    await answers.answer(nothing)
    expect(page.text()).toBe('')
  })

  it('have the pages read again when what they say changes, for the badges', async () => {
    const answers = studio()
    const page = mount()
    let asked = 0
    const original = page.client.invalidateQueries.bind(page.client)
    page.client.invalidateQueries = ((filters: { queryKey?: unknown[] }) => {
      if (filters.queryKey?.[0] === 'project') asked++
      return original(filters as never)
    }) as typeof page.client.invalidateQueries

    await page.open()
    await answers.answer(looks)
    expect(asked).toBe(0)
    await page.reread()
    await answers.answer(looks)
    expect(asked).toBe(0)
    await page.reread()
    await answers.answer(nothing)
    expect(asked).toBe(1)
  })

  it('have the pages read again when first read in the middle of a run', async () => {
    const answers = studio()
    const page = mount()
    let asked = 0
    const original = page.client.invalidateQueries.bind(page.client)
    page.client.invalidateQueries = ((filters: { queryKey?: unknown[] }) => {
      if (filters.queryKey?.[0] === 'project') asked++
      return original(filters as never)
    }) as typeof page.client.invalidateQueries

    await page.open()
    await answers.answer({ ...looks, run: { running: true, total: 2, done: 0, failed: [] } })
    expect(page.text()).toContain('Bringing images to the new look… 0 of 2')
    expect(asked).toBe(1)
  })
})

describe('how often the notices are read', () => {
  const read = (data: ImageNotices | undefined, errorUpdatedAt = 0, dataUpdatedAt = 1) =>
    noticesEvery({ data, errorUpdatedAt, dataUpdatedAt })
  const run = { running: true, total: 1, done: 0, failed: [] }

  it('is every few seconds, so a download or a take is seen', () => {
    expect(read(nothing)).toBe(3000)
    expect(read(undefined, 0, 0)).toBe(3000)
  })

  it('is every second while a run goes', () => {
    expect(read({ ...nothing, run })).toBe(1000)
  })

  it('stops after a failed check, until Try again', () => {
    expect(read(nothing, 2, 1)).toBe(false)
  })
})
