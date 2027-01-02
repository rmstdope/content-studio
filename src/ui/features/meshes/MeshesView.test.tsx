import { afterAll, afterEach, describe, expect, it } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import type { MeshRow, MeshesSummary } from '../../../core/meshes'
import type { ChosenMeshState, MeshPageView, MeshStageView } from '../../../core/meshTakes'
import type { MeshesRoute } from '../../route'
import type { TurnKit } from './turn/kit'
import { unregisterDom } from '../../../../test/dom'
import { valuesInEveryWindow } from '../../../../test/stylesheet'

// A DOM for this file only: React reads `window` when react-dom loads, so it is imported after.
GlobalRegistrator.register()
const { act, createElement } = await import('react')
const { createRoot } = await import('react-dom/client')
const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
const { MeshesView } = await import('./MeshesView')
const { forgetChangeDrafts } = await import('./ChangePicture')
const { TurnKitContext } = await import('./turn/kit')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const realFetch = globalThis.fetch
const cleanups: (() => void)[] = []
afterEach(() => {
  globalThis.fetch = realFetch
  cleanups.splice(0).forEach((c) => c())
  window.location.hash = ''
})
afterAll(unregisterDom)

type Post = { url: string; body: unknown }

function render(route: MeshesRoute, answers: Record<string, unknown>, kit?: TurnKit) {
  const posts: Post[] = []
  globalThis.fetch = ((url: string, init?: RequestInit) => {
    if (init?.method === 'POST') {
      posts.push({ url: String(url), body: init.body && JSON.parse(init.body as string) })
      return Promise.resolve(Response.json({ ok: true }))
    }
    const answer = answers[String(url)] ?? {}
    return Promise.resolve(
      answer === 404
        ? Response.json({ error: 'not found' }, { status: 404 })
        : Response.json(typeof answer === 'function' ? answer() : answer),
    )
  }) as typeof fetch
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  cleanups.push(() => {
    act(() => root.unmount())
    container.remove()
  })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  act(() =>
    root.render(
      createElement(
        QueryClientProvider,
        { client },
        kit
          ? createElement(
              TurnKitContext.Provider,
              { value: kit },
              createElement(MeshesView, { route }),
            )
          : createElement(MeshesView, { route }),
      ),
    ),
  )
  const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))))
  const text = () => document.body.textContent!.replace(/\s+/g, ' ')
  const button = (label: string) =>
    [...document.body.querySelectorAll('button')].find(
      (b) => b.textContent!.replace(/\s+/g, ' ').trim() === label,
    )!
  const press = async (label: string) => {
    act(() => button(label).click())
    await settle()
  }
  const key = async (name: string) => {
    act(() => {
      const target = document.querySelector('[role="dialog"]') ?? document.body
      target.dispatchEvent(new window.KeyboardEvent('keydown', { key: name, bubbles: true }))
    })
    await settle()
  }
  return { container, posts, settle, text, button, press, key, client }
}

const row = (name: string, extra: Partial<MeshRow> = {}): MeshRow => ({
  id: name.toLowerCase(),
  name,
  words: `${name} words`,
  kind: 'prop',
  height: 0.6,
  standing: { chosen: { picture: null, mesh: null }, takes: false },
  ...extra,
})

const summary = (rows: MeshRow[]): MeshesSummary => ({
  status: 'ok',
  canRefresh: true,
  rows,
  problems: [],
  unreadable: 0,
  inGame: 0,
})

const chosenMesh: ChosenMeshState = {
  n: 1,
  here: true,
  inGame: true,
  fileExists: true,
  changed: false,
  anotherPicture: null,
  madeFrom: 1,
}

const stage = (ns: number[] = [], extra: Partial<MeshStageView> = {}): MeshStageView => ({
  takes: ns.map((n) => ({ n, seen: true })),
  making: null,
  failed: [],
  secondsPerTake: 20,
  ...extra,
})

const page = (extra: Partial<MeshPageView> = {}): MeshPageView => ({
  id: 'oak-chest',
  name: 'Oak chest',
  kind: 'prop',
  height: 0.6,
  words: { text: 'An oak chest', game: 'An oak chest', mine: false },
  settings: { height: null, detail: 'low', texture: 512, colour: 'picture' },
  secondsPerAdjust: { picture: 40, own: 40 },
  picture: stage(),
  mesh: stage([], { secondsPerTake: 240 }),
  chosen: { ok: true, picture: null, mesh: null },
  ready: true,
  busy: false,
  ...extra,
})

const list: MeshesRoute = { view: 'meshes', page: null }
const onMesh = (tab?: 'picture' | 'mesh' | 'poses'): MeshesRoute => ({
  view: 'meshes',
  page: 'mesh',
  mesh: 'oak-chest',
  ...(tab && { tab }),
})
const shown = (view: MeshPageView, tab?: 'picture' | 'mesh' | 'poses') =>
  render(onMesh(tab), { '/api/meshes/oak-chest': view })

describe('the Meshes list', () => {
  it('lists the game’s meshes with their status, and a row opens its page', async () => {
    const rows = [
      row('Chest', {
        standing: { chosen: { picture: null, mesh: chosenMesh }, takes: true },
      }),
      row('Barrel'),
    ]
    const view = render(list, {
      '/api/meshes': { ok: true, meshes: summary(rows) },
      '/api/meshes/making': { barrel: { making: 2, failed: false } },
    })
    await view.settle()
    expect(view.text()).toContain('The meshes the game asks for. 1 of 2 in the game.')
    expect(view.text()).toContain('In the game')
    expect(view.text()).toContain('Making 2 takes')
    act(() => view.container.querySelector<HTMLElement>('[data-mesh="barrel"]')!.click())
    expect(window.location.hash).toBe('#/meshes/items/barrel')
  })

  // A long description squeezes the Status column: "Making 2 takes" broke onto two lines and its
  // pill into two pieces (as-ub36).
  it('keeps every status on one line beside a long description', async () => {
    const rows = [
      { ...row('Chest'), words: 'A heavy oak chest with iron bands. '.repeat(5) },
      row('Barrel'),
    ]
    const view = render(list, {
      '/api/meshes': { ok: true, meshes: summary(rows) },
      '/api/meshes/making': { barrel: { making: 2, failed: false } },
    })
    await view.settle()
    const pills = [...view.container.querySelectorAll('.mesh-table td:last-child > .chip')]
    expect(pills).toHaveLength(2)
    expect(pills.map((pill) => pill.textContent)).toContain('Making 2 takes')
    for (const pill of pills) {
      expect(valuesInEveryWindow(pill, 'white-space')).toContainEqual(
        expect.stringMatching(/: nowrap$/),
      )
    }
  })

  it('reads the list again when a take is finished', async () => {
    let reads = 0
    let making = 1
    const view = render(list, {
      '/api/meshes': () => {
        reads++
        return { ok: true, meshes: summary([row('Barrel')]) }
      },
      '/api/meshes/making': () => ({ barrel: { making, failed: false } }),
    })
    await view.settle()
    const before = reads
    making = 0
    await act(async () => void (await new Promise((r) => setTimeout(r, 1100))))
    expect(reads).toBeGreaterThan(before)
  })

  it('says how to set it up with no meshes section, and that the game asks for none', async () => {
    const none = render(list, { '/api/meshes': { ok: true, meshes: null } })
    await none.settle()
    expect(none.text()).toContain('This project has no meshes yet')
    cleanups.splice(0).forEach((c) => c())
    const empty = render(list, { '/api/meshes': { ok: true, meshes: summary([]) } })
    await empty.settle()
    expect(empty.text()).toContain('The game asks for no meshes yet.')
  })
})

describe('a mesh the game no longer lists', () => {
  it('goes back to the list', async () => {
    const view = render(onMesh(), { '/api/meshes/oak-chest': 404 })
    await view.settle()
    expect(window.location.hash).toBe('#/meshes')
  })
})

describe('the Picture tab', () => {
  it('makes four takes to begin with, from the game’s words', async () => {
    const view = shown(page())
    await view.settle()
    expect(view.text()).toContain('No picture yet')
    expect(view.text()).toContain('0.6 m tall, from the game.')
    expect(view.text()).toContain('about 1 min 20 s for 4')
    await view.press('Make 4 takes')
    expect(view.posts).toEqual([
      { url: '/api/meshes/oak-chest/make', body: { stage: 'picture', count: 4 } },
    ])
  })

  it('looks at the newest take, chooses it with C and drops with D', async () => {
    const view = shown(page({ picture: stage([1, 2]) }))
    await view.settle()
    expect(view.text()).toContain('Looking at · Take 2')
    expect(view.text()).toContain('No picture chosen yet')
    await view.key('ArrowLeft')
    expect(view.text()).toContain('Looking at · Take 1')
    await view.key('c')
    expect(view.posts.at(-1)).toEqual({
      url: '/api/meshes/oak-chest/choose',
      body: { stage: 'picture', n: 1 },
    })
    expect(window.location.hash).toBe('#/meshes/items/oak-chest?tab=mesh')
  })

  it('drops the looked-at take at once and looks at the one before', async () => {
    const view = shown(page({ picture: stage([1, 2]) }))
    await view.settle()
    await view.key('d')
    expect(view.posts.at(-1)).toEqual({
      url: '/api/meshes/oak-chest/drop',
      body: { stage: 'picture', n: 2 },
    })
    expect(view.text()).toContain('Looking at · Take 1')
  })

  it('asks before un-choosing a picture only when its take is not on this computer', async () => {
    const view = shown(
      page({ chosen: { ok: true, picture: { n: 3, here: false }, mesh: null } }),
      'picture',
    )
    await view.settle()
    expect(view.text()).toContain(
      'Its take is not on this computer, so nothing can be made from it.',
    )
    await view.press('Un-choose')
    expect(view.posts).toEqual([])
    expect(view.text()).toContain('Un-choose take 3?')
    expect(view.text()).toContain('Its take is not on this computer, so the picture is deleted.')
  })

  it('shows what is being made and cancels it', async () => {
    const view = shown(
      page({
        busy: true,
        picture: stage([1], {
          making: {
            current: {
              n: 2,
              parts: [
                { name: 'Drawing the picture', state: 'now' },
                { name: 'Cutting it out', state: 'todo' },
              ],
            },
            waiting: [3, 4],
            secondsLeft: 60,
          },
        }),
      }),
    )
    await view.settle()
    expect(view.text()).toContain('Making take 2')
    expect(view.text()).toContain(
      'about 1 min left for all 3. You can leave this page; they keep going.',
    )
    expect(view.text()).toContain('Takes 3 and 4 · Waiting for another take to finish')
    expect(view.text()).toContain('Takes are being made for this mesh.')
    await view.press('Cancel')
    expect(view.posts.at(-1)!.body).toEqual({ stage: 'picture', ns: [2] })
  })
})

