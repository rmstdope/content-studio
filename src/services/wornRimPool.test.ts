import { describe, expect, it } from 'bun:test'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tempRepo } from '../../test/helpers'
import { findWornEdges } from '../core/wornEdges'
import { encodePng } from './png'
import { createRimPool, findRimInFile, RIM_WORKERS } from './wornRimPool'

/** Dark paint with a paper rim `rim` pixels wide. */
function picture(rim: number) {
  const [width, height] = [96, 64]
  const data = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const edge = Math.min(x, y, width - 1 - x, height - 1 - y) < rim
      data.set(edge ? [236, 226, 204, 255] : [50, 40, 30, 255], (y * width + x) * 4)
    }
  }
  return { width, height, data }
}

describe('findRimInFile', () => {
  it('gives each of more pictures than there are threads its own answer', async () => {
    const root = tempRepo({})
    const rims = Array.from({ length: RIM_WORKERS * 2 + 1 }, (_, n) => (n % 2 ? 3 : 0))
    const files = rims.map((rim, n) => {
      const file = join(root, `${n}.png`)
      writeFileSync(file, encodePng(picture(rim)))
      return file
    })
    const found = await Promise.all(files.map(findRimInFile))
    expect(found).toEqual(rims.map((rim) => findWornEdges(picture(rim))))
  })

  it('looks on its own thread when a worker fails, so no picture counts as unreadable', async () => {
    const root = tempRepo({})
    const file = join(root, 'good.png')
    writeFileSync(file, encodePng(picture(3)))
    const missing = createRimPool(new URL('./noSuchWorker.ts', import.meta.url).href)
    const found = await Promise.all([missing(file), missing(file)])
    expect(found).toEqual([findWornEdges(picture(3)), findWornEdges(picture(3))])
  })

  it('refuses a file it cannot read as a picture, and goes on with the next', async () => {
    const root = tempRepo({ 'broken.png': 'not a picture' })
    writeFileSync(join(root, 'good.png'), encodePng(picture(3)))
    await expect(findRimInFile(join(root, 'broken.png'))).rejects.toThrow()
    await expect(findRimInFile(join(root, 'none.png'))).rejects.toThrow()
    expect(await findRimInFile(join(root, 'good.png'))).not.toBeNull()
  })
})
