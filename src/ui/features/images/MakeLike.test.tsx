import { afterAll, afterEach, describe, expect, it } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import type { CopyGroup } from '../../../core/imageCopy'
import type { ImageRow } from '../../../core/images'
import type { ImageTakesView } from '../../../core/imageTakes'
import type { PatchLike } from '../../../core/imagePatchLike'
import { chosenOf } from '../../../core/lockRead'
import { unregisterDom } from '../../../../test/dom'

// A DOM for this file only: React reads `window` when react-dom loads, so it is imported after.
GlobalRegistrator.register()
const { act, createElement, Fragment } = await import('react')
const { createRoot } = await import('react-dom/client')
const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
const { TakesSection } = await import('./TakesSection')
const { MakeLikeLine, WholePrompt } = await import('./MakeLikeLine')
const { ImageBusyProvider } = await import('./ImageBusy')
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const cleanups: (() => void)[] = []
const realFetch = globalThis.fetch
afterEach(() => {
  cleanups.splice(0).forEach((c) => c())
  globalThis.fetch = realFetch
})
afterAll(unregisterDom)

const row: ImageRow = {
  id: 'inn',
  title: 'Inn',
  partId: 'act1',
  description: 'a low inn with Patches',
  width: 320,
  height: 200,
  words: 'a low inn with Patches',
  changed: false,
  gameChanged: false,
  gameWas: null,
  patches: [],
  areas: [],
  effects: {},
  prompt: 'a low inn with Patches, pixel art',
  actStyle: null,
  sharedWith: [],
  actStyleChange: null,
  chosen: chosenOf(true, null),
  gameFile: null,
  madeFrom: { words: 'a low inn with Patches', style: '', width: 320, height: 200 },
  missing: { patches: 0, areas: 0 },
  status: 'none yet',
  reasons: [],
  changes: [],
  look: { line: '320 × 200', key: 'k', error: null },
  looksOld: false,
  takesOld: false,
}

const groups: CopyGroup[] = [
  {
    id: 'act1',
    title: 'Act I',
    images: [
      { id: 'cat', title: 'Patches', take: 5, size: '64 × 64', cropped: false, scaled: false },
    ],
  },
]

const view = (over: Partial<ImageTakesView> = {}): ImageTakesView => ({
  ok: true,
  generator: { ok: true },
  projectModel: 'z-image-turbo',
  models: [
    { id: 'klein', installed: true, download: 'whole', failed: false },
    { id: 'z-image-turbo', installed: true, download: 'whole', failed: false },
    { id: 'qwen-image', installed: true, download: 'whole', failed: false },
  ],
  takes: [],
  making: [],
  failed: [],
  busy: false,
  chosen: { known: true, take: null },
  lookError: null,
  ...over,
})

const ready: PatchLike = { image: 'cat', title: 'Patches', state: 'ready', take: 5 }

/** The Make tab of an image, with its Looks like line under the prompt. */
async function show({
  takes = view(),
  like = ready as PatchLike | { ok: false; file: string; problems: { message: string }[] },
  copyGroups = groups,
  client = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } }),
  image = row,
} = {}) {
  const calls: { url: string; method: string; body: unknown }[] = []
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    calls.push({
      url: String(url),
      method: init?.method ?? 'GET',
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    })
    return Response.json(String(url).includes('/takes/like') ? like : { ok: true })
  }) as typeof fetch
  client.setQueryData(['image-takes', image.id], takes)
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const unmount = () => {
    act(() => root.unmount())
    container.remove()
  }
  let mounted = true
  cleanups.push(() => mounted && unmount())
  await act(async () => {
    root.render(
      createElement(
        QueryClientProvider,
        { client },
        createElement(
          ImageBusyProvider,
          { value: null },
          createElement(TakesSection, {
            row: image,
            copyGroups,
            prompt: createElement(
              Fragment,
              null,
              createElement(MakeLikeLine, { row: image, copyGroups }),
              createElement(WholePrompt, { row: image }),
            ),
          }),
        ),
      ),
    )
  })
  const settle = () => act(async () => new Promise((r) => setTimeout(r, 10)))
  const button = (name: string) => {
    const found = [...document.querySelectorAll('button')].find(
      (b) => (b.textContent ?? '').replace(/[CD]$/, '').trim() === name,
    )
    if (!found) throw new Error(`no button "${name}"`)
    return found
  }
  const click = async (name: string) => {
    await act(async () => button(name).click())
    await settle()
  }
  const pick = async () => {
    await click('Make it look like another image…')
    await act(async () => document.querySelector<HTMLElement>('[role="option"]')!.click())
    await click('Use this image')
  }
  const menu = () => container.querySelector<HTMLSelectElement>('select.takes-model')!
  return {
    client,
    calls,
    container,
    text: () => container.textContent ?? '',
    button,
    click,
    pick,
    menu,
    settle,
    unmount: () => {
      mounted = false
      unmount()
    },
  }
}

