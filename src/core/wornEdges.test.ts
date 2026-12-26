import { describe, expect, it } from 'bun:test'
import type { Pixels } from './imagePixels'
import { findWornEdges, KEEP_AT_LEAST, trimOf } from './wornEdges'

const PAPER: [number, number, number] = [236, 226, 204]
const PAINT: [number, number, number] = [60, 90, 50]
/** A worn rim that is not near white, as much of a take's is. */
const DIM: [number, number, number] = [222, 216, 204]
/** The paper a thing is painted on: pale, but darker than a worn rim. */
const CREAM: [number, number, number] = [222, 214, 196]

/** Paints every pixel of `picture` that `where` picks. */
function paint(
  { width, data, height }: Pixels,
  colour: [number, number, number],
  where: (x: number, y: number) => boolean,
): void {
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (where(x, y)) data.set([...colour, 255], (y * width + x) * 4)
    }
  }
}

/** A picture of `width` × `height` painted green, with `rim` pixels of paper round it. */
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
  it('finds a thin paper rim and cuts it off all round, keeping the shape', () => {
    const cut = findWornEdges(framed(320, 180, 6))
    expect(cut).not.toBeNull()
    expect(cut!.x).toBeGreaterThanOrEqual(6)
    expect(cut!.x).toBeLessThanOrEqual(12)
    expect(cut!.y).toBeGreaterThanOrEqual(6)
    expect(Math.abs(cut!.width - (320 - 2 * cut!.x))).toBeLessThanOrEqual(1)
    expect(Math.abs(cut!.height - (180 - 2 * cut!.y))).toBeLessThanOrEqual(1)
    expect(Math.abs(cut!.width / cut!.height - 320 / 180)).toBeLessThan(0.05)
  })

  it('cuts a ragged rim that is mostly in the corners', () => {
    const picture = framed(320, 180, 0)
    paint(picture, PAPER, (x, y) => Math.min(x, 319 - x) + Math.min(y, 179 - y) < 22)
    const cut = findWornEdges(picture)!
    expect(cut).not.toBeNull()
    expect((cut.width * cut.height) / (320 * 180)).toBeGreaterThanOrEqual(KEEP_AT_LEAST)
    expect(Math.abs(cut.width / cut.height - 320 / 180)).toBeLessThan(0.02)
    for (let y = cut.y; y < cut.y + cut.height; y++)
      for (let x = cut.x; x < cut.x + cut.width; x++)
        expect(picture.data[(y * 320 + x) * 4]).toBe(PAINT[0])
  })

  it('cuts a worn rim that is darker than near white', () => {
    const picture = framed(320, 180, 0)
    paint(picture, DIM, (x, y) => Math.min(x, y, 319 - x, 179 - y) < 6)
    const cut = findWornEdges(picture)!
    expect(cut).not.toBeNull()
    expect(cut.x).toBeGreaterThanOrEqual(6)
    expect(cut.y).toBeGreaterThanOrEqual(6)
  })

  it('cuts only the near-white rim when a paler part of the picture runs into it', () => {
    const picture = framed(320, 180, 6)
    paint(picture, DIM, (x, y) => y >= 6 && y < 80 && x > 60 && x < 260)
    const cut = findWornEdges(picture)!
    expect(cut).not.toBeNull()
    expect(cut.y).toBeLessThanOrEqual(8)
  })

  it('keeps as much as it can, off the middle when one side is worn more', () => {
    const picture = framed(320, 180, 0)
    paint(picture, PAPER, (x) => x < 12)
    const cut = findWornEdges(picture)!
    expect(cut.x).toBe(12)
    expect(cut.width).toBeGreaterThanOrEqual(300)
    expect(Math.abs(cut.y - (180 - cut.height) / 2)).toBeLessThanOrEqual(1)
  })

  it('leaves a picture whose pale sky joins the rim and reaches deep', () => {
    const picture = framed(320, 180, 6)
    paint(picture, PAPER, (x, y) => y < 80 && x > 60 && x < 260)
    expect(findWornEdges(picture)).toBeNull()
  })

  it('does not follow a thread of white from the rim into a pale sky', () => {
    const picture = framed(320, 180, 6)
    paint(picture, PAPER, (x, y) => y >= 40 && y < 90 && x > 60 && x < 260)
    paint(picture, PAPER, (x, y) => x === 100 && y < 40)
    const cut = findWornEdges(picture)!
    expect(cut).not.toBeNull()
    expect(cut.y).toBeLessThanOrEqual(8)
  })

  it('leaves a picture painted on paper, though its outermost paper is near white', () => {
    const picture = framed(320, 180, 6)
    paint(picture, CREAM, (x, y) => x >= 6 && x < 314 && y >= 6 && y < 174)
    paint(picture, PAINT, (x, y) => x > 110 && x < 210 && y > 50 && y < 130)
    expect(findWornEdges(picture)).toBeNull()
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

/** A picture whose rim is ragged and speckled, the same for the same `seed`. */
function ragged(seed: number, width = 192, height = 128): Pixels {
  let state = seed
  const next = () => (state = (state * 48271) % 2147483647) / 2147483647
  const picture = framed(width, height, 0)
  const depth = 3 + Math.floor(next() * 3)
  // The rim by pixel: paper to a depth that wanders, with a speck of paint here and there.
  paint(picture, PAPER, (x, y) => {
    const edge = Math.min(x, y, width - 1 - x, height - 1 - y)
    return edge < depth + Math.floor(next() * 3) && next() > 0.004
  })
  // Pale patches anywhere, some of which touch the rim.
  for (let n = 0; n < 3; n++) {
    const left = Math.floor(next() * width)
    const top = Math.floor(next() * height)
    const size = 2 + Math.floor(next() * 10)
    paint(picture, next() > 0.5 ? DIM : CREAM, (x, y) => {
      return x >= left && x < left + size && y >= top && y < top + size
    })
  }
  return picture
}

describe('findWornEdges on ragged pictures', () => {
  // A change here makes the answers kept in a project's cache stale: bump `WORN_RIMS_VERSION`.
  it('gives the same window for each as it always has', () => {
    const windows = Array.from({ length: 24 }, (_, i) => {
      const cut = findWornEdges(ragged(i * 7_368_787 + 11))
      return cut ? `${cut.x},${cut.y},${cut.width},${cut.height}` : '-'
    })
    const [a, b] = ['7,5,177,118', '9,6,174,116']
    expect(windows).toEqual([
      a,
      b,
      a,
      '-',
      b,
      a,
      '-',
      b,
      a,
      '-',
      b,
      '-',
      b,
      a,
      '-',
      b,
      a,
      '-',
      b,
      a,
      '-',
      b,
      '-',
      b,
    ])
  })
})
