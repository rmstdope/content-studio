import { describe, expect, it } from 'bun:test'
import { areaSpace, boxNow, spotNow } from './areaSpace'
import { markFromArea, PATCH_FEATHER } from './imagePatches'
import { gameWindow } from './imagePixels'
import { effectsNow, effectsToSave, rebaseSpots } from './images'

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
  const take = { width: 1024, height: 640, trim: null }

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

describe('a saved box that reaches into a worn edge that is cut off', () => {
  const image = { width: 320, height: 200 }
  const take = { width: 320, height: 200, trim: null }
  // A rim of 16 px on every side: what is left is scaled up to the picture.
  const cut = { x: 16, y: 10, width: 288, height: 180 }
  const at = (box: { x: number; y: number; width: number; height: number }) =>
    boxNow({ ...box, of: image }, image, { ...take, trim: cut })

  it('is trimmed to the new edge while more than half of it is left', () => {
    // 25 of 40 px wide lie on the kept picture.
    expect(at({ x: 1, y: 100, width: 40, height: 45 })).toEqual({
      x: 0,
      y: 100,
      width: 28,
      height: 50,
    })
    expect(at({ x: 270, y: 160, width: 40, height: 40 })).toEqual({
      x: 282,
      y: 167,
      width: 38,
      height: 33,
    })
  })

  it('is placed again with half or less left', () => {
    // Exactly half of its 32 px lie on the rim.
    expect(at({ x: 0, y: 100, width: 32, height: 45 })).toBeNull()
    expect(at({ x: 0, y: 100, width: 20, height: 45 })).toBeNull()
  })

  it('counts half by surface, both sides together', () => {
    // Three quarters wide and three quarters high is 56%; two thirds by two thirds is 44%.
    expect(at({ x: 0, y: 0, width: 64, height: 40 })).not.toBeNull()
    expect(at({ x: 0, y: 0, width: 48, height: 30 })).toBeNull()
  })

  it('is placed again when what is left is too small to be a box', () => {
    // 3 of its 4 px are left, under the smallest box.
    expect(at({ x: 15, y: 100, width: 4, height: 45 })).toBeNull()
  })

  it('takes half of the box as it lies, not as its edges round to pixels', () => {
    const full = { width: 1920, height: 1080 }
    const rim = { x: 64, y: 36, width: 1792, height: 1008 }
    // Exactly 63 of its 126 px are left, though the edges round to more than half.
    const half = { x: 1, y: 400, width: 126, height: 100, of: full }
    expect(boxNow(half, full, { ...full, trim: rim })).toBeNull()
    // 52% is left, though the edges round to under half.
    const small = { width: 320, height: 200 }
    const large = { width: 1024, height: 640 }
    const twenty = { x: 20, y: 20, width: 984, height: 600 }
    const low = { x: 100, y: 0, width: 40, height: 13, of: small }
    expect(boxNow(low, small, { ...large, trim: twenty })).not.toBeNull()
  })

  it('brings its point to the nearest place on the new edge, or leaves it where it is', () => {
    const box = { x: 1, y: 100, width: 40, height: 45 }
    const off = boxNow({ ...box, point: { x: 4, y: 136 }, of: image }, image, {
      ...take,
      trim: cut,
    })
    expect(off!.point).toEqual({ x: 0, y: 140 })
    const on = boxNow({ ...box, point: { x: 30, y: 136 }, of: image }, image, {
      ...take,
      trim: cut,
    })
    expect(on!.point).toEqual({ x: 16, y: 140 })
    expect(at(box)).not.toHaveProperty('point')
  })

  it('stays lost when another listed shape is what cuts into it', () => {
    const wide = { width: 320, height: 120 }
    const low = { x: 40, y: 130, width: 60, height: 40, of: image }
    expect(boxNow(low, wide, { ...take, trim: cut })).toBeNull()
  })

  it('is trimmed too when it was marked on the cut picture and the kept one shows less there', () => {
    // A 4:3 take with a rim at the bottom only: cut, the picture reaches higher than kept.
    const tall = { width: 320, height: 240 }
    const bottom = { x: 0, y: 0, width: 320, height: 200 }
    const marked = { x: 100, y: 0, width: 40, height: 60, of: image, cut: bottom }
    expect(boxNow(marked, image, { ...tall, trim: null })).toEqual({
      x: 100,
      y: 0,
      width: 40,
      height: 40,
    })
  })
})