const why = (element: Element) => element.getAttribute('data-why')

describe('the Looks like line on Make', () => {
  it('is a link alone, greyed with the reason when no other image has a picture', async () => {
    const page = await show({ copyGroups: [] })
    expect(why(page.button('Make it look like another image…'))).toBe(
      'No other image has a picture yet.',
    )
    expect(page.text()).not.toContain('Looks like')
    expect(page.text()).not.toContain('Moved from')
  })

  it('groups the images named in the words first, and says what is picked and told to the model', async () => {
    const page = await show()
    await page.click('Make it look like another image…')
    expect(document.body.textContent).toContain('What should it look like?')
    expect(document.body.textContent).toContain('Named in the prompt')
    await act(async () => document.querySelector<HTMLElement>('[role="option"]')!.click())
    expect(document.body.textContent).toContain(
      'Patches · Take 5: new takes are painted to look like it.',
    )
    await page.click('Use this image')
    expect(page.text()).toContain('Looks like')
    expect(page.text()).toContain('Take 5, in the game')
    expect(page.text()).toContain('It looks the same as in the picture.')
    expect(document.activeElement).toBe(page.button('Change…'))
  })

  it('moves the menu to klein, greys the others, and asks for takes like the image', async () => {
    const page = await show()
    expect(page.menu().value).toBe('z-image-turbo')
    await page.pick()
    expect(page.menu().value).toBe('klein')
    const options = [...page.menu().options]
    expect(options.map((o) => o.disabled)).toEqual([false, true, true])
    expect(options[1]!.textContent).toBe('Z-Image-Turbo — paints from words only')
    expect(options[2]!.textContent).toBe('Qwen-Image — paints from words only')
    expect(page.text()).toContain('Moved from Z-Image-Turbo, which paints from words only.')
    await page.click('Make 4 takes')
    expect(page.calls.find((c) => c.method === 'POST')!.body).toEqual({
      count: 4,
      model: 'klein',
      like: 'cat',
    })
  })

  it('takes the pick away on Remove: the menu is back, focus is on the link', async () => {
    const page = await show()
    await page.pick()
    await page.click('Remove')
    expect(page.menu().value).toBe('z-image-turbo')
    expect(page.text()).not.toContain('Moved from')
    expect(document.activeElement).toBe(page.button('Make it look like another image…'))
  })

  it('keeps each image’s own pick and menu until Remove or a reload', async () => {
    const first = await show({ takes: view({ projectModel: 'klein' }) })
    await act(async () => {
      first.menu().value = 'qwen-image'
      first.menu().dispatchEvent(new Event('change', { bubbles: true }))
    })
    await first.pick()
    first.unmount()
    const other = await show({ client: first.client, image: { ...row, id: 'hall' } })
    expect(other.text()).not.toContain('Looks like')
    other.unmount()
    const again = await show({ client: first.client, takes: view({ projectModel: 'klein' }) })
    expect(again.text()).toContain('Looks like')
    await again.click('Remove')
    expect(again.menu().value).toBe('qwen-image')
  })

  it('turns Make off, saying why, when the picked image has no picture', async () => {
    const page = await show({ like: { ...ready, state: 'none', take: null } })
    await page.pick()
    expect(page.text()).toContain(
      'Patches has no take in the game now. Choose one there, change the image, or remove it.',
    )
    expect(why(page.button('Make 4 takes'))).toBe(
      'Patches has no take in the game, so there is nothing to look like. Change the image, or remove it.',
    )
  })

  it('turns Make off with a red line when the picked image cannot be read', async () => {
    const page = await show({
      like: {
        ok: false,
        file: 'content-studio/images/lock.json',
        problems: [{ message: 'permission denied' }],
      },
    })
    await page.pick()
    expect(page.container.querySelector('[role="alert"]')!.textContent).toBe(
      'Patches could not be read: content-studio/images/lock.json: permission denied',
    )
    expect(why(page.button('Make 4 takes'))).toBe(
      'Patches could not be read, so there is nothing to look like. Change the image, or remove it.',
    )
  })

  it('says FLUX.2 klein is not here, and makes nothing', async () => {
    const takes = view()
    takes.models[0] = { id: 'klein', installed: false, download: 'absent', failed: false }
    const page = await show({ takes })
    await page.pick()
    const line = 'FLUX.2 klein is not on this computer. Setup says how to download it.'
    expect(page.text()).toContain(line)
    expect(why(page.button('Make 4 takes'))).toBe(line)
    expect(page.text()).not.toContain('Moved from')
  })

  it('waits while takes are being made', async () => {
    const page = await show()
    await page.pick()
    await act(async () => {
      page.client.setQueryData(
        ['image-takes', 'inn'],
        view({ making: [{ n: 1, state: 'waiting', elapsed: 0, expected: 20 }] }),
      )
      await new Promise((r) => setTimeout(r, 10))
    })
    const reason = 'Takes are being made for this image. Change this when they are done, or Stop.'
    expect(why(page.button('Change…'))).toBe(reason)
    expect(why(page.button('Remove'))).toBe(reason)
    expect(why(page.menu())).toBe(reason)
  })

  it('reads the picked image again after a press of Make, which may have been refused', async () => {
    const page = await show()
    await page.pick()
    const reads = () => page.calls.filter((c) => c.url.includes('/takes/like')).length
    const before = reads()
    await page.click('Make 4 takes')
    expect(reads()).toBeGreaterThan(before)
  })

  it('leaves the page’s keys alone while the window is open', async () => {
    const page = await show()
    let heard = 0
    const listen = () => heard++
    document.addEventListener('keydown', listen)
    await page.click('Make it look like another image…')
    await act(async () => {
      document.activeElement!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'c', bubbles: true }),
      )
    })
    document.removeEventListener('keydown', listen)
    expect(heard).toBe(0)
  })
})

