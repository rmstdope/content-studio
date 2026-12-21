import { describe, expect, it } from 'bun:test'
import type { Pixels } from './imagePixels'
import { findWornEdges, KEEP_AT_LEAST, trimOf } from './wornEdges'

const PAPER: [number, number, number] = [236, 226, 204]
const PAINT: [number, number, number] = [60, 90, 50]

/** A picture of `width` × `height` painted green, with `rim` pixels of paper round it (a ragged edge on top). */
function framed(width: number, height: number, rim: number): Pixels {
  const data = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const edge = Math.min(x, y, width - 1 - x, height - 1 - y)
      const colour = edge < rim ? PAPER : PAINT
      data.set([...colour, 255], (y * width + x) * 4)
    }
  }
  return { width, height, data }
}

describe('findWornEdges', () => {
  it('finds a thin paper rim and cuts the same share of every side, keeping the shape', () => {
    const cut = findWornEdges(framed(320, 180, 6))
    expect(cut).not.toBeNull()
    expect(cut!.x).toBeGreaterThanOrEqual(6)
    expect(cut!.x).toBeLessThanOrEqual(12)
    expect(cut!.y).toBeGreaterThanOrEqual(6)
    expect(cut!.width).toBe(320 - 2 * cut!.x)
    expect(cut!.height).toBe(180 - 2 * cut!.y)
    expect(Math.abs(cut!.width / cut!.height - 320 / 180)).toBeLessThan(0.05)
  })

  it('leaves a picture painted to its edges as it is', () => {
    expect(findWornEdges(framed(320, 180, 0))).toBeNull()
  })

  it('leaves a picture that fades deep into the paper', () => {
    expect(findWornEdges(framed(320, 180, 40))).toBeNull()
    expect(KEEP_AT_LEAST).toBe(0.8)
  })

  it('leaves a picture painted on paper on purpose, where the paper is the whole picture', () => {
    expect(findWornEdges(framed(320, 180, 200))).toBeNull()
  })

  it('ignores a rim of a pixel or two', () => {
    expect(findWornEdges(framed(320, 180, 2))).toBeNull()
  })
})

describe('the window a take is cut to', () => {
  const trim = { x: 5, y: 3, width: 90, height: 54 }
  it('is the rim found, unless the edges were kept or none was found', () => {
    expect(trimOf({ trim })).toEqual(trim)
    expect(trimOf({ trim, edges: 'kept' })).toBeNull()
    expect(trimOf({ trim: null })).toBeNull()
    expect(trimOf({})).toBeNull()
  })
})
