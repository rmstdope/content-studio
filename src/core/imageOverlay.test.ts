import { describe, expect, test } from 'bun:test'
import type { Pixels } from './imagePixels'
import {
  isSolid,
  laidState,
  layDisc,
  layLettering,
  type LaidRecord,
  type OverlayAsk,
} from './imageOverlay'

/** A picture of one RGBA colour. */
function flat(width: number, height: number, rgba: number[]): Pixels {
  const data = new Uint8Array(width * height * 4)
  for (let i = 0; i < data.length; i += 4) data.set(rgba, i)
  return { width, height, data }
}

const at = (p: Pixels, x: number, y: number) =>
  Array.from(p.data.subarray((y * p.width + x) * 4, (y * p.width + x) * 4 + 4))

describe('isSolid', () => {
  test('is true only when nothing is see-through', () => {
    expect(isSolid(flat(2, 2, [1, 2, 3, 255]))).toBe(true)
    const holed = flat(2, 2, [1, 2, 3, 255])
    holed.data[3] = 254
    expect(isSolid(holed)).toBe(false)
  })
})

describe('layLettering', () => {
  const painting = flat(100, 100, [10, 20, 30, 255])

  test('fits the lettering whole inside the box, centred, shape kept', () => {
    // A 2:1 lettering in a square box of 40 × 40: 40 × 20, 10 pixels down.
    const out = layLettering(painting, flat(8, 4, [200, 100, 50, 255]), {
      x: 0.1,
      y: 0.2,
      width: 0.4,
      height: 0.4,
    })
    expect(at(out, 10, 30)).toEqual([200, 100, 50, 255])
    expect(at(out, 49, 49)).toEqual([200, 100, 50, 255])
    expect(at(out, 10, 29)).toEqual([10, 20, 30, 255])
    expect(at(out, 50, 30)).toEqual([10, 20, 30, 255])
  })

  test('shows the painting where the lettering is see-through, blending in between', () => {
    const half = flat(4, 4, [210, 220, 230, 128])
    const out = layLettering(painting, half, { x: 0, y: 0, width: 1, height: 1 })
    expect(at(out, 5, 5)).toEqual([110, 120, 130, 255])
    const none = layLettering(painting, flat(4, 4, [255, 255, 255, 0]), {
      x: 0,
      y: 0,
      width: 1,
      height: 1,
    })
    expect(none.data).toEqual(painting.data)
  })

  test('does not bleed the colour of see-through pixels into the edges', () => {
    // Left half opaque red, right half fully transparent white; shrunk to one pixel.
    const two = flat(2, 1, [255, 0, 0, 255])
    two.data.set([255, 255, 255, 0], 4)
    const out = layLettering(flat(1, 1, [0, 0, 0, 255]), two, {
      x: 0,
      y: 0,
      width: 1,
      height: 1,
    })
    // 2:1 into 1 × 1 is one pixel wide and at least one high.
    expect(at(out, 0, 0)).toEqual([128, 0, 0, 255])
  })
})

describe('layDisc', () => {
  const painting = flat(100, 100, [10, 20, 30, 255])
  const out = layDisc(painting, '#2f5488')

  test('keeps the size, the colour outside a disc inset 8%', () => {
    expect([out.width, out.height]).toEqual([100, 100])
    expect(at(out, 0, 0)).toEqual([47, 84, 136, 255])
    expect(at(out, 50, 6)).toEqual([47, 84, 136, 255])
    expect(at(out, 93, 50)).toEqual([47, 84, 136, 255])
  })

  test('has a cream rim at the edge and the painting inside', () => {
    expect(at(out, 50, 9)).toEqual([233, 217, 176, 255])
    expect(at(out, 50, 50)).toEqual([10, 20, 30, 255])
    expect(at(out, 50, 13)).toEqual([10, 20, 30, 255])
  })
})

describe('laidState', () => {
  const lettering: OverlayAsk = {
    kind: 'lettering',
    file: 'steam/lettering.png',
    x: 0,
    y: 0,
    width: 0.5,
    height: 0.5,
  }
  const ok = { status: 'ok' as const, width: 10, height: 5, version: 'v2' }
  const written = (version: string): LaidRecord => ({
    lettering: { file: 'steam/lettering.png', x: 0, y: 0, width: 0.5, height: 0.5, version },
  })

  test('a chosen picture without its name waits, and is laid once the lettering is usable', () => {
    expect(laidState(lettering, { status: 'missing' }, undefined)).toEqual({
      waiting: true,
      needsLaying: false,
      oldLettering: false,
    })
    expect(laidState(lettering, ok, undefined)).toEqual({
      waiting: true,
      needsLaying: true,
      oldLettering: false,
    })
  })

  test('a lettering file that changed is old until the person says so', () => {
    expect(laidState(lettering, ok, written('v1'))).toEqual({
      waiting: false,
      needsLaying: false,
      oldLettering: true,
    })
    expect(laidState(lettering, ok, written('v2'))).toEqual({
      waiting: false,
      needsLaying: false,
      oldLettering: false,
    })
  })

  test('a lettering that went missing leaves a picture in the game as it is', () => {
    expect(laidState(lettering, { status: 'missing' }, written('v1'))).toEqual({
      waiting: false,
      needsLaying: false,
      oldLettering: false,
    })
  })

  test('a change in what the game asks is laid again by itself', () => {
    const moved: OverlayAsk = { ...lettering, x: 0.1 }
    expect(laidState(moved, ok, written('v2')).needsLaying).toBe(true)
    const disc: OverlayAsk = { kind: 'disc', colour: '#111111' }
    expect(laidState(disc, undefined, { disc: { colour: '#222222' } }).needsLaying).toBe(true)
    expect(laidState(disc, undefined, { disc: { colour: '#111111' } }).needsLaying).toBe(false)
    expect(laidState(null, undefined, { disc: { colour: '#111111' } }).needsLaying).toBe(true)
    expect(laidState(null, undefined, undefined).needsLaying).toBe(false)
  })
})