describe('the Mesh tab', () => {
  const picture = { n: 3, here: true }

  it('stays open while a mesh is in the game or being made, with no picture chosen', async () => {
    const inGame = shown(
      page({ chosen: { ok: true, picture: null, mesh: { ...chosenMesh, here: false } } }),
    )
    await inGame.settle()
    expect(inGame.text()).toContain('In the game · Take 1')
    cleanups.splice(0).forEach((c) => c())
    const making = shown(
      page({
        busy: true,
        mesh: stage([], { making: { current: null, waiting: [1], secondsLeft: 240 } }),
      }),
    )
    await making.settle()
    expect(making.text()).toContain('Waiting for another take to finish')
  })

  it('does not take this computer’s take for another’s of the same number', async () => {
    const view = shown(
      page({
        chosen: { ok: true, picture, mesh: { ...chosenMesh, here: false, madeFrom: 3 } },
        mesh: stage([1, 2]),
      }),
    )
    await view.settle()
    expect(view.container.querySelector('.mesh-thumb-chosen')).toBeNull()
    act(() => view.container.querySelector<HTMLElement>('[data-take="1"]')!.click())
    expect(view.text()).toContain('Looking at · Take 1')
    await view.press('Choose C')
    expect(view.posts.at(-1)!.body).toEqual({ stage: 'mesh', n: 1 })
  })

  it('steps to the newest take with ← when the chosen one is not in the row', async () => {
    const view = shown(
      page({
        chosen: { ok: true, picture, mesh: { ...chosenMesh, n: 9, here: false } },
        mesh: stage([1, 2, 3]),
      }),
    )
    await view.settle()
    await view.key('ArrowLeft')
    expect(view.text()).toContain('Looking at · Take 3')
  })

  it('marks the take still in the game behind a humanoid’s waiting choice', async () => {
    const view = shown(
      page({
        kind: 'humanoid',
        chosen: {
          ok: true,
          picture,
          mesh: {
            ...chosenMesh,
            n: 2,
            inGame: false,
            behind: { n: 1, here: true, fileExists: true },
          },
        },
        mesh: stage([1, 2]),
      }),
    )
    await view.settle()
    const first = () => view.container.querySelector<HTMLElement>('[data-take="1"]')!
    expect(first().textContent).toContain('In the game')
    act(() => first().click())
    expect(view.button('Drop D').getAttribute('aria-disabled')).toBe('true')
  })

  it('says when the file behind a waiting choice is no longer in the game', async () => {
    const mesh = {
      ...chosenMesh,
      n: 2,
      inGame: false,
      behind: { n: 1, here: true, fileExists: false },
    }
    const view = shown(
      page({ kind: 'humanoid', chosen: { ok: true, picture, mesh }, mesh: stage([1, 2]) }),
    )
    await view.settle()
    expect(view.text()).toContain('Take 1 is chosen, but its file is no longer in the game.')
    expect(view.text()).toContain('File missing')
    await view.key('f')
    await view.key('ArrowLeft')
    const dialog = document.querySelector('[role="dialog"]')!
    expect(dialog.getAttribute('aria-label')).toBe('Take 1 · Front')
  })

  it('says why Make was refused', async () => {
    const view = shown(page({ chosen: { ok: true, picture, mesh: null } }))
    await view.settle()
    const read = globalThis.fetch
    const message = 'No takes were made: permission denied'
    globalThis.fetch = ((url: string, init?: RequestInit) =>
      init?.method === 'POST'
        ? Promise.resolve(Response.json({ ok: false, message }, { status: 409 }))
        : read(url, init)) as typeof fetch
    await view.press('Make 1 take')
    expect(view.text()).toContain('No takes were made: permission denied')
    // The next action takes it down.
    globalThis.fetch = read
    await view.press('Make 1 take')
    expect(view.text()).not.toContain('No takes were made')
  })

  it('shows four views of the take in the game and asks before un-choosing', async () => {
    const view = shown(
      page({
        chosen: { ok: true, picture, mesh: { ...chosenMesh, madeFrom: 3 } },
        mesh: stage([1]),
      }),
    )
    await view.settle()
    expect(view.text()).toContain('In the game · Take 1')
    for (const side of ['Front', 'Left', 'Back', 'Three-quarter']) {
      expect(view.container.querySelector(`[aria-label="${side} view of take 1"]`)).not.toBeNull()
      const button = `button[aria-label="${side} view of take 1, press to turn it"]`
      expect(view.container.querySelector(`${button} svg`)).not.toBeNull()
    }
    await view.press('Un-choose')
    expect(view.text()).toContain('Un-choose take 1?')
    expect(view.text()).toContain('The game has no mesh here until you choose another.')
    await view.press('Cancel')
    expect(view.posts).toEqual([])
  })

  it('cannot choose a take that does not match its picture, but can drop it', async () => {
    const view = shown(
      page({
        chosen: { ok: true, picture, mesh: null },
        mesh: stage([], { takes: [{ n: 1, seen: true, refused: 'no match' }] }),
      }),
    )
    await view.settle()
    expect(view.text()).toContain('Does not match its picture, so it cannot be chosen.')
    expect(view.button('Choose C').getAttribute('aria-disabled')).toBe('true')
    await view.key('c')
    expect(view.posts).toEqual([])
  })

  it('says on a take what its picture was not painted on, wherever it is shown (as-je59)', async () => {
    const mesh = stage([], {
      takes: [
        { n: 1, seen: true, unpainted: 'all' },
        { n: 2, seen: false, unpainted: ['left'] },
        { n: 3, seen: true },
      ],
    })
    const view = shown(page({ chosen: { ok: true, picture, mesh: chosenMesh }, mesh }))
    await view.settle()
    const row = (n: number) =>
      view.container.querySelector(`[data-take="${n}"] .chip-warn`)?.textContent
    expect([row(1), row(2), row(3)]).toEqual(['Not painted', 'Partly painted', undefined])
    const captions = () => [...view.container.querySelectorAll('.mesh-cap-title')]
    const marks = () => captions().map((c) => c.querySelector('.chip-warn')?.textContent)
    const sentences = () =>
      [...view.container.querySelectorAll('.mesh-unpainted')].map((e) => e.textContent)
    // The take in the game.
    expect(marks()).toEqual(['Not painted'])
    expect(sentences()).toEqual([expect.stringContaining('does not fit this mesh well enough')])
    // And the one looked at, which keeps its mark once seen.
    act(() => view.container.querySelector<HTMLElement>('[data-take="2"]')!.click())
    expect(marks()).toEqual(['Not painted', 'Left side not painted'])
    expect(sentences()[1]).toContain('What was drawn for its left side does not fit this mesh')
    act(() => view.container.querySelector<HTMLElement>('[data-take="3"]')!.click())
    expect(marks()).toEqual(['Not painted', undefined])
    expect(sentences()).toHaveLength(1)
    // Full screen, following the take.
    await view.key('f')
    const dialog = () => document.querySelector('[role="dialog"]')!
    expect(dialog().textContent).not.toContain('painted')
    await view.key('ArrowLeft')
    expect(dialog().textContent).toContain('Left side not painted')
    await view.key('ArrowLeft')
    expect(dialog().textContent).toContain('Not painted')
    expect(dialog().textContent).not.toContain('Left side')
  })

  it('offers to compare under the take in the game, when there is another', async () => {
    const hint = 'Press another take to compare it with this one.'
    const chosen = { ok: true as const, picture, mesh: chosenMesh }
    const two = shown(page({ chosen, mesh: stage([1, 2]) }))
    await two.settle()
    expect(two.text()).toContain(hint)
    act(() => two.container.querySelector<HTMLElement>('[data-take="2"]')!.click())
    expect(two.text()).not.toContain(hint)
  })

  it('offers no comparing with only the take in the game, or with its file gone', async () => {
    for (const [mesh, takes] of [
      [chosenMesh, [1]],
      [{ ...chosenMesh, fileExists: false }, [1, 2]],
    ] as const) {
      const view = shown(page({ chosen: { ok: true, picture, mesh }, mesh: stage([...takes]) }))
      await view.settle()
      expect(view.text()).not.toContain('compare')
      cleanups.splice(0).forEach((c) => c())
    }
  })

  it('does not call a take whose file is gone in the game, in the row either', async () => {
    const view = shown(
      page({
        chosen: { ok: true, picture, mesh: { ...chosenMesh, fileExists: false } },
        mesh: stage([1, 2]),
      }),
    )
    await view.settle()
    const first = view.container.querySelector<HTMLElement>('[data-take="1"]')!
    expect(first.textContent).toBe('Take 1')
    expect(first.className).toContain('mesh-thumb-chosen')
  })

  it('still says a picture is chosen when the mesh’s file is gone', async () => {
    const view = shown(
      page({
        chosen: { ok: true, picture, mesh: { ...chosenMesh, fileExists: false } },
        picture: stage([picture.n]),
        mesh: stage([1]),
      }),
      'picture',
    )
    await view.settle()
    const row = view.container.querySelector<HTMLElement>(`[data-take="${picture.n}"]`)!
    expect(row.textContent).toBe(`Take ${picture.n}Chosen`)
  })

  it('offers no comparing with a take that failed, or beside the Un-choose question', async () => {
    const chosen = { ok: true as const, picture, mesh: chosenMesh }
    const failed = [{ n: 2, reason: 'It stopped.', part: 'Cleaning it up', parts: [] }]
    const only = shown(page({ chosen, mesh: stage([1], { failed }) }))
    await only.settle()
    expect(only.text()).not.toContain('compare')
    cleanups.splice(0).forEach((c) => c())
    const asked = shown(page({ chosen, mesh: stage([1, 2]) }))
    await asked.settle()
    await asked.press('Un-choose')
    expect(asked.text()).not.toContain('compare')
  })

  it('shows what failed: the reason, the part it stopped at, and the take in the row', async () => {
    const reason = 'Cleaning it up stopped: Blender closed before it was done.'
    const view = shown(
      page({
        chosen: { ok: true, picture, mesh: null },
        mesh: stage([], {
          failed: [
            {
              n: 2,
              reason,
              part: 'Cleaning it up',
              parts: [
                { name: 'Colouring it', state: 'done' },
                { name: 'Cleaning it up', state: 'todo' },
                { name: 'Taking its views', state: 'todo' },
              ],
            },
          ],
        }),
      }),
    )
    await view.settle()
    const box = view.container.querySelector<HTMLElement>('.mesh-failed')!
    expect([...box.querySelectorAll('li')].map((li) => li.textContent)).toEqual([
      '✓ Colouring it',
      '! Cleaning it up',
      'Taking its views',
    ])
    expect(box.querySelector('.mesh-part-failed')!.textContent).toBe('! Cleaning it up')
    expect(box.textContent!.indexOf(reason)).toBeLessThan(box.textContent!.indexOf('Colouring it'))
    const thumb = view.container.querySelector<HTMLElement>('[data-take="2"]')!
    expect(thumb.className).toContain('mesh-thumb-bad')
    expect(thumb.querySelector('.mesh-thumb-failed')!.textContent).toBe('!')
    expect(thumb.textContent).toBe('!Take 2Could not be made')
  })

  it('marks a take that does not match its picture red in the row', async () => {
    const view = shown(
      page({
        chosen: { ok: true, picture, mesh: null },
        mesh: stage([], { takes: [{ n: 1, seen: true, refused: 'no match' }] }),
      }),
    )
    await view.settle()
    expect(view.container.querySelector('[data-take="1"]')!.className).toContain('mesh-thumb-bad')
  })

  it('says why a take could not be made and tries again', async () => {
    const view = shown(
      page({
        chosen: { ok: true, picture, mesh: null },
        mesh: stage([], {
          failed: [
            {
              n: 2,
              reason: 'Cleaning it up stopped: Blender closed before it was done.',
              part: 'Cleaning it up',
              parts: [],
            },
          ],
        }),
      }),
    )
    await view.settle()
    expect(view.text()).toContain('Starts again at Cleaning it up.')
    await view.press('Try again')
    expect(view.posts.at(-1)).toEqual({
      url: '/api/meshes/oak-chest/retry',
      body: { stage: 'mesh', n: 2 },
    })
  })

  it('says a humanoid’s chosen mesh is not in the game yet, and links to its poses', async () => {
    const view = shown(
      page({
        kind: 'humanoid',
        chosen: { ok: true, picture, mesh: { ...chosenMesh, inGame: false } },
        mesh: stage([1]),
        poses: { 1: { state: 'made' } },
      }),
      'mesh',
    )
    await view.settle()
    expect(view.text()).toContain('Take 1 is chosen, but not in the game yet. Check its poses')
    expect(view.text()).toContain('Poses Not chosen')
    const link = [...view.container.querySelectorAll('a')].find(
      (a) => a.textContent === 'Check its poses',
    )!
    expect(link.getAttribute('href')).toBe('#/meshes/items/oak-chest?tab=poses')
    await view.press('Un-choose')
    expect(view.posts.at(-1)!.body).toEqual({ stage: 'mesh' })
  })

  it('goes to Poses after a humanoid’s mesh is chosen', async () => {
    const view = shown(
      page({ kind: 'humanoid', chosen: { ok: true, picture, mesh: null }, mesh: stage([1]) }),
      'mesh',
    )
    await view.settle()
    await view.press('Choose C')
    expect(window.location.hash).toBe('#/meshes/items/oak-chest?tab=poses')
  })

  it('turns choosing off while what is chosen cannot be read', async () => {
    const view = shown(
      page({
        chosen: { ok: false, problems: [{ file: 'lock.json', path: '', message: 'denied' }] },
        mesh: stage([1]),
      }),
    )
    await view.settle()
    expect(view.text()).toContain('What is chosen could not be read.')
    expect(view.text()).toContain('Not known')
    expect(view.button('Choose C').getAttribute('aria-disabled')).toBe('true')
  })

  it('points to Setup when something is missing', async () => {
    const view = shown(page({ ready: false, chosen: { ok: true, picture, mesh: null } }))
    await view.settle()
    expect(view.text()).toContain('Something needed to make meshes is missing. See Setup.')
  })

  it('says in full screen which take is in the game, and which does not match', async () => {
    const mesh = stage([], {
      takes: [
        { n: 1, seen: true },
        { n: 2, seen: true, refused: 'no' },
      ],
    })
    const view = shown(page({ chosen: { ok: true, picture, mesh: chosenMesh }, mesh }))
    await view.settle()
    await view.key('f')
    const dialog = () => document.querySelector('[role="dialog"]')!
    await view.key('ArrowRight')
    expect(dialog().getAttribute('aria-label')).toBe('Take 2 · Front')
    expect(dialog().textContent).toContain('Does not match its picture')
    await view.key('ArrowRight')
    expect(dialog().getAttribute('aria-label')).toBe('Take 1 · In the game · Front')
    expect(dialog().textContent).not.toContain('Does not match its picture')
  })

  it('notes each take looked at in full screen as seen', async () => {
    const mesh = stage([], {
      takes: [
        { n: 1, seen: true },
        { n: 2, seen: false },
        { n: 3, seen: false },
      ],
    })
    const view = shown(page({ chosen: { ok: true, picture, mesh: chosenMesh }, mesh }))
    await view.settle()
    await view.key('f')
    await view.key('ArrowRight')
    await view.key('ArrowRight')
    await view.key('ArrowRight')
    const seen = view.posts.filter((post) => post.url.endsWith('/seen')).map((post) => post.body)
    expect(seen).toContainEqual({ stage: 'mesh', n: 2 })
    expect(seen).toContainEqual({ stage: 'mesh', n: 3 })
    expect(seen).not.toContainEqual({ stage: 'mesh', n: 1 })
  })

  it('notes each picture take looked at in full screen as seen', async () => {
    const takes = stage([], {
      takes: [
        { n: 1, seen: true },
        { n: 2, seen: false },
        { n: 3, seen: false },
      ],
    })
    const view = shown(
      page({ chosen: { ok: true, picture, mesh: null }, picture: takes }),
      'picture',
    )
    await view.settle()
    await view.key('f')
    await view.key('ArrowRight')
    await view.key('ArrowRight')
    await view.key('ArrowRight')
    const seen = view.posts.filter((post) => post.url.endsWith('/seen')).map((post) => post.body)
    expect(seen).toContainEqual({ stage: 'picture', n: 2 })
    expect(seen).toContainEqual({ stage: 'picture', n: 3 })
    expect(seen).not.toContainEqual({ stage: 'picture', n: 1 })
  })

  it('fills the screen with a view, and the arrows turn it', async () => {
    const view = shown(page({ chosen: { ok: true, picture, mesh: null }, mesh: stage([1, 2]) }))
    await view.settle()
    expect(view.text()).toContain('← → takes · C choose · D drop · F full screen, to turn it')
    await view.key('f')
    expect(document.querySelector('.mesh-turn-stage')).not.toBeNull()
    const dialog = () => document.querySelector('[role="dialog"]')
    expect(dialog()!.getAttribute('aria-label')).toBe('Take 2 · Front')
    await view.key('ArrowUp')
    await view.key('ArrowLeft')
    expect(dialog()!.getAttribute('aria-label')).toBe('Take 1 · Three-quarter')
    await view.key('Escape')
    expect(dialog()).toBeNull()
    expect(view.text()).toContain('Looking at · Take 1')
  })
})

