import { describe, expect, it } from 'bun:test'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { projectJson, tempRepo } from '../../test/helpers'
import { UPSCALER_WEIGHTS } from '../core/upscale'
import type { ImagePatchesView } from '../core/imagePatches'
import type { Pixels } from '../core/imagePixels'
import { createImagePatches } from './imagePatches'
import { createImageTakes } from './imageTakes'
import type { ImageGenerator } from './images'
import { fakePng } from './imagesFake'
import { decodePng, encodePng } from './png'
import { createSerial } from './serial'
import type { Upscaler } from './upscaler'
import { createFakeUpscaler } from './upscalerFake'

const EDITS = 'content-studio/images/edits.json'
const area = { x: 40, y: 40, width: 40, height: 40 }

/** The fake model: a take is a picture by its seed, an edit paints the whole picture white. */
const generator: ImageGenerator = {
  ready: () => ({ ok: true }),
  installed: () => true,
  async generate(request) {
    if (!request.editing) {
      return { png: fakePng(request.width, request.height, request.seed), seed: request.seed }
    }
    const data = new Uint8Array(request.width * request.height * 4).fill(255)
    return {
      png: encodePng({ width: request.width, height: request.height, data }),
      seed: request.seed,
    }
  },
}

/** An image of `size` with one patch, painted at 256 × 160 and upscaled by a fake that records. */
function studio(size = { width: 640, height: 400 }, refuse?: string) {
  const root = tempRepo({
    'content-studio.json': projectJson({
      images: {
        from: { part: 'tts/{part}/images.json' },
        clips: 'web/images',
        manifest: 'web/images/manifest.json',
        takeSize: { longSide: 256 },
      },
    }),
    'tts/act1/images.json': [
      {
        id: 'inn',
        title: 'Inn',
        text: 'a low inn',
        ...size,
        patches: [{ id: 'door', title: 'The door', text: 'the door is gone' }],
      },
    ],
    [EDITS]: { style: { look: 'pixel art', keepOut: 'text', parts: {} }, images: {} },
  })
  const file = join(root, 'content-studio.json')
  const asked: { from: string; factor: number; to: string }[] = []
  const fake = createFakeUpscaler()
  // While held, the upscaler answers nothing, so a run stays under way.
  let held: Promise<void> | undefined
  const hold = () => {
    let release = () => {}
    held = new Promise<void>((resolve) => (release = resolve))
    return release
  }
  const upscaler: Upscaler = {
    async upscale(picture, factor, to) {
      await held
      asked.push({
        from: `${picture.width}x${picture.height}`,
        factor,
        to: `${to.width}x${to.height}`,
      })
      if (refuse) throw new Error(refuse)
      return fake.upscale(picture, factor, to)
    },
  }
  // The studio's own folder of weights, so no test depends on those on this computer.
  const upscalerDir = join(root, 'upscaler')
  mkdirSync(upscalerDir)
  for (const { file } of Object.values(UPSCALER_WEIGHTS)) writeFileSync(join(upscalerDir, file), '')
  let seed = 1
  const common = {
    generator,
    upscaler,
    upscalerDir,
    queue: createSerial(),
    free: () => {},
    newSeed: () => seed++,
  }
  const takes = createImageTakes(common)
  const patches = createImagePatches(common)
  const until = async (done: () => Promise<boolean>) => {
    for (let i = 0; i < 400; i++) {
      if (await done()) return
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    throw new Error('never finished')
  }
  async function made() {
    await takes.make(file, 'inn', { count: 1 })
    await until(async () => {
      const view = await takes.view(file, 'inn')
      return Boolean(
        view &&
        'takes' in view &&
        view.takes.length === 1 &&
        !view.making.length &&
        view.takes[0]!.look !== 'bringing',
      )
    })
  }
  async function patched() {
    await made()
    await takes.choose(file, 'inn', 1)
    await patches.make(file, 'inn', 'door', { count: 1, area })
    await until(async () => {
      const view = (await patches.view(file, 'inn')) as ImagePatchesView
      const door = view.patches[0]!
      return !door.making.length && door.takes.length === 1 && door.takes[0]!.look !== 'bringing'
    })
  }
  const picture = (path: string): Pixels => decodePng(readFileSync(join(root, path)))
  return { root, file, takes, patches, asked, made, patched, picture, until, hold }
}

describe('a take smaller than the size the game lists', () => {
  it('is upscaled on its way to the game, and reaches it at the listed size', async () => {
    const s = studio()
    await s.made()
    expect(s.asked).toContainEqual({ from: '256x160', factor: 4, to: '640x400' })
    expect(await s.takes.choose(s.file, 'inn', 1)).toEqual({ ok: true })
    const clip = s.picture('web/images/inn.png')
    expect([clip.width, clip.height]).toEqual([640, 400])
    // the take itself stays at take size
    expect(s.picture('content-studio/cache/image-takes/inn/1.png').width).toBe(256)
  })

  it('is not upscaled when it is already large enough', async () => {
    const s = studio({ width: 200, height: 125 })
    await s.made()
    expect(await s.takes.choose(s.file, 'inn', 1)).toEqual({ ok: true })
    expect(s.asked).toEqual([])
  })

  it('is not chosen, and says why, when the upscaler cannot run', async () => {
    const s = studio(undefined, 'The upscaler is not on this computer.')
    await s.made()
    const answer = await s.takes.choose(s.file, 'inn', 1)
    expect(answer).toMatchObject({ ok: false })
    expect((answer as { message: string }).message).toContain(
      'The upscaler is not on this computer.',
    )
    expect(existsSync(join(s.root, 'web/images/inn.png'))).toBe(false)
  })

  it('is upscaled again when the look changes and the pictures are written anew', async () => {
    const s = studio()
    await s.made()
    await s.takes.choose(s.file, 'inn', 1)
    writeFileSync(
      join(s.root, EDITS),
      JSON.stringify({
        style: { look: 'pixel art', keepOut: 'text', colourDepth: '8-bit', parts: {} },
        images: {},
      }),
    )
    s.asked.length = 0
    await s.takes.bringAll(s.file)
    for (let i = 0; i < 400 && s.takes.lookRun(s.file)?.running; i++) {
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    expect(s.takes.lookRun(s.file)).toBeNull()
    expect(s.asked).toContainEqual({ from: '256x160', factor: 4, to: '640x400' })
  })
})

describe('a patch on a take smaller than the listed size', () => {
  it('reaches the game at the listed size, transparent away from the patch', async () => {
    const s = studio()
    await s.patched()
    expect(await s.patches.choose(s.file, 'inn', 'door', 1)).toEqual({ ok: true })
    const clip = s.picture('web/images/inn.door.png')
    expect([clip.width, clip.height]).toEqual([640, 400])
    const alpha = (x: number, y: number) => clip.data[(y * clip.width + x) * 4 + 3]!
    expect(alpha(150, 150)).toBe(255)
    expect(alpha(600, 380)).toBe(0)
  })
})

describe('while Bring all runs', () => {
  it('says the takes the game has no picture of are being brought, until they are', async () => {
    const s = studio()
    await s.patched()
    const cache = 'content-studio/cache'
    const boardFile = join(s.root, `${cache}/images/inn.json`)
    const board = JSON.parse(readFileSync(boardFile, 'utf8'))
    delete board.takes[0].look
    writeFileSync(boardFile, JSON.stringify(board))
    rmSync(join(s.root, `${cache}/image-takes/inn/1.game.png`))
    rmSync(join(s.root, `${cache}/image-patches/inn/door/1.game.png`))
    const looks = async () => {
      const view = await s.takes.view(s.file, 'inn')
      const patched = (await s.patches.view(s.file, 'inn')) as ImagePatchesView
      if (!view || !('takes' in view)) throw new Error('no takes')
      return [view.takes[0]!.look, patched.patches[0]!.takes[0]!.look]
    }
    expect(await looks()).toEqual(['missing', 'missing'])

    const release = s.hold()
    expect(await s.takes.bringAll(s.file)).toEqual({ ok: true })
    expect(await looks()).toEqual(['bringing', 'bringing'])

    release()
    await s.until(async () => !s.takes.lookRun(s.file)?.running)
    expect(await looks()).toEqual(['ready', 'ready'])
  })
})
