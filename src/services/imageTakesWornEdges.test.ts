import { describe, expect, it } from 'bun:test'
import { chmodSync, existsSync, mkdirSync, rmSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { canRefuseWrites, projectJson, refusingWrites, tempRepo } from '../../test/helpers'
import { setImageAreaBox, setImageEffects } from './imageEdits'
import { cutKey } from '../core/imageLook'
import type { Pixels } from '../core/imagePixels'
import type { ImageGenerator } from './images'
import { readImages } from './imageLists'
import { createImageTakes } from './imageTakes'
import { createImagePatches } from './imagePatches'
import { createFakeImages } from './imagesFake'
import type { Upscaler } from './upscaler'
import { openProject } from './workspace'
import { decodePng, encodePng, encodeTransparentPng } from './png'
import { lookOf } from '../core/imageLook'
import { StyleSchema } from '../core/images'
import { makePatchGame, patchPictureOf } from './imagePatchGame'
import { keyOnBase } from './wornTrim'
import { createSerial } from './serial'
import { createFakeUpscaler } from './upscalerFake'
import { createFakeChecker } from './takeCheckerFake'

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

function setup(
  rim: number,
  extra: object = {},
  checked = false,
  upscaler: Upscaler = createFakeUpscaler(),
  /** The file the picture is saved to, when it is in a list of no act. */
  saveTo?: string,
) {
  const list = saveTo
    ? { lists: [{ id: 'steam', title: 'Steam', file: 'tts/steam/images.json' }] }
    : {}
  const root = tempRepo({
    'content-studio.json': projectJson({
      images: {
        from: { part: 'tts/{part}/images.json', ...list },
        clips: 'web/images',
        manifest: 'web/images/manifest.json',
        takeSize: { longSide: 256 },
      },
    }),
    'tts/act1/images.json': saveTo ? [] : [{ ...inn, ...extra }],
    ...(saveTo && { 'tts/steam/images.json': [{ ...inn, ...extra, saveTo }] }),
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
    upscaler,
    upscalerDir: join(root, 'upscaler'),
    generator,
    queue: createSerial(),
    free: () => {},
    newSeed: () => seed++,
    ...(checked && { checker: createFakeChecker() }),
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
})

/** The finds of take 1's check, once it has been checked. */
async function findsOfFirst(s: ReturnType<typeof setup>) {
  for (let i = 0; i < 200; i++) {
    const view = await s.takes.view(s.file, 'inn')
    const check = view && 'ok' in view && view.ok ? view.takes[0]?.check : undefined
    if (check?.state === 'found') return check.finds
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error('the take was never checked')
}

describe('the check of a take with a frame', () => {
  const words = { text: 'a low inn with a frame and a fold' }

  it('marks no frame while the edges are cut off, and marks it again when they are kept', async () => {
    const s = setup(0.04, words, true)
    await s.made()
    expect(await findsOfFirst(s)).toEqual([{ kind: 'fold' }])
    expect(await s.takes.setEdges(s.file, 'inn', 1, true)).toEqual({ ok: true })
    expect(await findsOfFirst(s)).toEqual([{ kind: 'frame' }, { kind: 'fold' }])
    expect(await s.takes.setEdges(s.file, 'inn', 1, false)).toEqual({ ok: true })
    expect(await findsOfFirst(s)).toEqual([{ kind: 'fold' }])
  })

  it('does not count a wave given while the frame was cut off as a wave of the frame', async () => {
    const s = setup(0.04, words, true)
    await s.made()
    await findsOfFirst(s)
    const waved = async () => {
      const view = await s.takes.view(s.file, 'inn')
      const check = view && 'ok' in view && view.ok ? view.takes[0]?.check : undefined
      return check?.state === 'found' && check.waved
    }
    expect(await s.takes.wave(s.file, 'inn', 1, true)).toEqual({ ok: true })
    expect(await waved()).toBe(true)
    expect(await s.takes.setEdges(s.file, 'inn', 1, true)).toEqual({ ok: true })
    expect(await waved()).toBe(false)
    expect(await s.takes.setEdges(s.file, 'inn', 1, false)).toEqual({ ok: true })
    expect(await waved()).toBe(true)
    // A wave given with the frame on screen covers it, cut or kept.
    expect(await s.takes.setEdges(s.file, 'inn', 1, true)).toEqual({ ok: true })
    expect(await s.takes.wave(s.file, 'inn', 1, true)).toEqual({ ok: true })
    expect(await waved()).toBe(true)
    expect(await s.takes.setEdges(s.file, 'inn', 1, false)).toEqual({ ok: true })
    expect(await s.takes.setEdges(s.file, 'inn', 1, true)).toEqual({ ok: true })
    expect(await waved()).toBe(true)
    // Waving again while the frame is cut off takes nothing back from that wave.
    expect(await s.takes.setEdges(s.file, 'inn', 1, false)).toEqual({ ok: true })
    expect(await s.takes.wave(s.file, 'inn', 1, true)).toEqual({ ok: true })
    expect(await s.takes.setEdges(s.file, 'inn', 1, true)).toEqual({ ok: true })
    expect(await waved()).toBe(true)
  })

  it('marks the frame of a take that has no rim to cut', async () => {
    const s = setup(0, words, true)
    await s.made()
    expect(await findsOfFirst(s)).toEqual([{ kind: 'frame' }, { kind: 'fold' }])
  })

  it('keeps the mark on a game version made before the rim was cut', async () => {
    const s = setup(0.04, words, true)
    await s.made()
    await findsOfFirst(s)
    const board = s.board()
    board.takes[0].look = JSON.stringify({ w: 320, h: 200, c: 'full', d: 'none' })
    writeFileSync(join(s.root, 'content-studio/cache/images/inn.json'), JSON.stringify(board))
    expect(await findsOfFirst(s)).toEqual([{ kind: 'frame' }, { kind: 'fold' }])
  })
})

describe('a take without a rim', () => {
  it('is looked at once, found to have none, and brought as before', async () => {
    const s = setup(0)
    await s.made()
    const take = s.board().takes[0]
    expect(take.trim).toBeNull()
    expect(JSON.parse(take.look).e).toBeUndefined()
  })
})

/** Puts the game back as an earlier studio left it: take 1 made before the rim was ever cut. */
function madeBeforeTheCut(s: ReturnType<typeof setup>) {
  const lock = JSON.parse(s.read(LOCK))
  delete lock.inn.inputs.look.edges
  writeFileSync(join(s.root, LOCK), JSON.stringify(lock, null, 2))
  const board = s.board()
  board.takes[0].look = JSON.stringify({ w: 320, h: 200, c: 'full', d: 'none' })
  delete board.takes[0].trim
  writeFileSync(join(s.root, 'content-studio/cache/images/inn.json'), JSON.stringify(board))
}

describe('a picture already in the game with a worn rim', () => {
  it('has the old look until Bring all, which cuts it', async () => {
    const s = setup(0.04, { areas: [{ id: 'table', title: 'Table' }] })
    await s.made()
    expect(await s.takes.choose(s.file, 'inn', 1)).toEqual({ ok: true })
    const summary = async () => {
      const opened = await openProject(s.file)
      if (!opened.ok) throw new Error('project')
      return (await readImages(s.root, opened.project, []))!
    }
    madeBeforeTheCut(s)
    // Placed on the picture with its rim, and reaching into it.
    await setImageAreaBox(s.file, 'inn', 'table', { x: 100, y: 150, width: 60, height: 50 })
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
    // The area is still in the game, trimmed to the new edge (as-y1xu).
    const table = JSON.parse(s.read('web/images/manifest.json')).inn.areas.table
    expect(table.y + table.height).toBeCloseTo(1)
    expect(after.acts[0]!.rows[0]!.areas[0]!.placed).toBe(true)
  })

  it('keeps areas and spots as they are on the uncut picture until Bring all', async () => {
    const s = setup(0.04, {
      areas: [
        { id: 'door', title: 'Door' },
        { id: 'edge', title: 'Edge' },
        { id: 'late', title: 'Late' },
      ],
    })
    await s.made()
    await s.takes.choose(s.file, 'inn', 1)
    madeBeforeTheCut(s)
    // One on the painting, one wholly on the rim the game's picture still has.
    const door = { x: 100, y: 80, width: 60, height: 40 }
    const edge = { x: 0, y: 0, width: 8, height: 60 }
    await setImageAreaBox(s.file, 'inn', 'door', door)
    await setImageAreaBox(s.file, 'inn', 'edge', edge)
    const spot: [number, number][] = [
      [0.4, 0.4],
      [0.6, 0.4],
      [0.5, 0.6],
    ]
    await setImageEffects(s.file, 'inn', {
      dust: { on: true, settings: { amount: 1 }, spot: [spot] },
    })
    const inGame = () => JSON.parse(s.read('web/images/manifest.json')).inn
    const row = async () => {
      const opened = await openProject(s.file)
      if (!opened.ok) throw new Error('project')
      return (await readImages(s.root, opened.project, []))!.acts[0]!.rows[0]!
    }
    // As an earlier studio saved them: with no word of any cut.
    const edits = JSON.parse(s.read(EDITS))
    delete edits.images.inn.takeAreas['1'].door.cut
    delete edits.images.inn.takeAreas['1'].edge.cut
    delete edits.images.inn.effects.dust.cut
    writeFileSync(join(s.root, EDITS), JSON.stringify(edits, null, 2))
    const shown = await row()
    expect(shown.areas.map((a) => a.box)).toEqual([door, edge, null])
    expect(shown.areas.map((a) => a.onCutEdge)).toEqual([undefined, undefined, undefined])
    expect(shown.cut).toBeNull()
    // Placing another area writes them all, still where they are on the uncut picture.
    await setImageAreaBox(s.file, 'inn', 'late', door)
    const manifest = inGame()
    expect(manifest.areas.door.x).toBeCloseTo(100 / 320)
    expect(manifest.areas.edge.width).toBeCloseTo(8 / 320)
    expect(manifest.effects[0].spot[0][0][0]).toBeCloseTo(0.4, 3)
    const saved = JSON.parse(s.read(EDITS)).images.inn
    expect(saved.takeAreas['1'].door.cut).toBeUndefined()
    expect(saved.effects.dust.cut).toBeUndefined()
    expect(await s.takes.bringAll(s.file)).toMatchObject({ ok: true })
    for (let i = 0; i < 200 && inGame().effects[0].spot[0][0][0] > 0.399; i++) {
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    expect(inGame().effects[0].spot[0][0][0]).toBeLessThan(0.399)
  })

  /** Waits for a Bring all to end, whether or not it could bring everything. */
  async function broughtAll(s: ReturnType<typeof setup>) {
    expect(await s.takes.bringAll(s.file)).toMatchObject({ ok: true })
    for (let i = 0; i < 400 && s.takes.lookRun(s.file)?.running; i++) {
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
  }

  it('publishes the take in the game once it is made, though another take cannot be brought', async () => {
    const s = setup(0.04, { areas: [{ id: 'door', title: 'Door' }] })
    await s.made()
    await s.made()
    await s.takes.choose(s.file, 'inn', 1)
    madeBeforeTheCut(s)
    const board = s.board()
    delete board.takes[1].look
    delete board.takes[1].trim
    writeFileSync(join(s.root, 'content-studio/cache/images/inn.json'), JSON.stringify(board))
    writeFileSync(join(s.root, 'content-studio/cache/image-takes/inn/2.png'), 'not a picture')
    await setImageAreaBox(s.file, 'inn', 'door', { x: 100, y: 80, width: 60, height: 40 })
    await broughtAll(s)
    expect(s.takes.lookRun(s.file)?.failed.map((f) => f.id)).toEqual(['inn'])
    // What the page draws (the stored version) and what the game has are the same picture again.
    expect(JSON.parse(s.read(LOCK)).inn.inputs.look.edges).toBe('cut')
    expect(JSON.parse(s.read('web/images/manifest.json')).inn.areas.door.x).toBeLessThan(100 / 320)
  })

  it('puts the version of the take in the game back when Bring all cannot publish it', async () => {
    const s = setup(0.04)
    await s.made()
    await s.takes.choose(s.file, 'inn', 1)
    madeBeforeTheCut(s)
    const game = join(s.root, 'content-studio/cache/image-takes/inn/1.game.png')
    writeFileSync(game, encodePng(picture(320, 200, 0.04)))
    const before = readFileSync(game)
    writeFileSync(join(s.root, 'web/images/manifest.json'), '{nope')
    await broughtAll(s)
    expect(s.takes.lookRun(s.file)?.failed).toHaveLength(1)
    expect(readFileSync(game).equals(before)).toBe(true)
    expect(s.board().takes[0].look).toBe(JSON.stringify({ w: 320, h: 200, c: 'full', d: 'none' }))
    // Nor is the take noted as looked at: a patch made now is painted over the uncut picture.
    expect(s.board().takes[0].trim).toBeUndefined()
  })

  it('leaves no new version of the take in the game where there was none and publishing fails', async () => {
    const s = setup(0.04)
    await s.made()
    await s.takes.choose(s.file, 'inn', 1)
    madeBeforeTheCut(s)
    const game = join(s.root, 'content-studio/cache/image-takes/inn/1.game.png')
    rmSync(game)
    writeFileSync(join(s.root, 'web/images/manifest.json'), '{nope')
    await broughtAll(s)
    expect(existsSync(game)).toBe(false)
  })

  it('puts the version of the take in the game back when the board cannot be written', async () => {
    const s = setup(0.04)
    await s.made()
    await s.takes.choose(s.file, 'inn', 1)
    madeBeforeTheCut(s)
    const game = join(s.root, 'content-studio/cache/image-takes/inn/1.game.png')
    writeFileSync(game, encodePng(picture(320, 200, 0.04)))
    const before = readFileSync(game)
    const boards = join(s.root, 'content-studio/cache/images')
    chmodSync(boards, 0o555)
    try {
      await broughtAll(s)
    } finally {
      chmodSync(boards, 0o755)
    }
    expect(s.takes.lookRun(s.file)?.failed).toHaveLength(1)
    expect(readFileSync(game).equals(before)).toBe(true)
  })

  it('goes by the lock for what the game gets, should the cache say the take was cut', async () => {
    const s = setup(0.04, { areas: [{ id: 'door', title: 'Door' }] })
    await s.made()
    await s.takes.choose(s.file, 'inn', 1)
    const lock = JSON.parse(s.read(LOCK))
    delete lock.inn.inputs.look.edges
    writeFileSync(join(s.root, LOCK), JSON.stringify(lock, null, 2))
    const door = { x: 100, y: 80, width: 60, height: 40 }
    await setImageAreaBox(s.file, 'inn', 'door', door)
    expect(JSON.parse(s.read(EDITS)).images.inn.takeAreas['1'].door.cut).toBeUndefined()
  })
})

describe('a patch painted on a cut take', () => {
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
    expect(await s.takes.setEdges(s.file, 'inn', 1, true)).toEqual({ ok: true })
    const uncut = await makePatchGame(where, maker, size)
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

describe('keeping the edges of a take and cutting them off again (as-2pnx)', () => {
  const uncut = JSON.stringify({ w: 320, h: 200, c: 'full', d: 'none' })
  const gamePixel = (root: string) =>
    decodePng(
      new Uint8Array(readFileSync(join(root, 'content-studio/cache/image-takes/inn/1.game.png'))),
    ).data[0]!

  it('puts the rim back in the game on the chosen take, and cuts it off again', async () => {
    const s = setup(0.04)
    await s.made()
    await s.takes.choose(s.file, 'inn', 1)
    expect(await s.takes.setEdges(s.file, 'inn', 1, true)).toEqual({ ok: true })
    expect(s.board().takes[0].edges).toBe('kept')
    expect(s.board().takes[0].look).toBe(uncut)
    expect(JSON.parse(s.read(LOCK)).inn.inputs.look.edges).toBeUndefined()
    expect(gamePixel(s.root)).toBeGreaterThan(200)
    expect(await s.takes.setEdges(s.file, 'inn', 1, false)).toEqual({ ok: true })
    expect(s.board().takes[0].edges).toBeUndefined()
    expect(JSON.parse(s.read(LOCK)).inn.inputs.look.edges).toBe('cut')
    expect(gamePixel(s.root)).toBeLessThan(100)
  })

  it('leaves the game alone for a take that is not the chosen one', async () => {
    const s = setup(0.04)
    await s.made()
    expect(await s.takes.setEdges(s.file, 'inn', 1, true)).toEqual({ ok: true })
    expect(existsSync(join(s.root, LOCK))).toBe(false)
    expect(s.board().takes[0].edges).toBe('kept')
  })

  it('says so, and changes nothing, when the take’s picture is missing', async () => {
    const s = setup(0.04)
    await s.made()
    const board = s.read('content-studio/cache/images/inn.json')
    rmSync(join(s.root, 'content-studio/cache/image-takes/inn/1.png'))
    expect(await s.takes.setEdges(s.file, 'inn', 1, true)).toEqual({
      ok: false,
      message: "The edges could not be put back: the take's picture is missing.",
    })
    expect(await s.takes.setEdges(s.file, 'inn', 1, false)).toEqual({
      ok: false,
      message: "The edges could not be cut off: the take's picture is missing.",
    })
    expect(s.read('content-studio/cache/images/inn.json')).toBe(board)
  })

  it('keeps an area on its thing when the edges are cut, and lists one on the cut rim', async () => {
    const s = setup(0.04, {
      areas: [
        { id: 'door', title: 'Door' },
        { id: 'edge', title: 'Edge' },
      ],
    })
    await s.made()
    await s.takes.setEdges(s.file, 'inn', 1, true)
    await s.takes.choose(s.file, 'inn', 1)
    // Marked with the edges kept: one on the painting, one wholly on the rim.
    await setImageAreaBox(s.file, 'inn', 'door', { x: 100, y: 80, width: 60, height: 40 })
    await setImageAreaBox(s.file, 'inn', 'edge', { x: 0, y: 0, width: 8, height: 60 })
    const rows = async () => {
      const opened = await openProject(s.file)
      if (!opened.ok) throw new Error('project')
      return (await readImages(s.root, opened.project, []))!.acts[0]!.rows[0]!.areas
    }
    const kept = await rows()
    expect(kept.map((a) => a.box !== null)).toEqual([true, true])
    await s.takes.setEdges(s.file, 'inn', 1, false)
    const cut = await rows()
    expect(cut[0]!.box).not.toBeNull()
    expect(cut[0]!.box!.x).toBeLessThan(100)
    expect(cut[1]!.box).toBeNull()
    expect(cut[1]!.onCutEdge).toBe(true)
    expect(JSON.parse(s.read('web/images/manifest.json')).inn.areas.edge).toBeUndefined()
    await s.takes.setEdges(s.file, 'inn', 1, true)
    const back = await rows()
    expect(back[0]!.box).toEqual({ x: 100, y: 80, width: 60, height: 40 })
    expect(back[1]!.box).toEqual({ x: 0, y: 0, width: 8, height: 60 })
    expect(back[1]!.onCutEdge).toBeUndefined()
  })

  it('trims an area that reaches into the cut rim, and keeps the whole of it for later (as-y1xu)', async () => {
    const s = setup(0.04, {
      areas: [
        { id: 'table', title: 'Table' },
        { id: 'door', title: 'Door' },
      ],
    })
    await s.made()
    await s.takes.setEdges(s.file, 'inn', 1, true)
    await s.takes.choose(s.file, 'inn', 1)
    const table = { x: 100, y: 150, width: 60, height: 50, point: { x: 130, y: 199 } }
    await setImageAreaBox(s.file, 'inn', 'table', table)
    const area = async () => {
      const opened = await openProject(s.file)
      if (!opened.ok) throw new Error('project')
      return (await readImages(s.root, opened.project, []))!.acts[0]!.rows[0]!.areas[0]!
    }
    const inGame = () => JSON.parse(s.read('web/images/manifest.json')).inn.areas.table
    const whole = inGame()
    await s.takes.setEdges(s.file, 'inn', 1, false)
    const cut = await area()
    expect(cut.placed).toBe(true)
    expect(cut.onCutEdge).toBeUndefined()
    expect(cut.box!.y + cut.box!.height).toBe(200)
    expect(cut.box!.point!.y).toBe(200)
    expect(inGame().y + inGame().height).toBeCloseTo(1)
    expect(inGame().mark.y).toBeCloseTo(1)
    // Placing another area leaves this one's whole box in the edits.
    await setImageAreaBox(s.file, 'inn', 'door', { x: 100, y: 80, width: 60, height: 40 })
    expect(JSON.parse(s.read(EDITS)).images.inn.takeAreas['1'].table).toMatchObject(table)
    await s.takes.setEdges(s.file, 'inn', 1, true)
    expect((await area()).box).toEqual(table)
    expect(inGame()).toEqual(whole)
  })

  it('stamps a box marked on the cut picture with the part it was marked on', async () => {
    const s = setup(0.04, { areas: [{ id: 'door', title: 'Door' }] })
    await s.made()
    await s.takes.choose(s.file, 'inn', 1)
    await setImageAreaBox(s.file, 'inn', 'door', { x: 100, y: 80, width: 60, height: 40 })
    const saved = JSON.parse(s.read(EDITS)).images.inn.takeAreas['1'].door
    expect(saved.cut).toEqual(s.board().takes[0].trim)
    await s.takes.setEdges(s.file, 'inn', 1, true)
    const opened = await openProject(s.file)
    if (!opened.ok) throw new Error('project')
    const rows = (await readImages(s.root, opened.project, []))!.acts[0]!.rows[0]!
    // Marked on the cut picture, the box sits on the same thing on the whole one: further in, and smaller.
    expect(rows.areas[0]!.box).toEqual({ x: 105, y: 81, width: 55, height: 37 })
    await s.takes.setEdges(s.file, 'inn', 1, false)
    const again = (await readImages(s.root, opened.project, []))!.acts[0]!.rows[0]!
    expect(again.areas[0]!.box).toEqual({ x: 100, y: 80, width: 60, height: 40 })
  })

  it('moves an effect’s spot in the game with the cut', async () => {
    const s = setup(0.04)
    await s.made()
    await s.takes.setEdges(s.file, 'inn', 1, true)
    await s.takes.choose(s.file, 'inn', 1)
    const spot: [number, number][] = [
      [0.4, 0.4],
      [0.6, 0.4],
      [0.5, 0.6],
    ]
    expect(
      await setImageEffects(s.file, 'inn', {
        dust: { on: true, settings: { amount: 1 }, spot: [spot] },
      }),
    ).toEqual({ ok: true })
    const inGame = () => JSON.parse(s.read('web/images/manifest.json')).inn.effects[0].spot[0][0][0]
    expect(inGame()).toBeCloseTo(0.4, 3)
    await s.takes.setEdges(s.file, 'inn', 1, false)
    // The thing is where it was on the painting, so a larger share of the cut picture's width from its side.
    expect(inGame()).toBeLessThan(0.4)
    await s.takes.setEdges(s.file, 'inn', 1, true)
    expect(inGame()).toBeCloseTo(0.4, 3)
  })

  it('puts the take back as it was when the game cannot be changed', async () => {
    const s = setup(0.04)
    await s.made()
    await s.takes.choose(s.file, 'inn', 1)
    const board = s.read('content-studio/cache/images/inn.json')
    const game = readFileSync(join(s.root, 'content-studio/cache/image-takes/inn/1.game.png'))
    writeFileSync(join(s.root, 'web/images/manifest.json'), '{nope')
    expect(await s.takes.setEdges(s.file, 'inn', 1, true)).toMatchObject({ ok: false })
    expect(s.read('content-studio/cache/images/inn.json')).toBe(board)
    expect(
      readFileSync(join(s.root, 'content-studio/cache/image-takes/inn/1.game.png')).equals(game),
    ).toBe(true)
  })
})

describe("what the Make tab is told of a take's edges (as-ytjr)", () => {
  const edgesOf = async (s: ReturnType<typeof setup>) => {
    const view = await s.takes.view(s.file, 'inn')
    if (!view || !('ok' in view) || !view.ok) throw new Error('view')
    return view.takes[0]!.edges
  }

  it('says cut with the window, kept after Keep the edges, and nothing without a rim', async () => {
    const s = setup(0.04)
    await s.made()
    expect(await edgesOf(s)).toMatchObject({ state: 'cut', window: { x: expect.any(Number) } })
    expect(await s.takes.setEdges(s.file, 'inn', 1, true)).toEqual({ ok: true })
    expect(await edgesOf(s)).toMatchObject({ state: 'kept', window: { width: expect.any(Number) } })
    const plain = setup(0)
    await plain.made()
    expect(await edgesOf(plain)).toBeUndefined()
  })

  it('reads a cut take, and a kept one, as brought to the look; a picture from before the cut as old, without the button', async () => {
    const s = setup(0.04)
    await s.made()
    const first = async () => {
      const view = await s.takes.view(s.file, 'inn')
      if (!view || !('ok' in view) || !view.ok) throw new Error('view')
      return view.takes[0]!
    }
    expect(await first()).toMatchObject({ look: 'ready', edges: { state: 'cut' } })
    expect(await s.takes.setEdges(s.file, 'inn', 1, true)).toEqual({ ok: true })
    expect(await first()).toMatchObject({ look: 'ready', edges: { state: 'kept' } })
    // Put the take back as an earlier studio left it: made before the rim was cut.
    const board = s.board()
    delete board.takes[0].edges
    delete board.takes[0].trim
    board.takes[0].look = JSON.stringify({ w: 320, h: 200, c: 'full', d: 'none' })
    writeFileSync(join(s.root, 'content-studio/cache/images/inn.json'), JSON.stringify(board))
    const old = await first()
    expect(old.look).toBe('old')
    expect(old.edges).toBeUndefined()
  })
})

describe('the patches of a take whose edges are kept or cut off', () => {
  const PATCH_BOARD = 'content-studio/cache/image-patches/inn/bread/board.json'
  const STORED = 'content-studio/cache/image-patches/inn/bread/1.game.png'
  const IN_GAME = 'web/images/inn.bread.png'
  const TAKE_GAME = 'content-studio/cache/image-takes/inn/1.game.png'
  const words = { patches: [{ id: 'bread', title: 'Bread taken', text: 'the bread is gone' }] }
  const uncut = JSON.stringify({ w: 320, h: 200, c: 'full', d: 'none' })
  const maker = () => ({
    look: lookOf(StyleSchema.parse({ look: 'painted', palette: [] })),
    upscaler: createFakeUpscaler(),
  })

  /** A take with a rim, a patch painted on it and chosen, and both in the game unless told not to. */
  async function patched(chosen = true, upscaler?: Upscaler, extra: object = {}) {
    const s = setup(0.04, { ...words, ...extra }, false, upscaler)
    await s.made()
    const picture = join(s.root, patchPictureOf('inn', 'bread', 1))
    mkdirSync(join(picture, '..'), { recursive: true })
    writeFileSync(picture, encodeTransparentPng(picture_(256, 160)))
    const where = { root: s.root, image: 'inn', patch: 'bread', base: 1, n: 1 }
    /** The patch's game version as it is made with the take as the board has it now. */
    const fresh = async () => {
      const png = await makePatchGame(where, maker(), { width: 320, height: 200 })
      if ('error' in png) throw new Error(png.error)
      return Buffer.from(png)
    }
    writeFileSync(join(s.root, STORED), await fresh())
    writeFileSync(
      join(s.root, PATCH_BOARD),
      JSON.stringify({
        next: 2,
        takes: [
          {
            n: 1,
            base: 1,
            seed: 1,
            words: 'the bread is gone',
            area: { x: 100, y: 60, width: 60, height: 40 },
            seen: true,
            look: cutKey(uncut),
          },
        ],
        chosen: { '1': 1 },
        inGame: { '1': 1 },
      }),
    )
    if (chosen) expect(await s.takes.choose(s.file, 'inn', 1)).toEqual({ ok: true })
    const bytes = (path: string) => readFileSync(join(s.root, path))
    const patchTake = () => JSON.parse(s.read(PATCH_BOARD)).takes[0]
    return { ...s, fresh, bytes, patchTake }
  }

  /** The take, its patch and the game's files as a studio from before the cut left them. */
  async function beforeTheCut(s: Awaited<ReturnType<typeof patched>>) {
    madeBeforeTheCut(s)
    const old = await s.fresh()
    writeFileSync(join(s.root, STORED), old)
    mkdirSync(join(s.root, 'web/images'), { recursive: true })
    writeFileSync(join(s.root, IN_GAME), old)
    const board = JSON.parse(s.read(PATCH_BOARD))
    board.takes[0].look = uncut
    writeFileSync(join(s.root, PATCH_BOARD), JSON.stringify(board))
    // The take's own game version still has its rim.
    writeFileSync(join(s.root, TAKE_GAME), encodePng(picture(320, 200, 0.04)))
    return old
  }

  const LETTERING = 'steam/lettering.png'
  const lettering = { file: LETTERING, x: 0, y: 0, width: 0.1, height: 0.1 }

  /** A name to lay on the picture: a small red square. */
  const supplyLettering = (root: string) => {
    mkdirSync(join(root, 'steam'), { recursive: true })
    writeFileSync(join(root, LETTERING), encodeTransparentPng(picture_(256, 160)))
  }

  /** A patched picture that waits for its lettering, from before the cut, its game version gone. */
  async function waiting() {
    const s = await patched(true, undefined, { lettering })
    const old = await beforeTheCut(s)
    rmSync(join(s.root, TAKE_GAME))
    supplyLettering(s.root)
    return { ...s, old }
  }

  it('are made again when lay on renders the picture anew (as-6qbm)', async () => {
    const s = await waiting()
    expect(await s.takes.layOn(s.file, { old: false })).toEqual({ ok: true, laid: 1 })
    const cut = await s.fresh()
    expect(cut.equals(s.old)).toBe(false)
    expect(s.bytes(IN_GAME).equals(cut)).toBe(true)
    expect(s.bytes(STORED).equals(cut)).toBe(true)
    expect(s.patchTake().look).toBe(cutKey(uncut))
    expect(s.board().takes[0].look).toBe(cutKey(uncut))
    expect(JSON.parse(s.read(LOCK)).inn.inputs.look.edges).toBe('cut')
  })

  it('refuse a lay on when one cannot be made, changing nothing (as-6qbm)', async () => {
    const s = await waiting()
    writeFileSync(join(s.root, patchPictureOf('inn', 'bread', 1)), 'not a picture')
    const board = s.board()
    const patchBoard = JSON.parse(s.read(PATCH_BOARD))
    const stored = s.bytes(STORED)
    const lock = s.read(LOCK)
    expect(await s.takes.layOn(s.file, { old: false })).toEqual({
      ok: false,
      message: expect.stringMatching(/^Inn: its patch "Bread taken" could not be made: .*[^.]\.$/),
    })
    expect(s.board()).toEqual(board)
    expect(JSON.parse(s.read(PATCH_BOARD))).toEqual(patchBoard)
    expect(s.bytes(STORED).equals(stored)).toBe(true)
    expect(s.read(LOCK)).toBe(lock)
    expect(existsSync(join(s.root, TAKE_GAME))).toBe(false)
  })

  it.skipIf(!canRefuseWrites)(
    'are made again by the next lay on when one could not write the take’s board (as-6qbm)',
    async () => {
      const s = await waiting()
      await refusingWrites(join(s.root, 'content-studio/cache/images'), async () => {
        expect(await s.takes.layOn(s.file, { old: false })).toMatchObject({ ok: false })
      })
      expect(existsSync(join(s.root, TAKE_GAME))).toBe(false)
      expect(await s.takes.layOn(s.file, { old: false })).toEqual({ ok: true, laid: 1 })
      expect(s.bytes(IN_GAME).equals(await s.fresh())).toBe(true)
      expect(JSON.parse(s.read(LOCK)).inn.inputs.look.edges).toBe('cut')
    },
  )

  it('are left alone by a lay on of a picture still in an old look (as-6qbm)', async () => {
    const s = await patched(true, undefined, { lettering })
    const stored = s.bytes(STORED)
    const style = { look: 'painted', keepOut: 'text', palette: ['#102030'] }
    writeFileSync(join(s.root, EDITS), JSON.stringify({ style, images: {} }))
    supplyLettering(s.root)
    expect(await s.takes.layOn(s.file, { old: false })).toEqual({ ok: true, laid: 1 })
    expect(s.bytes(STORED).equals(stored)).toBe(true)
  })

  it('are made again by Bring all', async () => {
    const s = await patched()
    const old = await beforeTheCut(s)
    expect(await s.takes.bringAll(s.file)).toEqual({ ok: true })
    for (let i = 0; i < 500 && s.takes.lookRun(s.file)?.running; i++) {
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    const cut = await s.fresh()
    expect(cut.equals(old)).toBe(false)
    expect(s.bytes(IN_GAME).equals(cut)).toBe(true)
    expect(s.bytes(STORED).equals(cut)).toBe(true)
  })

  it('are made again when a take with the old look is chosen, so they stay on their things', async () => {
    const s = await patched()
    const old = await beforeTheCut(s)
    expect(await s.takes.unchoose(s.file, 'inn')).toEqual({ ok: true })
    expect(await s.takes.choose(s.file, 'inn', 1)).toEqual({ ok: true })
    const cut = await s.fresh()
    expect(cut.equals(old)).toBe(false)
    expect(s.bytes(IN_GAME).equals(cut)).toBe(true)
    expect(s.bytes(STORED).equals(cut)).toBe(true)
    expect(s.patchTake().look).toBe(cutKey(uncut))
  })

  it('leave out an old one that cannot be made when its old-look take is chosen', async () => {
    const s = await patched()
    await beforeTheCut(s)
    expect(await s.takes.unchoose(s.file, 'inn')).toEqual({ ok: true })
    rmSync(join(s.root, patchPictureOf('inn', 'bread', 1)))
    expect(await s.takes.choose(s.file, 'inn', 1)).toEqual({ ok: true })
    expect(existsSync(join(s.root, STORED))).toBe(false)
    expect(JSON.parse(s.read('web/images/manifest.json')).inn.patches).toBeUndefined()
  })

  it('refuse the choice of an old-look take when one cannot be made, changing nothing', async () => {
    const s = await patched()
    await beforeTheCut(s)
    expect(await s.takes.unchoose(s.file, 'inn')).toEqual({ ok: true })
    writeFileSync(join(s.root, patchPictureOf('inn', 'bread', 1)), 'not a picture')
    const board = s.board()
    const patchBoard = JSON.parse(s.read(PATCH_BOARD))
    const stored = s.bytes(STORED)
    const takeGame = s.bytes(TAKE_GAME)
    const manifest = s.read('web/images/manifest.json')
    expect(await s.takes.choose(s.file, 'inn', 1)).toEqual({
      ok: false,
      message: expect.stringMatching(
        /^Take 1 could not be brought to the game's look: its patch "Bread taken" could not be made: .*[^.]\.$/,
      ),
    })
    expect(s.board()).toEqual(board)
    expect(JSON.parse(s.read(PATCH_BOARD))).toEqual(patchBoard)
    expect(s.bytes(STORED).equals(stored)).toBe(true)
    expect(s.read('web/images/manifest.json')).toBe(manifest)
    expect(s.bytes(TAKE_GAME).equals(takeGame)).toBe(true)
  })

  it('are put back with an old-look take when the game cannot be changed', async () => {
    const s = await patched()
    await beforeTheCut(s)
    expect(await s.takes.unchoose(s.file, 'inn')).toEqual({ ok: true })
    const board = s.board()
    const patchBoard = JSON.parse(s.read(PATCH_BOARD))
    const stored = s.bytes(STORED)
    const takeGame = s.bytes(TAKE_GAME)
    writeFileSync(join(s.root, 'web/images/manifest.json'), '{nope')
    expect(await s.takes.choose(s.file, 'inn', 1)).toMatchObject({ ok: false })
    expect(s.bytes(TAKE_GAME).equals(takeGame)).toBe(true)
    expect(s.board().takes[0].look).toBe(board.takes[0].look)
    expect(JSON.parse(s.read(PATCH_BOARD))).toEqual(patchBoard)
    expect(s.bytes(STORED).equals(stored)).toBe(true)
  })

  it('do not stop the choice when one the game would not get cannot be made', async () => {
    const s = await patched()
    expect(await s.takes.unchoose(s.file, 'inn')).toEqual({ ok: true })
    const board = JSON.parse(s.read(PATCH_BOARD))
    const { look: _, ...first } = board.takes[0]
    board.takes.push({ ...first, n: 2 })
    board.next = 3
    writeFileSync(join(s.root, PATCH_BOARD), JSON.stringify(board))
    writeFileSync(join(s.root, patchPictureOf('inn', 'bread', 2)), 'not a picture')
    expect(await s.takes.choose(s.file, 'inn', 1)).toEqual({ ok: true })
    expect(s.bytes(IN_GAME).equals(await s.fresh())).toBe(true)
  })

  it('lose the old version of one the game would not get that cannot be made', async () => {
    const s = await patched()
    await beforeTheCut(s)
    expect(await s.takes.unchoose(s.file, 'inn')).toEqual({ ok: true })
    const board = JSON.parse(s.read(PATCH_BOARD))
    board.takes.push({ ...board.takes[0], n: 2 })
    board.next = 3
    writeFileSync(join(s.root, PATCH_BOARD), JSON.stringify(board))
    const stored = join(s.root, 'content-studio/cache/image-patches/inn/bread/2.game.png')
    writeFileSync(stored, s.bytes(STORED))
    writeFileSync(join(s.root, patchPictureOf('inn', 'bread', 2)), 'not a picture')
    expect(await s.takes.choose(s.file, 'inn', 1)).toEqual({ ok: true })
    expect(existsSync(stored)).toBe(false)
  })

  it('leave the take’s own version as it was when its boxes cannot be taken on', async () => {
    const s = await patched()
    await beforeTheCut(s)
    expect(await s.takes.unchoose(s.file, 'inn')).toEqual({ ok: true })
    const takeGame = s.bytes(TAKE_GAME)
    writeFileSync(join(s.root, EDITS), '{nope')
    expect(await s.takes.choose(s.file, 'inn', 1)).toMatchObject({ ok: false })
    expect(s.bytes(TAKE_GAME).equals(takeGame)).toBe(true)
  })

  it('are not dropped from the game when its own old-look take is chosen again', async () => {
    const s = await patched()
    const old = await beforeTheCut(s)
    rmSync(join(s.root, patchPictureOf('inn', 'bread', 1)))
    const manifest = s.read('web/images/manifest.json')
    expect(await s.takes.choose(s.file, 'inn', 1)).toEqual({
      ok: false,
      message:
        'Take 1 could not be brought to the game\'s look: the model\'s picture of its patch "Bread taken" is missing.',
    })
    expect(s.read('web/images/manifest.json')).toBe(manifest)
    expect(s.bytes(STORED).equals(old)).toBe(true)
  })

  it('leave the take’s own version as it was when its board cannot be written', async () => {
    const s = await patched()
    await beforeTheCut(s)
    expect(await s.takes.unchoose(s.file, 'inn')).toEqual({ ok: true })
    const takeGame = s.bytes(TAKE_GAME)
    const folder = join(s.root, 'content-studio/cache/images')
    chmodSync(folder, 0o555)
    try {
      await s.takes.choose(s.file, 'inn', 1).catch(() => {})
    } finally {
      chmodSync(folder, 0o755)
    }
    expect(s.bytes(TAKE_GAME).equals(takeGame)).toBe(true)
  })

  it('are made again for the game with the chosen take, kept and cut off', async () => {
    const s = await patched()
    const cut = await s.fresh()
    expect(s.bytes(IN_GAME).equals(cut)).toBe(true)
    expect(await s.takes.setEdges(s.file, 'inn', 1, true)).toEqual({ ok: true })
    const kept = await s.fresh()
    expect(kept.equals(cut)).toBe(false)
    expect(s.bytes(IN_GAME).equals(kept)).toBe(true)
    expect(s.bytes(STORED).equals(kept)).toBe(true)
    expect(s.patchTake().look).toBe(uncut)
    expect(await s.takes.setEdges(s.file, 'inn', 1, false)).toEqual({ ok: true })
    expect(s.bytes(IN_GAME).equals(cut)).toBe(true)
    expect(s.patchTake().look).toBe(cutKey(uncut))
  })

  it.each([
    ['the chosen take', true],
    ['a take not chosen', false],
  ])(
    'are never told as an old look while the edges of %s are kept or cut off (as-bm36)',
    async (_, chosen) => {
      const fake = createFakeUpscaler()
      /** What the pages say, asked at every step of a press that renders a picture. */
      let ask: (() => Promise<void>) | null = null
      const s = await patched(chosen, {
        async upscale(...args) {
          await ask?.()
          return fake.upscale(...args)
        },
      })
      const patches = createImagePatches({
        upscaler: fake,
        upscalerDir: join(s.root, 'upscaler'),
        generator: createFakeImages(0),
      })
      const told: unknown[] = []
      const read = async () => {
        const opened = await openProject(s.file)
        if (!opened.ok) throw new Error('not opened')
        const row = (await readImages(s.root, opened.project, []))!.acts[0]!.rows[0]!
        const view = await patches.view(s.file, 'inn')
        if (!view || !('patches' in view)) throw new Error('no patches view')
        const [work] = view.patches
        told.push({
          looksOld: row.looksOld,
          takesOld: row.takesOld,
          oldLook: work!.oldLook,
          old: work!.takes.filter((t) => t.look === 'old' || t.held === 'old').length,
        })
      }
      for (const kept of [true, false]) {
        told.length = 0
        ask = read
        expect(await s.takes.setEdges(s.file, 'inn', 1, kept)).toEqual({ ok: true })
        ask = null
        await read()
        // The take, then its patch, then the state the press leaves.
        expect(told.length).toBeGreaterThan(2)
        for (const said of told) {
          expect(said).toEqual({ looksOld: false, takesOld: false, oldLook: false, old: 0 })
        }
      }
    },
  )

  it('are made again for a take that is not the chosen one, so choosing it brings them along', async () => {
    const s = await patched(false)
    expect(await s.takes.setEdges(s.file, 'inn', 1, true)).toEqual({ ok: true })
    const kept = await s.fresh()
    expect(s.bytes(STORED).equals(kept)).toBe(true)
    expect(existsSync(join(s.root, IN_GAME))).toBe(false)
  })

  it('leave the take and themselves as they were when one cannot be made', async () => {
    const s = await patched()
    const board = s.read('content-studio/cache/images/inn.json')
    const patchBoard = s.read(PATCH_BOARD)
    const inGame = s.bytes(IN_GAME)
    rmSync(join(s.root, patchPictureOf('inn', 'bread', 1)))
    expect(await s.takes.setEdges(s.file, 'inn', 1, true)).toEqual({
      ok: false,
      message:
        'The edges could not be put back: the model\'s picture of its patch "Bread taken" is missing.',
    })
    expect(s.read('content-studio/cache/images/inn.json')).toBe(board)
    expect(JSON.parse(s.read(PATCH_BOARD))).toEqual(JSON.parse(patchBoard))
    expect(s.bytes(IN_GAME).equals(inGame)).toBe(true)
  })

  it('leave the take as it was, and say so, when a patch cannot be written', async () => {
    const s = await patched()
    const board = s.read('content-studio/cache/images/inn.json')
    const game = s.bytes('content-studio/cache/image-takes/inn/1.game.png')
    const folder = join(s.root, 'content-studio/cache/image-patches/inn/bread')
    chmodSync(folder, 0o555)
    try {
      expect(await s.takes.setEdges(s.file, 'inn', 1, true)).toEqual({
        ok: false,
        message: expect.stringMatching(
          /^The edges could not be put back: its patch "Bread taken".*[^.]\.$/,
        ),
      })
    } finally {
      chmodSync(folder, 0o755)
    }
    expect(s.read('content-studio/cache/images/inn.json')).toBe(board)
    expect(s.bytes('content-studio/cache/image-takes/inn/1.game.png').equals(game)).toBe(true)
  })

  it('end their sentence with one full stop when a patch picture cannot be read', async () => {
    const s = await patched()
    writeFileSync(join(s.root, patchPictureOf('inn', 'bread', 1)), 'not a picture')
    expect(await s.takes.setEdges(s.file, 'inn', 1, true)).toEqual({
      ok: false,
      message: expect.stringMatching(/its patch "Bread taken" could not be made: .*[^.]\.$/),
    })
  })

  it('drop the old version of one that cannot be made on a take not chosen', async () => {
    const s = await patched(false)
    rmSync(join(s.root, patchPictureOf('inn', 'bread', 1)))
    expect(await s.takes.setEdges(s.file, 'inn', 1, true)).toEqual({ ok: true })
    expect(existsSync(join(s.root, STORED))).toBe(false)
    expect(await s.takes.choose(s.file, 'inn', 1)).toEqual({ ok: true })
    expect(existsSync(join(s.root, IN_GAME))).toBe(false)
  })

  it('keep the version of a lost one when the take is cut as it already was', async () => {
    const s = await patched(false)
    const stored = s.bytes(STORED)
    rmSync(join(s.root, patchPictureOf('inn', 'bread', 1)))
    expect(await s.takes.setEdges(s.file, 'inn', 1, false)).toEqual({ ok: true })
    expect(s.bytes(STORED).equals(stored)).toBe(true)
  })

  it('are put back with the take when the game cannot be changed', async () => {
    const s = await patched()
    const patchBoard = s.read(PATCH_BOARD)
    const stored = s.bytes(STORED)
    writeFileSync(join(s.root, 'web/images/manifest.json'), '{nope')
    expect(await s.takes.setEdges(s.file, 'inn', 1, true)).toMatchObject({ ok: false })
    expect(JSON.parse(s.read(PATCH_BOARD))).toEqual(JSON.parse(patchBoard))
    expect(s.bytes(STORED).equals(stored)).toBe(true)
  })
})

describe('a picture in a list of no act saved again (as-6qbm)', () => {
  // Such a picture has no patches; what it shares with the other ways is that the cut is noted.
  it('says it is cut, on the take and in the lock, when rendering it anew found its rim', async () => {
    const s = setup(0.04, {}, false, createFakeUpscaler(), 'steam/inn.png')
    await s.made()
    expect(await s.takes.choose(s.file, 'inn', 1)).toEqual({ ok: true })
    madeBeforeTheCut(s)
    rmSync(join(s.root, 'steam/inn.png'))
    rmSync(join(s.root, 'content-studio/cache/image-takes/inn/1.game.png'))
    expect(await s.takes.place(s.file, 'inn', false)).toEqual({ ok: true })
    expect(JSON.parse(s.board().takes[0].look).e).toBe(1)
    expect(JSON.parse(s.read(LOCK)).inn.inputs.look.edges).toBe('cut')
  })
})