const box = (label: string) =>
  document.querySelector<HTMLTextAreaElement>(`textarea[aria-label="${label}"]`)!
const changeBox = () => document.querySelector<HTMLTextAreaElement>('#mesh-change')!
const type = (element: HTMLTextAreaElement, value: string) =>
  act(() => {
    element.focus()
    Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')!.set!.call(
      element,
      value,
    )
    element.dispatchEvent(new window.Event('input', { bubbles: true }))
  })

/** Drags across the big picture, from and to shares of its side. */
function drag(from: number, to: number) {
  const stage = document.querySelector<HTMLElement>('.mesh-mark-stage')!
  stage.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100 }) as DOMRect
  for (const [name, at] of [
    ['pointerdown', from],
    ['pointerup', to],
  ] as const) {
    act(() => {
      stage.dispatchEvent(
        new window.PointerEvent(name, {
          bubbles: true,
          button: 0,
          clientX: at * 100,
          clientY: at * 100,
        }),
      )
    })
  }
}

describe('the words', () => {
  const mine = { text: 'A low chest', game: 'An oak chest', mine: true }

  it('saves what was typed when the box is left, and before making', async () => {
    const view = shown(page({ picture: stage([1]) }))
    await view.settle()
    expect(view.text()).toContain('from the game')
    type(box('What the mesh is'), 'A low chest')
    await view.press('Make 4 more takes')
    expect(view.posts.map((p) => p.url)).toEqual([
      '/api/meshes/oak-chest/words',
      '/api/meshes/oak-chest/make',
    ])
    expect(view.posts[0]!.body).toEqual({ words: 'A low chest' })
  })

  it('shows the game’s words of now after going back to them, also when they changed', async () => {
    let now = page({ words: mine, picture: stage([1]) })
    const view = render(onMesh(), { '/api/meshes/oak-chest': () => now })
    await view.settle()
    now = page({
      words: { text: 'A pine chest', game: 'A pine chest', mine: false },
      picture: stage([1]),
    })
    await view.press('use the game’s')
    expect(box('What the mesh is').value).toBe('A pine chest')
    await view.press('Make 4 more takes')
    expect(view.posts.map((p) => p.body)).not.toContainEqual({ words: 'An oak chest' })
  })

  it('does not write the old game words as the person’s own when Make follows at once', async () => {
    const view = shown(page({ words: mine, picture: stage([1]) }))
    await view.settle()
    const answer = globalThis.fetch
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      const response = await answer(url, init)
      if (String(url).endsWith('/words')) await new Promise((r) => setTimeout(r, 50))
      return response
    }) as typeof fetch
    act(() => view.button('use the game’s').click())
    await view.press('Make 4 more takes')
    await act(async () => void (await new Promise((r) => setTimeout(r, 80))))
    expect(view.posts.map((p) => p.url.split('/').at(-1))).toEqual(['words', 'make'])
  })

  it('makes nothing when the words cannot be saved, and keeps what was typed', async () => {
    const view = shown(page({ picture: stage([1]) }))
    await view.settle()
    const read = globalThis.fetch
    const message =
      'The words could not be saved: content-studio/meshes/edits.json could not be written: permission denied.'
    globalThis.fetch = ((url: string, init?: RequestInit) =>
      init?.method === 'POST'
        ? Promise.resolve(Response.json({ ok: false, message }, { status: 409 }))
        : read(url, init)) as typeof fetch
    type(box('What the mesh is'), 'A low chest')
    await view.press('Make 4 more takes')
    expect(view.text()).toContain(message)
    expect(box('What the mesh is').value).toBe('A low chest')
    expect(view.posts).toEqual([])
  })

  it('says they are changed here, which take is from other words, and goes back', async () => {
    const view = shown(
      page({
        words: mine,
        picture: stage([], { takes: [{ n: 1, seen: true, words: 'An oak chest' }] }),
      }),
    )
    await view.settle()
    expect(view.text()).toContain('changed here · use the game’s')
    expect(view.text()).toContain('Made from "An oak chest"')
    await view.press('use the game’s')
    // Empty words are the game's, whatever its words are by now.
    expect(view.posts.at(-1)!.body).toEqual({ words: '' })
    expect(box('What the mesh is').value).toBe('An oak chest')
  })

  it('leaves the focus in the words box after use the game’s takes the link away', async () => {
    let now = page({ words: mine, picture: stage([1]) })
    const view = render(onMesh(), { '/api/meshes/oak-chest': () => now })
    await view.settle()
    act(() => view.button('use the game’s').focus())
    now = page({ picture: stage([1]) })
    await view.press('use the game’s')
    expect(view.text()).toContain('from the game')
    expect(document.activeElement === box('What the mesh is')).toBe(true)
  })

  it('sets the box that the words could not be read apart from the panels under it', async () => {
    const problem = { file: 'content-studio/meshes/edits.json', path: '', message: 'not JSON' }
    const view = shown(page({ picture: stage([1]), wordsProblems: [problem] }), 'picture')
    await view.settle()
    expect(view.text()).toContain('The words could not be read')
    expect(document.querySelector('.mesh-stage > .problems')).not.toBeNull()
  })

  it('asks which words to use when the game has changed its own', async () => {
    const view = shown(page({ words: { ...mine, before: 'A chest' }, picture: stage([1]) }))
    await view.settle()
    expect(view.text()).toContain('The game changed its words since you wrote your own.')
    expect(view.text()).toContain('Before: A chest')
    await view.press('Keep mine')
    expect(view.posts.at(-1)!.body).toEqual({ keep: true })
  })
})

describe('More like this', () => {
  const picture = stage([1, 2])

  it('opens in the panel on Similar, and makes takes like the one picked', async () => {
    const view = shown(page({ picture }))
    await view.settle()
    await view.press('More like this…')
    expect(view.text()).toContain('More like take 2')
    expect(view.text()).toContain('The same idea, with its own turns.')
    expect(document.activeElement?.textContent).toBe('Similar')
    await view.press('Close')
    await view.press('Make 4 takes')
    expect(view.posts.at(-1)!.body).toEqual({
      stage: 'picture',
      count: 4,
      like: { take: 2, closeness: 'close' },
    })
    expect(view.text()).toContain('Make pictures')
  })

  it('closes with Esc, back to the button that opened it', async () => {
    const view = shown(page({ picture }))
    await view.settle()
    await view.press('More like this…')
    await view.key('Escape')
    expect(view.text()).not.toContain('More like take')
    expect((document.activeElement as HTMLElement).dataset.like).toBe('2')
  })

  it('says where a take came from, under it and in the row', async () => {
    const view = shown(
      page({
        picture: stage([], {
          takes: [
            { n: 1, seen: true },
            { n: 2, seen: true, from: { how: 'like', take: 1, closeness: 'similar' } },
          ],
        }),
      }),
    )
    await view.settle()
    expect(view.text()).toContain('Like take 1 · Similar')
    expect(view.text()).toContain('like take 1')
  })

  it('is off for a chosen picture whose take is elsewhere', async () => {
    const view = shown(
      page({ chosen: { ok: true, picture: { n: 3, here: false }, mesh: null } }),
      'picture',
    )
    await view.settle()
    expect(view.button('More like this…').getAttribute('aria-disabled')).toBe('true')
    expect(view.text()).toContain('nothing can be made from it')
  })
})

describe('More like this, when its take goes', () => {
  it('closes the panel when the take is dropped', async () => {
    const view = shown(page({ picture: stage([1, 2]) }))
    await view.settle()
    await view.press('More like this…')
    await view.key('d')
    expect(view.text()).not.toContain('More like take')
    expect(view.text()).toContain('Make pictures')
  })
})

describe('Change part of it', () => {
  afterEach(() => forgetChangeDrafts('oak-chest'))

  const change = async (extra: Partial<MeshPageView> = {}) => {
    const view = shown(page({ picture: stage([1, 2]), ...extra }))
    await view.settle()
    await view.press('Change part of it…')
    return view
  }

  it('asks for words before it makes, and sends the mark', async () => {
    const view = await change()
    expect(view.text()).toContain('Changing take 2')
    expect(view.text()).toContain('Say what to change first.')
    expect(view.text()).not.toContain('Make pictures')
    expect(view.text()).not.toContain('more takes')
    expect(view.text()).toContain('No place marked: the whole picture may change.')
    expect(document.activeElement).toBe(changeBox())
    drag(0.2, 0.2)
    expect(view.text()).toContain('No place marked')
    drag(0.2, 0.6)
    expect(view.text()).toContain('Only the marked part changes.')
    type(changeBox(), 'Make the lock dark iron')
    await view.press('Make 4 takes')
    const body = view.posts.at(-1)!.body as { change: { area: Record<string, number> } }
    expect(body).toMatchObject({
      stage: 'picture',
      count: 4,
      change: { take: 2, instruction: 'Make the lock dark iron' },
    })
    expect(body.change.area.x).toBeCloseTo(0.2)
    expect(body.change.area.width).toBeCloseTo(0.4)
  })

  it('warns of a very small mark, and clears it', async () => {
    const view = await change()
    drag(0.2, 0.23)
    expect(view.text()).toContain('Too small. Make it bigger, or nothing may change.')
    await view.press('Clear the mark')
    expect(view.text()).not.toContain('Too small')
  })

  it('keeps what was typed for the same picture after Back', async () => {
    const view = await change()
    type(changeBox(), 'A red lid')
    await view.key('Escape')
    expect(view.text()).not.toContain('Changing take')
    expect((document.activeElement as HTMLElement).dataset.change).toBe('2')
    await view.press('Change part of it…')
    expect(changeBox().value).toBe('A red lid')
  })

  const from = { how: 'change', take: 2, instruction: 'A red lid' } as const

  it('switches between a take and the one changed with S, and changes it instead', async () => {
    const view = await change({
      picture: stage([], {
        takes: [
          { n: 1, seen: true },
          { n: 2, seen: true },
        ],
      }),
    })
    act(() => view.container.querySelector<HTMLElement>('[data-take="1"]')!.click())
    await view.key('s')
    expect(view.text()).toContain('Before · Take 2')
    expect(view.button('Drop D').getAttribute('aria-disabled')).toBe('true')
    await view.key('d')
    expect(view.posts).toEqual([])
    await view.key('s')
    await view.press('Change take 1 instead')
    expect(view.text()).toContain('Changing take 1')
  })

  const failedTake = (n: number) => ({
    n,
    reason: 'It failed.',
    part: 'Drawing the picture',
    parts: [],
  })
  const look = (view: { container: HTMLElement }, n: number) =>
    act(() => view.container.querySelector<HTMLElement>(`[data-take="${n}"]`)!.click())

  it('shows the take again when it is made the one to change while Before shows', async () => {
    const view = await change()
    look(view, 1)
    await view.key('s')
    await view.press('Change take 1 instead')
    expect(view.text()).toContain('Looking at · Take 1')
    expect(view.text()).not.toContain('Before ·')
    expect(view.button('Drop D').getAttribute('aria-disabled')).not.toBe('true')
  })

  it('never changes a take that could not be made', async () => {
    const view = await change({ picture: stage([1, 3], { failed: [failedTake(2)] }) })
    look(view, 2)
    expect(view.text()).not.toContain('Change take 2 instead')
    look(view, 3)
    await view.press('Drop D')
    expect(view.text()).toContain('Changing take 1')
  })

  it('closes when the only picture that was made is dropped', async () => {
    const view = shown(page({ picture: stage([1], { failed: [failedTake(2)] }) }))
    await view.settle()
    look(view, 1)
    await view.press('Change part of it…')
    await view.press('Drop D')
    expect(view.text()).not.toContain('Changing take')
  })

  const retried = async () => {
    let answer = page({ picture: stage([1], { failed: [failedTake(2)] }) })
    const view = render(onMesh(), { '/api/meshes/oak-chest': () => answer })
    await view.settle()
    look(view, 1)
    await view.press('Change part of it…')
    look(view, 2)
    const big = () => view.container.querySelector('.mesh-big')!
    const sources = () => [...big().querySelectorAll('img')].map((i) => i.getAttribute('src'))
    return { view, big, sources, serve: (next: MeshPageView) => (answer = next) }
  }

  it('says a failed take is being made again, not a broken picture', async () => {
    const { view, big, sources, serve } = await retried()
    const parts = [{ name: 'Drawing the picture', state: 'now' as const }]
    serve(
      page({
        busy: true,
        picture: stage([1], {
          making: { current: { n: 2, parts }, waiting: [], secondsLeft: 20 },
        }),
      }),
    )
    await view.press('Try again')
    expect(sources()).toEqual([])
    expect(big().textContent).toContain('Take 2 is being made')
  })

  it('says a failed take waits its turn, not a broken picture', async () => {
    const { view, big, sources, serve } = await retried()
    serve(
      page({
        busy: true,
        picture: stage([1], { making: { current: null, waiting: [2], secondsLeft: 20 } }),
      }),
    )
    await view.press('Try again')
    expect(sources()).toEqual([])
    expect(big().textContent).toContain('Take 2 · Waiting for another take to finish')
  })

  it('goes back to the take being changed when the one tried again is cancelled', async () => {
    const { view, big, sources, serve } = await retried()
    serve(page({ picture: stage([1]) }))
    await view.press('Try again')
    expect(big().textContent).toContain('Looking at · Take 1')
    expect(sources()).toEqual(['/api/meshes/oak-chest/takes/picture/1'])
  })

  it('closes when the one tried again and the one being changed are both gone', async () => {
    const { view, serve } = await retried()
    serve(page({ picture: stage([3]) }))
    await view.press('Try again')
    expect(view.container.querySelector('.mesh-big')).toBeNull()
    expect(view.text()).not.toContain('Waiting for another take')
  })

  it('saves no words for a change, which keeps the words of its picture', async () => {
    const view = shown(page({ picture: stage([1, 2]) }))
    await view.settle()
    type(view.container.querySelector<HTMLTextAreaElement>('.mesh-words')!, 'A pine chest')
    await view.press('Change part of it…')
    type(changeBox(), 'A red lid')
    await view.press('Make 4 takes')
    expect(view.posts.map((p) => p.url)).toEqual(['/api/meshes/oak-chest/make'])
  })

  it('opens the picture on screen full screen while Before shows', async () => {
    const view = await change()
    look(view, 1)
    await view.key('s')
    await view.key('f')
    expect(document.querySelector('[role="dialog"]')!.innerHTML).toContain('picture/2')
  })

  it('steps on from the take looked at while Before shows', async () => {
    const view = await change({ picture: stage([1, 2, 3]) })
    look(view, 1)
    await view.key('s')
    await view.key('ArrowRight')
    expect(view.text()).toContain('Looking at · Take 2')
  })

  it('announces a take that is finished or could not be made', async () => {
    let now = page({ picture: stage([1]) })
    const view = render(onMesh(), { '/api/meshes/oak-chest': () => now })
    await view.settle()
    const said = () =>
      [...document.querySelectorAll('[role="status"]')].map((e) => e.textContent).join(' ')
    expect(said()).not.toContain('ready')
    now = page({ picture: stage([1, 2], { failed: [failedTake(3)] }) })
    await view.press('Make 4 more takes')
    expect(said()).toContain('Take 2 is ready.')
    expect(said()).toContain('Take 3 could not be made.')
    // Tried again and failed again: said again.
    now = page({ picture: stage([1, 2]) })
    await view.press('Make 4 more takes')
    expect(said()).not.toContain('could not be made.')
  })

  it('says where a changed take came from, and when nothing changed', async () => {
    const view = shown(
      page({
        picture: stage([], {
          takes: [
            { n: 2, seen: true },
            { n: 3, seen: true, from: { ...from, nothing: true } },
          ],
        }),
      }),
    )
    await view.settle()
    expect(view.text()).toContain('Take 2 with "A red lid"')
    expect(view.text()).toContain('from take 2')
    expect(view.text()).toContain('Changed nothing')
    expect(view.text()).toContain('The marked part was left as it was. Try a bigger mark.')
  })

  it('will not try again once the take it was made from is gone', async () => {
    const view = shown(
      page({
        picture: stage([1], {
          failed: [
            {
              n: 3,
              reason: 'It failed.',
              part: 'Drawing the picture',
              parts: [],
              from,
              gone: true,
            },
          ],
        }),
      }),
    )
    await view.settle()
    expect(view.text()).toContain('Take 2 is no longer here, so this take cannot be made again.')
    expect(view.button('Try again').getAttribute('aria-disabled')).toBe('true')
    expect(view.container.querySelector('[data-like]')).toBeNull()
  })
})

