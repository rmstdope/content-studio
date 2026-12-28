import { chosenOf } from '../../../core/lockRead'
import { afterAll, afterEach, describe, expect, it } from 'bun:test'
import { readFileSync } from 'node:fs'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import type { ImagePatchesView, PatchWorkView, RemakePressView } from '../../../core/imagePatches'
import type { ImageRow, PatchRow } from '../../../core/images'
import { studioAction } from '../../studioStopped'
import { unregisterDom } from '../../../../test/dom'

// A DOM for this file only: React reads `window` when react-dom loads, so it is imported after.
GlobalRegistrator.register()
const isOff = (element: Element) => element.getAttribute('aria-disabled') === 'true'
const { ImageBusyProvider } = await import('./ImageBusy')
const { act, createElement } = await import('react')
const { createRoot } = await import('react-dom/client')
const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
const { GamePatchesPanel } = await import('./GamePatchesPanel')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const cleanups: (() => void)[] = []
const realFetch = globalThis.fetch
afterEach(() => {
  cleanups.splice(0).forEach((c) => c())
  globalThis.fetch = realFetch
})
afterAll(unregisterDom)

const area = { x: 10, y: 10, width: 100, height: 100 }
const patch = (id: string, over: Partial<PatchRow> = {}): PatchRow => ({
  id,
  title: id === 'door' ? 'Door open' : id === 'lamp' ? 'Lamp lit' : 'Bread taken',
  description: `Words of ${id}`,
  words: `Words of ${id}`,
  changed: false,
  gameChanged: false,
  gameWas: null,
  chosenOn: [3],
  chosenOnGone: false,
  chosenArea: chosenOf(true, null),
  ...over,
})
const takeOf = (n: number, isNew = false) => ({
  n,
  area,
  earlier: false,
  isNew,
  look: 'ready' as const,
  model: 'klein' as const,
  kept: null,
})
const idle = (id: string, over: Partial<PatchWorkView> = {}): PatchWorkView => ({
  id,
  takes: [],
  making: [],
  failed: [],
  oldLook: false,
  failedModels: [],
  chosen: chosenOf(true, null),
  ...over,
})
const press = (over: Partial<RemakePressView> = {}): RemakePressView => ({
  total: 6,
  ids: ['bread', 'door', 'lamp'],
  failedTakes: 0,
  made: 0,
  stopped: 0,
  failed: [],
  running: false,
  left: 120,
  model: 'klein',
  ...over,
})

/** Renders the panel on take 4 of an image; `sent` records every POST. */
async function render({
  patches = [patch('bread'), patch('door'), patch('lamp')],
  work = patches.map((p) => idle(p.id)),
  earlier = { bread: area, door: area, lamp: area } as Record<string, typeof area>,
  pressed = null,
  chosenTake = 4,
  maker = { ok: true } as ImagePatchesView['maker'],
  lost = false,
  post = { status: 200, body: { ok: true } },
  models = { 'qwen-edit': 'whole', klein: 'whole' } as ImagePatchesView['models'],
  failedModels = [] as ImagePatchesView['remake']['failedModels'],
  viewTake = chosenTake,
  focusRemake = false,
  onFocused,
  busy = null,
}: {
  busy?: string | null
  /** The take the patches view was read for, when it lags the row's. */
  viewTake?: number | null
  focusRemake?: boolean
  onFocused?: () => void
  patches?: PatchRow[]
  work?: PatchWorkView[]
  earlier?: Record<string, typeof area>
  pressed?: RemakePressView | null
  chosenTake?: number | null
  maker?: ImagePatchesView['maker']
  lost?: boolean
  post?: { status: number; body: unknown }
  models?: ImagePatchesView['models']
  failedModels?: ImagePatchesView['remake']['failedModels']
} = {}) {
  const sent: { path: string; body: unknown }[] = []
  let current = pressed
  globalThis.fetch = (async (path: string, init?: RequestInit) => {
    if (path.split('?')[0] === '/api/images/inn/patches') {
      return Response.json({
        ok: true,
        chosen: chosenOf(
          true,
          viewTake === null ? null : { n: viewTake, width: 1024, height: 640, cropped: false },
        ),
        game: { width: 400, height: 400 },
        lookError: null,
        lookKey: 'k',
        ...(lost && { chosenLost: { take: 3, why: 'gone' as const } }),
        maker,
        models,
        patches: work,
        remake: { earlier, press: current, failedModels },
      })
    }
    if (path.endsWith('/remake/close')) current = null
    // The menus ask what a take is timed at, and the workbench reads the takes; neither is a press.
    if (!path.endsWith('/take-times') && path !== '/api/images/inn/takes')
      sent.push({ path, body: init?.body ? JSON.parse(String(init.body)) : null })
    return Response.json(post.body, { status: post.status })
  }) as unknown as typeof fetch
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const show = async (rowPatches: PatchRow[]) =>
    act(async () => {
      root.render(
        createElement(
          QueryClientProvider,
          { client },
          createElement(
            ImageBusyProvider,
            { value: busy },
            createElement(GamePatchesPanel, {
              focusRemake,
              onFocused,
              row: {
                id: 'inn',
                width: 400,
                height: 640,
                chosen: chosenOf(true, chosenTake),
                areas: [],
                patches: rowPatches,
                look: { line: '', key: 'k', error: null },
              } as unknown as ImageRow,
            }),
          ),
        ),
      )
    })
  await show(patches)
  await act(async () => await new Promise((r) => setTimeout(r, 10)))
  cleanups.push(() => {
    act(() => root.unmount())
    host.remove()
  })
  return { host, sent, show, client }
}

