import { describe, expect, it } from 'bun:test'
import { areaSpace, boxNow, spotNow } from './areaSpace'
import { effectsToSave, pinSpots } from './images'

describe('the pixels named areas are measured in', () => {
  it('is the picture’s own size up to 1920 × 1080', () => {
    for (const size of [
      { width: 1920, height: 1080 },
      { width: 320, height: 200 },
      { width: 480, height: 640 },
    ]) {
      expect(areaSpace(size)).toEqual(size)
    }
  })

  it('is the shape fitted inside 1920 × 1080 for a larger picture, in whole pixels', () => {
    expect(areaSpace({ width: 3840, height: 2160 })).toEqual({ width: 1920, height: 1080 })
    expect(areaSpace({ width: 2560, height: 1440 })).toEqual({ width: 1920, height: 1080 })
    expect(areaSpace({ width: 2160, height: 3840 })).toEqual({ width: 608, height: 1080 })
  })
})

describe('a saved box when the game lists another size', () => {
  const of = { width: 320, height: 200 }
  const box = { x: 40, y: 60, width: 60, height: 40, of }
  const take = { width: 1024, height: 640 }

  it('is scaled with a picture of the same shape', () => {
    expect(boxNow(box, { width: 640, height: 400 }, take)).toEqual({
      x: 80,
      y: 120,
      width: 120,
      height: 80,
    })
  })

  it('stays on the same things when the new shape is cut from the take', () => {
    expect(boxNow(box, { width: 320, height: 120 }, take)).toEqual({
      x: 40,
      y: 20,
      width: 60,
      height: 40,
    })
  })

  it('follows the take when the new shape shows more of it than the old one did', () => {
    const marked = { x: 40, y: 20, width: 60, height: 40, of: { width: 320, height: 120 } }
    expect(boxNow(marked, of, take)).toEqual({ x: 40, y: 60, width: 60, height: 40 })
  })

  it('is placed again when the new shape cuts into it', () => {
    expect(boxNow({ ...box, y: 130 }, { width: 320, height: 120 }, take)).toBeNull()
  })

  it('is placed again when it would be too small to be a box', () => {
    expect(boxNow(box, { width: 16, height: 10 }, take)).toBeNull()
  })

  it('takes its point along', () => {
    const marked = { ...box, point: { x: 55, y: 70 } }
    expect(boxNow(marked, { width: 320, height: 120 }, take)).toHaveProperty('point', {
      x: 55,
      y: 30,
    })
  })

  it('is placed again when the shape changed and the take’s own size is not known', () => {
    const marked = { x: 100, y: 20, width: 60, height: 40, of: { width: 320, height: 120 } }
    expect(boxNow(marked, of)).toBeNull()
  })

  it('is scaled with a picture of the same shape though the take’s size is not known', () => {
    expect(boxNow(box, { width: 640, height: 400 })).toEqual({
      x: 80,
      y: 120,
      width: 120,
      height: 80,
    })
    // Fitted inside 1920 × 1080 in whole pixels, 2160 × 3840 measures 608 across.
    const tall = { ...box, of: { width: 608, height: 1080 } }
    const box1080 = { x: 40, y: 60, width: 60, height: 40 }
    expect(boxNow(tall, { width: 1080, height: 1920 })).toEqual(box1080)
  })

  describe('saved without the size it was marked in', () => {
    const { of: _of, ...bare } = box

    it('is kept while the size is the one its take was made for', () => {
      expect(boxNow(bare, of, take, of)).toEqual(bare)
    })

    it('is placed again when the take was made for another size', () => {
      expect(boxNow(bare, { width: 320, height: 120 }, take, of)).toBeNull()
    })

    it('is placed again when it reaches past the picture', () => {
      expect(boxNow({ ...bare, y: 130 }, { width: 320, height: 120 })).toBeNull()
    })
  })
})

describe('a saved spot when the game lists another size', () => {
  const take = { width: 1024, height: 640 }
  const spot: [number, number][][] = [
    [
      [0.25, 0.75],
      [0.5, 0.75],
      [0.5, 0.875],
    ],
  ]
  const of = { width: 320, height: 120 }

  it('is left as it is on a picture of the size it was drawn at', () => {
    expect(spotNow({ spot, of }, of, take)).toEqual({ spot })
  })

  it('is left as it is, saved without a size, while the take was made for this one', () => {
    expect(spotNow({ spot }, of, take, of)).toEqual({ spot })
    expect(spotNow({ spot }, of)).toEqual({ spot })
  })

  it('is drawn again, saved without a size, when the take was made for another', () => {
    expect(spotNow({ spot }, { width: 320, height: 200 }, take, of)).toBeNull()
  })

  it('is drawn again when the light alone is cut off', () => {
    const drawn = { spot, mark: [0.5, 0.02] as [number, number], of: { width: 320, height: 200 } }
    expect(spotNow(drawn, of, take)).toBeNull()
  })

  it('keeps a corner drawn on the edge on the edge of the same shape', () => {
    const edge: [number, number][][] = [
      [
        [0, 0],
        [1, 0],
        [1, 1],
      ],
    ]
    expect(spotNow({ spot: edge, of }, { width: 640, height: 240 })).toEqual({ spot: edge })
  })

  it('is drawn again when the shape changed and the take’s own size is not known', () => {
    expect(spotNow({ spot, of }, { width: 320, height: 200 })).toBeNull()
  })
})

describe('pinSpots and the picture a spot keeps', () => {
  const take = { width: 1024, height: 640, madeFor: { width: 320, height: 200 } }
  const size = { width: 320, height: 200 }
  const spot: [number, number][][] = [
    [
      [0.25, 0.5],
      [0.5, 0.5],
      [0.5, 0.75],
    ],
  ]
  const edits = (embers: object) => ({
    images: { inn: { effects: { embers: { on: true, settings: {}, ...embers } } } },
  })

  it('gives a spot with no picture the take’s', () => {
    expect(pinSpots(edits({ spot, of: size }), 'inn', take, size)).toEqual(
      edits({ spot, of: size, picture: { width: 1024, height: 640 } }),
    )
  })

  it('leaves one that has a picture, one with no spot, and an old one it cannot tell of', () => {
    for (const embers of [{ spot, of: size, picture: size }, {}]) {
      const before = edits(embers)
      expect(pinSpots(before, 'inn', take, size)).toBe(before)
    }
    const old = edits({ spot })
    expect(pinSpots(old, 'inn', take, { width: 320, height: 120 })).toBe(old)
  })

  it('keeps the picture of a spot sent back as shown, and drops it from one changed', () => {
    const stored = { embers: { on: true, settings: {}, spot, of: size, picture: size } }
    const shown = { embers: { on: true, settings: {}, spot, of: size } }
    expect(effectsToSave(shown, shown, stored, size)).toEqual(stored)
    const moved = { embers: { ...shown.embers, mark: [0.1, 0.1] as [number, number] } }
    expect(effectsToSave(moved, shown, stored, size).embers!.picture).toBeUndefined()
  })
})
