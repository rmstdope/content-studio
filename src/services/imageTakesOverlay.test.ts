import { afterEach, describe, expect, it } from 'bun:test'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { projectJson, tempRepo } from '../../test/helpers'
import type { Pixels } from '../core/imagePixels'
import { syncImageEntries } from './imageAreas'
import { readImages } from './imageLists'
import { createImageTakes } from './imageTakes'
import type { ImageGenerator } from './images'
import { fakePng } from './imagesFake'
import { gameJpeg } from './jpeg'
import { decodePng, encodeTransparentPng } from './png'
import { createSerial } from './serial'
import { createFakeUpscaler } from './upscalerFake'
import { openProject } from './workspace'

const roots: string[] = []
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

const LOCK = 'content-studio/images/lock.json'
const MANIFEST = 'web/images/manifest.json'
const lettering = { file: 'steam/lettering.png', x: 0, y: 0, width: 1, height: 1 }
const header = { id: 'header', title: 'Header', text: 'a child', width: 64, height: 32, lettering }
const icon = {
  id: 'icon',
  title: 'Icon',
  text: 'a light',
  width: 64,
  height: 64,
  disc: { colour: '#2f5488' },
}

/** A lettering of one opaque red half and one see-through half, `width` × 2. */
const name = (width = 4, colour = [255, 0, 0, 255]) => {
  const data = new Uint8Array(width * 2 * 4)
  for (let y = 0; y < 2; y++) {
    for (let x = width / 2; x < width; x++) data.set(colour, (y * width + x) * 4)
  }
  return encodeTransparentPng({ width, height: 2, data } satisfies Pixels)
}

