import { describe, expect, it } from 'bun:test'
import { existsSync, mkdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { projectJson, tempRepo } from '../../test/helpers'
import type { Pixels } from '../core/imagePixels'
import { readImages } from './imageLists'
import { encodePng } from './png'
import { openProject } from './workspace'
import { forgetRims, lookAhead, rimOfTake, SAVE_EVERY, saveRims, WORN_RIMS_FILE } from './wornTrim'

const PICTURE = 'content-studio/cache/image-takes/inn/1.png'
const TAKE = { n: 1 }

/** A PNG of dark paint, with a paper rim `rim` pixels wide. */
function png(rim: number): Uint8Array {
  const [width, height] = [96, 64]
  const data = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const edge = Math.min(x, y, width - 1 - x, height - 1 - y) < rim
      data.set(edge ? [236, 226, 204, 255] : [50, 40, 30, 255], (y * width + x) * 4)
    }
  }
  return encodePng({ width, height, data } satisfies Pixels)
}

/** A project whose take 1 of `inn` has this picture. */
function project(picture: Uint8Array): string {
  const root = tempRepo({ 'content-studio.json': projectJson({}) })
  mkdirSync(join(root, 'content-studio/cache/image-takes/inn'), { recursive: true })
  writeFileSync(join(root, PICTURE), picture)
  return root
}

const kept = (root: string) => JSON.parse(readFileSync(join(root, WORN_RIMS_FILE), 'utf8'))

/** Writes over the kept answer for take 1, so an answer read from the file can be told apart. */
function tamper(root: string, rim: unknown): void {
  const file = kept(root)
  file.rims['inn/1'].rim = rim
  writeFileSync(join(root, WORN_RIMS_FILE), JSON.stringify(file))
}

const MARKED = { x: 1, y: 2, width: 3, height: 4 }

describe('the worn rims kept between starts (as-y0ws)', () => {
  it('writes what it found, and a later start reads it instead of the picture', async () => {
    const root = project(png(3))
    const found = await rimOfTake(root, 'inn', TAKE)
    expect(found).not.toBeNull()
    await saveRims(root)
    expect(kept(root).rims['inn/1'].rim).toEqual(found)

    tamper(root, MARKED)
    forgetRims(root)
    expect(await rimOfTake(root, 'inn', TAKE)).toEqual(MARKED)
  })

  it('keeps that a picture has no rim', async () => {
    const root = project(png(0))
    expect(await rimOfTake(root, 'inn', TAKE)).toBeNull()
    await saveRims(root)
    expect(kept(root).rims['inn/1'].rim).toBeNull()
  })

  it('looks again at a picture that changed', async () => {
    const root = project(png(0))
    await rimOfTake(root, 'inn', TAKE)
    await saveRims(root)
    writeFileSync(join(root, PICTURE), png(3))
    utimesSync(join(root, PICTURE), new Date(), new Date(Date.now() + 5000))
    forgetRims(root)
    expect(await rimOfTake(root, 'inn', TAKE)).not.toBeNull()
  })

  it('does not keep that a picture could not be read', async () => {
    const root = project(new Uint8Array([1, 2, 3]))
    expect(await rimOfTake(root, 'inn', TAKE)).toBeNull()
    await saveRims(root)
    expect(existsSync(join(root, WORN_RIMS_FILE))).toBe(false)
  })

  it('counts a broken or older file as empty and writes over it', async () => {
    for (const broken of ['{', JSON.stringify({ version: 0, rims: {} })]) {
      const root = project(png(3))
      writeFileSync(join(root, WORN_RIMS_FILE), broken)
      expect(await rimOfTake(root, 'inn', TAKE)).not.toBeNull()
      await saveRims(root)
      expect(kept(root).version).toBe(1)
    }
  })

  it('answers all the same when the file cannot be written', async () => {
    const root = project(png(3))
    mkdirSync(join(root, WORN_RIMS_FILE))
    expect(await rimOfTake(root, 'inn', TAKE)).not.toBeNull()
    await saveRims(root)
  })

  it('keeps what a long first look has found before it is done', async () => {
    const root = project(png(3))
    for (let n = 2; n <= SAVE_EVERY; n++) {
      writeFileSync(join(root, `content-studio/cache/image-takes/inn/${n}.png`), png(3))
    }
    for (let n = 1; n <= SAVE_EVERY; n++) await rimOfTake(root, 'inn', { n })
    expect(Object.keys(kept(root).rims)).toHaveLength(SAVE_EVERY)
  })

  it('looks at a picture once for two that ask at the same time', async () => {
    const root = project(png(3))
    const [first, second] = await Promise.all([
      rimOfTake(root, 'inn', TAKE),
      rimOfTake(root, 'inn', TAKE),
    ])
    expect(first).not.toBeNull()
    expect(second).toBe(first)
  })

  it('looks ahead at the takes on the boards that have no answer yet', async () => {
    const root = project(png(3))
    for (const n of [2, 3]) {
      writeFileSync(join(root, `content-studio/cache/image-takes/inn/${n}.png`), png(3))
    }
    const madeFrom = { words: 'w', style: 's', width: 96, height: 64 }
    const take = { seed: 1, model: 'klein', width: 96, height: 64, madeFrom }
    mkdirSync(join(root, 'content-studio/cache/images'), { recursive: true })
    writeFileSync(
      join(root, 'content-studio/cache/images/inn.json'),
      JSON.stringify({
        next: 5,
        takes: [
          { ...take, n: 1 },
          { ...take, n: 2, trim: null },
          { ...take, n: 3, edges: 'kept' },
          // Its picture is gone.
          { ...take, n: 4 },
        ],
      }),
    )
    await lookAhead(root, ['inn', 'no-board'])
    await saveRims(root)
    expect(Object.keys(kept(root).rims)).toEqual(['inn/1'])
  })

  it('is written by reading the images', async () => {
    const root = project(png(3))
    writeFileSync(
      join(root, 'content-studio.json'),
      JSON.stringify(
        projectJson({
          images: {
            from: { part: 'tts/{part}/images.json' },
            clips: 'web/images',
            manifest: 'web/images/manifest.json',
          },
        }),
      ),
    )
    mkdirSync(join(root, 'tts/act1'), { recursive: true })
    writeFileSync(
      join(root, 'tts/act1/images.json'),
      JSON.stringify([{ id: 'inn', title: 'Inn', text: 'a low inn', width: 96, height: 64 }]),
    )
    mkdirSync(join(root, 'content-studio/cache/images'), { recursive: true })
    const madeFrom = { words: 'w', style: 's', width: 96, height: 64 }
    writeFileSync(
      join(root, 'content-studio/cache/images/inn.json'),
      JSON.stringify({
        next: 2,
        takes: [{ n: 1, seed: 1, model: 'klein', width: 96, height: 64, madeFrom }],
      }),
    )
    const opened = await openProject(join(root, 'content-studio.json'))
    if (!opened.ok) throw new Error('project')
    await readImages(root, opened.project, [])
    expect(kept(root).rims['inn/1'].rim).not.toBeNull()
  })
})