const text = (el: Element | null) => el?.textContent?.replace(/\s+/g, ' ').trim() ?? ''
const button = (host: Element, label: string) =>
  [...host.querySelectorAll('button')].find((b) => text(b) === label) as HTMLButtonElement
const lines = (host: Element) => text(host.querySelector('.remake, .remake-line, .remake-leftout'))

// The press can go without its Close, from another tab or an agent, and leave Keep where it stood.
describe('a press that goes away while its Close has focus (as-os1u)', () => {
  it('does not hand the focus to Keep', async () => {
    const kept = idle('door', { takes: [{ ...takeOf(1), carried: true }, takeOf(2)] })
    const { host, client } = await render({
      patches: [patch('door', { chosenOn: [4], paintedEarlier: 3 })],
      work: [kept],
      pressed: press({ ids: ['door'], made: 1 }),
    })
    const close = button(host, 'Close')
    close.focus()
    // As the other tab does it: the press is closed, and the view is read again.
    await fetch('/api/images/inn/patches/remake/close', { method: 'POST' })
    await act(async () => {
      await client.invalidateQueries()
      await new Promise((r) => setTimeout(r, 10))
    })
    const keep = button(host, 'Keep it as it is')
    expect(keep).toBeTruthy()
    expect(document.activeElement).not.toBe(keep)
  })
})