const madeAs = {
  kind: 'prop',
  height: 0.6,
  detail: 'low',
  texture: 512,
  colour: 'picture',
  picture: 3,
  here: true,
} as const

/** A chosen picture 3, and mesh takes 1 (in the game) and 2. */
const adjustable = (extra: Partial<MeshPageView> = {}): MeshPageView =>
  page({
    chosen: { ok: true, picture: { n: 3, here: true }, mesh: { ...chosenMesh, madeFrom: 3 } },
    mesh: stage([], {
      takes: [1, 2].map((n) => ({ n, seen: true, made: madeAs })),
    }),
    ...extra,
  })

const heightBox = () => document.querySelector<HTMLInputElement>('#mesh-height')!
const radio = (name: string) =>
  [...document.querySelectorAll<HTMLElement>('[role="radio"]')].find(
    (b) => (b.getAttribute('aria-label') ?? b.textContent) === name,
  )!
const isOff = (b: Element) => b.getAttribute('aria-disabled') === 'true'

/** Types in the height and leaves the field. */
async function typeHeight(view: ReturnType<typeof render>, value: string) {
  const box = heightBox()
  act(() => {
    box.focus()
    const set = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!
    set.call(box, value)
    box.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
  act(() => box.blur())
  await view.settle()
}

const press = async (view: ReturnType<typeof render>, element: HTMLElement) => {
  act(() => element.click())
  await view.settle()
}

/** A page whose settings are read back as they were last saved. */
function saving(view: MeshPageView) {
  let made: ReturnType<typeof render> | undefined = undefined
  made = render(onMesh(), {
    '/api/meshes/oak-chest': () => {
      const saved = made?.posts.findLast((post) => post.url.endsWith('/settings'))
      return saved ? { ...view, settings: saved.body } : view
    },
  })
  return made
}

/** Looks at a take and presses its "Adjust this…", unless it is the one in the game. */
async function openAdjust(view: ReturnType<typeof render>, n: number) {
  const inRow = view.container.querySelector<HTMLElement>(`[data-take="${n}"]`)
  if (inRow) await press(view, inRow)
  await press(view, document.querySelector<HTMLElement>(`[data-adjust="${n}"]`)!)
}

/** What the line under Colour says, by kind and choice. */
const coloursOnly = {
  'As the picture':
    'Given the picture’s colours. Fine detail in the picture, such as a seam or lettering, is not painted on.',
  'Its own': 'Left as the mesh was first coloured, often darker.',
}
const colourLines = {
  prop: coloursOnly,
  creature: coloursOnly,
  humanoid: {
    'As the picture':
      'The picture is painted on its front. Its sides and back are drawn to match and painted on too, which takes a little longer. What does not fit the mesh is left off.',
    'Its own': 'Left as the mesh was first coloured, often darker. Nothing is drawn or painted on.',
  },
}
const colourLineShown = () =>
  document.querySelector('[data-setting="colour"]')!.lastElementChild!.textContent

describe('Make a mesh settings', () => {
  const chosen = { ok: true, picture: { n: 3, here: true }, mesh: null } as const

  it('opens on the usual ones, with about how long the first take is', async () => {
    const view = shown(page({ chosen }))
    await view.settle()
    expect(heightBox().value).toBe('0.6')
    expect(view.text()).toContain('from the game')
    expect(radio('Low').getAttribute('aria-checked')).toBe('true')
    expect(radio('As the picture').getAttribute('aria-checked')).toBe('true')
    expect(view.text()).toContain('1,500 triangles. The usual amount for a prop.')
    expect(view.text()).not.toContain('changed here')
    expect(view.text()).toContain(colourLines.prop['As the picture'])
    expect(view.text()).toContain('about 4 min')
    expect(view.text()).not.toContain('new shape')
  })

  it('saves what is set, tags it with a way back, and saves before Make', async () => {
    const view = saving(page({ chosen }))
    await view.settle()
    await typeHeight(view, '0,8')
    expect(view.posts.at(-1)).toEqual({
      url: '/api/meshes/oak-chest/settings',
      body: { height: 0.8, detail: 'low', texture: 512, colour: 'picture' },
    })
    expect(view.text()).toContain('The game says 0.6 m.')
    expect(view.text()).toContain('changed here · use the game’s')
    await press(view, radio('High'))
    expect(view.text()).toContain(
      '6,000 triangles. The roundest edges and finest parts, and the heaviest for the game.',
    )
    expect(view.text()).toContain('changed here · use Low')
    await press(view, radio('Its own'))
    expect(view.text()).toContain(colourLines.prop['Its own'])
    expect(view.text()).toContain('changed here · use the picture’s')
    await view.press('use Low')
    expect(document.activeElement).toBe(radio('Low'))
    await view.press('Make 1 take')
    expect(view.posts.at(-1)).toEqual({
      url: '/api/meshes/oak-chest/make',
      body: { stage: 'mesh', count: 1 },
    })
  })

  const lines = {
    prop: {
      Low: '1,500 triangles. The usual amount for a prop.',
      Normal: '3,000 triangles. Rounder edges and finer parts, and heavier for the game.',
      High: '6,000 triangles. The roundest edges and finest parts, and the heaviest for the game.',
    },
    humanoid: {
      Low: '3,000 triangles. Simpler edges, and lighter for the game.',
      Normal: '6,000 triangles. The usual amount for a humanoid.',
      High: '12,000 triangles. Rounder edges and finer parts, and heavier for the game.',
    },
    creature: {
      Low: '3,000 triangles. Simpler edges, and lighter for the game.',
      Normal: '6,000 triangles. The usual amount for a creature.',
      High: '12,000 triangles. Rounder edges and finer parts, and heavier for the game.',
    },
  } as const
  for (const kind of ['prop', 'humanoid', 'creature'] as const) {
    it(`says the triangles and the usual level of a ${kind}`, async () => {
      const start = kind === 'prop' ? 'Low' : 'Normal'
      const detail = kind === 'prop' ? 'low' : 'normal'
      const view = saving(
        page({ chosen, kind, settings: { height: null, detail, texture: 512, colour: 'picture' } }),
      )
      await view.settle()
      for (const level of ['Low', 'Normal', 'High'] as const) {
        await press(view, radio(level))
        expect(view.text()).toContain(lines[kind][level])
        expect(view.text().includes(`changed here · use ${start}`)).toBe(level !== start)
      }
      // From a level the kind does not start at, the link goes back and focus follows.
      await press(view, radio('High'))
      await view.press(`use ${start}`)
      expect(document.activeElement).toBe(radio(start))
    })
  }

  for (const kind of ['prop', 'humanoid', 'creature'] as const) {
    it(`says what each colouring does for a ${kind}`, async () => {
      const view = saving(page({ chosen, kind }))
      await view.settle()
      for (const choice of ['As the picture', 'Its own', 'As the picture'] as const) {
        await press(view, radio(choice))
        expect(colourLineShown()).toBe(colourLines[kind][choice])
      }
    })
  }

  it('takes the game’s height typed for going back', async () => {
    const view = shown(
      page({ chosen, settings: { height: 0.8, detail: 'low', texture: 512, colour: 'own' } }),
    )
    await view.settle()
    expect(heightBox().value).toBe('0.8')
    await typeHeight(view, '0.6')
    expect(view.posts.at(-1)!.body).toEqual({
      height: null,
      detail: 'low',
      texture: 512,
      colour: 'own',
    })
  })

  it('keeps Make off for a height that cannot be, and never saves it', async () => {
    const view = shown(page({ chosen }))
    await view.settle()
    await typeHeight(view, '0')
    expect(view.text()).toContain('Give a height above 0.')
    expect(isOff(view.button('Make 1 take'))).toBe(true)
    expect(view.posts).toEqual([])
  })

  it('says the settings could not be saved, and makes nothing until they are', async () => {
    const view = shown(page({ chosen }))
    await view.settle()
    const read = globalThis.fetch
    const message =
      'The settings could not be saved: content-studio/meshes/edits.json cannot be written.'
    const posted: string[] = []
    globalThis.fetch = ((url: string, init?: RequestInit) => {
      if (init?.method !== 'POST') return read(url, init)
      posted.push(String(url))
      return Promise.resolve(Response.json({ ok: false, message }, { status: 409 }))
    }) as typeof fetch
    await typeHeight(view, '0.8')
    expect(view.text()).toContain(message)
    expect(heightBox().value).toBe('0.8')
    await view.press('Make 1 take')
    expect(posted).toEqual(['/api/meshes/oak-chest/settings', '/api/meshes/oak-chest/settings'])
  })

  it('says new takes have new shapes once there is one', async () => {
    const view = shown(page({ chosen, mesh: stage([1], { secondsPerTake: 240 }) }))
    await view.settle()
    expect(view.text()).toContain('about 4 min, with a new shape')
    const select = view.container.querySelector<HTMLSelectElement>(
      '[aria-label="Mesh takes to make"]',
    )!
    act(() => {
      select.value = '2'
      select.dispatchEvent(new window.Event('change', { bubbles: true }))
    })
    expect(view.text()).toContain('about 8 min for 2, with new shapes')
  })
})

describe('a humanoid’s texture size', () => {
  const chosen = { ok: true, picture: { n: 3, here: true }, mesh: null } as const
  const humanoid = (texture: 512 | 1024 = 512) =>
    saving(
      page({
        chosen,
        kind: 'humanoid',
        settings: { height: null, detail: 'normal', texture, colour: 'picture' },
      }),
    )
  const line = () => document.querySelector('[data-setting="texture"]')?.textContent

  it('opens at 512, between Detail and Colour, with nothing beside its name', async () => {
    const view = humanoid()
    await view.settle()
    expect(
      [...view.container.querySelectorAll('[data-setting]')].map((e) =>
        e.getAttribute('data-setting'),
      ),
    ).toEqual(['height', 'detail', 'texture', 'colour'])
    expect(radio('512').getAttribute('aria-checked')).toBe('true')
    expect(line()).toBe('Texture5121024512 pixels a side. Made for a figure seen from afar.')
  })

  it('says what 1024 costs, is saved, and goes back by the link, with focus on 512', async () => {
    const view = humanoid()
    await view.settle()
    await press(view, radio('1024'))
    expect(line()).toContain(
      '1024 pixels a side. Sharper close up, and four times the memory in the game.',
    )
    expect(line()).toContain('changed here · use 512')
    expect(view.posts.at(-1)!.body).toMatchObject({ texture: 1024 })
    await view.press('use 512')
    expect(view.posts.at(-1)!.body).toMatchObject({ texture: 512 })
    expect(document.activeElement).toBe(radio('512'))
  })

  it('is one stop the arrow keys move between', async () => {
    const view = humanoid()
    await view.settle()
    expect([radio('512').tabIndex, radio('1024').tabIndex]).toEqual([0, -1])
    act(() => radio('512').focus())
    act(() =>
      radio('512').dispatchEvent(
        new window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }),
      ),
    )
    await view.settle()
    expect(document.activeElement).toBe(radio('1024'))
    expect(radio('1024').getAttribute('aria-checked')).toBe('true')
  })

  for (const kind of ['prop', 'creature'] as const) {
    it(`is not there for a ${kind}, to make or to adjust`, async () => {
      const made = { ...madeAs, kind }
      const view = shown(
        adjustable({ kind, mesh: stage([], { takes: [{ n: 2, seen: true, made }] }) }),
      )
      await view.settle()
      expect(view.text()).not.toContain('Texture')
      await openAdjust(view, 2)
      expect(view.text()).not.toContain('Texture')
    })
  }

  it('is adjusted from the take’s own size, and is reason enough to make it', async () => {
    const made = { ...madeAs, kind: 'humanoid' as const, detail: 'normal' as const }
    const takes = [{ n: 2, seen: true, made }]
    const view = shown(adjustable({ kind: 'humanoid', mesh: stage([], { takes }) }))
    await view.settle()
    await openAdjust(view, 2)
    expect(radio('512').getAttribute('aria-checked')).toBe('true')
    expect(line()).not.toContain('was')
    expect(isOff(view.button('Make 1 take'))).toBe(true)
    await press(view, radio('1024'))
    expect(line()).toContain('was 512')
    expect(isOff(view.button('Make 1 take'))).toBe(false)
    await press(view, view.button('Make 1 take'))
    expect(view.posts).toHaveLength(1)
    expect(view.posts[0]!.body).toMatchObject({ adjust: { take: 2, texture: 1024 } })
  })

  it('says 1024 under its take, and nothing of 512 or in the row', async () => {
    const made = { ...madeAs, kind: 'humanoid' as const, detail: 'high' as const }
    const takes = [
      { n: 1, seen: true, made },
      {
        n: 2,
        seen: true,
        from: { how: 'adjust' as const, take: 1 },
        made: { ...made, texture: 1024 as const, colour: 'own' as const },
      },
    ]
    const view = shown(adjustable({ kind: 'humanoid', mesh: stage([], { takes }) }))
    await view.settle()
    const facts = () =>
      [...view.container.querySelectorAll('.mesh-facts')].map((e) => e.textContent).join('|')
    act(() => view.container.querySelector<HTMLElement>('[data-take="2"]')!.click())
    expect(facts()).toContain('High detail · 1024 texture · Its own colours')
    expect(view.container.querySelector('[data-take="2"]')!.textContent).not.toContain('1024')
    act(() => view.container.querySelector<HTMLElement>('[data-take="1"]')!.click())
    expect(facts()).not.toContain('texture')
  })
})

