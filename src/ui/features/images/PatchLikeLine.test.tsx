import { afterAll, afterEach, describe, expect, it } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import type { CopyGroup, CopySource } from '../../../core/imageCopy'
import type { PatchLike } from '../../../core/imagePatchLike'
import { unregisterDom } from '../../../../test/dom'
import { valuesInEveryWindow } from '../../../../test/stylesheet'

// A DOM for this file only: React reads `window` when react-dom loads, so it is imported after.
GlobalRegistrator.register()
const { act, createElement } = await import('react')
const { createRoot } = await import('react-dom/client')
const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
const { PatchLikeLine } = await import('./PatchLikeLine')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const cleanups: (() => void)[] = []
const realFetch = globalThis.fetch
afterEach(() => {
  cleanups.splice(0).forEach((c) => c())
  globalThis.fetch = realFetch
})
afterAll(unregisterDom)

const source = (id: string, title: string, take: number): CopySource => ({
  id,
  title,
  take,
  size: '64 × 64',
  cropped: false,
  scaled: false,
})
const groups: CopyGroup[] = [
  { id: 'a', title: 'Act I', images: [source('hut', 'Hut', 2), source('cat', 'Patches', 5)] },
]
const { studioAction } = await import('../../studioStopped')
const picked: PatchLike = { image: 'cat', title: 'Patches', state: 'ready', take: 5 }

const wait = async () => {
  for (let i = 0; i < 3; i++) await act(async () => await new Promise((r) => setTimeout(r, 5)))
}

/** Renders the line; a save answers `answer`, and a saved pick shows the like it names. */
async function render(
  first: PatchLike | undefined,
  { making = false, images = groups, answer = { status: 200, body: { ok: true } as unknown } } = {},
) {
  const sent: { method: string; path: string; body: unknown }[] = []
  let like = first
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const draw = async () => {
    await act(async () => {
      root.render(
        createElement(
          QueryClientProvider,
          { client },
          createElement(PatchLikeLine, {
            imageId: 'inn',
            patchId: 'door',
            title: 'Patches appears',
            words: 'Add a sleeping black cat.',
            like,
            groups: images,
            making,
          }),
        ),
      )
    })
  }
  globalThis.fetch = (async (path: string, init?: RequestInit) => {
    const body = JSON.parse(String(init!.body)) as { image: string | null }
    sent.push({ method: init!.method!, path, body })
    if (answer.status === 200) like = body.image === null ? undefined : { ...picked }
    return Response.json(answer.body, { status: answer.status })
  }) as unknown as typeof fetch
  await draw()
  cleanups.push(() => {
    act(() => root.unmount())
    host.remove()
  })
  const button = (name: string) =>
    [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === name)!
  const click = async (el: Element) => {
    await act(async () => void (el as HTMLElement).click())
    await wait()
    await draw()
    await wait()
  }
  const text = () => host.textContent!.replace(/\s+/g, ' ')
  return { host, sent, button, click, text }
}

const dialog = () => document.querySelector('[role="dialog"]')