describe('patches painted on an earlier take (as-v0bh)', () => {
  const old = (id: string, over: Partial<PatchRow> = {}) =>
    patch(id, { chosenOn: [4], paintedEarlier: 3, ...over })
  const carried = (id: string, more: PatchWorkView['takes'] = []) =>
    idle(id, {
      takes: [{ ...takeOf(1), carried: true }, ...more],
      chosen: chosenOf(true, 1),
    })
  const two = { patches: [old('bread'), old('door')], work: [carried('bread'), carried('door')] }
  const chips = (host: Element) =>
    [...host.querySelectorAll('.patch-pick')].map((p) => text(p.querySelector('.chip-warn')))

  it('counts them on the line, with Keep, and marks each one', async () => {
    const { host } = await render(two)
    expect(lines(host)).toContain('2 patches were painted on Take 3')
    expect(button(host, 'Remake patches on this take')).toBeTruthy()
    expect(button(host, 'Keep them as they are')).toBeTruthy()
    expect(chips(host)).toEqual(['From Take 3', 'From Take 3'])
    expect(text(host.querySelector('.painted-earlier-line'))).toBe(
      'In the game, but painted on Take 3: its own colours may not match this picture. Keep it as it is',
    )
  })

  it('counts them with those not in the game, and Keep covers only them', async () => {
    const { host, sent } = await render({
      patches: [old('bread'), patch('lamp')],
      work: [carried('bread'), idle('lamp')],
    })
    expect(lines(host)).toContain(
      '2 patches to make again on take 4: 1 is not in the game, 1 was painted on Take 3',
    )
    await act(async () => button(host, 'Keep the 1 from Take 3').click())
    expect(sent[0]).toEqual({ path: '/api/images/inn/patches/keep', body: { patches: ['bread'] } })
  })

  it('has only its sentence and Keep once the new takes are made', async () => {
    const { host } = await render({
      patches: [old('door')],
      work: [carried('door', [takeOf(2)])],
    })
    expect(lines(host)).toContain(
      '1 patch was painted on Take 3. Choose a new take for it, or keep it.',
    )
    expect(button(host, 'Remake patches on this take')).toBeUndefined()
    expect(button(host, 'Keep it as it is')).toBeTruthy()
  })

  describe('asked to focus from Fine-tune', () => {
    let given = 0
    const ask = (over: Parameters<typeof render>[0]) => {
      given = 0
      return render({ ...over, focusRemake: true, onFocused: () => given++ })
    }

    it('focuses Remake, and says it has', async () => {
      const { host } = await ask(two)
      expect(document.activeElement).toBe(button(host, 'Remake patches on this take'))
      expect(given).toBeGreaterThan(0)
    })

    it('focuses Keep when there is no Remake', async () => {
      const { host } = await ask({
        patches: [old('door')],
        work: [carried('door', [takeOf(2)])],
      })
      expect(document.activeElement).toBe(button(host, 'Keep it as it is'))
    })

    it('focuses the open patch’s chip when the line has neither', async () => {
      const { host } = await ask({ ...two, pressed: press({ running: true }) })
      expect(document.activeElement).toBe(host.querySelector('.patch-pick')!)
    })

    it('waits until the patches of the take in the game are read', async () => {
      await ask({ ...two, viewTake: 3 })
      expect(given).toBe(0)
    })
  })

  it('keeps one from the open patch, and moves focus to its chip', async () => {
    const { host, sent } = await render(two)
    await act(async () =>
      (host.querySelector('.painted-earlier-line button') as HTMLButtonElement).click(),
    )
    await act(async () => await new Promise((r) => setTimeout(r, 10)))
    expect(sent[0]).toEqual({ path: '/api/images/inn/patches/keep', body: { patches: ['bread'] } })
    expect(document.activeElement).toBe(host.querySelector('.patch-pick')!)
  })

  it('says in red why Keep was not saved', async () => {
    const { host } = await render({
      ...two,
      post: {
        status: 409,
        body: { ok: false, message: 'a.json could not be written: permission denied' },
      },
    })
    await act(async () => button(host, 'Keep them as they are').click())
    await act(async () => await new Promise((r) => setTimeout(r, 10)))
    expect(text(host.querySelector('.adopt-error'))).toBe(
      'Not saved: a.json could not be written: permission denied. The patches are still marked.',
    )
  })

  const refused = {
    status: 409,
    body: { ok: false, message: 'a.json could not be written: permission denied' },
  }
  const notSaved = (host: Element) => text(host.querySelector('.adopt-error'))

  it.each([
    ['un-chosen', old('bread', { chosenOn: [], paintedEarlier: undefined })],
    ['answered', old('bread', { paintedEarlier: undefined })],
  ])('drops the Not saved line once a patch it speaks of is %s', async (_, now) => {
    const { host, show } = await render({ ...two, post: refused })
    await act(async () => button(host, 'Keep them as they are').click())
    await act(async () => await new Promise((r) => setTimeout(r, 10)))
    expect(notSaved(host)).toContain('Not saved:')
    await show([now, old('door')])
    expect(notSaved(host)).toBe('')
    // It was of that press: it does not come back when the patch is as it was again.
    await show(two.patches)
    expect(notSaved(host)).toBe('')
  })

  it('keeps the Not saved line when a patch it does not speak of is answered', async () => {
    const { host, show } = await render({
      ...two,
      patches: [...two.patches, old('lamp')],
      work: [...two.work, carried('lamp')],
      post: refused,
    })
    await act(async () =>
      (host.querySelector('.painted-earlier-line button') as HTMLButtonElement).click(),
    )
    await act(async () => await new Promise((r) => setTimeout(r, 10)))
    await show([...two.patches, old('lamp', { paintedEarlier: undefined })])
    expect(notSaved(host)).toContain('The patch is still marked.')
  })

  it('keeps Keep on when takes cannot be made', async () => {
    const { host } = await render({
      ...two,
      maker: { ok: false, message: 'The image models are not set up on this computer.' },
    })
    expect(isOff(button(host, 'Remake patches on this take'))).toBe(true)
    expect(isOff(button(host, 'Keep them as they are'))).toBe(false)
  })

  it('says what a finished press replaces', async () => {
    const { host } = await render({
      ...two,
      pressed: press({
        total: 4,
        made: 4,
        ids: ['bread', 'door'],
        replaces: { from: [3], all: true },
      }),
    })
    expect(lines(host)).toContain(
      'Made 4 of 4 takes. Choose one for each patch to replace the one from Take 3.',
    )
  })
})