describe('a saved spot when the game lists another size', () => {
  const take = { width: 1024, height: 640, trim: null }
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

describe('rebaseSpots, for before another take is chosen', () => {
  const take = { width: 1024, height: 640, madeFor: { width: 320, height: 200 }, trim: null }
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

  it('writes a spot as it reads on the listed picture', () => {
    const drawn = edits({ spot, mark: [0.5, 0.5], of: { width: 320, height: 120 } })
    const next = rebaseSpots(drawn, 'inn', take, size).images.inn!.effects!.embers!
    expect(next.of).toEqual(size)
    expect(next.spot![0]![0]![1]).toBeCloseTo(0.5, 5)
    expect(next.spot![0]![2]![1]).toBeCloseTo(0.65, 5)
  })

  it('gives an old spot the listed size while the take was made for its shape', () => {
    expect(rebaseSpots(edits({ spot }), 'inn', take, size)).toEqual(edits({ spot, of: size }))
    const old = edits({ spot })
    expect(rebaseSpots(old, 'inn', take, { width: 320, height: 120 })).toBe(old)
  })

  it('leaves one of the listed size and one with no spot', () => {
    for (const embers of [{ spot, of: size }, {}]) {
      const before = edits(embers)
      expect(rebaseSpots(before, 'inn', take, size)).toBe(before)
    }
  })

  it('marks one that no longer fits as drawn on another take', () => {
    const of = { width: 320, height: 200 }
    const lost = edits({
      spot: [
        [
          [0, 0],
          [1, 0],
          [1, 1],
        ],
      ],
      of,
    })
    expect(rebaseSpots(lost, 'inn', take, { width: 320, height: 120 })).toEqual(
      edits({
        spot: [
          [
            [0, 0],
            [1, 0],
            [1, 1],
          ],
        ],
        of,
        anotherTake: true,
      }),
    )
  })

  it('leaves one already marked, though the outgoing take’s picture would hold it', () => {
    const marked = edits({ spot, of: { width: 320, height: 120 }, anotherTake: true })
    expect(rebaseSpots(marked, 'inn', take, size)).toBe(marked)
  })

  it('keeps the mark of a lost spot sent back as shown, and drops it when one is drawn', () => {
    const stored = {
      embers: { on: true, settings: {}, spot, of: size, anotherTake: true as const },
    }
    const shown = { embers: { on: true, settings: {}, lost: true as const } }
    const sent = { embers: { on: true, settings: {} } }
    expect(effectsToSave(sent, shown, stored, size, null)).toEqual(stored)
    const drawn = { embers: { on: true, settings: {}, spot } }
    expect(effectsToSave(drawn, shown, stored, size, null).embers!.anotherTake).toBeUndefined()
  })
})

describe('a saved box when the worn edges of its take are cut or kept (as-2pnx)', () => {
  const image = { width: 320, height: 200 }
  const take = { width: 400, height: 250, trim: null }
  // A 10-pixel rim on every side of the take's own picture.
  const cut = { x: 10, y: 10, width: 380, height: 230 }
  const on = { x: 100, y: 80, width: 60, height: 40, of: image }

  it('keeps a box on the same thing when the edges are cut afterwards', () => {
    const now = boxNow(on, image, { ...take, trim: cut })
    expect(now).not.toBeNull()
    // The thing is at 125 of the take; the game's picture now starts at 16 (the cut, narrowed to the game's shape) and is 368 wide.
    expect(now!.x).toBe(Math.round(((125 - 16) / 368) * 320))
  })

  it('puts a box marked on the cut picture back where it was when the edges are kept', () => {
    const marked = { ...on, cut }
    const kept = boxNow(marked, image, take)
    expect(kept).not.toBeNull()
    expect(boxNow(marked, image, { ...take, trim: cut })).toEqual({
      x: 100,
      y: 80,
      width: 60,
      height: 40,
    })
  })

  it('is to be placed again when its thing lies on the rim that was cut off, and comes back with it', () => {
    const rim = { x: 0, y: 0, width: 6, height: 40, of: image }
    expect(boxNow(rim, image, { ...take, trim: cut })).toBeNull()
    expect(boxNow(rim, image, take)).toEqual({
      x: 0,
      y: 0,
      width: 6,
      height: 40,
    })
  })

  it('cannot be told without the take’s picture when the cut changed', () => {
    expect(boxNow({ ...on, cut }, image)).toBeNull()
  })

  it('is unchanged while no take is cut', () => {
    expect(boxNow(on, image, take)).toEqual({
      x: 100,
      y: 80,
      width: 60,
      height: 40,
    })
  })

  it('moves a spot with the cut as it moves a box', () => {
    const spot = [
      [
        [0.5, 0.5],
        [0.6, 0.5],
        [0.6, 0.6],
      ],
    ] as [number, number][][]
    const moved = spotNow({ spot, of: image }, image, { ...take, trim: cut })
    expect(moved).not.toBeNull()
    expect(moved!.spot[0]![0]![0]).toBeCloseTo((0.5 * 400 - 10) / 380, 3)
    const onRim = [
      [
        [0.0, 0.5],
        [0.01, 0.5],
        [0.01, 0.6],
      ],
    ] as [number, number][][]
    expect(spotNow({ spot: onRim, of: image }, image, { ...take, trim: cut })).toBeNull()
    expect(spotNow({ spot: onRim, of: image }, image, take)).not.toBeNull()
  })
})

describe('effects and the cut of their take (as-2pnx)', () => {
  const size = { width: 320, height: 200 }
  const take = { width: 400, height: 250, madeFor: size, trim: null }
  const cut = { x: 10, y: 10, width: 380, height: 230 }
  const spot: [number, number][][] = [
    [
      [0.4, 0.4],
      [0.6, 0.4],
      [0.5, 0.6],
    ],
  ]
  const saved = {
    images: { inn: { effects: { dust: { on: true, settings: {}, spot, of: size } } } },
  }

  it('stamps a spot drawn on the cut picture, and keeps the stamp of one left as it was', () => {
    const drawn = { dust: { on: true, settings: {}, spot } }
    expect(effectsToSave(drawn, {}, {}, size, cut).dust!.cut).toEqual(cut)
    expect(effectsToSave(drawn, {}, {}, size, null).dust!.cut).toBeUndefined()
    const stored = { dust: { on: true, settings: {}, spot, of: size, cut } }
    const shown = { dust: { ...stored.dust } }
    expect(effectsToSave(shown, shown, stored, size, cut)).toEqual(stored)
  })

  it('leaves a spot of another take lost on a cut take, and shows it on a whole one', () => {
    const marked = { dust: { on: true, settings: {}, spot, of: size, anotherTake: true as const } }
    expect(effectsNow(marked, size, { ...take, trim: cut }, size).dust!.lost).toBe(true)
    expect(effectsNow(marked, size, take, size).dust!.spot).toEqual(spot)
  })

  it('reads a spot saved on the whole picture through the cut, and stamps what it shows', () => {
    const now = effectsNow(saved.images.inn.effects, size, { ...take, trim: cut }, size).dust!
    expect(now.cut).toEqual(cut)
    expect(now.spot![0]![0]![0]).toBeCloseTo((0.4 * 400 - 10) / 380, 2)
  })

  it('writes a spot again when the take’s cut changed, and not when it did not', () => {
    const next = rebaseSpots(saved, 'inn', { ...take, trim: cut }, size).images.inn!.effects!.dust!
    expect(next.cut).toEqual(cut)
    expect(next.spot![0]![0]![0]).toBeCloseTo((0.4 * 400 - 10) / 380, 2)
    const same = {
      images: { inn: { effects: { dust: { ...saved.images.inn.effects.dust, cut } } } },
    }
    expect(rebaseSpots(same, 'inn', { ...take, trim: cut }, size)).toBe(same)
  })
})

describe('an area, a spot and a patch mark on a cut take', () => {
  const image = { width: 320, height: 200 }
  // Another shape than the image, so the crop to it matters as well as the cut.
  const take = { width: 400, height: 300, trim: { x: 20, y: 20, width: 360, height: 260 } }

  it('land on the same thing', () => {
    const window = gameWindow(take, image)
    /** The thing, in the take’s own pixels. */
    const thing = { x: 110, y: 55, width: 180, height: 90 }
    const on = {
      x: ((thing.x - window.x) * image.width) / window.width,
      y: ((thing.y - window.y) * image.height) / window.height,
      width: (thing.width * image.width) / window.width,
      height: (thing.height * image.height) / window.height,
    }
    // Saved on the picture before its edges were cut, where the thing stands there.
    const whole = gameWindow({ ...take, trim: null }, image)
    const before = {
      x: ((thing.x - whole.x) * image.width) / whole.width,
      y: ((thing.y - whole.y) * image.height) / whole.height,
      width: (thing.width * image.width) / whole.width,
      height: (thing.height * image.height) / whole.height,
      of: image,
    }
    expect(boxNow(before, image, take)).toEqual(on)
    const corner = (x: number, y: number, size: typeof image): [number, number] => [
      x / size.width,
      y / size.height,
    ]
    const shape = [
      corner(before.x, before.y, image),
      corner(before.x + before.width, before.y, image),
      corner(before.x + before.width, before.y + before.height, image),
    ]
    const moved = spotNow({ spot: [shape], of: image }, image, take)!.spot[0]!
    expect(moved[0]![0]).toBeCloseTo(on.x / image.width)
    expect(moved[0]![1]).toBeCloseTo(on.y / image.height)
    expect(moved[2]![0]).toBeCloseTo((on.x + on.width) / image.width)
    expect(moved[2]![1]).toBeCloseTo((on.y + on.height) / image.height)
    expect(markFromArea(on, image, take)).toEqual({
      x: thing.x - PATCH_FEATHER,
      y: thing.y - PATCH_FEATHER,
      width: thing.width + 2 * PATCH_FEATHER,
      height: thing.height + 2 * PATCH_FEATHER,
    })
  })
})