describe('PatchLikeLine', () => {
  it('never says a picture of a list of no act is in the game (as-bux4)', async () => {
    const own: CopyGroup[] = [
      { id: 'steam', title: 'Steam', images: [{ ...source('cat', 'Patches', 5), ownList: true }] },
    ]
    const { button, click, text } = await render({ ...picked, ownList: true }, { images: own })
    expect(text()).toContain('Looks likePatchesTake 5, chosenChange…Remove')
    await click(button('Change…'))
    const cell = document.querySelector('[data-image="cat"]')!
    expect(cell.textContent).toBe('PatchesTake 5 chosen')
  })

  it('offers only the link while nothing is picked', async () => {
    const { button, host } = await render(undefined)
    expect(button('Make it look like another image…').getAttribute('aria-disabled')).not.toBe(
      'true',
    )
    expect(host.textContent).not.toContain('Looks like')
  })

  it('draws the link quiet, and dimmed while it is off', async () => {
    const style = (link: Element, property: string) =>
      valuesInEveryWindow(link, property).at(-1)?.split(': ')[1]
    const on = (await render(undefined)).button('Make it look like another image…')
    expect(style(on, 'color')).toBe('var(--text-soft)')
    expect(style(on, 'font-size')).toBe('12.5px')
    expect(style(on, 'opacity')).toBeUndefined()
    cleanups.splice(0).forEach((c) => c())
    const off = (await render(undefined, { images: [] })).button('Make it look like another image…')
    expect(off.getAttribute('aria-disabled')).toBe('true')
    expect(style(off, 'opacity')).toBe('0.55')
  })

  it('opens the window with the named images first, and saves the one used', async () => {
    const { button, click, sent, text } = await render(undefined)
    await click(button('Make it look like another image…'))
    expect(dialog()!.textContent).toContain('What should “Patches appears” look like?')
    expect(dialog()!.textContent).toContain('Named in this patch')
    const use = button('Use this image')
    expect(use.getAttribute('aria-disabled')).toBe('true')
    await click(document.querySelector('[data-image="cat"]')!)
    expect(dialog()!.textContent).toContain(
      'Patches · Take 5: new takes are painted to look like it.',
    )
    await click(button('Use this image'))
    expect(sent).toEqual([
      {
        method: 'PATCH',
        path: '/api/images/inn/game-patches/door/like',
        body: { image: 'cat' },
      },
    ])
    expect(dialog()).toBeNull()
    expect(text()).toContain('Looks likePatchesTake 5, in the gameChange…Remove')
    expect(document.activeElement).toBe(button('Change…'))
  })

  it('picks the present image already on Change…, and closing changes nothing', async () => {
    const { button, click, sent } = await render(picked)
    await click(button('Change…'))
    expect(document.querySelector('[data-image="cat"]')!.getAttribute('aria-selected')).toBe('true')
    await click(button('Cancel'))
    expect(dialog()).toBeNull()
    expect(sent).toEqual([])
    expect(document.activeElement).toBe(button('Change…'))
  })

  it('removes the image at once, and focus lands on the link', async () => {
    const { button, click, sent } = await render(picked)
    await click(button('Remove'))
    expect(sent[0]!.body).toEqual({ image: null })
    expect(document.activeElement).toBe(button('Make it look like another image…'))
  })

  it('shows the small picture, and an empty frame with the reason when there is none', async () => {
    const ready = await render(picked)
    expect(ready.host.querySelector('img')!.getAttribute('src')).toBe('/api/images/cat/takes/5')
    const gone = await render({ ...picked, state: 'gone', take: null })
    expect(gone.host.querySelector('img')).toBeNull()
    expect(gone.host.querySelector('.patch-like-empty')).not.toBeNull()
    expect(gone.text()).toContain('no longer in the game')
    expect(gone.text()).toContain(
      'The game no longer lists Patches. Change the image, or remove it.',
    )
  })

  it('is off while takes are made', async () => {
    const why = 'Takes are being made for this patch. Change this when they are done, or Stop.'
    const { button } = await render(picked, { making: true })
    for (const name of ['Change…', 'Remove']) {
      expect(button(name).getAttribute('aria-disabled')).toBe('true')
      expect(button(name).dataset.why).toBe(why)
    }
  })

  it('greys the link with the reason when no other image has a picture', async () => {
    const { button, text } = await render(undefined, { images: [] })
    expect(button('Make it look like another image…').getAttribute('aria-disabled')).toBe('true')
    expect(text()).toContain('No other image has a picture yet.')
  })

  it('keeps the focus when the studio is not running, and drops the line once it answers', async () => {
    const { button, click, text } = await render(undefined)
    await click(button('Make it look like another image…'))
    await click(document.querySelector('[data-image="cat"]')!)
    globalThis.fetch = (async () => {
      throw new TypeError('Failed to fetch')
    }) as unknown as typeof fetch
    await click(button('Use this image'))
    expect(text()).toContain('The studio is not running.')
    expect(document.activeElement).toBe(button('Make it look like another image…'))
    act(() => studioAction())
    await wait()
    expect(text()).not.toContain('The studio is not running.')
  })

  it('says where the edits cannot be read, not that a write failed', async () => {
    const problem = {
      file: 'content-studio/images/edits.json',
      path: 'images.inn',
      message: 'must be an object',
    }
    const { button, click, text } = await render(picked, {
      answer: { status: 409, body: { ok: false, problems: [problem], unread: true } },
    })
    await click(button('Remove'))
    expect(text()).toContain(
      'Not saved: content-studio/images/edits.json images.inn: must be an object. The patch still looks like Patches.',
    )
  })

  it('says an edits file that cannot be parsed is not valid, not that a write failed', async () => {
    const problem = {
      file: 'content-studio/images/edits.json',
      path: '',
      message: 'not valid JSON',
    }
    const { button, click, text } = await render(picked, {
      answer: { status: 409, body: { ok: false, problems: [problem], unread: true } },
    })
    await click(button('Remove'))
    expect(text()).toContain(
      'Not saved: content-studio/images/edits.json: not valid JSON. The patch still looks like Patches.',
    )
  })

  it('says a pick that was not saved, and stays as it was', async () => {
    const answer = {
      status: 409,
      body: {
        ok: false,
        problems: [
          { file: 'content-studio/images/edits.json', path: '', message: 'permission denied' },
        ],
      },
    }
    const none = await render(undefined, { answer })
    await none.click(none.button('Make it look like another image…'))
    await none.click(document.querySelector('[data-image="cat"]')!)
    await none.click(none.button('Use this image'))
    expect(none.text()).toContain(
      'Not saved: content-studio/images/edits.json could not be written: permission denied. The patch still goes by its words alone.',
    )
    expect(document.activeElement).toBe(none.button('Make it look like another image…'))
    const before = await render(picked, { answer })
    await before.click(before.button('Remove'))
    expect(before.text()).toContain('The patch still looks like Patches.')
    expect(before.button('Change…')).toBeDefined()
  })
})
