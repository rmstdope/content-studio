import { afterAll, describe, expect, it } from 'bun:test'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fakePng } from '../services/imagesFake'
import { dirname, join } from 'node:path'
import { projectJson, tempRepo } from '../../test/helpers'
import { startServer } from './index'
import { createFakeUpscaler } from '../services/upscalerFake'
import { createFakeChecker } from '../services/takeCheckerFake'
import { encode, fish, gate, MAC, until } from './test-support'

describe('the image times of a computer with its own guesses', () => {
  const root = tempRepo({ 'content-studio.json': projectJson() })
  const studio = startServer({
    projectFile: join(root, 'content-studio.json'),
    port: 0,
    images: {
      startingSeconds: { klein: 90 },
      ready: () => ({ ok: true }),
      installed: () => true,
      generate: async () => ({ png: new Uint8Array(), seed: 1 }),
    },
  })
  afterAll(() => studio.stop(true))

  it('tells them as guesses', async () => {
    const figures = await (await fetch(new URL('/api/images/take-times', studio.url))).json()
    expect(figures.klein).toEqual({ seconds: 90, guess: true })
  })
})

describe('the images routes', () => {
  const imagesRoot = tempRepo({
    'content-studio.json': projectJson({
      images: {
        from: { part: 'tts/{part}/images.json' },
        clips: 'web/public/images/generated',
        manifest: 'web/public/images/generated/manifest.json',
      },
    }),
    'tts/act1/images.json': [
      {
        id: 'inn',
        title: 'Inn',
        text: 'a low inn',
        width: 320,
        height: 200,
        patches: [{ id: 'lamp-lit', title: 'Lamp lit', text: 'Light the lamp' }],
        areas: [
          { id: 'sign', title: 'Sign' },
          { id: 'door', title: 'Door' },
        ],
      },
      { id: 'cat', title: 'Patches', text: 'a black cat', width: 64, height: 64 },
    ],
    'content-studio/images/edits.json': {
      style: { look: 'pixel art', keepOut: 'text', palette: ['#000000'] },
      images: {},
    },
  })
  const studio = startServer({
    projectFile: join(imagesRoot, 'content-studio.json'),
    port: 0,
    fish,
    encode,
    checker: createFakeChecker(),
  })
  afterAll(() => studio.stop(true))
  const send = (method: string, path: string, body: unknown) =>
    fetch(new URL(path, studio.url), {
      method,
      headers: { origin: studio.url.origin, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
  const summary = async () =>
    (await (await fetch(new URL('/api/project', studio.url))).json()).summary.images

  it('shows the named areas the game lists, read again each time, without making the image out of date', async () => {
    const areas = async () => (await summary()).acts[0].rows[0].areas
    expect(await areas()).toEqual([
      {
        id: 'sign',
        title: 'Sign',
        placed: false,
        box: null,
        boxes: {},
        elsewhere: [],
        elsewhereGone: false,
      },
      {
        id: 'door',
        title: 'Door',
        placed: false,
        box: null,
        boxes: {},
        elsewhere: [],
        elsewhereGone: false,
      },
    ])
    const file = join(imagesRoot, 'tts/act1/images.json')
    const listed = JSON.parse(await Bun.file(file).text())
    try {
      await Bun.write(
        file,
        JSON.stringify([
          {
            ...listed[0],
            areas: [
              { id: 'sign', title: 'Old sign' },
              { id: 'well', title: 'Well' },
            ],
          },
        ]),
      )
      expect(await areas()).toEqual([
        {
          id: 'sign',
          title: 'Old sign',
          placed: false,
          box: null,
          boxes: {},
          elsewhere: [],
          elsewhereGone: false,
        },
        {
          id: 'well',
          title: 'Well',
          placed: false,
          box: null,
          boxes: {},
          elsewhere: [],
          elsewhereGone: false,
        },
      ])
      expect((await summary()).acts[0].rows[0].status).toBe('none yet')
    } finally {
      await Bun.write(file, JSON.stringify(listed))
    }
  })

  it('shows the images in the project summary', async () => {
    expect((await summary()).acts[0].rows[0]).toMatchObject({ id: 'inn', status: 'none yet' })
  })

  it('saves the user’s words, and the summary shows them', async () => {
    expect(await (await send('PATCH', '/api/images/inn', { words: 'a cosy inn' })).json()).toEqual({
      ok: true,
    })
    expect((await summary()).acts[0].rows[0]).toMatchObject({ words: 'a cosy inn', changed: true })
  })

  it('refuses a body that is not words, and answers 404 for an unknown image', async () => {
    expect((await send('PATCH', '/api/images/inn', { words: 3 })).status).toBe(400)
    expect((await send('PATCH', '/api/images/ghost', { words: 'x' })).status).toBe(404)
    expect((await send('POST', '/api/images/inn/compare', { choice: 'maybe' })).status).toBe(400)
  })

  it('saves the words of a patch the game asks for, and settles it', async () => {
    const path = '/api/images/inn/game-patches/lamp-lit'
    expect((await summary()).acts[0].rows[0].patches[0]).toMatchObject({ changed: false })
    expect(await (await send('PATCH', path, { words: 'Dim the lamp' })).json()).toEqual({
      ok: true,
    })
    expect((await summary()).acts[0].rows[0].patches[0]).toMatchObject({
      words: 'Dim the lamp',
      changed: true,
    })
    expect((await send('PATCH', path, { words: 3 })).status).toBe(400)
    expect((await send('POST', `${path}/compare`, { choice: 'maybe' })).status).toBe(400)
    expect((await send('PATCH', '/api/images/inn/game-patches/ghost', { words: 'x' })).status).toBe(
      404,
    )
    expect(
      (await send('PATCH', '/api/images/ghost/game-patches/lamp-lit', { words: 'x' })).status,
    ).toBe(404)
    expect((await send('POST', `${path}/compare`, { choice: 'game' })).status).toBe(200)
    expect((await summary()).acts[0].rows[0].patches[0].changed).toBe(false)
  })

  it('saves what a patch looks like, and takes it away', async () => {
    const path = '/api/images/inn/game-patches/lamp-lit/like'
    const patch = async () => (await summary()).acts[0].rows[0].patches[0]
    const other = { id: 'cat', title: 'Patches' }
    expect((await send('PATCH', path, { image: other.id })).status).toBe(200)
    expect((await patch()).like).toEqual({ image: other.id, title: other.title })
    expect((await patch()).changed).toBe(false)
    expect((await send('PATCH', path, { image: 'inn' })).status).toBe(404)
    expect((await send('PATCH', path, { image: 'ghost' })).status).toBe(404)
    expect((await send('PATCH', path, { image: 3 })).status).toBe(400)
    expect((await send('PATCH', path, { image: null })).status).toBe(200)
    expect((await patch()).like).toBeUndefined()
  })

  it('marks a named area and clears it, refusing what cannot be kept', async () => {
    const path = '/api/images/inn/areas/sign'
    const box = { x: 10, y: 20, width: 50, height: 40 }
    const placed = async () => (await summary()).acts[0].rows[0].areas[0]
    const manifestFile = join(imagesRoot, 'web/public/images/generated/manifest.json')
    // No take is chosen yet: the game has no entry for the image, so nothing is saved.
    const refused = await send('PUT', path, { box })
    expect(refused.status).toBe(409)
    expect(JSON.stringify(await refused.json())).toContain('no entry in the images manifest')
    expect(await placed()).toMatchObject({ placed: false })
    mkdirSync(dirname(manifestFile), { recursive: true })
    writeFileSync(
      manifestFile,
      JSON.stringify({ inn: { file: 'inn.png', width: 320, height: 200 } }),
    )
    expect(await (await send('PUT', path, { box })).json()).toEqual({ ok: true })
    expect(await placed()).toMatchObject({ placed: true, box })
    expect(JSON.parse(readFileSync(manifestFile, 'utf8')).inn.areas.sign).toEqual({
      x: 0.03125,
      y: 0.1,
      width: 0.15625,
      height: 0.2,
    })
    const pointed = { ...box, point: { x: 30, y: 25 } }
    expect(await (await send('PUT', path, { box: pointed })).json()).toEqual({ ok: true })
    expect(await placed()).toMatchObject({ box: pointed })
    expect((await send('PUT', path, { box: { ...box, point: { x: 0, y: 0 } } })).status).toBe(409)
    expect(await (await send('PUT', path, { box: null })).json()).toEqual({ ok: true })
    expect(await placed()).toMatchObject({ placed: false, box: null })
    expect(JSON.parse(readFileSync(manifestFile, 'utf8')).inn.areas).toBeUndefined()
    expect((await send('PUT', path, { box: { ...box, x: 300 } })).status).toBe(409)
    // Marked on a picture the game now lists another size for: judged and kept on that one.
    const of = { width: 640, height: 400 }
    expect((await send('PUT', path, { box: { ...box, x: 300 }, of })).status).toBe(200)
    expect((await send('PUT', path, { box, of: { width: 0, height: 1 } })).status).toBe(400)
    expect((await send('PUT', path, { box: 3 })).status).toBe(400)
    expect((await send('PUT', path, {})).status).toBe(400)
    expect((await send('PUT', '/api/images/inn/areas/ghost', { box })).status).toBe(404)
    expect((await send('PUT', '/api/images/ghost/areas/sign', { box })).status).toBe(404)
  })

  it('saves an image’s effects as a whole set, refusing what is not one', async () => {
    const path = '/api/images/inn/effects'
    const dust = { on: true, settings: { amount: 1.5 } }
    expect(await (await send('PUT', path, { effects: { dust } })).json()).toEqual({ ok: true })
    expect((await summary()).acts[0].rows[0].effects).toEqual({ dust })
    expect(await (await send('PUT', path, { effects: {} })).json()).toEqual({ ok: true })
    expect((await summary()).acts[0].rows[0].effects).toEqual({})
    expect(
      (await send('PUT', path, { effects: { dust: { on: 'yes', settings: {} } } })).status,
    ).toBe(400)
    const spot = [
      [
        [0.1, 0.1],
        [0.5, 0.1],
        [0.3, 0.6],
      ],
    ]
    const spotted = { dust: { ...dust, spot } }
    expect(await (await send('PUT', path, { effects: spotted })).json()).toEqual({ ok: true })
    expect((await summary()).acts[0].rows[0].effects).toEqual({
      dust: { ...spotted.dust, of: { width: 320, height: 200 } },
    })
    const flat = {
      dust: {
        ...dust,
        spot: [
          [
            [0, 0],
            [1, 1],
          ],
        ],
      },
    }
    expect((await send('PUT', path, { effects: flat })).status).toBe(400)
    expect((await send('PUT', path, {})).status).toBe(400)
    expect((await send('PUT', '/api/images/ghost/effects', { effects: {} })).status).toBe(404)
  })

  it('saves an image’s slow zoom, takes it away on null and refuses what is not one', async () => {
    const path = '/api/images/inn/zoom'
    const zoom = { on: true, seconds: 24, percent: 5 }
    expect(await (await send('PUT', path, { zoom })).json()).toEqual({ ok: true })
    expect((await summary()).acts[0].rows[0].zoom).toEqual(zoom)
    expect(await (await send('PUT', path, { zoom: null })).json()).toEqual({ ok: true })
    expect((await summary()).acts[0].rows[0].zoom).toBeUndefined()
    expect((await send('PUT', path, { zoom: { ...zoom, seconds: 'slow' } })).status).toBe(400)
    expect((await send('PUT', path, {})).status).toBe(400)
    expect((await send('PUT', '/api/images/ghost/zoom', { zoom })).status).toBe(404)
  })

  it('saves an image leaving its act’s style out, refuses a bad body and an unknown image', async () => {
    expect(await (await send('PATCH', '/api/images/inn/act-style', { on: false })).json()).toEqual({
      ok: true,
    })
    expect((await send('PATCH', '/api/images/inn/act-style', { on: 'no' })).status).toBe(400)
    expect((await send('PATCH', '/api/images/ghost/act-style', { on: false })).status).toBe(404)
  })

  it('saves which act’s style a shared image uses, and refuses an act that cannot give one', async () => {
    expect(await (await send('PATCH', '/api/images/inn/act-style', { from: null })).json()).toEqual(
      { ok: true },
    )
    expect((await send('PATCH', '/api/images/inn/act-style', { from: 'act9' })).status).toBe(404)
    expect((await send('PATCH', '/api/images/inn/act-style', { from: 3 })).status).toBe(400)
  })

  it('saves a style field, refuses an empty look, and settles a compare', async () => {
    expect((await send('PATCH', '/api/image-style', { look: 'oil' })).status).toBe(200)
    expect((await summary()).style.look).toBe('oil')
    expect((await send('PATCH', '/api/image-style', { look: '' })).status).toBe(409)
    expect((await send('POST', '/api/images/inn/compare', { choice: 'game' })).status).toBe(200)
    expect((await summary()).acts[0].rows[0].changed).toBe(false)
    expect((await send('POST', '/api/image-style/seen', {})).status).toBe(404)
  })
})

describe('the image takes routes', () => {
  const root = tempRepo({
    'content-studio.json': projectJson({
      images: {
        from: { part: 'tts/{part}/images.json' },
        clips: 'web/images',
        manifest: 'web/images/manifest.json',
      },
    }),
    'tts/act1/images.json': [
      { id: 'inn', title: 'Inn', text: 'a low inn', width: 320, height: 200 },
    ],
    'content-studio/images/edits.json': {
      style: { look: 'pixel art', keepOut: 'text', palette: ['#000000'] },
      images: {},
    },
  })
  const studio = startServer({
    projectFile: join(root, 'content-studio.json'),
    port: 0,
    upscaler: createFakeUpscaler(),
    checker: createFakeChecker(),
    images: {
      ready: () => ({ ok: true }),
      installed: () => true,
      generate: async (request) => ({
        png: fakePng(request.width, request.height, request.seed),
        seed: request.seed,
      }),
    },
  })
  afterAll(() => studio.stop(true))
  const send = (method: string, path: string, body?: unknown) =>
    fetch(new URL(path, studio.url), {
      method,
      headers: { origin: studio.url.origin, 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const view = async () => (await fetch(new URL('/api/images/inn/takes', studio.url))).json()
  async function settled() {
    for (let i = 0; i < 200; i++) {
      const v = await view()
      if (!v.making.length && !v.takes.some((t: { look: string }) => t.look === 'bringing'))
        return v
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    throw new Error('never finished')
  }

  // First in this file's studio: a fake take that took long enough to count is timed, and the
  // figures are then no guesses.
  it('tells every image time figure as a guess until a take has been timed here', async () => {
    const figures = await (await fetch(new URL('/api/images/take-times', studio.url))).json()
    expect(figures.klein).toEqual({ seconds: 20, guess: true })
    expect(figures['z-image-turbo']).toEqual({ seconds: 60, guess: true })
    expect(figures['qwen-edit']).toEqual({ seconds: 480, guess: true })
    expect(figures['klein-edit']).toEqual({ seconds: 20, guess: true })
    expect((await send('POST', '/api/images/take-times')).status).not.toBe(200)
  })

  it('answers the notices above an act’s images, on their own', async () => {
    const answer = await fetch(new URL('/api/images/notices', studio.url))
    expect(await answer.json()).toEqual({ lookNotice: null, upscaleNotice: null, run: null })
  })

  it('answers 400 to a remake body that is not { count, marks }, and 409 when nothing needs remaking', async () => {
    expect(
      (await send('POST', '/api/images/inn/patches/remake', { count: 11, marks: {} })).status,
    ).toBe(400)
    expect(
      (await send('POST', '/api/images/inn/patches/remake', { count: 1, marks: {} })).status,
    ).toBe(409)
    expect((await send('POST', '/api/images/inn/patches/remake/close')).status).toBe(200)
    expect((await send('POST', '/api/images/inn/patches/keep', { patches: [] })).status).toBe(400)
  })

  it('answers 400 to a model that is not an edit model, in a make or a remake', async () => {
    const area = { x: 0, y: 0, width: 64, height: 64 }
    for (const [path, body] of [
      ['/api/images/inn/patches/door/takes', { count: 1, area, model: 'z-image-turbo' }],
      ['/api/images/inn/patches/remake', { count: 1, marks: {}, model: 'nope' }],
    ] as const) {
      expect((await send('POST', path, body)).status).toBe(400)
    }
    // A known model passes the body check; the remake then finds nothing to make again.
    expect(
      (
        await send('POST', '/api/images/inn/patches/remake', {
          count: 1,
          marks: {},
          model: 'qwen-edit',
        })
      ).status,
    ).toBe(409)
  })

  it('makes takes, serves their pictures, chooses one and shows it as the current image', async () => {
    expect((await send('POST', '/api/images/inn/takes', { count: 2 })).status).toBe(200)
    const made = await settled()
    expect(made.takes.map((t: { n: number }) => t.n)).toEqual([1, 2])
    const picture = await fetch(new URL('/api/images/inn/takes/2', studio.url))
    expect(picture.status).toBe(200)
    expect((await picture.arrayBuffer()).byteLength).toBeGreaterThan(100)
    const game = await fetch(new URL('/api/images/inn/takes/2/game', studio.url))
    expect(game.status).toBe(200)
    expect((await game.arrayBuffer()).byteLength).toBeGreaterThan(50)
    expect((await fetch(new URL('/api/images/inn/takes/9/game', studio.url))).status).toBe(404)
    expect((await fetch(new URL('/api/images/inn/takes/9', studio.url))).status).toBe(404)
    expect((await fetch(new URL('/api/images/inn/current', studio.url))).status).toBe(404)
    expect(await (await send('POST', '/api/images/inn/choose', { n: 2 })).json()).toEqual({
      ok: true,
      behind: [],
    })
    expect((await fetch(new URL('/api/images/inn/current', studio.url))).status).toBe(200)
    expect(existsSync(join(root, 'web/images/inn.png'))).toBe(true)
    expect((await view()).chosen).toEqual({ known: true, take: 2 })
    const project = await (await fetch(new URL('/api/project', studio.url))).json()
    expect(project.summary.images.acts[0].rows[0]).toMatchObject({
      status: 'chosen',
      chosen: { known: true, take: 2 },
    })
  })

  it('shows what the check found on a take, and waves it away and back, checks again, over the routes', async () => {
    const checked = async () => (await view()).takes[0].check
    for (let i = 0; i < 100 && (await checked())?.state !== 'found'; i++) await Bun.sleep(10)
    expect(await checked()).toEqual({ state: 'found', finds: [], waved: false })
    expect((await send('POST', '/api/images/inn/takes/1/wave')).status).toBe(200)
    expect(await checked()).toEqual({ state: 'found', finds: [], waved: true })
    expect((await send('DELETE', '/api/images/inn/takes/1/wave')).status).toBe(200)
    expect((await checked()).waved).toBe(false)
    expect((await send('POST', '/api/images/inn/takes/9/wave')).status).toBe(409)
    expect((await send('POST', '/api/images/inn/takes/1/check')).status).toBe(200)
    expect((await send('POST', '/api/images/inn/takes/9/check')).status).toBe(409)
  })

  it('keeps a take’s worn edges or cuts them off over the route, and refuses a bad body or a take not there', async () => {
    expect((await send('PUT', '/api/images/inn/takes/1/edges', { kept: true })).status).toBe(200)
    expect((await send('PUT', '/api/images/inn/takes/1/edges', { kept: false })).status).toBe(200)
    expect((await send('PUT', '/api/images/inn/takes/1/edges', { kept: 'yes' })).status).toBe(400)
    expect((await send('PUT', '/api/images/inn/takes/9/edges', { kept: true })).status).toBe(409)
  })

  it('marks a take seen, drops one, refuses to drop the chosen one, and un-chooses', async () => {
    expect((await send('POST', '/api/images/inn/takes/1/seen')).status).toBe(200)
    expect((await view()).takes[0].isNew).toBe(false)
    expect((await send('DELETE', '/api/images/inn/takes/2')).status).toBe(409)
    expect((await send('DELETE', '/api/images/inn/takes/1')).status).toBe(200)
    // Nothing has changed since the take was chosen, so there is nothing to accept.
    expect((await send('POST', '/api/images/inn/accept')).status).toBe(409)
    expect((await send('POST', '/api/images/inn/unchoose')).status).toBe(200)
    expect((await send('POST', '/api/images/inn/unchoose')).status).toBe(409)
    expect((await send('POST', '/api/images/inn/stop')).status).toBe(200)
    expect(await (await fetch(new URL('/api/images/making', studio.url))).json()).toEqual({})
  })

  it('has nothing to bring to a new look while every picture is up to date', async () => {
    expect(await (await fetch(new URL('/api/images/bring-all', studio.url))).json()).toBeNull()
    expect(await (await send('POST', '/api/images/bring-all')).json()).toEqual({ ok: true })
  })

  it('lays the lettering or disc on the pictures that wait for it, from the page only', async () => {
    expect(await (await send('POST', '/api/images/lettering', { old: false })).json()).toEqual({
      ok: true,
      laid: 0,
    })
    expect((await send('POST', '/api/images/lettering', { old: 'yes' })).status).toBe(400)
    const foreign = await fetch(new URL('/api/images/lettering', studio.url), {
      method: 'POST',
      headers: { origin: 'http://evil.example' },
      body: JSON.stringify({ old: false }),
    })
    expect(foreign.status).toBe(403)
  })

  it('makes four takes for every image of an act with no chosen take, and stops them', async () => {
    const state = await (await fetch(new URL('/api/images/model-state', studio.url))).json()
    expect(state).toMatchObject({ ok: true, main: 'klein', ready: true })
    expect((await send('POST', '/api/image-acts/ghost/make-all')).status).toBe(404)
    expect((await send('POST', '/api/image-acts/ghost/stop')).status).toBe(404)
    const before = (await view()).takes.length
    expect(await (await send('POST', '/api/image-acts/act1/make-all')).json()).toMatchObject({
      ok: true,
      images: ['inn'],
      takes: 4,
    })
    const made = await settled()
    expect(made.takes).toHaveLength(before + 4)
    const stopped = await (await send('POST', '/api/image-acts/act1/stop')).json()
    expect(stopped).toEqual({ ok: true, stopped: 0 })
    const batchUrl = new URL('/api/image-acts/act1/batch', studio.url)
    expect(await (await fetch(batchUrl)).json()).toMatchObject({
      total: 4,
      images: ['inn'],
      running: false,
    })
    expect(await (await send('POST', '/api/image-acts/act1/batch/close')).json()).toEqual({
      ok: true,
    })
    expect(await (await fetch(batchUrl)).json()).toBeNull()
  })

  it('answers 409 when images cannot be made at all', async () => {
    const none = startServer({
      projectFile: join(root, 'content-studio.json'),
      port: 0,
      checker: createFakeChecker(),
      upscaler: createFakeUpscaler(),
      images: {
        ready: () => ({
          ok: false,
          reason: 'mflux',
          message: 'mflux is not on the PATH',
          fix: 'x',
        }),
        installed: () => true,
        generate: async () => {
          throw new Error('unused')
        },
      },
    })
    try {
      const answer = await fetch(new URL('/api/image-acts/act1/make-all', none.url), {
        method: 'POST',
        headers: { origin: none.url.origin },
      })
      expect(answer.status).toBe(409)
      expect(await answer.json()).toEqual({
        ok: false,
        message: "Images can't be made yet. Setup says what is missing.",
      })
    } finally {
      none.stop(true)
    }
  })

  it('refuses a bad body and answers 404 for an image the game does not list', async () => {
    expect((await send('POST', '/api/images/inn/takes', { count: 11 })).status).toBe(400)
    expect((await send('POST', '/api/images/inn/takes', { count: 0 })).status).toBe(400)
    expect((await send('POST', '/api/images/inn/choose', { n: 'x' })).status).toBe(400)
    expect((await send('POST', '/api/images/ghost/takes', { count: 1 })).status).toBe(404)
    expect((await fetch(new URL('/api/images/ghost/takes', studio.url))).status).toBe(404)
  })

  it('answers a choose with what the take is behind by since it was accepted', async () => {
    await send('POST', '/api/images/inn/takes', { count: 2 })
    const [first, second] = (await settled()).takes.slice(-2).map((t: { n: number }) => t.n)
    const choose = async (n: number) => (await send('POST', '/api/images/inn/choose', { n })).json()
    await choose(first)
    await send('PATCH', '/api/images/inn', { words: 'a high inn' })
    expect((await send('POST', '/api/images/inn/accept')).status).toBe(200)
    expect(await choose(second)).toEqual({ ok: true, behind: ['the words'] })
    expect(await choose(first)).toEqual({ ok: true, behind: [] })
  })
})

describe('the image fine-tune routes', () => {
  const root = tempRepo({
    'content-studio.json': projectJson({
      images: {
        from: { part: 'tts/{part}/images.json' },
        clips: 'web/images',
        manifest: 'web/images/manifest.json',
      },
    }),
    'tts/act1/images.json': [
      { id: 'inn', title: 'Inn', text: 'a low inn', width: 320, height: 200 },
    ],
    'content-studio/images/edits.json': {
      style: { look: 'pixel art', keepOut: 'text', palette: ['#000000'] },
      images: {},
    },
    'content-studio/images/lock.json': {
      inn: { take: 3, inputs: { text: 'a low inn', width: 320, height: 200 } },
    },
    'content-studio/cache/images/inn.json': {
      next: 4,
      takes: [
        {
          n: 3,
          seed: 1,
          model: 'black-forest-labs/FLUX.2-klein-4B',
          width: 256,
          height: 256,
          madeFrom: { words: 'a low inn', style: 'x', width: 320, height: 200 },
        },
      ],
    },
    'web/images/manifest.json': { inn: { file: 'inn.png', width: 320, height: 200 } },
  })
  mkdirSync(join(root, 'content-studio/cache/image-takes/inn'), { recursive: true })
  writeFileSync(join(root, 'content-studio/cache/image-takes/inn/3.png'), fakePng(256, 256, 1))
  const studio = startServer({
    projectFile: join(root, 'content-studio.json'),
    port: 0,
    checker: createFakeChecker(),
    upscaler: createFakeUpscaler(),
    images: {
      ready: () => ({ ok: true }),
      installed: () => true,
      generate: async (request) => ({
        png: fakePng(request.width, request.height, request.seed),
        seed: request.seed,
      }),
    },
  })
  afterAll(() => studio.stop(true))
  const send = (method: string, path: string, body?: unknown) =>
    fetch(new URL(`/api/images/inn/fine-tunes${path}`, studio.url), {
      method,
      headers: { origin: studio.url.origin, 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })

  it('refuses a bad body, and answers 404 for an image the game does not list', async () => {
    expect((await send('POST', '', { count: 11, words: 'x', area: null })).status).toBe(400)
    expect((await send('POST', '', { count: 1, words: ' ', area: null })).status).toBe(400)
    expect((await send('POST', '/use', { n: 'x' })).status).toBe(400)
    expect((await send('POST', '/use', { n: 1, accept: 'yes' })).status).toBe(400)
    expect((await fetch(new URL('/api/images/ghost/fine-tunes', studio.url))).status).toBe(404)
    expect((await send('POST', '/use', { n: 1 })).status).toBe(409)
  })

  it('says how an image to look like stands, and refuses one with no picture', async () => {
    const gone = await send('GET', '/like?image=ghost&title=Old')
    expect(await gone.json()).toEqual({ image: 'ghost', title: 'Old', state: 'gone', take: null })
    expect((await send('GET', '/like?image=inn&title=Inn')).status).toBe(404)
    expect((await send('GET', '/like')).status).toBe(400)
    const made = await send('POST', '', { count: 1, words: 'x', area: null, like: 'ghost' })
    expect(made.status).toBe(409)
    expect(await made.json()).toEqual({
      ok: false,
      message:
        'The game no longer lists ghost, so there is nothing to look like. Change the image, or remove it.',
    })
    expect((await send('POST', '', { count: 1, words: 'x', area: null, like: 'inn' })).status).toBe(
      404,
    )
  })

  it('makes fine-tunes, serves their pictures, drops one, and uses another as a new take', async () => {
    expect((await send('POST', '', { count: 2, words: 'Add a cat', area: null })).status).toBe(200)
    let view = { making: [{}], tunes: [] as { n: number }[] }
    for (let i = 0; i < 200 && view.making.length; i++) {
      view = await (await send('GET', '')).json()
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    expect(view.tunes.map((t) => t.n)).toEqual([1, 2])
    const picture = await send('GET', '/1')
    expect(picture.status).toBe(200)
    expect((await picture.arrayBuffer()).byteLength).toBeGreaterThan(100)
    expect((await send('GET', '/9')).status).toBe(404)
    expect((await send('POST', '/1/seen')).status).toBe(200)
    expect((await send('DELETE', '/2')).status).toBe(200)
    expect((await send('DELETE', '/2')).status).toBe(409)
    const used = await send('POST', '/use', { n: 1 })
    expect(used.status).toBe(200)
    expect(await used.json()).toMatchObject({
      ok: true,
      take: 4,
      from: 3,
      carried: { areas: 0, patches: 0 },
      accepted: true,
      behind: ['the style'],
      note: 'Accepted: counted as up to date with the image style, none → “pixel art. Kept out: text”, which changed after Take 3 was made.',
    })
    expect(((await (await send('GET', '')).json()) as { tunes: unknown[] }).tunes).toEqual([])
    expect((await send('POST', '/stop')).status).toBe(200)
  })

  it('answers a make with a mark under 50 × 50 with the warning an agent reads', async () => {
    const answer = await send('POST', '', {
      count: 1,
      words: 'Add a cat',
      area: { x: 10, y: 10, width: 36, height: 30 },
    })
    expect(answer.status).toBe(200)
    expect(await answer.json()).toEqual({
      ok: true,
      warning: 'Too small: 36 × 30. Make it at least 50 × 50, or the model may change nothing.',
    })
    await send('POST', '/stop')
  })
})

describe('the image patch routes', () => {
  const root = tempRepo({
    'content-studio.json': projectJson({
      images: {
        from: { part: 'tts/{part}/images.json' },
        clips: 'web/images',
        manifest: 'web/images/manifest.json',
      },
    }),
    'tts/act1/images.json': [
      {
        id: 'inn',
        title: 'Inn',
        text: 'a low inn',
        width: 320,
        height: 200,
        patches: [{ id: 'door', title: 'The door', text: 'the door is gone' }],
      },
    ],
    'content-studio/images/lock.json': {
      inn: { take: 3, inputs: { text: 'a low inn', width: 320, height: 200 } },
    },
    'web/images/manifest.json': { inn: { file: 'inn.png', width: 320, height: 200 } },
  })
  mkdirSync(join(root, 'content-studio/cache/image-takes/inn'), { recursive: true })
  writeFileSync(join(root, 'content-studio/cache/image-takes/inn/3.png'), fakePng(256, 256, 1))
  const studio = startServer({
    projectFile: join(root, 'content-studio.json'),
    port: 0,
    checker: createFakeChecker(),
    upscaler: createFakeUpscaler(),
    images: {
      ready: () => ({ ok: true }),
      installed: () => true,
      generate: async (request) => ({
        png: fakePng(request.width, request.height, request.seed),
        seed: request.seed,
      }),
    },
  })
  afterAll(() => studio.stop(true))
  const send = (method: string, path: string, body?: unknown) =>
    fetch(new URL(`/api/images/inn/patches${path}`, studio.url), {
      method,
      headers: { origin: studio.url.origin, 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const area = { x: 16, y: 16, width: 64, height: 64 }

  it('makes takes of a declared patch, serves their pictures, chooses one, drops another', async () => {
    expect((await send('POST', '/door/takes', { count: 2, area })).status).toBe(200)
    let view = { patches: [{ making: [{}], takes: [] as { n: number }[] }] }
    for (let i = 0; i < 200 && view.patches[0]!.making.length; i++) {
      view = await (await fetch(new URL('/api/images/inn/patches', studio.url))).json()
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    expect(view.patches[0]!.takes.map((t) => t.n)).toEqual([1, 2])
    const picture = await fetch(new URL('/api/images/inn/patches/door/takes/1', studio.url))
    expect(picture.status).toBe(200)
    expect((await picture.arrayBuffer()).byteLength).toBeGreaterThan(100)
    expect((await fetch(new URL('/api/images/inn/patches/door/takes/9', studio.url))).status).toBe(
      404,
    )
    const game = await fetch(new URL('/api/images/inn/patches/door/takes/1/game', studio.url))
    expect(game.status).toBe(200)
    expect((await game.arrayBuffer()).byteLength).toBeGreaterThan(50)
    expect(
      (await fetch(new URL('/api/images/inn/patches/door/takes/9/game', studio.url))).status,
    ).toBe(404)
    expect((await send('POST', '/door/takes/1/seen')).status).toBe(200)
    expect((await send('POST', '/door/choose', { n: 1 })).status).toBe(200)
    const refused = await send('DELETE', '/door/takes/1')
    expect(refused.status).toBe(409)
    expect((await send('DELETE', '/door/takes/2')).status).toBe(200)
    expect((await send('POST', '/door/unchoose')).status).toBe(200)
    expect((await send('POST', '/door/stop')).status).toBe(200)
  })

  it('refuses a bad body, and answers 404 for an image or patch the game does not list', async () => {
    expect((await send('POST', '/door/takes', { count: 11, area })).status).toBe(400)
    expect((await send('POST', '/door/choose', { n: 'x' })).status).toBe(400)
    expect((await send('POST', '/ghost/takes', { count: 1, area })).status).toBe(404)
    expect((await fetch(new URL('/api/images/nope/patches', studio.url))).status).toBe(404)
  })
})

describe('the image model routes', () => {
  const root = tempRepo({
    'content-studio.json': projectJson({
      images: {
        from: { part: 'tts/{part}/images.json' },
        clips: 'web/images',
        manifest: 'web/images/manifest.json',
      },
    }),
    'tts/act1/images.json': [
      { id: 'inn', title: 'Inn', text: 'a low inn', width: 320, height: 200 },
    ],
    'content-studio/images/edits.json': {
      style: { look: 'pixel art', keepOut: 'text', palette: ['#000000'] },
      images: {},
    },
  })
  const asked: string[] = []
  const studio = startServer({
    projectFile: join(root, 'content-studio.json'),
    port: 0,
    computer: MAC,
    checker: createFakeChecker(),
    upscaler: createFakeUpscaler(),
    images: {
      ready: () => ({ ok: true }),
      installed: (model) => model !== 'klein',
      generate: async (request) => {
        asked.push(request.model)
        return { png: new TextEncoder().encode('png'), seed: request.seed }
      },
    },
  })
  afterAll(() => studio.stop(true))
  const at = (path: string) => new URL(path, studio.url)
  const send = (method: string, path: string, body: unknown, origin = studio.url.origin) =>
    fetch(at(path), {
      method,
      headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })

  it('shows the main image model, which models are here, and what Setup says', async () => {
    const view = await (await fetch(at('/api/models'))).json()
    expect(view.images).toEqual({
      model: 'klein',
      states: {
        klein: { download: 'absent', failed: false },
        'z-image-turbo': { download: 'whole', failed: false },
        'qwen-image': { download: 'whole', failed: false },
      },
    })
    const setup = await (await fetch(at('/api/setup'))).json()
    expect(setup.checks.find((c: { id: string }) => c.id === 'imageModels')).toMatchObject({
      state: 'problem',
    })
  })

  it('makes takes with the model asked for, and starts an image on the one that is here', async () => {
    expect((await send('POST', '/api/images/inn/takes', { count: 1, model: 'klein' })).status).toBe(
      409,
    )
    expect((await send('POST', '/api/images/inn/takes', { count: 1, model: 'huge' })).status).toBe(
      400,
    )
    expect((await send('POST', '/api/images/inn/takes', { count: 1 })).status).toBe(200)
    for (let i = 0; i < 200 && !asked.length; i++) await new Promise((r) => setTimeout(r, 5))
    expect(asked).toEqual(['z-image-turbo'])
    const takes = await (await fetch(at('/api/images/inn/takes'))).json()
    expect(takes).toMatchObject({ projectModel: 'klein' })
  })

  it('saves the main model from its own page only, and the page then shows it', async () => {
    const body = { model: 'z-image-turbo', was: 'klein' }
    expect((await send('PUT', '/api/image-model', body, 'http://evil.test')).status).toBe(403)
    const wrong = await send('PUT', '/api/image-model', { model: 'klein' })
    expect(wrong.status).toBe(400)
    const { error } = await wrong.json()
    for (const word of ['expected { model, was }', 'was: ', '"qwen-image"', 'GET /api/models'])
      expect(error).toContain(word)
    const saved = await send('PUT', '/api/image-model', body)
    expect([saved.status, await saved.json()]).toEqual([200, { ok: true }])
    expect((await send('PUT', '/api/image-model', body)).status).toBe(409)
    const view = await (await fetch(at('/api/models'))).json()
    expect(view.images.model).toBe('z-image-turbo')
  })
})

describe('the motion renderer route', () => {
  const motionRoot = tempRepo({
    'content-studio.json': projectJson({
      images: {
        from: { part: 'tts/{part}/images.json' },
        clips: 'img',
        manifest: 'img/manifest.json',
        motion: 'web/motion.ts',
      },
    }),
    'web/motion.ts':
      'export const EFFECT_TYPES = []\nexport const createMotionScene = () => ({})\n',
  })
  const studio = startServer({
    projectFile: join(motionRoot, 'content-studio.json'),
    port: 0,
    fish,
    encode,
    checker: createFakeChecker(),
  })
  afterAll(() => studio.stop(true))

  it('says the project names none when it does not', async () => {
    const plain = tempRepo({ 'content-studio.json': projectJson() })
    const bare = startServer({
      projectFile: join(plain, 'content-studio.json'),
      port: 0,
      fish,
      encode,
      checker: createFakeChecker(),
    })
    const answer = await (await fetch(new URL('/api/images/motion', bare.url))).json()
    bare.stop(true)
    expect(answer).toEqual({ named: false })
  })

  it('answers with the bundled renderer', async () => {
    const answer = await (await fetch(new URL('/api/images/motion', studio.url))).json()
    expect(answer.named).toBe(true)
    expect(answer.ok).toBe(true)
    expect(answer.code).toContain('createMotionScene')
  })

  it('answers with the renderer’s error, afresh each time', async () => {
    writeFileSync(join(motionRoot, 'web/motion.ts'), 'export const a = (\n')
    const answer = await (await fetch(new URL('/api/images/motion', studio.url))).json()
    expect(answer).toMatchObject({ named: true, ok: false, file: 'web/motion.ts' })
    expect(answer.message).toContain('web/motion.ts: ')
  })
})

describe('the image copy route', () => {
  const root = tempRepo({
    'content-studio.json': projectJson({
      images: {
        from: { part: 'tts/{part}/images.json' },
        clips: 'web/images',
        manifest: 'web/images/manifest.json',
      },
    }),
    'tts/act1/images.json': [
      { id: 'inn', title: 'Inn', text: 'a low inn', width: 320, height: 200 },
      { id: 'hall', title: 'Hall', text: 'a hall', width: 320, height: 200 },
    ],
    'content-studio/images/edits.json': {
      style: { look: 'pixel art', keepOut: 'text', palette: ['#000000'] },
      images: {},
    },
  })
  const studio = startServer({
    projectFile: join(root, 'content-studio.json'),
    port: 0,
    checker: createFakeChecker(),
    upscaler: createFakeUpscaler(),
    images: {
      ready: () => ({ ok: true }),
      installed: () => true,
      generate: async (request) => ({
        png: fakePng(request.width, request.height, request.seed),
        seed: request.seed,
      }),
    },
  })
  afterAll(() => studio.stop(true))
  const send = (method: string, path: string, body?: unknown, origin = studio.url.origin) =>
    fetch(new URL(path, studio.url), {
      method,
      headers: { origin, 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const view = async (id: string) =>
    (await fetch(new URL(`/api/images/${id}/takes`, studio.url))).json()
  async function settled(id: string) {
    for (let i = 0; i < 200; i++) {
      const v = await view(id)
      if (v.takes.length && v.takes.every((t: { look: string }) => t.look === 'ready')) return v
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    throw new Error('never finished')
  }

  it('copies another image’s chosen picture as a take, and refuses what cannot be copied', async () => {
    expect((await send('POST', '/api/images/inn/copy', { from: 5 })).status).toBe(400)
    expect((await send('POST', '/api/images/ghost/copy', { from: 'hall' })).status).toBe(404)
    // Hall has no chosen take yet.
    const refused = await send('POST', '/api/images/inn/copy', { from: 'hall' })
    expect(refused.status).toBe(409)
    expect(await refused.json()).toEqual({
      ok: false,
      message: 'Hall has no picture in the game yet.',
    })
    await send('POST', '/api/images/hall/takes', { count: 1 })
    await settled('hall')
    await send('POST', '/api/images/hall/choose', { n: 1 })
    const answer = await send('POST', '/api/images/inn/copy', { from: 'hall' })
    expect(answer.status).toBe(200)
    const copied = await answer.json()
    expect(copied.ok).toBe(true)
    const v = await settled('inn')
    expect(v.takes.find((t: { n: number }) => t.n === copied.n)).toMatchObject({
      copiedFrom: { title: 'Hall', take: 1 },
    })
  })

  it('takes a fit for a copy, saying what is wrong with one that does not go together', async () => {
    const wrong = await send('POST', '/api/images/inn/copy', {
      from: 'hall',
      way: 'stretch',
      closer: 2,
    })
    expect(wrong.status).toBe(400)
    expect((await wrong.json()).error).toContain('x, y and closer go with way crop only.')
    const closer = await send('POST', '/api/images/inn/copy', { from: 'hall', closer: 2 })
    expect(closer.status).toBe(200)
    const { n } = await closer.json()
    const taken = (await settled('inn')).takes.find((t: { n: number }) => t.n === n)
    const whole = (await settled('hall')).takes[0]
    expect(taken.width).toBe(Math.round(whole.width / 2))
  })

  it('measures a take’s picture, and answers 404 for one that is not there', async () => {
    const measured = await send('GET', '/api/images/hall/takes/1/measure')
    expect(measured.status).toBe(200)
    expect(await measured.json()).toEqual({
      width: expect.any(Number),
      height: expect.any(Number),
      edge: expect.stringMatching(/^#[0-9a-f]{6}$/),
    })
    expect((await send('GET', '/api/images/hall/takes/99/measure')).status).toBe(404)
  })
})

describe('the images routes while a fine-tune is put in the game (as-bypv)', () => {
  const root = tempRepo({
    'content-studio.json': projectJson({
      images: {
        from: { part: 'tts/{part}/images.json' },
        clips: 'web/images',
        manifest: 'web/images/manifest.json',
        // Smaller than the listed size, so choosing enlarges it: where the test holds the use.
        takeSize: { longSide: 256 },
      },
    }),
    'tts/act1/images.json': [
      {
        id: 'inn',
        title: 'Inn',
        text: 'a low inn',
        width: 320,
        height: 200,
        file: 'web/images/own.png',
        patches: [{ id: 'door', title: 'The door', text: 'the door is gone' }],
        areas: [{ id: 'sign', title: 'Sign' }],
      },
    ],
    'content-studio/images/edits.json': {
      style: { look: 'pixel art', keepOut: 'text', palette: ['#000000'] },
      images: {},
    },
  })
  mkdirSync(join(root, 'web/images'), { recursive: true })
  writeFileSync(join(root, 'web/images/own.png'), fakePng(320, 200, 1))
  const held = gate()
  let enlarging = false
  const upscaler = createFakeUpscaler()
  const studio = startServer({
    projectFile: join(root, 'content-studio.json'),
    port: 0,
    fish,
    encode,
    checker: createFakeChecker(),
    upscaler: {
      upscale: async (...args) => {
        enlarging = true
        await held.opened
        return upscaler.upscale(...args)
      },
    },
    images: {
      ready: () => ({ ok: true }),
      installed: () => true,
      generate: async (request) => ({
        png: fakePng(request.width, request.height, request.seed),
        seed: request.seed,
      }),
    },
  })
  afterAll(() => studio.stop(true))
  const send = (method: string, path: string, body?: unknown) =>
    fetch(new URL(`/api/images${path}`, studio.url), {
      method,
      headers: { origin: studio.url.origin, 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const why = 'Fine-tune 1 is being put in the game. Wait for it to finish.'

  it('refuses every change to the image, but not stopping, until it is done', async () => {
    const view = async () => (await send('GET', '/inn/fine-tunes')).json()
    await send('POST', '/inn/fine-tunes', { count: 1, words: 'Add a cat', area: null })
    for (let i = 0; i < 400 && !(await view()).tunes.length; i++) {
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    const going = send('POST', '/inn/fine-tunes/use', { n: 1 })
    await until(() => enlarging)
    const area = { x: 1, y: 1, width: 64, height: 64 }
    const changes: [string, string, unknown?][] = [
      ['POST', '/inn/takes', { count: 1 }],
      ['POST', '/inn/choose', { n: 1 }],
      ['POST', '/inn/unchoose'],
      ['POST', '/inn/accept'],
      ['POST', '/inn/unaccept'],
      ['DELETE', '/inn/takes/1'],
      ['POST', '/inn/copy', { from: 'other' }],
      ['POST', '/inn/patches/remake', { count: 1, marks: {}, model: 'klein' }],
      ['POST', '/inn/patches/keep', { patches: ['door'] }],
      ['POST', '/inn/patches/door/takes', { count: 1, area, model: 'klein' }],
      ['DELETE', '/inn/patches/door/takes/1'],
      ['POST', '/inn/patches/door/choose', { n: 1 }],
      ['POST', '/inn/patches/door/unchoose'],
      ['POST', '/inn/fine-tunes', { count: 1, words: 'x', area: null }],
      ['DELETE', '/inn/fine-tunes/1'],
      ['POST', '/inn/fine-tunes/use', { n: 1 }],
      ['PUT', '/inn/areas/sign', { box: area }],
      ['PUT', '/inn/effects', { effects: {} }],
      ['PUT', '/inn/zoom', { zoom: null }],
      ['POST', '/bring-all'],
      ['POST', '/lettering', { old: true }],
      ['POST', '/inn/place', {}],
      ['POST', '/lists/steam/move'],
    ]
    for (const [method, path, body] of changes) {
      const answer = await send(method, path, body)
      expect([method, path, answer.status, await answer.json()]).toEqual([
        method,
        path,
        409,
        { ok: false, message: why, problems: [{ path: '', message: why }] },
      ])
    }
    for (const path of ['/inn/stop', '/inn/patches/door/stop', '/inn/fine-tunes/stop']) {
      expect((await send('POST', path)).status).toBe(200)
    }
    held.open()
    expect((await going).status).toBe(200)
    expect((await (await send('PUT', '/inn/zoom', { zoom: null })).json()).ok).toBe(true)
    expect((await send('POST', '/inn/fine-tunes/use/close')).status).toBe(200)
  })
})

describe('refreshing a list of no part (as-pann)', () => {
  const list = JSON.stringify([{ id: 'header', title: 'Header', text: 'art', width: 9, height: 9 }])
  const root = tempRepo({
    'content-studio.json': projectJson({
      refresh: { shared: `mkdir -p tts && printf '%s' '${list}' > tts/steam.json` },
      images: {
        from: {
          part: 'tts/{part}/images.json',
          lists: [{ id: 'steam', title: 'Steam', file: 'tts/steam.json' }],
        },
        clips: 'pictures',
        manifest: 'pictures/manifest.json',
      },
    }),
    'content-studio/narration/cast.json': { speakers: {} },
  })
  const studio = startServer({
    projectFile: join(root, 'content-studio.json'),
    port: 0,
    fish,
    encode,
  })
  afterAll(() => studio.stop(true))
  const refresh = (id: string, origin = studio.url.origin) =>
    fetch(new URL(`/api/images/lists/${id}/refresh`, studio.url), {
      method: 'POST',
      headers: { origin },
    })

  it('runs the shared command from the studio’s own page only', async () => {
    expect((await refresh('steam', 'https://evil.example')).status).toBe(403)
    expect((await refresh('itch')).status).toBe(404)
    const answer = await refresh('steam')
    expect(answer.status).toBe(200)
    expect(await answer.json()).toMatchObject({ ok: true, images: 1 })
  })
})

describe('where a list’s pictures are saved (as-rr9a)', () => {
  const art = { title: 'Header', text: 'art', width: 9, height: 9 }
  const root = tempRepo({
    'content-studio.json': projectJson({
      images: {
        from: {
          part: 'tts/{part}/images.json',
          lists: [{ id: 'steam', title: 'Steam', file: 'tts/steam.json' }],
        },
        clips: 'pictures',
        manifest: 'pictures/manifest.json',
      },
    }),
    'tts/steam.json': [
      { ...art, id: 'header', saveTo: 'steam/header.png' },
      { ...art, id: 'wrong', title: 'Wrong', saveTo: '../out.png' },
    ],
    'steam/header.png': '\x89PNG by hand',
    'content-studio/narration/cast.json': { speakers: {} },
  })
  const studio = startServer({
    projectFile: join(root, 'content-studio.json'),
    port: 0,
    fish,
    encode,
  })
  afterAll(() => studio.stop(true))
  const post = (path: string, body: object = {}, origin = studio.url.origin) =>
    fetch(new URL(`/api/images/${path}`, studio.url), {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })

  it('serves the file that would be replaced', async () => {
    const answer = await fetch(new URL('/api/images/header/in-the-way', studio.url))
    expect(answer.status).toBe(200)
    expect(await answer.text()).toContain('by hand')
    expect((await fetch(new URL('/api/images/none/in-the-way', studio.url))).status).toBe(404)
  })

  it('moves and places from the studio’s own page only', async () => {
    expect((await post('lists/steam/move', {}, 'https://evil.example')).status).toBe(403)
    expect((await post('header/place', {}, 'https://evil.example')).status).toBe(403)
    expect((await post('lists/itch/move')).status).toBe(404)
    expect(await (await post('lists/steam/move')).json()).toEqual({
      ok: true,
      moved: 0,
      blocked: [],
    })
    expect(await (await post('header/place')).json()).toEqual({
      ok: false,
      message: 'No take is chosen for this image.',
    })
    expect((await post('header/place', { replace: 'yes' })).status).toBe(400)
  })

  it('copies and fine-tunes nothing for a picture that cannot be saved', async () => {
    const message =
      "Wrong is to be saved outside the game's own folder (../out.png). Fix it in the game, then Refresh from the game."
    for (const [path, body] of [
      ['wrong/copy', { from: 'header' }],
      ['wrong/fine-tunes', { words: 'warmer', count: 1, area: null }],
      ['wrong/takes', { count: 1 }],
    ] as const) {
      expect(await (await post(path, body)).json()).toEqual({ ok: false, message })
    }
  })
})

describe('takes made to look like another image (as-6qpr.2)', () => {
  const root = tempRepo({
    'content-studio.json': projectJson({
      images: {
        from: { part: 'tts/{part}/images.json' },
        clips: 'web/images',
        manifest: 'web/images/manifest.json',
      },
    }),
    'tts/act1/images.json': [
      { id: 'inn', title: 'Inn', text: 'a low inn', width: 320, height: 200 },
      { id: 'cat', title: 'Patches', text: 'a black cat', width: 64, height: 64 },
    ],
    'content-studio/images/edits.json': {
      style: { look: 'pixel art', keepOut: 'text', palette: ['#000000'] },
      images: {},
    },
  })
  const studio = startServer({
    projectFile: join(root, 'content-studio.json'),
    port: 0,
    checker: createFakeChecker(),
    upscaler: createFakeUpscaler(),
    images: {
      ready: () => ({ ok: true }),
      installed: () => true,
      generate: async (request) => ({
        png: fakePng(request.width, request.height, request.seed),
        seed: request.seed,
      }),
    },
  })
  afterAll(() => studio.stop(true))
  const get = (path: string) => fetch(new URL(`/api/images/inn/takes${path}`, studio.url))

  it('says how the picked image stands, and refuses to make with one that has no picture', async () => {
    const like = await get('/like?image=cat&title=Patches')
    expect(await like.json()).toEqual({ image: 'cat', title: 'Patches', state: 'none', take: null })
    expect((await get('/like')).status).toBe(400)
    expect((await get('/like?image=inn')).status).toBe(404)
    const made = await fetch(new URL('/api/images/inn/takes', studio.url), {
      method: 'POST',
      headers: { origin: studio.url.origin, 'content-type': 'application/json' },
      body: JSON.stringify({ count: 1, like: 'cat' }),
    })
    expect(made.status).toBe(409)
    expect(await made.json()).toEqual({
      ok: false,
      message:
        'Patches has no take in the game, so there is nothing to look like. Change the image, or remove it.',
    })
  })
})
