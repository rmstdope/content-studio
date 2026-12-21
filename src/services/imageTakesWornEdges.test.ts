import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { projectJson, tempRepo } from '../../test/helpers'
import { wornEdgesCut } from '../core/wornEdges'
import { cutKey } from '../core/imageLook'
import type { Pixels } from '../core/imagePixels'
import type { ImageGenerator } from './images'
import { readImages } from './imageLists'
import { createImageTakes } from './imageTakes'
import { openProject } from './workspace'
import { decodePng, encodePng, encodeTransparentPng } from './png'
import { lookOf } from '../core/imageLook'
import { StyleSchema } from '../core/images'
import { makePatchGame, patchPictureOf } from './imagePatchGame'
import { keyOnBase } from './wornTrim'
import { createSerial } from './serial'
import { createFakeUpscaler } from './upscalerFake'

const PAPER = [236, 226, 204]
const inn = { id: 'inn', title: 'Inn', text: 'a low inn', width: 320, height: 200 }
const EDITS = 'content-studio/images/edits.json'
const LOCK = 'content-studio/images/lock.json'

/** A picture of dark paint with a paper rim `rim` of its own side wide, or none. */
function picture(width: number, height: number, rim: number): Pixels {
  const data = new Uint8Array(width * height * 4)
  const dx = Math.round(width * rim)
  const dy = Math.round(height * rim)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const edge = x < dx || y < dy || x >= width - dx || y >= height - dy
      const at = (y * width + x) * 4
      const shade = (x + y) % 7
      const colour = edge ? PAPER : [50 + shade, 40 + shade, 30]
      data.set([...colour, 255], at)
    }
  }
  return { width, height, data }
}