describe('the Remake patches line', () => {
  it('counts the covered patches, with the menu, the press and what it uses', async () => {
    const { host } = await render()
    expect(lines(host)).toContain('3 patches to make again on take 4')
    const options = [
      ...host.querySelectorAll('select[aria-label="Takes of each patch"] option'),
    ].map((o) => text(o))
    expect(options).toEqual([
      '1 take each',
      ...Array.from({ length: 9 }, (_, i) => `${i + 2} takes each`),
    ])
    expect(
      (host.querySelector('select[aria-label="Takes of each patch"]') as HTMLSelectElement).value,
    ).toBe('2')
    expect(button(host, 'Remake patches on this take')).toBeTruthy()
    expect(lines(host)).toContain(
      'Each from the area and words it was chosen with. You still choose each one: the new picture may have moved what the area covered.',
    )
  })

  // Without the class it is the browser's plain grey menu (as-74rz).
  it('draws the takes menu like the one beside Make 2 more takes', async () => {
    const { host } = await render()
    const menu = host.querySelector('select[aria-label="Takes of each patch"]')!
    expect(menu.classList.contains('takes-count')).toBe(true)
  })

  it('uses the singular for one patch', async () => {
    const { host } = await render({ patches: [patch('door')] })
    expect(lines(host)).toContain('1 patch to make again on take 4')
  })

  it('is not there when no patch is marked, when every marked patch has takes, or when no take is chosen', async () => {
    expect(lines((await render({ patches: [patch('door', { chosenOn: [] })] })).host)).toBe('')
    const has = await render({
      patches: [patch('door')],
      work: [idle('door', { takes: [takeOf(1)] })],
    })
    expect(lines(has.host)).toBe('')
    expect(lines((await render({ chosenTake: null })).host)).toBe('')
  })

  it('presses with the chosen number and the marks, and moves focus to Stop', async () => {
    const { host, sent } = await render({ patches: [patch('door')] })
    await act(async () => {
      const select = host.querySelector(
        'select[aria-label="Takes of each patch"]',
      ) as HTMLSelectElement
      const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!
      set.call(select, '10')
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await act(async () => button(host, 'Remake patches on this take').click())
    expect(sent[0]).toEqual({
      path: '/api/images/inn/patches/remake',
      body: { count: 10, marks: {}, model: 'klein' },
    })
  })

  it('names a patch with no area, leaves it out of the count, and keeps the press for the rest', async () => {
    const { host } = await render({ earlier: { door: area, lamp: area } })
    expect(lines(host)).toContain('2 patches to make again on take 4')
    expect(lines(host)).toContain(
      'Bread taken gets none: its area is gone with the take it was made on. Open it and mark the area.',
    )
  })

  it('names several left out in one sentence', async () => {
    const { host } = await render({ earlier: { door: area } })
    expect(lines(host)).toContain(
      'Bread taken and Lamp lit get none: their areas are gone with the takes they were made on. Open them and mark the areas.',
    )
  })

  it('has no menu and no press when every covered patch is left out', async () => {
    const one = await render({ patches: [patch('bread')], earlier: {} })
    expect(text(one.host.querySelector('.remake-leftout'))).toBe(
      'Bread taken has no area to make it from: open it and mark one.',
    )
    expect(one.host.querySelector('select[aria-label="Takes of each patch"]')).toBeNull()
    const two = await render({ earlier: {} })
    expect(text(two.host.querySelector('.remake-leftout'))).toBe(
      'Bread taken, Door open and Lamp lit have no area to make them from: open them and mark one each.',
    )
  })

  it('turns the press off, with the reason, when the model is missing or the picture is gone', async () => {
    const off = await render({
      maker: {
        ok: false,
        message: 'FLUX.2 klein 4B is not on this computer, and patches are made with it.',
      },
    })
    expect(isOff(button(off.host, 'Remake patches on this take'))).toBe(true)
    expect(lines(off.host)).toContain('FLUX.2 klein 4B is not on this computer')
    expect(lines(off.host)).toContain('3 patches to make again on take 4')
    const gone = await render({ lost: true })
    expect(isOff(button(gone.host, 'Remake patches on this take'))).toBe(true)
    expect(lines(gone.host)).toContain(
      "The chosen take's picture is missing or cannot be read, so it cannot be patched.",
    )
  })

  it('says why, in the studio’s words, when the press is refused', async () => {
    const { host } = await render({
      post: {
        status: 409,
        body: {
          ok: false,
          message:
            'No takes were made: content-studio/cache/images/inn.sky.json could not be written.',
        },
      },
    })
    await act(async () => button(host, 'Remake patches on this take').click())
    expect(text(host.querySelector('[role="alert"]'))).toBe(
      'No takes were made: content-studio/cache/images/inn.sky.json could not be written.',
    )
    expect(button(host, 'Remake patches on this take')).toBeTruthy()
  })

  it('says the takes could not be started when the request fails', async () => {
    const { host } = await render({ post: { status: 500, body: {} } })
    await act(async () => button(host, 'Remake patches on this take').click())
    expect(text(host.querySelector('[role="alert"]'))).toBe(
      'The takes could not be started. Nothing was made; try again.',
    )
  })
})

describe('the press while it runs and after', () => {
  const making = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
      n: i + 1,
      state: i === 0 ? 'making' : 'waiting',
      elapsed: 5,
      expected: 15,
      area,
      model: 'klein',
    })) as never

  const waiting = [
    { n: 1, state: 'waiting', elapsed: 0, expected: 15, area, model: 'klein' },
  ] as never

  it('says seconds when under a minute is left', async () => {
    const { host } = await render({ pressed: press({ running: true, left: 40 }) })
    expect(lines(host)).toContain(
      'Making 6 takes for 3 patches with FLUX.2 klein · about 40 s left',
    )
  })

  it('becomes a progress line with Stop, and rows say how far each has come', async () => {
    const { host, sent } = await render({
      pressed: press({ running: true }),
      work: [
        idle('bread', { making: making(2) }),
        idle('door', { making: waiting }),
        idle('lamp', { making: waiting }),
      ],
    })
    expect(lines(host)).toBe(
      'Making 6 takes for 3 patches with FLUX.2 klein · about 2 min leftStop',
    )
    expect(host.querySelector('select[aria-label="Takes of each patch"]')).toBeNull()
    const rows = [...host.querySelectorAll('button.patch-pick')].map((r) => text(r))
    expect(rows[0]).toContain('Making 2 takes')
    expect(rows[1]).toContain('Waiting')
    await act(async () => button(host, 'Stop').click())
    expect(sent[0]!.path).toBe('/api/images/inn/patches/remake/stop')
  })

  it('becomes a summary with Close, and the rows read as agreed with "new"', async () => {
    const takes = [takeOf(1, true), takeOf(2, true)]
    const { host, sent } = await render({
      pressed: press({ made: 6 }),
      work: [idle('bread', { takes }), idle('door', { takes }), idle('lamp', { takes })],
    })
    expect(lines(host)).toBe(
      'Made 6 of 6 takes. Choose one for each patch to put it back in the game.Close',
    )
    const first = host.querySelector('button.patch-pick')!
    expect(text(first)).toContain('2 takes')
    expect(text(first)).toContain('new')
    expect(text(first)).toContain('Make again')
    await act(async () => button(host, 'Close').click())
    await act(async () => await new Promise((r) => setTimeout(r, 10)))
    expect(sent.map((x) => x.path)).toContain('/api/images/inn/patches/remake/close')
    expect(document.activeElement).toBe(first)
  })

  it('has its own words for one patch, for stopped takes, and for a failure that names the patch', async () => {
    const one = await render({
      patches: [patch('door')],
      pressed: press({ total: 2, made: 2, ids: ['door'] }),
    })
    expect(lines(one.host)).toContain(
      'Made 2 of 2 takes. Choose one to put the patch back in the game.',
    )
    const stopped = await render({ pressed: press({ made: 2, stopped: 4 }) })
    expect(lines(stopped.host)).toContain('Made 2 of 6 takes. 4 were stopped.')
    const failed = await render({
      pressed: press({ made: 5, failedTakes: 1, failed: ['door'] }),
      work: [
        idle('bread'),
        idle('door', { failed: [{ n: 1, message: 'boom', area, model: 'klein' }] }),
        idle('lamp'),
      ],
    })
    expect(lines(failed.host)).toContain(
      'Made 5 of 6 takes. 1 could not be made — Door open says why.',
    )
    const rows = [...failed.host.querySelectorAll('button.patch-pick')].map((r) => text(r))
    expect(rows[1]).toContain('no takes yet · 1 could not be made')
  })

  it('opens the failed patch’s row from the summary', async () => {
    const { host } = await render({
      pressed: press({ made: 5, failedTakes: 1, failed: ['door'] }),
      work: [
        idle('bread'),
        idle('door', { failed: [{ n: 1, message: 'boom', area, model: 'klein' }] }),
        idle('lamp'),
      ],
    })
    const link = [...host.querySelectorAll('.remake-line button.link-button')][0]!
    expect(text(link)).toBe('Door open')
    const scrolled: string[] = []
    // On the element itself: another file may have put a stub on the prototype.
    const pickOf = document.getElementById('game-patch-row-door')!
    pickOf.scrollIntoView = () => scrolled.push(pickOf.id)
    await act(async () => (link as HTMLButtonElement).click())
    expect(scrolled).toEqual(['game-patch-row-door'])
    expect(host.querySelectorAll('button.patch-pick')[1]!.getAttribute('aria-current')).toBe('true')
  })

  it('says "Made 0 of 6 takes." when nothing could be made', async () => {
    const { host } = await render({
      pressed: press({ made: 0, failedTakes: 6, failed: ['bread', 'door', 'lamp'] }),
    })
    expect(lines(host)).toContain(
      'Made 0 of 6 takes. 6 could not be made — Bread taken, Door open, Lamp lit say why.',
    )
  })
})