describe('adjusting a take', () => {
  const panel = () => document.querySelector('.mesh-side')!.textContent!.replace(/\s+/g, ' ')
  const adjustButton = (n: number) => document.querySelector<HTMLElement>(`[data-adjust="${n}"]`)!
  const make = () =>
    [...document.querySelectorAll<HTMLButtonElement>('.mesh-side button')].find(
      (b) => b.textContent === 'Make 1 take',
    )!

  it('swaps the panel for the take, on the height, with Make off until something changes', async () => {
    const view = shown(adjustable())
    await view.settle()
    await openAdjust(view, 2)
    expect(panel()).toContain('Adjusting take 2')
    expect(panel()).not.toContain('Make a mesh')
    expect(document.activeElement).toBe(heightBox())
    expect(panel()).toContain('where its front points')
    expect(panel()).toContain('you, looking at the Front view')
    expect(panel()).toContain('Its front is towards you: nothing is turned.')
    expect(panel()).toContain('Change a setting first.')
    expect(isOff(make())).toBe(true)
    await press(view, radio('High'))
    expect(panel()).toContain('was Low')
    expect(panel()).toContain('about 40 s. The shape stays the same.')
    await press(view, radio('Low'))
    expect(isOff(make())).toBe(true)
  })

  it('says what each colouring does for the kind the take was made as', async () => {
    const made = { ...madeAs, kind: 'humanoid' as const }
    const view = shown(adjustable({ mesh: stage([], { takes: [{ n: 2, seen: true, made }] }) }))
    await view.settle()
    await openAdjust(view, 2)
    expect(colourLineShown()).toBe(colourLines.humanoid['As the picture'])
    await press(view, radio('Its own'))
    expect(colourLineShown()).toBe(colourLines.humanoid['Its own'])
  })

  it('tells the time of the colour Adjust is set to', async () => {
    const view = shown(adjustable({ secondsPerAdjust: { picture: 80, own: 30 } }))
    await view.settle()
    await openAdjust(view, 2)
    await press(view, radio('High'))
    expect(panel()).toContain('about 1 min 20 s.')
    await press(view, radio('Its own'))
    expect(panel()).toContain('about 30 s.')
  })

  it('makes one take with the changes, leaving Make a mesh as it was', async () => {
    const view = shown(adjustable())
    await view.settle()
    await openAdjust(view, 2)
    await typeHeight(view, '0.8')
    expect(panel()).toContain('was 0.6 m')
    expect(panel()).toContain('The game says 0.6 m.')
    act(() => radio('Towards you').focus())
    act(() =>
      radio('Towards you').dispatchEvent(
        new window.KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }),
      ),
    )
    await view.settle()
    expect(panel()).toContain('Its front points to your left. It will be turned to face you.')
    await press(view, make())
    expect(view.posts).toEqual([
      {
        url: '/api/meshes/oak-chest/make',
        body: {
          stage: 'mesh',
          count: 1,
          adjust: {
            take: 2,
            height: 0.8,
            detail: 'low',
            texture: 512,
            colour: 'picture',
            facing: 'left',
          },
        },
      },
    ])
    expect(panel()).toContain('Make a mesh')
  })

  it('moves to another take, stays while others are looked at, and closes on Esc', async () => {
    const view = shown(adjustable())
    await view.settle()
    await openAdjust(view, 1)
    expect(panel()).toContain('Adjusting take 1')
    act(() => view.container.querySelector<HTMLElement>('[data-take="2"]')!.click())
    expect(panel()).toContain('Adjusting take 1')
    await openAdjust(view, 2)
    expect(panel()).toContain('Adjusting take 2')
    await view.key('Escape')
    expect(panel()).toContain('Make a mesh')
    expect(document.activeElement).toBe(adjustButton(2))
  })

  it('brings Make a mesh back when the take is dropped', async () => {
    const view = shown(adjustable())
    await view.settle()
    await openAdjust(view, 2)
    await view.key('d')
    expect(panel()).toContain('Make a mesh')
  })

  it('says which picture it is made from when another is chosen, and waits while takes are made', async () => {
    const view = shown(
      adjustable({
        busy: true,
        chosen: { ok: true, picture: { n: 4, here: true }, mesh: null },
        mesh: stage([], {
          takes: [{ n: 1, seen: true, made: madeAs }],
          making: { current: null, waiting: [2], secondsLeft: 240 },
        }),
      }),
    )
    await view.settle()
    await openAdjust(view, 1)
    expect(panel()).toContain('Made from picture 3. The new take will be too.')
    await press(view, radio('High'))
    expect(isOff(make())).toBe(true)
    expect(panel()).toContain('Takes are being made for this mesh.')
  })

  it('cannot adjust a take that does not match, or one that is not on this computer', async () => {
    const view = shown(
      adjustable({
        chosen: {
          ok: true,
          picture: { n: 3, here: true },
          mesh: { ...chosenMesh, here: false },
        },
        mesh: stage([], { takes: [{ n: 2, seen: true, refused: 'no', made: madeAs }] }),
      }),
    )
    await view.settle()
    expect(view.text()).toContain(
      'Take 1 is in the game, but its take is not on this computer, so there are no views to show and it cannot be adjusted.',
    )
    expect(isOff(view.button('Adjust this…'))).toBe(true)
    await press(view, view.container.querySelector<HTMLElement>('[data-take="2"]')!)
    expect(isOff(adjustButton(2))).toBe(true)
  })

  it('opens on what the take was made with, and says so of an older prop at Normal', async () => {
    const view = shown(
      adjustable({
        mesh: stage([], {
          takes: [{ n: 2, seen: true, made: { ...madeAs, detail: 'normal' } }],
        }),
      }),
    )
    await view.settle()
    await press(view, view.container.querySelector<HTMLElement>('[data-take="2"]')!)
    expect(view.text()).toContain('Normal detail')
    await openAdjust(view, 2)
    expect(radio('Normal').getAttribute('aria-checked')).toBe('true')
    expect(panel()).toContain('3,000 triangles.')
    await press(view, radio('Low'))
    expect(panel()).toContain('was Normal')
    expect(panel()).toContain('1,500 triangles. The usual amount for a prop.')
  })

  it('judges a take against the kind it was made as', async () => {
    const creature = { ...madeAs, kind: 'creature' } as const
    const view = shown(
      adjustable({
        mesh: stage([], {
          takes: [
            { n: 1, seen: true, made: { ...creature, detail: 'normal' } },
            { n: 2, seen: true, made: creature },
          ],
        }),
      }),
    )
    await view.settle()
    await press(view, view.container.querySelector<HTMLElement>('[data-take="2"]')!)
    expect(view.text()).toContain('Low detail')
    expect(view.text()).not.toContain('Normal detail')
    await openAdjust(view, 2)
    expect(panel()).toContain('3,000 triangles. Simpler edges, and lighter for the game.')
  })

  it('says under a take what it came from and what is not as usual', async () => {
    const view = shown(
      adjustable({
        mesh: stage([], {
          takes: [
            { n: 1, seen: true, made: madeAs },
            {
              n: 2,
              seen: true,
              from: { how: 'adjust', take: 1 },
              made: {
                ...madeAs,
                height: 0.8,
                detail: 'high',
                texture: 512,
                colour: 'own',
                turned: true,
              },
            },
          ],
        }),
      }),
    )
    await view.settle()
    act(() => view.container.querySelector<HTMLElement>('[data-take="2"]')!.click())
    expect(view.text()).toContain(
      'From take 1 · Turned · 0.8 m tall, the game says 0.6 m · High detail · Its own colours',
    )
    expect(view.container.querySelector('[data-take="2"]')!.textContent).toContain('from take 1')
    expect(view.container.querySelectorAll('.mesh-facts')).toHaveLength(1)
  })
})

/** Holds every POST back until released, as a slow server does. */
function holding(view: ReturnType<typeof render>) {
  const read = globalThis.fetch
  const waiting: (() => void)[] = []
  globalThis.fetch = ((url: string, init?: RequestInit) => {
    if (init?.method !== 'POST') return read(url, init)
    const answer = read(url, init)
    return new Promise((resolve) => waiting.push(() => resolve(answer)))
  }) as typeof fetch
  return async () => {
    while (waiting.length) {
      waiting.shift()!()
      await view.settle()
    }
  }
}

describe('settings saved over a slow connection', () => {
  const chosen = { ok: true, picture: { n: 3, here: true }, mesh: null } as const

  it('saves a setting put back while the change is still being saved, before Make', async () => {
    const view = saving(page({ chosen }))
    await view.settle()
    const release = holding(view)
    await press(view, radio('High'))
    await press(view, radio('Low'))
    await view.press('Make 1 take')
    await release()
    expect(view.posts.map((post) => post.url.split('/').at(-1))).toEqual([
      'settings',
      'settings',
      'make',
    ])
    expect(view.posts[1]!.body).toMatchObject({ detail: 'low' })
  })

  it('goes back to the game’s height pressed while the typed one is being saved', async () => {
    const view = saving(page({ chosen }))
    await view.settle()
    const release = holding(view)
    await typeHeight(view, '0.8')
    await view.press('use the game’s')
    await release()
    expect(view.posts.at(-1)!.body).toMatchObject({ height: null })
  })

  it('follows the game again once its own height has been typed', async () => {
    let height = 0.6
    const view = render(onMesh(), {
      '/api/meshes/oak-chest': () => page({ chosen, height }),
    })
    await view.settle()
    await typeHeight(view, '0.60')
    height = 0.4
    await view.press('Make 1 take')
    await view.settle()
    expect(heightBox().value).toBe('0.4')
    expect(view.text()).not.toContain('changed here')
  })

  it('takes a failed save’s words down once there is nothing left to save', async () => {
    const view = shown(page({ chosen }))
    await view.settle()
    const read = globalThis.fetch
    const message = 'The settings could not be saved: it cannot be written.'
    globalThis.fetch = ((url: string, init?: RequestInit) =>
      init?.method === 'POST'
        ? Promise.resolve(Response.json({ ok: false, message }, { status: 409 }))
        : read(url, init)) as typeof fetch
    await press(view, radio('High'))
    expect(view.text()).toContain(message)
    await press(view, radio('Low'))
    expect(view.text()).not.toContain(message)
  })
})

