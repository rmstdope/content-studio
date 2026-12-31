import { afterAll, afterEach, describe, expect, it } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import type { CopyGroup } from '../../../core/imageCopy'
import type { ImageRow } from '../../../core/images'
import type { ImageTakesView } from '../../../core/imageTakes'
import type { PatchLike } from '../../../core/imagePatchLike'
import { chosenOf } from '../../../core/lockRead'
import { figuresOf } from '../../../core/takeTimes'
import { unregisterDom } from '../../../../test/dom'

// A DOM for this file only: React reads `window` when react-dom loads, so it is imported after.
GlobalRegistrator.register()
const { act, createElement, Fragment } = await import('react')
const { createRoot } = await import('react-dom/client')
const { notifyManager, QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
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
  // React holds a render until `act` is over, so a read that the render asks for starts only then,
  // and TanStack tells of a change from a timer. Hence rounds of `act`, until two in a row end with
  // no read under way.
  const settle = async () => {
    for (let quiet = 0; quiet < 2; quiet = client.isFetching() ? 0 : quiet + 1) {
      await act(async () => new Promise((r) => setTimeout(r, 10)))
    }
  }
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

  /** The takes of an image of a klein project once its last klein take has failed. */
  const kleinFailed = () => {
    const takes = view({ projectModel: 'klein' })
    takes.models[0] = { id: 'klein', installed: true, download: 'whole', failed: true }
    return takes
  }
  const readTakes = async (page: Awaited<ReturnType<typeof show>>, takes: ImageTakesView) => {
    await act(async () => {
      page.client.setQueryData(['image-takes', 'inn'], takes)
      await new Promise((r) => setTimeout(r, 10))
    })
  }

  it('claims no move after a klein take fails with the menu never touched (as-4ku2)', async () => {
    const page = await show({ takes: view({ projectModel: 'klein' }) })
    await page.pick()
    await readTakes(page, kleinFailed())
    expect(page.menu().value).toBe('klein')
    expect(page.text()).not.toContain('Moved from')
  })

  it('still says it moved from a model picked by hand after a klein take fails (as-4ku2)', async () => {
    const page = await show({ takes: view({ projectModel: 'klein' }) })
    await act(async () => {
      page.menu().value = 'qwen-image'
      page.menu().dispatchEvent(new Event('change', { bubbles: true }))
    })
    await page.pick()
    await readTakes(page, kleinFailed())
    expect(page.text()).toContain('Moved from Qwen-Image, which paints from words only.')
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

  it('shows how the picked image stands when the page is told of the pick late (as-wqx8)', async () => {
    const page = await show({ like: { ...ready, state: 'none', take: null } })
    // On a warm run the query's own timer can fire after the click is over, not during it.
    notifyManager.setScheduler((flush) => setTimeout(flush, 5))
    cleanups.push(() => notifyManager.setScheduler((flush) => setTimeout(flush, 0)))
    await page.pick()
    expect(page.text()).toContain('Patches has no take in the game now.')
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

  it('does not send anyone to Setup for klein while the red box says why nothing is made', async () => {
    const why = 'No NVIDIA card was found. Setup says what is missing.'
    const takes = view({
      generator: { ok: false, why, message: why, fix: 'Setup says what is missing.' },
    })
    takes.models[0] = { id: 'klein', installed: false, download: 'absent', failed: false }
    const page = await show({ takes })
    await page.pick()
    expect(page.text()).not.toContain('Setup says how to download it.')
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

describe('the two ways a take can look like the picked image (as-6qpr.3)', () => {
  const choices = (page: Awaited<ReturnType<typeof show>>) => [
    ...page.container.querySelectorAll<HTMLInputElement>('input[type="radio"]'),
  ]
  const posted = (page: Awaited<ReturnType<typeof show>>) =>
    page.calls.filter((c) => c.method === 'POST').at(-1)!.body

  it('says the time of the way picked, and of words alone again after Remove', async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, enabled: false } },
    })
    client.setQueryData(
      ['image-take-times'],
      figuresOf({ klein: [5], 'klein-like': [30], 'klein-layout': [15] }),
    )
    const page = await show({ client, takes: view({ projectModel: 'klein' }) })
    const says = (perTake: string, forFour: string) => {
      const closed = page.container.querySelector('.menu-face > span')!.textContent
      const open = page.menu().querySelector('option[value="klein"]')!.textContent
      expect(closed).toContain(`about ${perTake} a take`)
      expect(open).toContain(`about ${perTake} a take`)
      expect(page.text()).toContain(`about ${forFour} for 4 takes`)
    }
    says('5 s', '20 s')
    await page.pick()
    says('30 s', '2 min')
    await act(async () => choices(page)[1]!.click())
    await page.settle()
    says('15 s', '1 min')
    await page.click('Remove')
    says('5 s', '20 s')
  })

  it('has no choice until an image is picked, then two, the first on', async () => {
    const page = await show()
    expect(choices(page)).toHaveLength(0)
    await page.pick()
    expect(choices(page).map((c) => c.checked)).toEqual([true, false])
    expect(page.text()).toContain('Same character or thing')
    expect(page.text()).toContain('Its scene can come along too, where the two are alike.')
    expect(page.text()).toContain('Same layout')
    expect(page.text()).toContain('Loosely its framing and colours. The prompt says what is in it.')
  })

  it('asks for the same layout, and shows the prompt as it is with the picture it starts from', async () => {
    const page = await show()
    await page.pick()
    await act(async () => choices(page)[1]!.click())
    await page.settle()
    expect(choices(page).map((c) => c.checked)).toEqual([false, true])
    expect(page.container.querySelector('.images-whole pre')!.textContent).toBe(row.prompt)
    expect(page.container.querySelector('.images-whole')!.textContent).toContain(
      'It starts from the picture of Patches, Take 5.',
    )
    await page.click('Make 4 takes')
    expect(posted(page)).toEqual({ count: 4, model: 'klein', like: 'cat', same: 'layout' })
  })

  it('keeps the choice over Change… and another visit, and starts over after Remove', async () => {
    const page = await show()
    await page.pick()
    await act(async () => choices(page)[1]!.click())
    await page.settle()
    await page.click('Change…')
    await act(async () => document.querySelector<HTMLElement>('[role="option"]')!.click())
    await page.click('Use this image')
    expect(choices(page)[1]!.checked).toBe(true)
    page.unmount()
    const again = await show({ client: page.client })
    expect(choices(again)[1]!.checked).toBe(true)
    await again.click('Remove')
    await again.pick()
    expect(choices(again)[0]!.checked).toBe(true)
  })

  it('names no picture to start from while the picked image has none', async () => {
    const page = await show({ like: { ...ready, state: 'none', take: null } })
    await page.pick()
    await act(async () => choices(page)[1]!.click())
    await page.settle()
    expect(choices(page)[1]!.checked).toBe(true)
    expect(page.text()).not.toContain('It starts from the picture')
  })

  it('names no picture to start from while the picked image cannot be read', async () => {
    const page = await show({
      like: {
        ok: false,
        file: 'content-studio/images/lock.json',
        problems: [{ message: 'permission denied' }],
      },
    })
    await page.pick()
    await act(async () => choices(page)[1]!.click())
    await page.settle()
    expect(page.text()).toContain('Patches could not be read')
    expect(page.text()).not.toContain('It starts from the picture')
  })

  it('is off with the rest of the line while takes are made', async () => {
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
    expect(choices(page).map(why)).toEqual([reason, reason])
    await act(async () => choices(page)[1]!.click())
    await page.settle()
    expect(choices(page).map((c) => c.checked)).toEqual([true, false])
  })

  it('leaves ← and → to the choice that has the focus', async () => {
    const takes = view({
      takes: [1, 2, 3].map((n) => ({
        n,
        width: 1024,
        height: 640,
        model: 'klein' as const,
        earlier: false,
        isNew: false,
        look: 'ready' as const,
        cropped: false,
      })),
    })
    const page = await show({ takes })
    await page.pick()
    const right = () =>
      page.container.querySelector('[data-side="right"] .take-row')?.textContent ?? ''
    const before = right()
    choices(page)[0]!.focus()
    await act(async () => {
      choices(page)[0]!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }),
      )
    })
    expect(right()).toBe(before)
  })

  it('says “same layout” on a take in the row, over the big pictures, waiting and failed', async () => {
    const like = { image: 'cat', title: 'Patches', take: 5 }
    const take = (n: number, of?: ImageTakesView['takes'][number]['like']) => ({
      n,
      width: 1024,
      height: 640,
      model: 'klein' as const,
      earlier: false,
      isNew: false,
      look: 'ready' as const,
      cropped: false,
      ...(of && { like: of }),
    })
    const page = await show({
      takes: view({
        takes: [take(1, like), take(2, { ...like, layout: true, earlier: true })],
        making: [
          {
            n: 3,
            state: 'waiting',
            elapsed: 0,
            expected: 20,
            like: { title: 'Patches', layout: true },
          },
        ],
        failed: [{ n: 4, message: 'It stopped.', like: { ...ready, layout: true } }],
        chosen: { known: true, take: 1 },
      }),
    })
    const thumbs = [...page.container.querySelectorAll('[data-strip] .image-thumb-label')].map(
      (t) => t.textContent,
    )
    expect(thumbs).toContain('Take 1like Patches')
    expect(thumbs).toContain('Take 2like Patches, same layout · an earlier take of it')
    expect(thumbs).toContain('Take 3like Patches, same layout')
    expect(thumbs).toContain('Take 4like Patches, same layout')
    expect(page.container.querySelector('[data-side="right"] .take-row')!.textContent).toContain(
      '· like Patches · Take 5, same layout · an earlier take of it',
    )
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
    expect(side('left')).toContain('· like Patches · Take 5 · an earlier take of it')
    expect(side('right')).toContain('· like Patches · Take 5')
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