function setup() {
  const root = tempRepo({
    'content-studio.json': projectJson({
      images: {
        from: { part: 'tts/{part}/images.json' },
        clips: 'web/images',
        manifest: MANIFEST,
      },
    }),
    'tts/act1/images.json': [header, icon],
    'content-studio/images/edits.json': {
      style: { look: 'pixel art', keepOut: 'text' },
      images: {},
    },
  })
  roots.push(root)
  const file = join(root, 'content-studio.json')
  const generator: ImageGenerator = {
    ready: () => ({ ok: true }),
    installed: () => true,
    async generate(request) {
      return {
        png: fakePng(request.width / 16, request.height / 16, request.seed),
        seed: request.seed,
      }
    },
  }
  let seed = 100
  const takes = createImageTakes({
    upscaler: createFakeUpscaler(),
    upscalerDir: join(root, 'upscaler'),
    generator,
    queue: createSerial(),
    free: () => {},
    now: () => 0,
    newSeed: () => seed++,
  })
  const made = async (id: string, count = 1) => {
    await takes.make(file, id, { count })
    for (let i = 0; i < 200; i++) {
      const view = await takes.view(file, id)
      if (view && 'takes' in view && !view.making.length) {
        if (!view.takes.some((t) => t.look === 'bringing')) return
      }
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    throw new Error('takes never finished')
  }
  const supply = (png: Uint8Array) => {
    mkdirSync(join(root, 'steam'), { recursive: true })
    writeFileSync(join(root, 'steam/lettering.png'), png)
  }
  const row = async (id: string) => {
    const opened = await openProject(file)
    if (!opened.ok) throw new Error('project')
    const summary = await readImages(root, opened.project, [])
    return summary!.acts.flatMap((a) => a.rows).find((r) => r.id === id)!
  }
  const json = (path: string) =>
    existsSync(join(root, path)) ? JSON.parse(readFileSync(join(root, path), 'utf8')) : {}
  const pixel = (path: string, x: number, y: number) => {
    const picture = decodePng(new Uint8Array(readFileSync(join(root, path))))
    const at = (y * picture.width + x) * 4
    return [...picture.data.subarray(at, at + 3)]
  }
  const there = (path: string) => existsSync(join(root, path))
  return { root, file, takes, made, supply, row, json, pixel, there }
}

const RED = [255, 0, 0]

describe('a picture that carries the name', () => {
  it('keeps the choice but writes nothing into the game while the lettering is missing', async () => {
    const s = setup()
    await s.made('header')
    expect(await s.takes.choose(s.file, 'header', 1)).toEqual({ ok: true })
    expect(s.there('web/images/header.png')).toBe(false)
    expect(s.there(MANIFEST)).toBe(false)
    expect(s.json(LOCK).header.take).toBe(1)
    expect(s.json(LOCK).header.laid).toBeUndefined()
    const row = await s.row('header')
    expect(row.status).toBe('waiting')
    expect(row.chosen).toEqual({ known: true, take: 1 })
  })

  it('writes it with the name laid on once the lettering is there and it is asked to', async () => {
    const s = setup()
    await s.made('header')
    await s.takes.choose(s.file, 'header', 1)
    s.supply(name())
    expect((await s.row('header')).laidOn?.needsLaying).toBe(true)
    expect(await s.takes.layOn(s.file, { old: false })).toEqual({ ok: true, laid: 1 })
    expect(s.pixel('web/images/header.png', 63, 16)).toEqual(RED)
    expect(s.pixel('web/images/header.png', 0, 16)).not.toEqual(RED)
    expect(s.json(MANIFEST).header.file).toBe('header.png')
    expect(s.json(LOCK).header.laid.lettering.file).toBe('steam/lettering.png')
    expect((await s.row('header')).status).toBe('chosen')
    // The stored game version stays the painting.
    expect(s.pixel('content-studio/cache/image-takes/header/1.game.png', 63, 16)).not.toEqual(RED)
  })

  it('writes the name straight away when the lettering is there', async () => {
    const s = setup()
    s.supply(name())
    await s.made('header', 2)
    await s.takes.choose(s.file, 'header', 2)
    expect(s.pixel('web/images/header.png', 63, 16)).toEqual(RED)
  })

  it('keeps the old name until the person says so when the lettering is replaced', async () => {
    const s = setup()
    s.supply(name())
    await s.made('header')
    await s.takes.choose(s.file, 'header', 1)
    s.supply(name(6, [0, 255, 0, 255]))
    expect((await s.row('header')).laidOn?.oldLettering).toBe(true)
    expect(await s.takes.layOn(s.file, { old: false })).toEqual({ ok: true, laid: 0 })
    expect(s.pixel('web/images/header.png', 63, 16)).toEqual(RED)
    expect(await s.takes.layOn(s.file, { act: 'act1', old: true })).toEqual({ ok: true, laid: 1 })
    expect(s.pixel('web/images/header.png', 63, 16)).toEqual([0, 255, 0])
    expect((await s.row('header')).laidOn?.oldLettering).toBe(false)
  })

  it('leaves the picture in the game when another take is chosen while the lettering is gone', async () => {
    const s = setup()
    s.supply(name())
    await s.made('header', 2)
    await s.takes.choose(s.file, 'header', 1)
    const before = readFileSync(join(s.root, 'web/images/header.png'))
    rmSync(join(s.root, 'steam/lettering.png'))
    expect(await s.takes.choose(s.file, 'header', 2)).toEqual({ ok: true })
    expect(readFileSync(join(s.root, 'web/images/header.png'))).toEqual(before)
    expect((await s.row('header')).status).toBe('waiting')
  })

  it('is left alone by Refresh from the game while it waits', async () => {
    const s = setup()
    s.supply(name())
    await s.made('header', 2)
    await s.takes.choose(s.file, 'header', 1)
    rmSync(join(s.root, 'steam/lettering.png'))
    await s.takes.choose(s.file, 'header', 2)
    const before = s.json(MANIFEST)
    // A change the refresh would pass on: a saved zoom.
    writeFileSync(
      join(s.root, 'content-studio/images/edits.json'),
      JSON.stringify({
        style: { look: 'pixel art', keepOut: 'text' },
        images: { header: { zoom: { on: true, seconds: 20, percent: 5 } } },
      }),
    )
    const opened = await openProject(s.file)
    if (!opened.ok) throw new Error('project')
    expect(await syncImageEntries(s.file, opened.project, ['header'])).toEqual({ ok: true })
    expect(s.json(MANIFEST)).toEqual(before)
  })

  it('serves the stage what the game will get, and the painting while the lettering is missing', async () => {
    const s = setup()
    await s.made('header')
    const stored = join(s.root, 'content-studio/cache/image-takes/header/1.game.png')
    expect(await s.takes.gameFile(s.file, 'header', '1')).toBe(stored)
    s.supply(name())
    const served = await s.takes.gameFile(s.file, 'header', '1')
    if (!(served instanceof Uint8Array)) throw new Error('not composed')
    const picture = decodePng(served)
    expect([...picture.data.subarray((16 * 64 + 63) * 4, (16 * 64 + 63) * 4 + 3)]).toEqual(RED)
  })
})

describe('a waiting picture', () => {
  const listOf = (s: ReturnType<typeof setup>, image: object) =>
    writeFileSync(join(s.root, 'tts/act1/images.json'), JSON.stringify([image, icon]))
  const { lettering: _, ...bare } = header

  it('is still written once the game stops asking for the lettering', async () => {
    const s = setup()
    await s.made('header')
    await s.takes.choose(s.file, 'header', 1)
    listOf(s, bare)
    const row = await s.row('header')
    expect(row.status).toBe('waiting')
    expect(row.laidOn?.needsLaying).toBe(true)
    expect(await s.takes.layOn(s.file, { old: false })).toEqual({ ok: true, laid: 1 })
    expect(s.there('web/images/header.png')).toBe(true)
    expect((await s.row('header')).status).toBe('chosen')
    expect(s.json(LOCK).header.unwritten).toBeUndefined()
  })
})

describe('laying by itself', () => {
  it('leaves a picture in the look it has, for Bring all to change', async () => {
    const s = setup()
    await s.made('icon')
    await s.takes.choose(s.file, 'icon', 1)
    writeFileSync(
      join(s.root, 'content-studio/images/edits.json'),
      JSON.stringify({ style: { look: 'pixel art', keepOut: 'text', palette: ['#000000'] } }),
    )
    writeFileSync(
      join(s.root, 'tts/act1/images.json'),
      JSON.stringify([header, { ...icon, disc: { colour: '#4d7336' } }]),
    )
    expect((await s.row('icon')).looksOld).toBe(true)
    expect(await s.takes.layOn(s.file, { old: false })).toEqual({ ok: true, laid: 1 })
    expect(s.pixel('web/images/icon.png', 0, 0)).toEqual([77, 115, 54])
    expect((await s.row('icon')).looksOld).toBe(true)
  })

  it('says nothing of pictures whose takes are not on this computer', async () => {
    const s = setup()
    await s.made('icon')
    await s.takes.choose(s.file, 'icon', 1)
    rmSync(join(s.root, 'content-studio/cache'), { recursive: true })
    writeFileSync(
      join(s.root, 'tts/act1/images.json'),
      JSON.stringify([header, { ...icon, disc: { colour: '#4d7336' } }]),
    )
    expect((await s.row('icon')).laidOn?.needsLaying).toBe(false)
    expect(await s.takes.layOn(s.file, { old: false })).toEqual({ ok: true, laid: 0 })
  })

  it('counts only the pictures that carried the old lettering', async () => {
    const s = setup()
    s.supply(name())
    await s.made('header')
    await s.takes.choose(s.file, 'header', 1)
    await s.made('icon')
    await s.takes.choose(s.file, 'icon', 1)
    s.supply(name(6, [0, 255, 0, 255]))
    writeFileSync(
      join(s.root, 'tts/act1/images.json'),
      JSON.stringify([header, { ...icon, disc: { colour: '#4d7336' } }]),
    )
    expect(await s.takes.layOn(s.file, { old: true })).toEqual({ ok: true, laid: 1 })
    expect(s.pixel('web/images/icon.png', 0, 0)).toEqual([77, 115, 54])
  })
})

describe('a picture whose listed size changed', () => {
  it('is left for Bring all, never written at one size under the other', async () => {
    const s = setup()
    await s.made('icon')
    await s.takes.choose(s.file, 'icon', 1)
    writeFileSync(
      join(s.root, 'tts/act1/images.json'),
      JSON.stringify([header, { ...icon, width: 128, height: 128, disc: { colour: '#4d7336' } }]),
    )
    expect((await s.row('icon')).laidOn?.needsLaying).toBe(false)
    expect(await s.takes.layOn(s.file, { old: false })).toEqual({ ok: true, laid: 0 })
    expect(s.json(MANIFEST).icon.width).toBe(64)
    expect(await s.takes.bringAll(s.file)).toEqual({ ok: true })
    for (let i = 0; i < 400 && s.takes.lookRun(s.file)?.running; i++) {
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    expect(s.json(MANIFEST).icon.width).toBe(128)
    expect(s.pixel('web/images/icon.png', 0, 0)).toEqual([77, 115, 54])
  })
})

describe('a take the game has, under a picture that now waits for its name', () => {
  const { lettering: _, ...bare } = header
  const listOf = (s: ReturnType<typeof setup>, image: object) =>
    writeFileSync(join(s.root, 'tts/act1/images.json'), JSON.stringify([image, icon]))
  const edits = (s: ReturnType<typeof setup>, palette?: string[]) =>
    writeFileSync(
      join(s.root, 'content-studio/images/edits.json'),
      JSON.stringify({
        style: { look: 'pixel art', keepOut: 'text', ...(palette && { palette }) },
        images: { header: { zoom: { on: true, seconds: 20, percent: 5 } } },
      }),
    )
  const bringAll = async (s: ReturnType<typeof setup>) => {
    expect(await s.takes.bringAll(s.file)).toEqual({ ok: true })
    for (let i = 0; i < 400 && s.takes.lookRun(s.file)?.running; i++) {
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
  }
  /** Take 1 of two in the game without the name, then asked for one with no lettering there. */
  async function named() {
    const s = setup()
    listOf(s, bare)
    await s.made('header')
    await s.made('header')
    await s.takes.choose(s.file, 'header', 1)
    listOf(s, header)
    return s
  }

  it('still gets what Refresh from the game passes on', async () => {
    const s = await named()
    edits(s)
    const opened = await openProject(s.file)
    if (!opened.ok) throw new Error('project')
    expect(await syncImageEntries(s.file, opened.project, ['header'])).toEqual({ ok: true })
    expect(s.json(MANIFEST).header.zoom).toBeDefined()
  })

  it('has its entry written again when Bring all brings another of its takes', async () => {
    const s = await named()
    const board = 'content-studio/cache/images/header.json'
    const kept = s.json(board)
    kept.takes[1].look = 'older'
    writeFileSync(join(s.root, board), JSON.stringify(kept))
    edits(s)
    await bringAll(s)
    expect(s.json(MANIFEST).header.zoom).toBeDefined()
  })

  it('is left as it is by Bring all, never marked as not written', async () => {
    const s = setup()
    s.supply(name())
    await s.made('header')
    await s.takes.choose(s.file, 'header', 1)
    rmSync(join(s.root, 'steam/lettering.png'))
    edits(s, ['#000000'])
    const before = s.json(LOCK).header
    await bringAll(s)
    expect(s.json(LOCK).header).toEqual(before)
    expect((await s.row('header')).status).toBe('chosen')
  })
})

describe('an icon', () => {
  it('is written and served in its disc on its colour, waiting for nothing', async () => {
    const s = setup()
    await s.made('icon')
    await s.takes.choose(s.file, 'icon', 1)
    expect(s.pixel('web/images/icon.png', 0, 0)).toEqual([47, 84, 136])
    expect((await s.row('icon')).status).toBe('chosen')
    expect(s.json(LOCK).icon.laid).toEqual({ disc: { colour: '#2f5488' } })
    expect(await s.takes.gameFile(s.file, 'icon', '1')).toBeInstanceOf(Uint8Array)
  })

  it('is laid again by itself when the game gives it another colour', async () => {
    const s = setup()
    await s.made('icon')
    await s.takes.choose(s.file, 'icon', 1)
    writeFileSync(
      join(s.root, 'tts/act1/images.json'),
      JSON.stringify([header, { ...icon, disc: { colour: '#4d7336' } }]),
    )
    expect((await s.row('icon')).laidOn?.needsLaying).toBe(true)
    expect(await s.takes.layOn(s.file, { old: false })).toEqual({ ok: true, laid: 1 })
    expect(s.pixel('web/images/icon.png', 0, 0)).toEqual([77, 115, 54])
  })
})

describe('a disc on a picture the game names with a JPEG name (as-lnbi)', () => {
  const jpegIcon = JSON.stringify([header, { ...icon, file: 'steam/library/icon.jpg' }])
  const served = async (s: ReturnType<typeof setup>) => {
    const shown = await s.takes.gameFile(s.file, 'icon', '1')
    if (!(shown instanceof Blob)) throw new Error('not a blob')
    return new Uint8Array(await shown.arrayBuffer())
  }
  const written = (s: ReturnType<typeof setup>) =>
    new Uint8Array(readFileSync(join(s.root, 'web/images/icon.jpg')))

  it('is in the JPEG served before choosing and in the one written', async () => {
    const s = setup()
    writeFileSync(join(s.root, 'tts/act1/images.json'), jpegIcon)
    await s.made('icon')
    const shown = await served(s)
    expect(await s.takes.choose(s.file, 'icon', 1)).toEqual({ ok: true })
    expect(written(s)).toEqual(shown)
    const bare = await gameJpeg(
      new Uint8Array(
        readFileSync(join(s.root, 'content-studio/cache/image-takes/icon/1.game.png')),
      ),
    )
    // Not the painting alone: the disc is under the squeeze.
    expect(written(s)).not.toEqual(bare)
  })

  it('is laid again when the chosen take is chosen again after the rename', async () => {
    const s = setup()
    await s.made('icon')
    await s.takes.choose(s.file, 'icon', 1)
    writeFileSync(join(s.root, 'tts/act1/images.json'), jpegIcon)
    expect(await s.takes.choose(s.file, 'icon', 1)).toEqual({ ok: true })
    expect(written(s)).toEqual(await served(s))
    expect(s.json(MANIFEST).icon.file).toBe('icon.jpg')
    expect(s.json(LOCK).icon.laid).toEqual({ disc: { colour: '#2f5488' } })
  })
})

describe('a lettering replaced before the game renames the picture to JPEG (as-lnbi)', () => {
  it('is recorded as what the newly written picture carries', async () => {
    const s = setup()
    s.supply(name())
    await s.made('header')
    await s.takes.choose(s.file, 'header', 1)
    const was = s.json(LOCK).header.laid
    s.supply(name(6, [0, 255, 0, 255]))
    writeFileSync(
      join(s.root, 'tts/act1/images.json'),
      JSON.stringify([{ ...header, file: 'steam/header.jpg' }, icon]),
    )
    expect(await s.takes.choose(s.file, 'header', 1)).toEqual({ ok: true })
    expect(s.json(LOCK).header.laid).not.toEqual(was)
    expect((await s.row('header')).laidOn?.oldLettering).toBe(false)
  })
})