describe('what a take says of the image it was made to look like', () => {
  const take = (n: number, like?: ImageTakesView['takes'][number]['like']) => ({
    n,
    width: 1024,
    height: 640,
    model: 'klein' as const,
    earlier: false,
    isNew: false,
    look: 'ready' as const,
    cropped: false,
    ...(like && { like }),
  })
  const like = { image: 'cat', title: 'Patches', take: 5 }

  it('says it in the row and over the big pictures, also of an earlier take of it', async () => {
    const page = await show({
      takes: view({
        takes: [take(1), take(2, { ...like, earlier: true }), take(3, like)],
        chosen: { known: true, take: 2 },
      }),
    })
    const thumbs = [...page.container.querySelectorAll('[data-strip] .image-thumb-label')].map(
      (t) => t.textContent,
    )
    expect(thumbs).toEqual([
      'Take 1',
      'Take 2like Patches · an earlier take of it',
      'Take 3like Patches',
    ])
    const side = (name: string) =>
      page.container.querySelector(`[data-side="${name}"] .take-row`)!.textContent
    expect(side('left')).toContain('· likePatches · Take 5 · an earlier take of it')
    expect(side('right')).toContain('· likePatches · Take 5')
    expect(side('right')).not.toContain('earlier take')
  })

  it('says it while a take waits and when it fails, and Try again needs that image’s picture', async () => {
    const page = await show({
      takes: view({
        making: [{ n: 1, state: 'waiting', elapsed: 0, expected: 20, like: { title: 'Patches' } }],
        failed: [{ n: 2, message: 'It stopped.', like: { ...ready, state: 'none', take: null } }],
      }),
    })
    const tiles = [...page.container.querySelectorAll('[data-strip] [role="group"]')]
    expect(tiles.map((t) => t.textContent?.includes('like Patches'))).toEqual([true, true])
    expect(why(page.button('Try again'))).toBe(
      'Patches has no take in the game, so there is nothing to look like. Change the image, or remove it.',
    )
  })
})

describe('Try again on a take asked to look like an image that cannot be read', () => {
  it('is off with the reason', async () => {
    const page = await show({
      takes: view({
        failed: [{ n: 1, message: 'It stopped.', like: { ...ready, state: 'unknown' } }],
      }),
    })
    expect(why(page.button('Try again'))).toBe(
      'Patches could not be read, so there is nothing to look like. Change the image, or remove it.',
    )
  })
})