describe('a way back taken while a save is under way', () => {
  const chosen = { ok: true, picture: { n: 3, here: true }, mesh: null } as const

  it('follows the game again when its height is retyped before the save ends', async () => {
    let height = 0.6
    const view = render(onMesh(), {
      '/api/meshes/oak-chest': () => page({ chosen, height }),
    })
    await view.settle()
    const release = holding(view)
    await typeHeight(view, '0.8')
    await view.press('use the game’s')
    await typeHeight(view, '0.60')
    await release()
    height = 0.4
    await view.press('Make 1 take')
    await release()
    await view.settle()
    expect(heightBox().value).toBe('0.4')
  })

  it('takes down a save that failed outright, once there is nothing left to save', async () => {
    const view = shown(page({ chosen }))
    await view.settle()
    const read = globalThis.fetch
    globalThis.fetch = ((url: string, init?: RequestInit) =>
      init?.method === 'POST'
        ? Promise.resolve(
            Response.json({ error: { file: 'edits.json', cause: 'gone' } }, { status: 500 }),
          )
        : read(url, init)) as typeof fetch
    await press(view, radio('High'))
    const failed = () => document.querySelector('.mesh-side [role="alert"]')
    expect(failed()).not.toBeNull()
    await press(view, radio('Low'))
    expect(failed()).toBeNull()
  })
})

describe('adjusting, the awkward cases', () => {
  it('leaves off the Adjust of a take that is elsewhere, though one here has its number', async () => {
    const view = shown(
      adjustable({
        chosen: {
          ok: true,
          picture: { n: 3, here: true },
          mesh: { ...chosenMesh, here: false },
        },
      }),
    )
    await view.settle()
    const button = view.container.querySelector<HTMLElement>('.mesh-box button[aria-disabled]')!
    expect(button.textContent).toBe('Adjust this…')
  })

  it('keeps Make off while it is being sent, then goes back to Make a mesh', async () => {
    const view = shown(adjustable())
    await view.settle()
    await openAdjust(view, 2)
    await press(view, radio('High'))
    const release = holding(view)
    const make = () =>
      [...document.querySelectorAll<HTMLButtonElement>('.mesh-side button')].find(
        (b) => b.textContent === 'Make 1 take',
      )!
    await press(view, make())
    expect(isOff(make())).toBe(true)
    await release()
    expect(document.querySelector('.mesh-side')!.textContent).toContain('Make a mesh')
  })

  it('selects the height again when Adjust this… is pressed on the same take', async () => {
    const view = shown(adjustable())
    await view.settle()
    await openAdjust(view, 2)
    act(() => heightBox().setSelectionRange(0, 0))
    act(() => heightBox().blur())
    await openAdjust(view, 2)
    expect(document.activeElement).toBe(heightBox())
    expect([heightBox().selectionStart, heightBox().selectionEnd]).toEqual([0, 3])
  })
})