function setup(rim: number) {
  const root = tempRepo({
    'content-studio.json': projectJson({
      images: {
        from: { part: 'tts/{part}/images.json' },
        clips: 'web/images',
        manifest: 'web/images/manifest.json',
        takeSize: { longSide: 256 },
      },
    }),
    'tts/act1/images.json': [inn],
    [EDITS]: { style: { look: 'painted', keepOut: 'text', palette: [] }, images: {} },
  })
  const generator: ImageGenerator = {
    ready: () => ({ ok: true }),
    installed: () => true,
    async generate(request) {
      return { png: encodePng(picture(request.width, request.height, rim)), seed: request.seed }
    },
  }
  let seed = 1
  const takes = createImageTakes({
    upscaler: createFakeUpscaler(),
    upscalerDir: join(root, 'upscaler'),
    generator,
    queue: createSerial(),
    free: () => {},
    newSeed: () => seed++,
  })
  const file = join(root, 'content-studio.json')
  const read = (path: string) => readFileSync(join(root, path), 'utf8')
  async function made() {
    await takes.make(file, 'inn', { count: 1 })
    for (let i = 0; i < 200; i++) {
      const view = await takes.view(file, 'inn')
      if (
        view &&
        'ok' in view &&
        view.ok &&
        view.takes.length > 0 &&
        !view.making.length &&
        !view.takes.some((t) => t.look === 'bringing')
      )
        return
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
  }
  const board = () => JSON.parse(read('content-studio/cache/images/inn.json'))
  return { takes, file, read, made, board, root }
}

describe('a take with a worn rim', () => {
  beforeAll(() => {
    wornEdgesCut.on = true
  })
  afterAll(() => {
    wornEdgesCut.on = false
  })

  it('has the rim cut off its game version, and its look says so', async () => {
    const s = setup(0.04)
    await s.made()
    const take = s.board().takes[0]
    expect(take.trim).toMatchObject({ x: expect.any(Number), width: expect.any(Number) })
    expect(JSON.parse(take.look).e).toBe(1)
    const game = decodePng(
      new Uint8Array(readFileSync(join(s.root, 'content-studio/cache/image-takes/inn/1.game.png'))),
    )
    expect([game.width, game.height]).toEqual([320, 200])
    // The corner is paint, not paper.
    expect(game.data[0]).toBeLessThan(100)
  })

  it('goes to the game cut, and the lock says the edges were cut', async () => {
    const s = setup(0.04)
    await s.made()
    expect(await s.takes.choose(s.file, 'inn', 1)).toEqual({ ok: true })
    expect(JSON.parse(s.read(LOCK)).inn.inputs.look.edges).toBe('cut')
    const take = s.board().takes[0]
    expect(take.look).toBe(cutKey(JSON.stringify({ w: 320, h: 200, c: 'full', d: 'none' })))
  })

  it('is not cut when the switch is off', async () => {
    wornEdgesCut.on = false
    try {
      const s = setup(0.04)
      await s.made()
      const take = s.board().takes[0]
      expect(take.trim).toBeUndefined()
      expect(JSON.parse(take.look).e).toBeUndefined()
    } finally {
      wornEdgesCut.on = true
    }
  })
})

describe('a take without a rim', () => {
  beforeAll(() => {
    wornEdgesCut.on = true
  })
  afterAll(() => {
    wornEdgesCut.on = false
  })

  it('is looked at once, found to have none, and brought as before', async () => {
    const s = setup(0)
    await s.made()
    const take = s.board().takes[0]
    expect(take.trim).toBeNull()
    expect(JSON.parse(take.look).e).toBeUndefined()
  })
})

describe('a picture already in the game with a worn rim', () => {
  beforeAll(() => {
    wornEdgesCut.on = false
  })
  afterAll(() => {
    wornEdgesCut.on = false
  })

  it('has the old look until Bring all, which cuts it', async () => {
    const s = setup(0.04)
    await s.made()
    expect(await s.takes.choose(s.file, 'inn', 1)).toEqual({ ok: true })
    const summary = async () => {
      const opened = await openProject(s.file)
      if (!opened.ok) throw new Error('project')
      return (await readImages(s.root, opened.project, []))!
    }
    expect((await summary()).lookNotice).toBeNull()
    wornEdgesCut.on = true
    const before = await summary()
    expect(before.acts[0]!.rows[0]!.looksOld).toBe(true)
    expect(before.lookNotice?.changed).toEqual(['worn edges are cut off'])
    expect(JSON.parse(s.read(LOCK)).inn.inputs.look.edges).toBeUndefined()
    expect(await s.takes.bringAll(s.file)).toMatchObject({ ok: true })
    let after = await summary()
    for (let i = 0; i < 200 && after.lookNotice; i++) {
      await new Promise((resolve) => setTimeout(resolve, 5))
      after = await summary()
    }
    expect(after.lookNotice).toBeNull()
    expect(JSON.parse(s.read(LOCK)).inn.inputs.look.edges).toBe('cut')
  })
})

describe('a patch painted on a cut take', () => {
  beforeAll(() => {
    wornEdgesCut.on = true
  })
  afterAll(() => {
    wornEdgesCut.on = false
  })

  it('is expected with the cut look, like its take', async () => {
    const s = setup(0.04)
    await s.made()
    const key = JSON.stringify({ w: 320, h: 200, c: 'full', d: 'none' })
    expect(await keyOnBase(s.root, 'inn', 1, key)).toBe(cutKey(key))
    expect(await keyOnBase(s.root, 'inn', 2, key)).toBe(key)
    expect(await keyOnBase(s.root, 'inn', null, key)).toBe(key)
    const plain = setup(0)
    await plain.made()
    expect(await keyOnBase(plain.root, 'inn', 1, key)).toBe(key)
  })

  it('is made from the cut picture, the same twice', async () => {
    const s = setup(0.04)
    await s.made()
    const picture = join(s.root, patchPictureOf('inn', 'p', 1))
    mkdirSync(join(picture, '..'), { recursive: true })
    const patch = picture_(256, 160)
    writeFileSync(picture, encodeTransparentPng(patch))
    const where = { root: s.root, image: 'inn', patch: 'p', base: 1, n: 1 }
    const look = lookOf(StyleSchema.parse({ look: 'painted', palette: [] }))
    const maker = { look, upscaler: createFakeUpscaler() }
    const size = { width: 320, height: 200 }
    const one = await makePatchGame(where, maker, size)
    const two = await makePatchGame(where, maker, size)
    if ('error' in one || 'error' in two) throw new Error('not made')
    expect(Buffer.from(one).equals(Buffer.from(two))).toBe(true)
    expect(decodePng(one)).toMatchObject(size)
    wornEdgesCut.on = false
    const uncut = await makePatchGame(where, maker, size)
    wornEdgesCut.on = true
    if ('error' in uncut) throw new Error('not made')
    expect(Buffer.from(one).equals(Buffer.from(uncut))).toBe(false)
  })
})

/** A patch picture: a red square near the middle of a transparent picture. */
function picture_(width: number, height: number): Pixels {
  const data = new Uint8Array(width * height * 4)
  for (let y = 60; y < 100; y++) {
    for (let x = 100; x < 160; x++) data.set([220, 20, 20, 255], (y * width + x) * 4)
  }
  return { width, height, data }
}