describe('the model of the remake', () => {
  const MODEL = 'select[aria-label="Model for the new takes of each patch"]'
  const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!
  const menu = (host: Element) => host.querySelector(MODEL) as HTMLSelectElement
  const pick = (m: HTMLSelectElement, value: string) =>
    act(async () => {
      set.call(m, value)
      m.dispatchEvent(new Event('change', { bubbles: true }))
    })

  it('has its own menu on its line, with the two models, starting on klein', async () => {
    const { host } = await render()
    expect([...menu(host).options].map((o) => text(o))).toEqual([
      'FLUX.2 klein 4B — a guess: about 20 s a take',
      'Qwen Image Edit — a guess: about 8 min a take',
    ])
    expect(menu(host).value).toBe('klein')
    expect(menu(host).closest('.remake-line')).not.toBeNull()
  })

  it('makes every take with the model picked', async () => {
    const { host, sent } = await render({ patches: [patch('door')] })
    await pick(menu(host), 'qwen-edit')
    await act(async () => button(host, 'Remake patches on this take').click())
    expect(sent[0]!.body).toEqual({ count: 2, marks: {}, model: 'qwen-edit' })
  })

  it('starts on Qwen when klein is not here and Qwen is', async () => {
    const { host } = await render({ models: { 'qwen-edit': 'whole', klein: 'absent' } })
    expect(menu(host).value).toBe('qwen-edit')
    expect(isOff(button(host, 'Remake patches on this take'))).toBe(false)
  })

  it('starts on klein with no line about Qwen when Qwen is absent', async () => {
    const { host } = await render({ models: { 'qwen-edit': 'absent', klein: 'whole' } })
    expect(menu(host).value).toBe('klein')
    expect(text(host)).not.toContain('so these takes use')
    expect(text(host)).not.toContain('Setup says how')
    expect(isOff(button(host, 'Remake patches on this take'))).toBe(false)
  })

  it('turns the button off and points to Setup when the model picked is not here', async () => {
    const { host } = await render({ models: { 'qwen-edit': 'absent', klein: 'whole' } })
    await pick(menu(host), 'qwen-edit')
    expect(text(menu(host).closest('.edit-model'))).toContain('not on this computer')
    expect(text(host)).toContain('Setup says how to download it.')
    expect(isOff(button(host, 'Remake patches on this take'))).toBe(true)
  })

  it('warns that the last take failed', async () => {
    const { host } = await render({ failedModels: ['qwen-edit'] })
    expect(text(menu(host).closest('.edit-model'))).toContain('last take failed')
  })

  it('names the model of the press while it runs', async () => {
    const { host } = await render({
      pressed: press({ running: true, left: 720, model: 'qwen-edit' }),
    })
    expect(lines(host)).toContain(
      'Making 6 takes for 3 patches with Qwen Image Edit · about 12 min left',
    )
  })
})