describe('the Poses tab', () => {
  const picture = { n: 1, here: true }
  const waiting: ChosenMeshState = { ...chosenMesh, n: 3, inGame: false }
  const inGame: ChosenMeshState = { ...chosenMesh, n: 3, skeleton: true }
  const posesPage = (extra: Partial<MeshPageView> = {}) =>
    page({
      kind: 'humanoid',
      chosen: { ok: true, picture, mesh: waiting },
      mesh: stage([1, 3]),
      poses: { 3: { state: 'made' } },
      ...extra,
    })
  const onPoses = (extra: Partial<MeshPageView> = {}) => shown(posesPage(extra), 'poses')
  const names = [
    'At rest',
    'Arms up',
    'Arms down',
    'Arms forward',
    'Elbows bent',
    'Stepping',
    'Crouching',
    'Bowing and twisting',
  ]
  const figure = (i: number) =>
    document.querySelector<HTMLElement>(`[data-pose="${i}"] [role="img"]`)!
  const radio = (label: string) =>
    [...document.querySelectorAll<HTMLElement>('[role="radio"]')].find(
      (r) => r.textContent === label,
    )!

  it('is dimmed while no mesh is chosen and none is in the game', async () => {
    const view = shown(
      page({ kind: 'humanoid', chosen: { ok: true, picture, mesh: null }, poses: {} }),
      'mesh',
    )
    await view.settle()
    expect(view.text()).toContain('Poses Choose a mesh first')
    const tab = [...view.container.querySelectorAll('a')].find((a) =>
      a.textContent!.startsWith('Poses'),
    )!
    expect(tab.getAttribute('aria-disabled')).toBe('true')
  })

  it('shows the eight poses from three sides, and chooses', async () => {
    const view = onPoses()
    await view.settle()
    for (const name of names) expect(view.text()).toContain(name)
    expect(figure(0).getAttribute('aria-label')).toBe('At rest, Front, take 3')
    expect(figure(1).style.backgroundPosition).toBe(`${100 / 7}% 0%`)
    expect(view.text()).toContain('Mesh take 3')
    expect(view.text()).toContain('B next side · C choose · F full screen')
    expect(view.text()).toContain(
      'Clothes that tear or stretch, and joints that bend in the wrong place.',
    )
    expect(view.text()).toContain(
      'Goes back to Mesh. Take 3 stays chosen until you choose another.',
    )
    expect(figure(0).style.backgroundSize).toBe('800% 300%')
    await view.key('b')
    expect(figure(0).getAttribute('aria-label')).toBe('At rest, Side, take 3')
    expect(figure(0).style.backgroundPosition).toBe('0% 50%')
    await view.key('b')
    expect(figure(0).getAttribute('aria-label')).toBe('At rest, Back, take 3')
    expect(figure(0).style.backgroundPosition).toBe('0% 100%')
    expect(radio('Back').getAttribute('aria-checked')).toBe('true')
    await view.key('b')
    expect(radio('Front').getAttribute('aria-checked')).toBe('true')
    await view.key('c')
    expect(view.posts).toEqual([{ url: '/api/meshes/oak-chest/poses/choose', body: { n: 3 } }])
  })

  it('says the take is in the game, and asks before un-choosing it', async () => {
    const view = onPoses({ chosen: { ok: true, picture, mesh: inGame } })
    await view.settle()
    expect(view.text()).toContain('✓ Take 3 is in the game.')
    expect(view.text()).toContain('Poses Take 3 in the game')
    expect(view.text()).toContain('B next side · F full screen')
    expect(view.text()).toContain('Take 3 stays in the game until you choose another here.')
    await view.press('Un-choose')
    expect(view.text()).toContain('Un-choose take 3?')
    expect(view.text()).toContain(
      'The game has no mesh here until you choose another. Take 3 stays chosen on Mesh.',
    )
    expect(document.activeElement!.textContent).toBe('Un-choose')
    await view.press('Cancel')
    expect(view.posts).toEqual([])
    await view.press('Un-choose')
    await view.press('Un-choose')
    expect(view.posts.at(-1)!.url).toBe('/api/meshes/oak-chest/poses/unchoose')
  })

  it('switches between the new take and the one in the game', async () => {
    const view = onPoses({
      chosen: {
        ok: true,
        picture,
        mesh: { ...waiting, behind: { n: 1, here: true, fileExists: true } },
      },
      poses: { 1: { state: 'made' }, 3: { state: 'made' } },
    })
    await view.settle()
    expect(view.text()).toContain('New: take 3')
    expect(view.text()).toContain('In the game: take 1')
    expect(view.text()).toContain('B next side · G new or in the game · C choose · F full screen')
    await view.key('g')
    expect(figure(0).getAttribute('aria-label')).toBe('At rest, Front, take 1')
    expect(view.text()).toContain('Take 1 stays in the game until you choose another here.')
    expect(view.text()).toContain('B next side · G new or in the game · F full screen')
    await view.press('Un-choose')
    expect(view.text()).toContain('Take 1 stays among the takes.')
  })

  it('ticks off the two parts while the poses are made, and cancels', async () => {
    const view = onPoses({
      poses: {
        3: {
          state: 'making',
          parts: [
            { name: 'Giving it a skeleton', state: 'done' },
            { name: 'Taking the poses', state: 'now' },
          ],
        },
      },
    })
    await view.settle()
    expect(view.text()).toContain('Trying mesh take 3 in its poses')
    expect(view.text()).toContain('✓ Giving it a skeleton')
    expect(view.text()).toContain('● Taking the poses')
    expect(view.text()).toContain('a few seconds left. You can leave this page; it keeps going.')
    expect(view.text()).toContain('Poses Making poses')
    await view.press('Cancel')
    expect(view.posts).toEqual([{ url: '/api/meshes/oak-chest/poses/cancel', body: { n: 3 } }])
  })

  it('offers to show poses that are not there, unless something is missing', async () => {
    const view = onPoses({ poses: { 3: { state: 'none' } } })
    await view.settle()
    expect(view.text()).toContain('No poses yet')
    expect(view.text()).toContain('See mesh take 3 bend before it goes in the game.')
    await view.press('Show the poses')
    expect(view.posts).toEqual([{ url: '/api/meshes/oak-chest/poses', body: { n: 3 } }])
    cleanups.splice(0).forEach((c) => c())
    const missing = onPoses({ poses: { 3: { state: 'none' } }, ready: false })
    await missing.settle()
    expect(missing.text()).toContain('Something needed to make meshes is missing. See Setup.')
    expect(missing.button('Show the poses').getAttribute('aria-disabled')).toBe('true')
  })

  it('says no skeleton fits, or why they could not be made', async () => {
    const reason = 'One of its feet could not be found.'
    const view = onPoses({ poses: { 3: { state: 'failed', reason, retry: false } } })
    await view.settle()
    expect(view.text()).toContain('Mesh take 3 could not be given a skeleton.')
    expect(view.text()).toContain(reason)
    expect(view.button('Try again')).toBeUndefined()
    await view.press('Try another mesh')
    expect(window.location.hash).toBe('#/meshes/items/oak-chest?tab=mesh')
    expect(view.posts).toEqual([])
    cleanups.splice(0).forEach((c) => c())
    window.location.hash = ''
    const stopped = 'Taking the poses stopped: Blender closed before it was done.'
    const failed = onPoses({ poses: { 3: { state: 'failed', reason: stopped, retry: true } } })
    await failed.settle()
    expect(failed.text()).toContain(stopped)
    expect(failed.text()).toContain('Poses Could not be made')
    await failed.press('Try again')
    expect(failed.posts).toEqual([{ url: '/api/meshes/oak-chest/poses', body: { n: 3 } }])
  })

  it('has no poses to show of a take that is elsewhere, and puts a missing file back', async () => {
    const view = onPoses({
      chosen: { ok: true, picture, mesh: { ...inGame, here: false } },
      poses: { 3: { state: 'none' } },
    })
    await view.settle()
    expect(view.text()).toContain(
      'Take 3 is in the game, but its take is not on this computer, so there are no poses to show.',
    )
    // Amber, with its Un-choose inside, as drawn.
    const warned = document.querySelector('.mesh-notice-warn')!
    expect(warned.textContent).toContain('there are no poses to show.')
    expect(warned.querySelector('[data-unchoose]')!.textContent).toBe('Un-choose')
    cleanups.splice(0).forEach((c) => c())
    const gone = onPoses({ chosen: { ok: true, picture, mesh: { ...inGame, fileExists: false } } })
    await gone.settle()
    expect(gone.text()).toContain('Take 3 is chosen, but its file is no longer in the game.')
    expect(gone.text()).toContain('Poses File missing')
    await gone.press('Choose again')
    expect(gone.posts).toEqual([{ url: '/api/meshes/oak-chest/poses/choose', body: { n: 3 } }])
  })

  const LINE =
    'Long clothes hide its legs. They stretch at the feet in a wide step, so short steps look best.'
  const OLD_WAY =
    'Take 3 is in the game with its long clothes moving the old way. Choose it again to put this better one in the game.'
  const robe = (old = false): MeshStageView => ({
    ...stage([1, 3]),
    takes: [1, 3].map((n) => ({
      n,
      seen: true,
      longClothes: true as const,
      ...(old && { oldPoses: true as const }),
    })),
  })

  it('says of long clothes what still stretches, and of legs that show nothing', async () => {
    const view = onPoses({ mesh: robe() })
    await view.settle()
    const line = [...document.querySelectorAll('.mesh-notice-warn')].find(
      (p) => p.textContent === LINE,
    )!
    expect(line.nextElementSibling!.className).toBe('mesh-poses')
    expect(line.querySelector('button')).toBeNull()
    await view.key('b')
    expect(view.text()).toContain(LINE)
    cleanups.splice(0).forEach((c) => c())
    const trousers = onPoses()
    await trousers.settle()
    expect(trousers.text()).not.toContain('Long clothes')
  })

  it('says it in full screen on Stepping alone, from every side', async () => {
    const view = onPoses({ mesh: robe() })
    await view.settle()
    await view.key('f')
    const dialog = () => document.querySelector('[role="dialog"]')!
    expect(dialog().textContent).not.toContain(LINE)
    for (let i = 0; i < 5; i++) await view.key('ArrowRight')
    await view.key('b')
    expect(dialog().textContent).toContain('Take 3 · Stepping · Side')
    expect(dialog().textContent).toContain(LINE)
    expect(dialog().textContent).toContain('← → poses · B next side · Esc back')
    await view.key('ArrowRight')
    expect(dialog().textContent).not.toContain(LINE)
  })

  it('offers to choose again a robe that moves the old way in the game', async () => {
    let mesh: ChosenMeshState = { ...inGame, movesOld: true }
    const view = render(onMesh('poses'), {
      '/api/meshes/oak-chest': () =>
        posesPage({ mesh: robe(), chosen: { ok: true, picture, mesh } }),
    })
    await view.settle()
    expect(view.text()).toContain(OLD_WAY)
    expect(view.text()).toContain(LINE)
    expect(view.text()).not.toContain('✓ Take 3 is in the game.')
    expect(view.text()).toContain('Poses Choose again')
    expect(view.text()).toContain('B next side · C choose · F full screen')
    expect(view.button('Un-choose')).toBeDefined()
    expect(view.button('Choose again')).toBeDefined()
    mesh = inGame
    await view.key('c')
    expect(view.posts).toEqual([{ url: '/api/meshes/oak-chest/poses/choose', body: { n: 3 } }])
    expect(view.text()).toContain('✓ Take 3 is in the game.')
    expect(document.activeElement!.textContent).toBe('✓ Take 3 is in the game.')
    expect(view.button('Choose again')).toBeUndefined()
    expect(view.text()).toContain(LINE)
  })

  it('says it of the robe in the game only while that one is shown', async () => {
    const view = another({
      mesh: robe(),
      chosen: {
        ok: true,
        picture,
        mesh: { ...waiting, behind: { ...behind, movesOld: true } },
      },
    })
    await view.settle()
    expect(view.text()).not.toContain('moving the old way')
    await view.press('In the game: take 1')
    expect(view.text()).toContain('Take 1 is in the game with its long clothes moving the old way.')
    await view.press('Choose again')
    expect(view.posts).toEqual([{ url: '/api/meshes/oak-chest/poses/choose', body: { n: 1 } }])
    expect(figure(0).getAttribute('aria-label')).toBe('At rest, Front, take 1')
  })

  it('shows poses of before from the front and back alone while they are drawn again', async () => {
    const view = onPoses({
      mesh: robe(true),
      chosen: { ok: true, picture, mesh: { ...inGame, movesOld: true } },
      redraw: { drawing: true, failed: [] },
    })
    await view.settle()
    expect(view.text()).toContain('Drawing the poses of this take again…')
    expect(view.text()).toContain('✓ Take 3 is in the game.')
    expect(view.text()).not.toContain('Long clothes')
    expect(view.text()).not.toContain('moving the old way')
    expect(view.button('Choose again')).toBeUndefined()
    expect(radio('Side')).toBeUndefined()
    expect(view.text()).toContain('B front or back · F full screen')
    expect(figure(0).style.backgroundSize).toBe('800% 200%')
    await view.key('b')
    expect(figure(0).getAttribute('aria-label')).toBe('At rest, Back, take 3')
    expect(figure(0).style.backgroundPosition).toBe('0% 100%')
    await view.key('f')
    expect(document.querySelector('[role="dialog"]')!.textContent).toContain(
      '← → poses · B front or back · Esc back',
    )
  })

  it('keeps the old pictures when they could not be drawn again, with Try again', async () => {
    const view = onPoses({
      mesh: robe(true),
      chosen: { ok: true, picture, mesh: inGame },
      redraw: { drawing: false, failed: [3] },
    })
    await view.settle()
    expect(view.text()).toContain(
      'The poses of take 3 could not be drawn again. These are the old ones.',
    )
    expect(radio('Side')).toBeUndefined()
    await view.press('Try again')
    expect(view.posts.at(-1)).toEqual({
      url: '/api/meshes/oak-chest/redraw',
      body: { first: [3], retry: true },
    })
  })

  it('shows the take moving on M or the button, and comes back to the button', async () => {
    const view = onPoses()
    await view.settle()
    expect(view.text()).toContain('F full screen · M watch it move')
    await view.key('m')
    const dialog = () => document.querySelector('[role="dialog"]')
    expect(dialog()!.getAttribute('aria-label')).toBe('Take 3 · Standing')
    // The poses' own keys are not heard behind it.
    await view.key('c')
    expect(view.posts).toEqual([])
    act(() => dialog()!.querySelector<HTMLButtonElement>('[aria-label="Close"]')!.click())
    await view.settle()
    expect(dialog()).toBeNull()
    expect(document.activeElement?.textContent).toBe('Watch it move M')
    await view.press('Watch it move M')
    expect(dialog()!.textContent).toContain('← → movements · Space pause · Esc back')
  })

  it('fills the screen with a pose, where C does nothing', async () => {
    const view = onPoses()
    await view.settle()
    await view.key('f')
    const dialog = () => document.querySelector('[role="dialog"]')!
    expect(dialog().textContent).toContain('Take 3 · At rest · Front')
    expect(dialog().textContent).toContain('← → poses · B next side · Esc back')
    await view.key('ArrowLeft')
    await view.key('b')
    expect(dialog().textContent).toContain('Take 3 · Bowing and twisting · Side')
    await view.key('c')
    expect(view.posts).toEqual([])
    await view.key('Escape')
    expect(document.querySelector('[role="dialog"]')).toBeNull()
    expect(document.activeElement!.getAttribute('data-pose')).toBe('7')
  })

  const behind = { n: 1, here: true, fileExists: true }
  const another = (extra: Partial<MeshPageView> = {}, gone: Partial<typeof behind> = {}) =>
    onPoses({
      chosen: { ok: true, picture, mesh: { ...waiting, behind: { ...behind, ...gone } } },
      poses: { 1: { state: 'made' }, 3: { state: 'made' } },
      ...extra,
    })

  it('keeps the switch when the one in the game has no poses to show', async () => {
    const elsewhere = another({}, { here: false })
    await elsewhere.settle()
    await elsewhere.press('In the game: take 1')
    expect(elsewhere.text()).toContain('its take is not on this computer')
    expect(elsewhere.button('Un-choose')).toBeDefined()
    await elsewhere.press('New: take 3')
    expect(figure(0).getAttribute('aria-label')).toBe('At rest, Front, take 3')
    cleanups.splice(0).forEach((c) => c())
    const none = another({ poses: { 3: { state: 'made' } } })
    await none.settle()
    await none.press('In the game: take 1')
    expect(none.text()).toContain('No poses yet')
    expect(none.text()).toContain('New: take 3')
    expect(none.button('Un-choose')).toBeDefined()
    expect(none.text()).toContain('G new or in the game')
  })

  it('says where the poses of the one in the game stand, with its Un-choose', async () => {
    const reason = 'Taking the poses stopped: Blender closed before it was done.'
    const view = onPoses({
      chosen: { ok: true, picture, mesh: { ...waiting, behind } },
      poses: {
        1: { state: 'making', parts: [{ name: 'Taking the poses', state: 'now' }] },
        3: { state: 'failed', reason: 'Its foot.', retry: false },
      },
    })
    await view.settle()
    expect(view.text()).toContain('Trying mesh take 1 in its poses')
    expect(view.button('Un-choose')).toBeDefined()
    await view.press('Cancel')
    expect(view.posts.at(-1)).toEqual({ url: '/api/meshes/oak-chest/poses/cancel', body: { n: 1 } })
    cleanups.splice(0).forEach((c) => c())
    const failed = onPoses({
      chosen: { ok: true, picture, mesh: { ...waiting, behind } },
      poses: {
        1: { state: 'failed', reason, retry: true },
        3: { state: 'making', parts: [] },
      },
    })
    await failed.settle()
    expect(failed.text()).toContain(reason)
    await failed.press('Try again')
    expect(failed.posts.at(-1)).toEqual({ url: '/api/meshes/oak-chest/poses', body: { n: 1 } })
  })

  it('has the focus on the amber line after choosing a take the game has changed since', async () => {
    let mesh: ChosenMeshState = { ...waiting, changed: true }
    const view = render(onMesh('poses'), {
      '/api/meshes/oak-chest': () => posesPage({ chosen: { ok: true, picture, mesh } }),
    })
    await view.settle()
    mesh = { ...inGame, changed: true }
    await view.press('Choose C')
    expect(document.activeElement!.tagName).toBe('P')
    expect(document.activeElement!.textContent).toContain('Take 3 is in the game.')
  })

  it('names only a refused Choose as not put in the game', async () => {
    const view = onPoses({ chosen: { ok: true, picture, mesh: inGame } })
    await view.settle()
    const read = globalThis.fetch
    globalThis.fetch = ((url: string, init?: RequestInit) =>
      init?.method === 'POST'
        ? Promise.resolve(Response.json({ ok: false, message: 'Locked.' }, { status: 409 }))
        : read(url, init)) as typeof fetch
    await view.press('Un-choose')
    await view.press('Un-choose')
    expect(view.text()).toContain('Locked.')
    expect(view.text()).not.toContain('could not be put in the game')
  })

  it('offers another mesh once when no skeleton fits', async () => {
    const view = onPoses({ poses: { 3: { state: 'failed', reason: 'No.', retry: false } } })
    await view.settle()
    const offers = [...document.querySelectorAll('button')].filter(
      (b) => b.textContent === 'Try another mesh',
    )
    expect(offers).toHaveLength(1)
    expect(view.text()).not.toContain('Not right?')
  })

  it('says on the Mesh tab which take a humanoid has chosen, whatever the game has', async () => {
    for (const mesh of [inGame, { ...inGame, fileExists: false }]) {
      const view = onPoses({ chosen: { ok: true, picture, mesh } })
      await view.settle()
      expect(view.text()).toContain('Mesh Take 3 chosen')
      cleanups.splice(0).forEach((c) => c())
    }
  })

  it('keeps naming the refused take after switching to the one in the game', async () => {
    const view = another()
    await view.settle()
    const read = globalThis.fetch
    globalThis.fetch = ((url: string, init?: RequestInit) =>
      init?.method === 'POST'
        ? Promise.resolve(Response.json({ ok: false, message: 'Locked.' }, { status: 409 }))
        : read(url, init)) as typeof fetch
    await view.press('Choose C')
    await view.press('In the game: take 1')
    expect(view.text()).toContain('Take 3 could not be put in the game.')
    expect(view.text()).toContain('Take 1 is still in the game.')
  })
})

