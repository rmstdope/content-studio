import { describe, expect, it } from 'bun:test'
import { fakePng } from './imagesFake'
import { gameJpeg } from './jpeg'

describe('gameJpeg (as-lnbi)', () => {
  it('writes a JPEG of the same size, the same bytes every time', async () => {
    const png = fakePng(32, 16, 7)
    const jpeg = await gameJpeg(png)
    expect([...jpeg.slice(0, 3)]).toEqual([0xff, 0xd8, 0xff])
    expect(await new Bun.Image(jpeg).metadata()).toMatchObject({ width: 32, height: 16 })
    expect(await gameJpeg(png)).toEqual(jpeg)
  })
})