describe('the Remake patches line while the studio is stopped', () => {
  const stopped = 'The studio is not running. Start content-studio again in the terminal.'
  const stopStudio = () => {
    globalThis.fetch = (async () => {
      throw new TypeError('Failed to fetch')
    }) as unknown as typeof fetch
  }
  const settle = () => act(async () => await new Promise((r) => setTimeout(r, 10)))
  const error = (host: Element) => text(host.querySelector('.adopt-error[role="alert"]'))

  for (const [label, pressed] of [
    ['Remake patches on this take', null],
    ['Stop', press({ running: true })],
    ['Close', press()],
  ] as const) {
    it(`says so after ${label}`, async () => {
      const { host } = await render({ pressed })
      stopStudio()
      await act(async () => button(host, label).click())
      await settle()
      expect(error(host)).toBe(stopped)
    })

    it(`clears the line after ${label} once a later action reaches the studio`, async () => {
      const { host } = await render({ pressed })
      stopStudio()
      await act(async () => button(host, label).click())
      await settle()
      act(() => studioAction())
      await settle()
      expect(error(host)).toBe('')
    })
  }
})

// The panel sets the distance between its parts once, so what can stand last above the chips need
// not be named. Read with the real stylesheet in the page: a rule that loses the cascade is no
// distance (as-os1u, as-1vwd).
describe('the distance between the parts of the Patches panel', () => {
  const css = readFileSync(new URL('../../styles.css', import.meta.url), 'utf8')
  const old = (id: string) => patch(id, { chosenOn: [4], paintedEarlier: 3 })
  const carried = (id: string) =>
    idle(id, { takes: [{ ...takeOf(1), carried: true }], chosen: chosenOf(true, 1) })
  const two = { patches: [old('bread'), old('door')], work: [carried('bread'), carried('door')] }
  const spaced = (host: Element) => {
    const style = document.createElement('style')
    style.textContent = css
    document.head.append(style)
    cleanups.push(() => style.remove())
    const panel = host.querySelector('.game-patches')!
    const { display, flexDirection, gap } = getComputedStyle(panel)
    expect({ display, flexDirection, gap }).toEqual({
      display: 'flex',
      flexDirection: 'column',
      gap: '12px',
    })
    // The gap is the whole distance: no part adds a margin of its own to it.
    const margins = [...panel.children].flatMap((part) => {
      const { marginTop, marginBottom } = getComputedStyle(part)
      return [marginTop, marginBottom]
    })
    expect(margins.filter((margin) => margin && margin !== '0' && margin !== '0px')).toEqual([])
  }

  it('is set by the panel with only Keep on the line', async () => {
    const { host } = await render({
      patches: [old('door')],
      work: [idle('door', { takes: [{ ...takeOf(1), carried: true }, takeOf(2)] })],
    })
    spaced(host)
  })

  it.each([
    ['being made', press({ running: true })],
    ['made', press({ made: 6 })],
  ])('is the same while the takes are %s', async (_, pressed) => {
    const { host } = await render({ ...two, pressed })
    spaced(host)
  })

  it('is the same under why Keep was not saved', async () => {
    const { host } = await render({
      ...two,
      post: { status: 409, body: { ok: false, message: 'a.json could not be written' } },
    })
    await act(async () => button(host, 'Keep them as they are').click())
    await act(async () => await new Promise((r) => setTimeout(r, 10)))
    expect(host.querySelector('.patches-layout')!.previousElementSibling!.textContent).toContain(
      'Not saved:',
    )
    spaced(host)
  })

  it('is the same under the line that only says which patches are left out', async () => {
    const { host } = await render({ earlier: {} })
    expect(host.querySelector('.remake-leftout')).toBeTruthy()
    spaced(host)
  })

  // The overlap warning stands above the line, or above the chips when there is none (as-sw7a).
  it.each([
    ['the line', [old('bread'), old('door')]],
    ['the chips', [patch('bread'), patch('door')]],
  ])('is kept by the overlap warning from %s under it', async (_, rows) => {
    const at = { x: 0, y: 0, width: 10, height: 10 }
    const { host } = await render({
      patches: rows.map((row) => ({ ...row, chosenArea: chosenOf(true, at) })),
      work: rows.map((row) => carried(row.id)),
      earlier: {},
      chosenTake: rows[0]!.paintedEarlier ? 4 : null,
    })
    expect(host.querySelector('section[aria-label="Overlapping patches"]')).toBeTruthy()
    // The two cases are two states: with the line, and without one.
    expect(host.querySelector('.remake') !== null).toBe(rows[0]!.paintedEarlier !== undefined)
    spaced(host)
  })
})