describe('a humanoid that faces the wrong way', () => {
  const picture = { n: 1, here: true }
  const waiting: ChosenMeshState = { ...chosenMesh, n: 1, inGame: false }
  const reason = 'One of its arms could not be found. Both feet and both arms must show.'
  const refused = { state: 'failed', reason, retry: false, arms: true } as const
  const posesPage = (extra: Partial<MeshPageView> = {}) =>
    page({
      kind: 'humanoid',
      chosen: { ok: true, picture, mesh: waiting },
      mesh: stage([1]),
      poses: { 1: refused },
      ...extra,
    })
  const turned = stage([], {
    takes: [
      { n: 1, seen: true },
      {
        n: 2,
        seen: true,
        from: { how: 'adjust', take: 1 },
        made: {
          kind: 'humanoid',
          height: 0.6,
          detail: 'normal',
          texture: 512,
          colour: 'picture',
          turned: true,
          picture: 1,
          here: true,
        },
      },
    ],
  })
  /** A kit that draws at once, its pictures named for the degrees they are seen from. */
  const kit = (): TurnKit => ({
    supported: () => true,
    load: async (url) => ({ url }) as never,
    renderer: (canvas) => ({
      show: () => {},
      move: () => {},
      draw: (turn) => {
        canvas.toDataURL = () => `data:,${Math.round((turn.azimuth * 180) / Math.PI)}`
      },
      dispose: () => {},
    }),
  })
  /** The page on Poses, whose view is what `now` answers. */
  function onPoses(now: () => MeshPageView, with3D = true) {
    return render(
      onMesh('poses'),
      { '/api/meshes/oak-chest': now },
      with3D ? kit() : { ...kit(), supported: () => false },
    )
  }
  const showing = (extra: Partial<MeshPageView> = {}, with3D = true) =>
    onPoses(() => posesPage(extra), with3D)
  const sides = () => [...document.querySelectorAll<HTMLElement>('[data-facing-side]')]
  const side = (name: string) =>
    sides().find((b) => b.getAttribute('aria-label') === `${name} view: this is its front`)!
  const turningNow = (state: 'waiting' | 'turning' | 'failed', extra = {}) =>
    ({ of: 1, n: 2, facing: 'away', state, secondsLeft: 12, ...extra }) as const
  const band = () => document.querySelector<HTMLElement>('[data-band]')!

  it('asks which side is the front, showing the four', async () => {
    const view = showing()
    await view.settle()
    await view.settle()
    expect(view.text()).toContain('Mesh take 1 could not be given a skeleton.')
    expect(view.text()).toContain('It may be facing the wrong way. Which one shows its front?')
    expect(document.querySelector('.mesh-front strong')!.textContent).toBe(
      'It may be facing the wrong way.',
    )
    expect(
      [...document.querySelectorAll('.mesh-front img')].map((i) => i.getAttribute('src')),
    ).toEqual(['data:,0', 'data:,90', 'data:,180', 'data:,270'])
    expect(view.text()).toContain('Front now')
    expect(sides().map((b) => b.getAttribute('aria-label'))).toEqual([
      'Left view: this is its front',
      'Back view: this is its front',
      'Right view: this is its front',
    ])
    expect(side('Left').textContent).toBe('LeftThis is its front')
    expect(view.button('Try another mesh')).toBeDefined()
    expect(view.text()).not.toContain('Not right?')
  })

  it('shows the sheet’s stills where the browser draws no 3D', async () => {
    const view = showing({}, false)
    await view.settle()
    expect(document.querySelectorAll('.mesh-front img')).toHaveLength(0)
    expect(document.querySelectorAll('.mesh-front .mesh-view[role="img"]')).toHaveLength(3)
    expect(sides()).toHaveLength(3)
  })

  it('turns the take so the side pressed is the front', async () => {
    const view = showing()
    await view.settle()
    act(() => side('Back').click())
    await view.settle()
    expect(view.posts).toEqual([
      { url: '/api/meshes/oak-chest/poses/turn', body: { n: 1, facing: 'away' } },
    ])
  })

  it('asks again of a take that was turned', async () => {
    const view = showing({
      mesh: turned,
      chosen: { ok: true, picture, mesh: { ...waiting, n: 2 } },
      poses: { 2: refused },
    })
    await view.settle()
    expect(view.text()).toContain('Mesh take 2 could not be given a skeleton.')
    expect(view.text()).toContain('Is it still facing the wrong way? Which one shows its front?')
    expect(view.text()).toContain('From take 1 · Turned')
  })

  it('asks nothing about the front when it is not an arm', async () => {
    const feet = { state: 'failed', reason: 'One of its feet.', retry: false } as const
    const view = showing({ poses: { 1: feet } })
    await view.settle()
    expect(view.text()).not.toContain('facing the wrong way')
    expect(sides()).toHaveLength(0)
    expect(view.button('Try another mesh')).toBeDefined()
  })

  it('shows the sides but presses none while something is missing', async () => {
    const view = showing({ ready: false })
    await view.settle()
    expect(view.text()).toContain('Something needed to make meshes is missing. See Setup.')
    expect(sides().map((b) => b.getAttribute('aria-disabled'))).toEqual(['true', 'true', 'true'])
    act(() => side('Back').click())
    await view.settle()
    expect(view.posts).toEqual([])
  })

  it('shows the turn as one piece of work, and goes back to the side on Cancel', async () => {
    let now = posesPage()
    const view = onPoses(() => now)
    await view.settle()
    now = posesPage({ turning: turningNow('turning'), busy: true })
    act(() => side('Back').click())
    await view.settle()
    await view.settle()
    expect(view.text()).toContain('Poses Turning')
    expect(band().textContent).toContain('Turning mesh take 1 to face you')
    expect([...band().querySelectorAll('li')].map((li) => li.textContent)).toEqual([
      '● Turning it',
      'Giving it a skeleton',
      'Taking the poses',
    ])
    expect(band().textContent).toContain(
      'about 20 seconds left. You can leave this page; it keeps going.',
    )
    expect(document.activeElement).toBe(band())
    expect(sides()).toHaveLength(0)
    expect(view.text()).not.toContain('Not right?')
    now = posesPage()
    await view.press('Cancel')
    await view.settle()
    expect(view.posts.at(-1)).toEqual({
      url: '/api/meshes/oak-chest/cancel',
      body: { stage: 'mesh', ns: [2] },
    })
    expect(document.activeElement).toBe(side('Back'))
  })

  it('says when it waits for another take', async () => {
    const view = showing({ turning: turningNow('waiting'), busy: true })
    await view.settle()
    expect(band().textContent).toContain('Waiting for another take to finish.')
    expect(band().textContent).not.toContain('seconds left')
    expect(band().textContent).not.toContain('●')
  })

  it('goes on with the same bar while the turned take is posed, and cancels only that', async () => {
    const parts = [
      { name: 'Giving it a skeleton', state: 'now' },
      { name: 'Taking the poses', state: 'todo' },
    ] as const
    const view = showing({
      mesh: turned,
      chosen: { ok: true, picture, mesh: { ...waiting, n: 2 } },
      poses: { 2: { state: 'making', turnedFrom: 1, parts: [...parts] } },
      busy: true,
    })
    await view.settle()
    expect(view.text()).toContain('Poses Turning')
    expect(band().textContent).toContain('Turning mesh take 1 to face you')
    expect([...band().querySelectorAll('li')].map((li) => li.textContent)).toEqual([
      '✓ Turning it',
      '● Giving it a skeleton',
      'Taking the poses',
    ])
    await view.press('Cancel')
    expect(view.posts.at(-1)).toEqual({
      url: '/api/meshes/oak-chest/poses/cancel',
      body: { n: 2 },
    })
  })

  it('announces the poses of the turned take when they are ready', async () => {
    let now = posesPage({ turning: turningNow('turning'), busy: true })
    const view = onPoses(() => now)
    await view.settle()
    act(() => band().focus())
    now = posesPage({
      mesh: turned,
      chosen: { ok: true, picture, mesh: { ...waiting, n: 2 } },
      poses: { 2: { state: 'made' } },
    })
    await act(async () => void (await new Promise((r) => setTimeout(r, 1100))))
    await view.settle()
    expect(document.querySelector('[role="status"].sr-only')!.textContent).toBe(
      'The poses of take 2 are ready.',
    )
    expect(document.activeElement).toBe(document.querySelector('.mesh-stage'))
  })

  it('says it could not be turned, and tries the same turn again', async () => {
    let now = posesPage({ turning: turningNow('turning'), busy: true })
    const view = onPoses(() => now)
    await view.settle()
    now = posesPage({
      turning: turningNow('failed', {
        reason: 'Turning it stopped: Blender closed before it was done.',
      }),
    })
    await act(async () => void (await new Promise((r) => setTimeout(r, 1100))))
    await view.settle()
    expect(view.text()).toContain('Poses Could not be made')
    expect(view.text()).toContain('Mesh take 1 could not be turned.')
    expect(view.text()).toContain('Turning it stopped: Blender closed before it was done.')
    expect(document.querySelector('[role="status"].sr-only')!.textContent).toBe(
      'Mesh take 1 could not be turned. Turning it stopped: Blender closed before it was done.',
    )
    expect(sides()).toHaveLength(0)
    expect(view.button('Try another mesh')).toBeDefined()
    expect(view.text()).not.toContain('Not right?')
    now = posesPage({ turning: turningNow('turning'), busy: true })
    await view.press('Try again')
    await view.settle()
    expect(view.posts.at(-1)).toEqual({
      url: '/api/meshes/oak-chest/retry',
      body: { stage: 'mesh', n: 2 },
    })
    expect(document.activeElement).toBe(band())
    // Emptied, so that failing the same way again is said again.
    expect(document.querySelector('[role="status"].sr-only')!.textContent).toBe('')
  })

  it('keeps no place for a side that went while it was being cancelled', async () => {
    let now = posesPage({ turning: turningNow('turning'), busy: true })
    const view = onPoses(() => now)
    await view.settle()
    const taken = {
      mesh: turned,
      chosen: { ok: true, picture, mesh: { ...waiting, n: 2 } },
    } as const
    now = posesPage({ ...taken, poses: { 2: { state: 'made' } }, busy: true })
    await view.press('Cancel')
    await view.settle()
    expect(document.activeElement).toBe(document.querySelector('.mesh-stage'))
    // Refused later, the focus is not pulled to the new question's side.
    now = posesPage({ ...taken, poses: { 2: refused } })
    await act(async () => void (await new Promise((r) => setTimeout(r, 1100))))
    await view.settle()
    expect(sides()).toHaveLength(3)
    expect(document.activeElement).toBe(document.querySelector('.mesh-stage'))
  })

  it('lets go of a drawing that failed, and does not keep the failure as an answer', async () => {
    let disposed = 0
    const view = render(
      onMesh('poses'),
      { '/api/meshes/oak-chest': posesPage() },
      {
        ...kit(),
        renderer: () => ({
          show: () => {},
          move: () => {},
          draw: () => {
            throw new Error('lost')
          },
          dispose: () => void disposed++,
        }),
      },
    )
    await view.settle()
    await view.settle()
    expect(disposed).toBe(1)
    expect(view.client.getQueryState(['mesh-sides', 'oak-chest', 1])!.status).toBe('error')
    expect(sides()).toHaveLength(3)
  })
})

describe('takes drawn in the light of before', () => {
  const DRAWING = 'Drawing the views of these takes again, in the light of the game…'
  const REDRAW = '/api/meshes/oak-chest/redraw'
  const takes = (old: number[], ns = [1, 2, 3]) =>
    stage([], {
      takes: ns.map((n) => ({ n, seen: true, ...(old.includes(n) && { old: true as const }) })),
    })
  const sheet = (view: ReturnType<typeof render>, n: number) =>
    view.container.querySelector<HTMLElement>(`[data-take="${n}"] .mesh-view`)!
  const asked = (view: ReturnType<typeof render>) =>
    view.posts.filter((p) => p.url === REDRAW).map((p) => p.body)

  it('are asked to be drawn again once when the mesh is opened, the chosen first', async () => {
    const view = shown(
      page({
        chosen: { ok: true, picture: null, mesh: { ...chosenMesh, n: 2 } },
        mesh: takes([1, 2, 3]),
      }),
    )
    await view.settle()
    await view.settle()
    expect(asked(view)).toEqual([{ first: [2], retry: true }])
  })

  it('are asked for when they show only after the page opened, as from a kept copy', async () => {
    let reads = 0
    const view = render(onMesh('mesh'), {
      '/api/meshes/oak-chest': () => page({ mesh: takes(reads++ ? [1] : []) }),
    })
    await view.settle()
    expect(asked(view)).toEqual([])
    await view.press('Choose C')
    await view.settle()
    expect(asked(view)).toEqual([{ first: [], retry: true }])
  })

  it('are not asked for when every take is drawn', async () => {
    const view = shown(page({ mesh: takes([]) }))
    await view.settle()
    expect(asked(view)).toEqual([])
    expect(view.text()).not.toContain(DRAWING)
  })

  it('show their old views until drawn, and Three-quarter in the row', async () => {
    const view = shown(page({ mesh: takes([1]) }))
    await view.settle()
    const url = '/api/meshes/oak-chest/takes/mesh'
    expect(sheet(view, 1).style.backgroundImage).toBe(`url("${url}/1")`)
    expect(sheet(view, 2).style.backgroundImage).toBe(`url("${url}/2?light=2")`)
    expect(sheet(view, 2).style.backgroundPosition).toBe('100% 0px')
  })

  it('are said to be drawing, above the takes', async () => {
    const view = shown(page({ mesh: takes([1, 2]), redraw: { drawing: true, failed: [] } }))
    await view.settle()
    const line = [...view.container.querySelectorAll('[role="status"]')].find(
      (el) => el.textContent === DRAWING,
    )
    expect(line).toBeDefined()
  })

  it('that could not be drawn are named, with Try again, which goes to the row', async () => {
    const view = shown(page({ mesh: takes([1, 2]), redraw: { drawing: false, failed: [1] } }))
    await view.settle()
    expect(view.text()).toContain(
      'The views of take 1 could not be drawn again, so they are darker than in the game.',
    )
    const looked = view.container.querySelector<HTMLElement>('[aria-current="true"]')!
    await view.press('Try again')
    expect(asked(view).at(-1)).toEqual({ first: [], retry: true })
    expect(document.activeElement).toBe(looked)
  })

  it('say nothing on Mesh while only poses are drawn, or could not be', async () => {
    const posed = stage([], {
      takes: [
        { n: 1, seen: true, oldPoses: true as const },
        { n: 2, seen: true, old: true as const },
      ],
    })
    const drawing = shown(
      page({
        mesh: { ...posed, takes: posed.takes.slice(0, 1) },
        redraw: { drawing: true, failed: [] },
      }),
    )
    await drawing.settle()
    expect(drawing.text()).not.toContain(DRAWING)
    cleanups.splice(0).forEach((c) => c())
    const failed = shown(page({ mesh: posed, redraw: { drawing: false, failed: [1] } }))
    await failed.settle()
    expect(failed.text()).not.toContain('could not be drawn again')
  })

  it('that wait are drawn next when looked at', async () => {
    const view = shown(page({ mesh: takes([1, 2, 3]), redraw: { drawing: true, failed: [] } }))
    await view.settle()
    act(() => view.container.querySelector<HTMLElement>('[data-take="1"]')!.click())
    await view.settle()
    expect(asked(view).at(-1)).toEqual({ first: [1], retry: false })
  })

  it('have their poses said, and shown old until drawn', async () => {
    const view = shown(
      page({
        kind: 'humanoid',
        chosen: {
          ok: true,
          picture: { n: 1, here: true },
          mesh: { ...chosenMesh, n: 3, inGame: false },
        },
        mesh: stage([], { takes: [{ n: 3, seen: true, old: true, oldPoses: true }] }),
        poses: { 3: { state: 'made' } },
        redraw: { drawing: true, failed: [] },
      }),
      'poses',
    )
    await view.settle()
    // The page says it of the poses, which is what it shows.
    expect(view.text()).toContain('Drawing the poses of this take again…')
    const pose = view.container.querySelector<HTMLElement>('[data-pose="0"] [role="img"]')!
    expect(pose.style.backgroundImage).toBe('url("/api/meshes/oak-chest/poses/3")')
    expect(asked(view)).toEqual([{ first: [3], retry: true }])
  })
})
