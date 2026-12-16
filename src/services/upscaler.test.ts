import { afterAll, describe, expect, it } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Pixels } from '../core/imagePixels'
import { weightsCommand } from '../core/upscale'
import { GPU } from './gpu'
import { createSerial } from './serial'
import { createRealEsrganUpscaler, enlargeFor, gameStanding, missingUpscaler } from './upscaler'

const fake = join(import.meta.dir, '../../test/fixtures/fake-upscaler.ts')
const dir = mkdtempSync(join(tmpdir(), 'cs-upscaler-'))
writeFileSync(join(dir, 'RealESRGAN_x2plus.pth'), '')
const upscaler = createRealEsrganUpscaler({
  command: [process.execPath, fake],
  dir,
  queue: createSerial(),
  hasUv: () => true,
})
afterAll(async () => {
  await upscaler.close()
  rmSync(dir, { recursive: true, force: true })
})

/** A picture of one colour. */
function flat(width: number, height: number, r: number): Pixels {
  const data = new Uint8Array(width * height * 4)
  for (let i = 0; i < data.length; i += 4) data.set([r, 20, 30, 255], i)
  return { width, height, data }
}

describe('missingUpscaler', () => {
  it('names the weight file that is not there, and where to look', () => {
    expect(missingUpscaler(dir, 2)).toBeNull()
    expect(missingUpscaler(dir, 4)).toContain('RealESRGAN_x4plus.pth is missing from')
    expect(missingUpscaler(dir, 4)).toContain(`download it with ${weightsCommand(4)}`)
  })
})

describe('createRealEsrganUpscaler', () => {
  it('gives the worker the picture and gives back the size asked, opaque', async () => {
    const out = await upscaler.upscale(flat(4, 2, 200), 2, { width: 8, height: 4 })
    expect([out.width, out.height, out.data.length]).toEqual([8, 4, 8 * 4 * 4])
    expect([...out.data.subarray(4, 8)]).toEqual([200, 20, 30, 255])
  })

  it('keeps its last answers, so one picture is not upscaled twice', async () => {
    const picture = flat(4, 2, 90)
    const size = { width: 8, height: 4 }
    const first = await upscaler.upscale(picture, 2, size)
    const again = await upscaler.upscale(flat(4, 2, 90), 2, size)
    expect(again.data[0]).toBe(first.data[0])
    const other = await upscaler.upscale(flat(4, 2, 91), 2, size)
    expect(other.data[0]).not.toBe(first.data[0])
  })

  it('goes ahead of the takes waiting for the GPU, so a made take is not held behind them', async () => {
    const queue = createSerial()
    const shared = createRealEsrganUpscaler({
      command: [process.execPath, fake],
      dir,
      queue,
      hasUv: () => true,
    })
    const log: string[] = []
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    const running = queue.run(GPU, () => held)
    const waiting = queue.run(GPU, async () => void log.push('take'))
    const upscaled = shared
      .upscale(flat(4, 2, 7), 2, { width: 8, height: 4 })
      .then(() => log.push('upscaled'))
    release()
    await Promise.all([running, waiting, upscaled])
    await shared.close()
    expect(log).toEqual(['upscaled', 'take'])
  })

  it('says why it cannot run when the weights are not there', async () => {
    await expect(upscaler.upscale(flat(4, 2, 1), 4, { width: 16, height: 8 })).rejects.toThrow(
      'RealESRGAN_x4plus.pth is missing',
    )
  })

  it('says uv is missing', async () => {
    const without = createRealEsrganUpscaler({ dir, hasUv: () => false })
    await expect(without.upscale(flat(4, 2, 1), 2, { width: 8, height: 4 })).rejects.toThrow(
      'uv is not on the PATH',
    )
  })
})

describe('enlargeFor', () => {
  it('leaves a picture that is large enough alone, asking nothing of the upscaler', async () => {
    const picture = flat(8, 4, 1)
    const never = { upscale: () => Promise.reject(new Error('asked')) }
    expect(await enlargeFor(never, picture, { width: 8, height: 4 })).toBe(picture)
  })

  it('upscales a smaller one so its cut covers the size', async () => {
    const out = await enlargeFor(upscaler, flat(4, 2, 5), { width: 6, height: 3 })
    expect([out.width, out.height]).toEqual([6, 3])
  })
})

describe('where a take of an image Bring all has still to bring stands', () => {
  const small = { width: 256, height: 160 }
  const stand = (take: { there: boolean; brought?: string; size?: typeof small }, from = dir) =>
    gameStanding({
      bringing: false,
      queued: true,
      key: 'now',
      brought: undefined,
      size: undefined,
      game: { width: 512, height: 320 },
      dir: from,
      ...take,
    })

  it('is being brought while the game has no picture of it', () => {
    expect(stand({ there: false })).toEqual({ look: 'bringing' })
    expect(stand({ there: false, brought: 'was' })).toEqual({ look: 'bringing' })
    // written, and not noted on the board yet
    expect(stand({ there: true })).toEqual({ look: 'bringing' })
  })

  it('keeps showing a picture the game has', () => {
    expect(stand({ there: true, brought: 'was' })).toEqual({ look: 'old' })
    expect(stand({ there: true, brought: 'now' })).toEqual({ look: 'ready' })
  })

  // as-srtb shows no picture of another shape, so the run is what the page has to speak of
  it('is being brought when the old picture it has was made for another shape', () => {
    const tall = JSON.stringify({ w: 512, h: 640 })
    expect(stand({ there: true, brought: tall })).toEqual({
      look: 'bringing',
      held: 'old',
      reshaped: true,
    })
  })

  it('keeps a picture of another shape old when the upscaler it needs is not there', () => {
    const brought = JSON.stringify({ w: 512, h: 640 })
    expect(stand({ there: true, brought, size: small }, join(dir, 'none'))).toEqual({
      look: 'old',
      reshaped: true,
    })
  })

  it('still waits for an upscaler that is not there', () => {
    expect(stand({ there: false, size: small }, join(dir, 'none'))).toEqual({
      look: 'missing',
      why: 'upscaler',
    })
  })
})