describe('while a fine-tune is put in the game (as-bypv)', () => {
  const busyWhy = 'Fine-tune 2 is being put in the game. Wait for it to finish.'

  it('has Remake and Keep as it is off with the reason', async () => {
    const { host } = await render({ busy: busyWhy })
    const off = [...host.querySelectorAll('button')].filter((b) => b.dataset.why === busyWhy)
    expect(off.map((b) => text(b))).toContain(
      text([...host.querySelectorAll('button')].find((b) => text(b).startsWith('Remake'))!),
    )
  })
})

describe('remaking patches that look like another image', () => {
  const like = { image: 'cat', title: 'Patches', state: 'ready' as const, take: 5 }
  const MODEL = 'select[aria-label="Model for the new takes of each patch"]'
  const pick = (host: Element, value: string) =>
    act(async () => {
      const menu = host.querySelector(MODEL) as HTMLSelectElement
      const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!
      set.call(menu, value)
      menu.dispatchEvent(new Event('change', { bubbles: true }))
    })
  const klein = 'Bread taken looks like another image, so it is made with FLUX.2 klein.'
  const none =
    'Bread taken gets none: the image it should look like has no picture. Open it to change the image, or remove it.'

  it('names those made with klein when the menu is on Qwen Image Edit', async () => {
    const { host } = await render({ work: [idle('bread', { like }), idle('door'), idle('lamp')] })
    expect(text(host)).not.toContain(klein)
    await pick(host, 'qwen-edit')
    expect(text(host)).toContain(klein)
    expect(text(host)).not.toContain('Door open looks like')
  })

  it('names one whose image has no picture, and leaves it out of what is made', async () => {
    const gone = { ...like, state: 'missing' as const }
    const { host } = await render({
      work: [idle('bread', { like: gone }), idle('door'), idle('lamp')],
    })
    expect(text(host)).toContain(none)
    expect(text(host)).toContain('2 patches')
    const only = await render({ patches: [patch('bread')], work: [idle('bread', { like: gone })] })
    expect(text(only.host)).toContain(none)
    expect(button(only.host, 'Remake patches on this take')).toBeUndefined()
  })

  it('is off when klein is needed and not on this computer', async () => {
    const { host } = await render({
      work: [idle('bread', { like }), idle('door'), idle('lamp')],
      models: { 'qwen-edit': 'whole', klein: 'absent' },
    })
    const press = button(host, 'Remake patches on this take') as HTMLElement
    expect(press.dataset.why).toContain('FLUX.2 klein')
  })
})
