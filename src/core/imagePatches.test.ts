import { chosenOf, NOT_KNOWN } from './lockRead'
import { describe, expect, it } from 'bun:test'
import {
  keptBox,
  checkPatchArea,
  type PatchArea,
  gamePatch,
  PATCH_GAME_MARGIN,
  ChoosePatchTakeBody,
  keepChanged,
  isWholeArea,
  wholeArea,
  MakePatchTakesBody,
  matchOutside,
  openSides,
  PatchTakeSchema,
  RemakePatchesBody,
  markFromArea,
  matchToTake,
  needTakePatches,
  PATCH_FEATHER,
  scaleArea,
  PatchBoardSchema,
  imageChosen,
  makeAgainOf,
  overlappingPatches,
  paintedEarlierOf,
  patchBoxesOverlap,
  planRemake,
  remakeCovered,
  setAsideQuestion,
  stackOf,
  choiceOn,
  layerPatch,
  carriesOf,
  onTopQuestion,
} from './imagePatches'
import type { AreaRow, PatchRow } from './images'
import type { Pixels } from './imagePixels'

/** A picture of one opaque colour. */
function plain(width: number, height: number, rgb: [number, number, number]): Pixels {
  const data = new Uint8Array(width * height * 4)
  for (let i = 0; i < data.length; i += 4) data.set([...rgb, 255], i)
  return { width, height, data }
}

const alphaAt = (p: Pixels, x: number, y: number) => p.data[(y * p.width + x) * 4 + 3]!

/** A fully transparent picture. */
const transparent = (width: number, height: number): Pixels => ({
  width,
  height,
  data: new Uint8Array(width * height * 4),
})

/** A copy of `src` with the box painted in `rgb`. */
function withBox(
  src: Pixels,
  box: { x: number; y: number; width: number; height: number },
  rgb: [number, number, number],
): Pixels {
  const data = src.data.slice()
  for (let y = box.y; y < box.y + box.height; y++) {
    for (let x = box.x; x < box.x + box.width; x++) data.set([...rgb, 255], (y * src.width + x) * 4)
  }
  return { width: src.width, height: src.height, data }
}

describe('keepChanged', () => {
  const grass: [number, number, number] = [60, 120, 40]
  const take = plain(200, 200, grass)
  const area = { x: 60, y: 60, width: 80, height: 80 }

  it('keeps nothing where the edit only drifted a little inside the mark: no rectangle shows', () => {
    const edited = withBox(take, area, [70, 130, 50])
    const patch = keepChanged(edited, take, area)
    for (let i = 3; i < patch.data.length; i += 4) expect(patch.data[i]).toBe(0)
  })

  it('keeps an added object whole where it grows past the mark, in the colours of the edit', () => {
    const edited = withBox(take, { x: 100, y: 90, width: 70, height: 30 }, [120, 80, 40])
    const patch = keepChanged(edited, take, area)
    expect(alphaAt(patch, 160, 105)).toBe(255)
    expect(alphaAt(patch, 110, 105)).toBe(255)
    const at = (105 * 200 + 160) * 4
    expect([...patch.data.subarray(at, at + 3)]).toEqual([120, 80, 40])
  })

  it('leaves what the edit did not change transparent, inside the mark and out', () => {
    const edited = withBox(take, { x: 100, y: 90, width: 70, height: 30 }, [120, 80, 40])
    const patch = keepChanged(edited, take, area)
    expect(alphaAt(patch, 70, 70)).toBe(0)
    expect(alphaAt(patch, 20, 20)).toBe(0)
  })

  it('keeps a part outside the mark that only a thin line of no change parts from what touches it', () => {
    // A head above the mark, its neck the same tone as what lies behind it, the body in the mark.
    const head = withBox(take, { x: 90, y: 30, width: 30, height: 26 }, [20, 20, 20])
    const edited = withBox(head, { x: 85, y: 66, width: 40, height: 50 }, [20, 20, 20])
    const patch = keepChanged(edited, take, area)
    expect(alphaAt(patch, 105, 90)).toBe(255)
    expect(alphaAt(patch, 105, 40)).toBe(255)
  })

  it('does not reach across a wider line of no change', () => {
    // 24 rows apart: more than a thin line.
    const head = withBox(take, { x: 90, y: 20, width: 30, height: 22 }, [20, 20, 20])
    const edited = withBox(head, { x: 85, y: 66, width: 40, height: 50 }, [20, 20, 20])
    const patch = keepChanged(edited, take, area)
    expect(alphaAt(patch, 105, 90)).toBe(255)
    expect(alphaAt(patch, 105, 28)).toBe(0)
  })

  it('does not let a trail of specks near the kept change chain it across the picture', () => {
    let edited = withBox(take, { x: 90, y: 90, width: 40, height: 30 }, [20, 20, 20])
    for (let x = 145; x < 195; x += 14)
      edited = withBox(edited, { x, y: 100, width: 5, height: 5 }, [255, 255, 255])
    const patch = keepChanged(edited, take, area)
    expect(alphaAt(patch, 105, 105)).toBe(255)
    expect(alphaAt(patch, 189, 102)).toBe(0)
  })

  it('leaves a change just outside the mark alone when nothing in the mark changed', () => {
    const edited = withBox(take, { x: 90, y: 30, width: 30, height: 24 }, [20, 20, 20])
    const patch = keepChanged(edited, take, area)
    expect(alphaAt(patch, 105, 40)).toBe(0)
  })

  it('leaves a change that does not touch the mark alone', () => {
    const edited = withBox(take, { x: 10, y: 160, width: 30, height: 30 }, [120, 80, 40])
    const patch = keepChanged(edited, take, area)
    expect(alphaAt(patch, 25, 175)).toBe(0)
  })

  it('takes a smaller change as asked for inside the mark than outside it', () => {
    // 20 levels lighter: above the bar inside the mark, below it outside
    const edited = withBox(take, { x: 80, y: 80, width: 100, height: 40 }, [80, 140, 60])
    const patch = keepChanged(edited, take, area)
    expect(alphaAt(patch, 100, 100)).toBe(255)
    expect(alphaAt(patch, 170, 100)).toBe(0)
  })

  it('leaves a speck alone', () => {
    const edited = withBox(take, { x: 100, y: 100, width: 2, height: 2 }, [255, 255, 255])
    const patch = keepChanged(edited, take, area)
    expect(alphaAt(patch, 100, 100)).toBe(0)
  })

  it('fades in over a soft edge round what it keeps', () => {
    const edited = withBox(take, { x: 80, y: 80, width: 40, height: 40 }, [120, 80, 40])
    const patch = keepChanged(edited, take, area)
    const ramp = Array.from({ length: 30 }, (_, i) => alphaAt(patch, 65 + i, 100))
    expect(ramp[0]).toBe(0)
    expect(ramp.at(-1)).toBe(255)
    expect(ramp).toEqual([...ramp].sort((a, b) => a - b))
    expect(ramp.some((a) => a > 60 && a < 200)).toBe(true)
  })

  it('stays whole to an edge of the picture itself, and fades out at a side that is only a window', () => {
    const edited = withBox(take, { x: 100, y: 90, width: 100, height: 30 }, [120, 80, 40])
    expect(alphaAt(keepChanged(edited, take, area), 199, 105)).toBe(255)
    const open = { left: false, right: true, top: false, bottom: false }
    const windowed = keepChanged(edited, take, area, open)
    expect(alphaAt(windowed, 199, 105)).toBe(0)
    expect(alphaAt(windowed, 150, 105)).toBe(255)
  })

  it('does not change the pictures it is given', () => {
    const edited = withBox(take, { x: 100, y: 90, width: 70, height: 30 }, [120, 80, 40])
    const before = [...edited.data]
    keepChanged(edited, take, area)
    expect([...edited.data]).toEqual(before)
    expect([...take.data]).toEqual([...plain(200, 200, grass).data])
  })
})

describe('matchOutside', () => {
  const take = plain(200, 200, [60, 120, 40])
  const area = { x: 60, y: 60, width: 80, height: 80 }

  it('takes the drift of the whole picture outside the mark away there, and leaves the mark alone', () => {
    // The model lightened everything by 40 and painted an object, partly outside the mark.
    const drifted = plain(200, 200, [100, 160, 80])
    const edited = withBox(drifted, { x: 100, y: 90, width: 70, height: 30 }, [200, 100, 50])
    const out = matchOutside(edited, take, area)
    expect(rgbAt(out, 20, 20)).toEqual([60, 120, 40])
    expect(rgbAt(out, 160, 105)).toEqual([160, 60, 10])
    expect(rgbAt(out, 100, 70)).toEqual([100, 160, 80])
  })

  it('leaves black and white as they are: a drift of the middle tones does not move them', () => {
    // A mid-tone picture with black lines and white highlights; the model darkened only the middle.
    const at = (x: number) => (x % 20 < 3 ? 0 : x % 20 > 17 ? 255 : 100)
    const lined = painted(200, 200, (x) => [at(x), at(x), at(x)])
    const darker = painted(200, 200, (x) => {
      const v = at(x) === 100 ? 60 : at(x)
      return [v, v, v]
    })
    const out = matchOutside(darker, lined, area)
    expect(rgbAt(out, 10, 10)).toEqual([100, 100, 100])
    expect(rgbAt(out, 1, 10)).toEqual([0, 0, 0])
    expect(rgbAt(out, 19, 10)).toEqual([255, 255, 255])
  })

  it('leaves a whole drift of the window kept as nothing once the mark is matched too', () => {
    const edited = plain(200, 200, [100, 160, 80])
    const patch = keepChanged(matchOutside(matchToTake(edited, take, area), take, area), take, area)
    for (let i = 3; i < patch.data.length; i += 4) expect(patch.data[i]).toBe(0)
  })
})

describe('openSides', () => {
  it('names the sides of a window that lie inside the picture', () => {
    const size = { width: 1024, height: 576 }
    expect(openSides({ x: 0, y: 100, width: 300, height: 476 }, size)).toEqual({
      left: false,
      right: true,
      top: true,
      bottom: false,
    })
    expect(openSides({ x: 0, y: 0, width: 1024, height: 576 }, size)).toEqual({
      left: false,
      right: false,
      top: false,
      bottom: false,
    })
  })
})

describe('checkPatchArea', () => {
  const size = { width: 1024, height: 576 }

  it('accepts an area inside the picture', () => {
    expect(checkPatchArea({ x: 0, y: 0, width: 1024, height: 576 }, size)).toBeNull()
  })

  it('refuses an area that leaves the picture', () => {
    expect(checkPatchArea({ x: 1000, y: 0, width: 25, height: 100 }, size)).toContain('inside')
    expect(checkPatchArea({ x: -1, y: 0, width: 25, height: 100 }, size)).toContain('inside')
    expect(checkPatchArea({ x: 0, y: 500, width: 25, height: 77 }, size)).toContain('inside')
  })

  it('refuses an area too small to patch', () => {
    expect(checkPatchArea({ x: 0, y: 0, width: 7, height: 100 }, size)).toContain('too small')
  })
})

describe('a whole-picture mark', () => {
  const size = { width: 1024, height: 576 }

  it('is the area over every pixel of the picture, and one that can be patched', () => {
    expect(wholeArea(size)).toEqual({ x: 0, y: 0, width: 1024, height: 576 })
    expect(checkPatchArea(wholeArea(size), size)).toBeNull()
  })

  it('is told apart from any area that leaves a side out', () => {
    expect(isWholeArea(wholeArea(size), size)).toBe(true)
    expect(isWholeArea({ x: 1, y: 0, width: 1023, height: 576 }, size)).toBe(false)
    expect(isWholeArea({ x: 0, y: 0, width: 1024, height: 575 }, size)).toBe(false)
    expect(isWholeArea(null, size)).toBe(false)
  })

  it('keeps only what the edit really changed, a slight drift of the rest left out', () => {
    const take = plain(200, 200, [60, 120, 40])
    const whole = wholeArea(take)
    // The model drifts every pixel a little, and paints one thing.
    const drifted = plain(200, 200, [68, 128, 48])
    const edited = withBox(drifted, { x: 80, y: 80, width: 40, height: 40 }, [200, 40, 40])
    const patch = keepChanged(
      matchOutside(matchToTake(edited, take, whole), take, whole),
      take,
      whole,
    )
    expect(alphaAt(patch, 100, 100)).toBe(255)
    expect(alphaAt(patch, 20, 20)).toBe(0)
    expect(alphaAt(patch, 199, 199)).toBe(0)
  })
})

/** A picture painted by a function of the pixel's place. */
function painted(
  width: number,
  height: number,
  at: (x: number, y: number) => [number, number, number],
): Pixels {
  const data = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) data.set([...at(x, y), 255], (y * width + x) * 4)
  }
  return { width, height, data }
}

const rgbAt = (p: Pixels, x: number, y: number) => [
  ...p.data.subarray((y * p.width + x) * 4, (y * p.width + x) * 4 + 3),
]

describe('matchToTake', () => {
  const area = { x: 50, y: 50, width: 100, height: 100 }
  const take = plain(200, 200, [100, 140, 60])

  it('corrects a small drift across the whole area, the middle too', () => {
    const edited = plain(200, 200, [110, 150, 70])
    const matched = matchToTake(edited, take, area)
    expect(rgbAt(matched, 100, 100)).toEqual([100, 140, 60])
    expect(rgbAt(matched, 51, 100)).toEqual([100, 140, 60])
  })

  it('corrects a drift of the whole picture across the area, even a big one', () => {
    const edited = plain(200, 200, [60, 100, 20])
    const matched = matchToTake(edited, take, area)
    expect(rgbAt(matched, 100, 100)).toEqual([100, 140, 60])
  })

  it('leaves the middle as painted when the instruction asked for a big difference', () => {
    const edited = painted(200, 200, (x, y) =>
      x >= 50 && x < 150 && y >= 50 && y < 150 ? [20, 30, 10] : [110, 150, 70],
    )
    const matched = matchToTake(edited, take, area)
    expect(rgbAt(matched, 100, 100)).toEqual([20, 30, 10])
    // The painting outside was 10 over the take, so the side is brought down by that much.
    expect(rgbAt(matched, 50, 100)[0]!).toBeLessThan(20)
    expect(rgbAt(matched, 90, 100)[0]!).toBeGreaterThan(rgbAt(matched, 50, 100)[0]!)
  })

  it('matches an area that is not square by its own sides', () => {
    const edited = plain(400, 100, [110, 150, 70])
    const matched = matchToTake(edited, plain(400, 100, [100, 140, 60]), {
      x: 50,
      y: 40,
      width: 300,
      height: 20,
    })
    expect(rgbAt(matched, 200, 50)).toEqual([100, 140, 60])
  })

  it('matches the sky part and the grass part of a side separately', () => {
    const horizon = (c: [number, number, number], d: [number, number, number]) =>
      painted(200, 200, (_x, y) => (y < 100 ? c : d))
    const horizonTake = horizon([100, 140, 200], [100, 140, 60])
    const horizonEdited = horizon([110, 150, 210], [90, 130, 50])
    const matched = matchToTake(horizonEdited, horizonTake, area)
    expect(rgbAt(matched, 51, 60)).toEqual([100, 140, 200])
    expect(rgbAt(matched, 51, 140)).toEqual([100, 140, 60])
    // Right at the horizon each part is still matched to what lies next to it.
    expect(rgbAt(matched, 51, 99)).toEqual([100, 140, 200])
    expect(rgbAt(matched, 51, 100)).toEqual([100, 140, 60])
  })

  it('does not streak the area with something the edit painted just outside one side', () => {
    const flat = plain(300, 300, [100, 140, 200])
    const object = (x0: number, w: number, x: number, y: number): [number, number, number] =>
      y >= 150 && y < 158 && x >= x0 && x < x0 + w ? [0, 20, 100] : [103, 143, 203]
    const bounds = { x: 50, y: 50, width: 200, height: 100 }
    // A narrow object and a wide one, painted in the strip below the area; the drift is +3.
    for (const w of [24, 60]) {
      const edited = painted(300, 300, (x, y) => object(130, w, x, y))
      const matched = matchToTake(edited, flat, bounds)
      for (const y of [149, 120, 80]) {
        for (const x of [100, 140, 200]) expect(rgbAt(matched, x, y)).toEqual([100, 140, 200])
      }
    }
  })

  it('does not streak the area with a wide or a soft-edged thing painted just outside (a gentle tail up to the drift limit is taken as drift)', () => {
    const flat = plain(300, 300, [100, 140, 200])
    const bounds = { x: 50, y: 50, width: 200, height: 100 }
    const wide = painted(300, 300, (x, y) =>
      y >= 150 && y < 158 && x >= 60 && x < 180 ? [0, 20, 100] : [103, 143, 203],
    )
    const soft = painted(300, 300, (x, y) => {
      const dim = y >= 150 && y < 158 ? Math.max(0, 1 - Math.abs(x - 150) / 60) : 0
      return [103 - 103 * dim, 143 - 120 * dim, 203 - 100 * dim]
    })
    for (const edited of [wide, soft]) {
      const matched = matchToTake(edited, flat, bounds)
      for (const y of [149, 120, 80]) {
        for (const x of [60, 100, 130, 154, 200, 240]) {
          for (const [i, v] of rgbAt(matched, x, y).entries()) {
            expect(Math.abs(v - [100, 140, 200][i]!)).toBeLessThanOrEqual(22)
          }
        }
      }
    }
  })

  it('still meets the take at the sides when objects painted just outside cover most of a side (the sky is still the drift)', () => {
    const flat = plain(300, 300, [100, 140, 150])
    const bounds = { x: 50, y: 50, width: 200, height: 100 }
    // The edit is paler by 85 in blue everywhere; dark birds of varied tone cover 60% of the strip around the area.
    const edited = painted(300, 300, (x, y) => {
      const ring =
        x >= 42 && x < 258 && y >= 42 && y < 158 && !(x >= 50 && x < 250 && y >= 50 && y < 150)
      const bird = ring && (x >= 50 && x < 250 ? x : y) % 20 < 12
      return bird ? [(x * 7) % 60, 20 + ((x * 3) % 40), 60 + ((x * 11) % 50)] : [103, 143, 235]
    })
    const matched = matchToTake(edited, flat, bounds)
    for (const x of [60, 80, 100, 120, 140, 160, 180, 200]) {
      for (const y of [149, 140, 100]) {
        for (const [i, v] of rgbAt(matched, x, y).entries()) {
          expect(Math.abs(v - [100, 140, 150][i]!)).toBeLessThanOrEqual(6)
        }
      }
    }
  })

  it('meets the take at the sides when objects of one dark tone cover more than half of the strip around the area', () => {
    const flat = plain(300, 300, [100, 140, 150])
    const bounds = { x: 50, y: 50, width: 200, height: 100 }
    const edited = painted(300, 300, (x, y) => {
      const ring =
        x >= 42 && x < 258 && y >= 42 && y < 158 && !(x >= 50 && x < 250 && y >= 50 && y < 150)
      return ring && (x >= 50 && x < 250 ? x : y) % 20 < 12 ? [10, 10, 15] : [103, 143, 235]
    })
    const matched = matchToTake(edited, flat, bounds)
    for (const [x, y] of [
      [60, 149],
      [100, 100],
      [140, 149],
      [51, 100],
      [248, 60],
      [200, 51],
    ] as const) {
      for (const [i, v] of rgbAt(matched, x, y).entries()) {
        expect(Math.abs(v - [100, 140, 150][i]!)).toBeLessThanOrEqual(6)
      }
    }
  })

  it('meets the take at the sides when objects of one dark tone cover most (85%) of the strip around the area', () => {
    const flat = plain(300, 300, [100, 140, 150])
    const bounds = { x: 50, y: 50, width: 200, height: 100 }
    const edited = painted(300, 300, (x, y) => {
      const ring =
        x >= 42 && x < 258 && y >= 42 && y < 158 && !(x >= 50 && x < 250 && y >= 50 && y < 150)
      return ring && (x >= 50 && x < 250 ? x : y) % 20 < 17 ? [10, 10, 15] : [103, 143, 235]
    })
    const matched = matchToTake(edited, flat, bounds)
    for (const [x, y] of [
      [60, 149],
      [100, 100],
      [140, 149],
      [51, 100],
      [248, 60],
      [200, 51],
    ] as const) {
      for (const [i, v] of rgbAt(matched, x, y).entries()) {
        expect(Math.abs(v - [100, 140, 150][i]!)).toBeLessThanOrEqual(6)
      }
    }
  })

  it('meets the take at the sides when the edit shifted the sky far while the rest of the picture stayed the same', () => {
    const flat = plain(300, 300, [100, 140, 150])
    const bounds = { x: 50, y: 20, width: 150, height: 60 }
    // Sky above y=100 is paler by (22, 48, 60) in the edit; the house below is unchanged; dark birds cover a share of the strip.
    for (const share of [0, 3, 6]) {
      const edited = painted(300, 300, (x, y) => {
        if (y >= 100) return [100, 140, 150]
        const ring =
          x >= 42 && x < 208 && y >= 12 && y < 88 && !(x >= 50 && x < 200 && y >= 20 && y < 80)
        return ring && (x >= 50 && x < 200 ? x : y) % 10 < share ? [10, 10, 15] : [122, 188, 210]
      })
      const matched = matchToTake(edited, flat, bounds)
      for (const [x, y] of [
        [60, 79],
        [100, 50],
        [140, 79],
        [51, 50],
        [198, 40],
        [120, 21],
      ] as const) {
        for (const [i, v] of rgbAt(matched, x, y).entries()) {
          expect(Math.abs(v - [100, 140, 150][i]!)).toBeLessThanOrEqual(6)
        }
      }
    }
  })

  it('is not held back by a few blended places or a thin stripe the edit left alone, in a sky shifted far', () => {
    const flat = plain(300, 300, [100, 140, 150])
    const bounds = { x: 50, y: 20, width: 150, height: 60 }
    const sky: [number, number, number] = [122, 188, 210]
    const cases: ((x: number, y: number) => [number, number, number])[] = [
      // 3x3 dark birds, partly across the strip's depth, so some places average sky and bird.
      (x, y) => (x % 17 < 3 && y % 11 < 3 && y >= 12 && y < 88 ? [10, 10, 15] : sky),
      // A 3 px column the edit left as it was, in the top strip.
      (x, y) => (x >= 100 && x < 103 && y >= 12 && y < 20 ? [100, 140, 150] : sky),
    ]
    for (const at of cases) {
      const edited = painted(300, 300, (x, y) => (y >= 100 ? [100, 140, 150] : at(x, y)))
      const matched = matchToTake(edited, flat, bounds)
      for (const [x, y] of [
        [60, 79],
        [140, 79],
        [51, 50],
        [198, 40],
      ] as const) {
        for (const [i, v] of rgbAt(matched, x, y).entries()) {
          expect(Math.abs(v - [100, 140, 150][i]!)).toBeLessThanOrEqual(10)
        }
      }
    }
  })

  it('meets the take at every side when the drift changes gradually across the area', () => {
    const flat = plain(300, 300, [100, 140, 150])
    const bounds = { x: 50, y: 50, width: 200, height: 100 }
    const edited = painted(300, 300, (x) => [100, 140, 150 + Math.round(x / 5)])
    const matched = matchToTake(edited, flat, bounds)
    for (const [x, y] of [
      [51, 100],
      [248, 100],
      [240, 149],
      [60, 51],
      [150, 100],
    ] as const) {
      expect(Math.abs(rgbAt(matched, x, y)[2]! - 150)).toBeLessThanOrEqual(6)
    }
  })

  it('does not look past a side on the picture edge, and matches the other sides', () => {
    const edge = { x: 0, y: 50, width: 100, height: 100 }
    const edited = plain(200, 200, [110, 150, 70])
    const matched = matchToTake(edited, take, edge)
    expect(rgbAt(matched, 0, 100)).toEqual([100, 140, 60])
  })

  it('keeps an area with nothing around it as painted', () => {
    const edited = plain(64, 64, [110, 150, 70])
    const matched = matchToTake(edited, plain(64, 64, [0, 0, 0]), {
      x: 0,
      y: 0,
      width: 64,
      height: 64,
    })
    expect(rgbAt(matched, 30, 30)).toEqual([110, 150, 70])
  })

  it('matches a very small area without error', () => {
    const edited = plain(200, 200, [110, 150, 70])
    const matched = matchToTake(edited, take, { x: 90, y: 90, width: 8, height: 8 })
    expect(rgbAt(matched, 93, 93)).toEqual([100, 140, 60])
  })

  it('does not change the edited picture it was given', () => {
    const edited = plain(200, 200, [110, 150, 70])
    matchToTake(edited, take, area)
    expect(rgbAt(edited, 100, 100)).toEqual([110, 150, 70])
  })
})

describe('the patch board and what is asked of it', () => {
  it('reads a board with a choice per image take', () => {
    const board = {
      next: 3,
      takes: [
        { n: 1, base: 3, seed: 5, words: 'no door', area: { x: 1, y: 2, width: 30, height: 40 } },
      ],
      chosen: { '3': 1 },
    }
    expect(PatchBoardSchema.parse(board).takes[0]!.seen).toBe(false)
    expect(PatchBoardSchema.parse(board).chosen).toEqual({ '3': 1 })
  })

  it("keeps what is in the game and the look of a take's game version", () => {
    const board = PatchBoardSchema.parse({
      takes: [
        {
          n: 1,
          base: 3,
          seed: 1,
          words: 'w',
          area: { x: 0, y: 0, width: 9, height: 9 },
          look: 'k',
        },
      ],
      chosen: { '3': 1 },
      inGame: { '3': 1 },
    })
    expect(board.takes[0]!.look).toBe('k')
    expect(board.inGame).toEqual({ '3': 1 })
  })

  it('starts empty', () => {
    expect(PatchBoardSchema.parse({})).toEqual({ next: 1, takes: [], chosen: {}, inGame: {} })
  })

  it('asks for one to ten new takes of an area, or a failed take again', () => {
    const area = { x: 0, y: 0, width: 20, height: 20 }
    expect(MakePatchTakesBody.safeParse({ count: 2, area }).success).toBe(true)
    expect(MakePatchTakesBody.safeParse({ count: 10, area }).success).toBe(true)
    expect(MakePatchTakesBody.safeParse({ count: 11, area }).success).toBe(false)
    expect(RemakePatchesBody.safeParse({ count: 10, marks: {} }).success).toBe(true)
    expect(RemakePatchesBody.safeParse({ count: 11, marks: {} }).success).toBe(false)
    expect(MakePatchTakesBody.safeParse({ count: 0, area }).success).toBe(false)
    expect(MakePatchTakesBody.safeParse({ retry: 4 }).success).toBe(true)
    expect(MakePatchTakesBody.safeParse({ count: 2, area, model: 'qwen-edit' }).success).toBe(true)
    expect(MakePatchTakesBody.safeParse({ count: 2, area, model: 'z-image-turbo' }).success).toBe(
      false,
    )
    expect(RemakePatchesBody.safeParse({ count: 2, marks: {}, model: 'klein' }).success).toBe(true)
    expect(RemakePatchesBody.safeParse({ count: 2, marks: {}, model: 'nope' }).success).toBe(false)
    expect(
      PatchTakeSchema.parse({ n: 1, base: 1, seed: 1, words: 'w', area, model: 'qwen-edit' }).model,
    ).toBe('qwen-edit')
    expect(
      PatchTakeSchema.parse({ n: 1, base: 1, seed: 1, words: 'w', area }).model,
    ).toBeUndefined()
    expect(MakePatchTakesBody.safeParse({ count: 2 }).success).toBe(false)
  })

  it('chooses a take by its number', () => {
    expect(ChoosePatchTakeBody.safeParse({ n: 2 }).success).toBe(true)
    expect(ChoosePatchTakeBody.safeParse({ n: 0 }).success).toBe(false)
  })
})

describe('the mark a named area gives a patch', () => {
  const size = { width: 320, height: 200 }
  it('grows the area by the feather on every side', () => {
    expect(
      markFromArea({ x: 100, y: 80, width: 50, height: 40 }, size, { ...size, trim: null }),
    ).toEqual({
      x: 100 - PATCH_FEATHER,
      y: 80 - PATCH_FEATHER,
      width: 50 + 2 * PATCH_FEATHER,
      height: 40 + 2 * PATCH_FEATHER,
    })
  })
  it('is in the same place on a picture written larger than the game’s pixels', () => {
    const box = { x: 600, y: 300, width: 200, height: 100 }
    const take = { width: 1920, height: 1088, trim: null }
    const inGame = markFromArea(box, { width: 1920, height: 1080 }, take)
    expect(markFromArea(box, { width: 3840, height: 2160 }, take)).toEqual(inGame)
  })
  it('stops at the picture’s edges', () => {
    expect(
      markFromArea({ x: 0, y: 150, width: 300, height: 50 }, size, { ...size, trim: null }),
    ).toEqual({
      x: 0,
      y: 150 - PATCH_FEATHER,
      width: 320,
      height: 50 + PATCH_FEATHER,
    })
  })
  it('is large enough to make even from a very small area', () => {
    const mark = markFromArea({ x: 100, y: 100, width: 4, height: 4 }, size, {
      ...size,
      trim: null,
    })!
    expect(checkPatchArea(mark, size)).toBeNull()
  })
  it('reaches further on a take painted larger than 1024, in step with it', () => {
    const take = { width: 1920, height: 1200, trim: null }
    const margin = (PATCH_FEATHER * 1920) / 1024
    expect(markFromArea({ x: 100, y: 80, width: 50, height: 40 }, size, take)).toEqual({
      x: 600 - margin,
      y: 480 - margin,
      width: 300 + 2 * margin,
      height: 240 + 2 * margin,
    })
  })
  it('scales the area to a take of another size first', () => {
    expect(
      markFromArea({ x: 10, y: 10, width: 20, height: 20 }, size, {
        width: 640,
        height: 400,
        trim: null,
      }),
    ).toEqual({ x: 0, y: 0, width: 20 * 2 + 20 + PATCH_FEATHER, height: 40 + 20 + PATCH_FEATHER })
  })
})

describe('a mark in another take’s pixels', () => {
  const small = { width: 1024, height: 640 }
  const large = { width: 1920, height: 1200 }
  it('is scaled with the picture', () => {
    expect(scaleArea({ x: 64, y: 32, width: 256, height: 128 }, small, large)).toEqual({
      x: 120,
      y: 60,
      width: 480,
      height: 240,
    })
  })
  it('stays inside the picture it is brought to', () => {
    expect(
      scaleArea({ x: 0, y: 0, width: 1024, height: 640 }, small, { ...small, width: 1008 }),
    ).toEqual({ x: 0, y: 0, width: 1008, height: 640 })
  })
  it('is left alone between pictures of one size', () => {
    const area = { x: 3, y: 5, width: 7, height: 9 }
    expect(scaleArea(area, small, small)).toEqual(area)
  })
})

describe('gamePatch', () => {
  const look = {
    colours: {
      kind: 'palette' as const,
      palette: [
        [0, 0, 0],
        [255, 255, 255],
      ] as [number, number, number][],
    },
    dithering: 'patterned' as const,
  }
  const size = { width: 64, height: 64 }
  const base = plain(128, 128, [0, 0, 0])
  const paint = (area: { x: number; y: number; width: number; height: number }) =>
    withBox(transparent(128, 128), area, [255, 255, 255])

  it('keeps only the dots that differ, each fully solid or fully transparent, in palette colours', () => {
    const out = gamePatch(base, paint({ x: 32, y: 32, width: 64, height: 64 }), look, size)
    expect(out.width).toBe(64)
    let solid = 0
    for (let i = 0; i < out.data.length; i += 4) {
      const a = out.data[i + 3]!
      expect(a === 0 || a === 255).toBe(true)
      if (a === 255) {
        solid++
        expect([0, 255]).toContain(out.data[i]!)
        expect(out.data[i]).toBe(out.data[i + 1]!)
      }
    }
    expect(solid).toBeGreaterThan(0)
    expect(solid).toBeLessThan(64 * 64)
  })

  it('is transparent where the area leaves the image alone', () => {
    const out = gamePatch(base, paint({ x: 32, y: 32, width: 64, height: 64 }), look, size)
    expect(alphaAt(out, 2, 2)).toBe(0)
  })

  it('stays near the patch also when nothing is upscaled and the dithering carries it on', () => {
    const grey = plain(128, 128, [128, 128, 128])
    const scattered = { ...look, dithering: 'scattered' as const }
    const out = gamePatch(grey, paint({ x: 8, y: 8, width: 16, height: 16 }), scattered, size)
    // the patch is 4 to 12 in the game's picture
    for (let y = 0; y < 64; y++) {
      for (let x = 0; x < 64; x++) {
        if (x >= 12 + PATCH_GAME_MARGIN || y >= 12 + PATCH_GAME_MARGIN) {
          expect(alphaAt(out, x, y)).toBe(0)
        }
      }
    }
  })

  it('shows no change when the area lies outside what the game shows', () => {
    // a wide take cropped to a square: the sides are cut off
    const wide = plain(256, 128, [0, 0, 0])
    const edge = withBox(
      transparent(256, 128),
      { x: 0, y: 0, width: 32, height: 128 },
      [255, 255, 255],
    )
    const out = gamePatch(wide, edge, look, size)
    expect([...out.data].filter((_, i) => i % 4 === 3 && out.data[i] !== 0)).toEqual([])
  })
})

describe('gamePatch of an upscaled take', () => {
  const look = { colours: { kind: 'full' as const }, dithering: 'flat' as const }
  const size = { width: 256, height: 256 }
  const take = plain(128, 128, [0, 0, 0])
  const patch = withBox(transparent(128, 128), { x: 40, y: 40, width: 16, height: 16 }, [200, 0, 0])
  // what an upscaler gives: the painted take, here with a faint change far from the patch too
  const painted = withBox(
    withBox(plain(256, 256, [0, 0, 0]), { x: 80, y: 80, width: 32, height: 32 }, [200, 0, 0]),
    { x: 200, y: 200, width: 8, height: 8 },
    [3, 3, 3],
  )
  const out = gamePatch(take, patch, look, size, { take: plain(256, 256, [0, 0, 0]), painted })

  it('keeps what differs at and just round the patch', () => {
    expect(alphaAt(out, 96, 96)).toBe(255)
    expect(out.width).toBe(256)
  })

  it('is transparent away from the patch, however the upscaler spread the change', () => {
    expect(alphaAt(out, 204, 204)).toBe(0)
  })

  it('reaches a few dots past the patch’s edge and no further', () => {
    const spread = withBox(
      plain(256, 256, [0, 0, 0]),
      { x: 0, y: 0, width: 256, height: 256 },
      [9, 9, 9],
    )
    const all = gamePatch(take, patch, look, size, {
      take: plain(256, 256, [0, 0, 0]),
      painted: spread,
    })
    // the patch is 80 to 112 in the game's picture
    expect(alphaAt(all, 80 - PATCH_GAME_MARGIN, 96)).toBe(255)
    expect(alphaAt(all, 79 - PATCH_GAME_MARGIN, 96)).toBe(0)
    expect(alphaAt(all, 111 + PATCH_GAME_MARGIN, 96)).toBe(255)
    expect(alphaAt(all, 112 + PATCH_GAME_MARGIN, 96)).toBe(0)
  })
})

describe('patches set aside', () => {
  const patch = (title: string, chosenOn: number[], chosenOnGone = false): PatchRow => ({
    id: title.toLowerCase().replace(/ /g, '-'),
    title,
    description: '',
    words: '',
    changed: false,
    gameChanged: false,
    gameWas: null,
    chosenOn,
    chosenOnGone,
    chosenArea: chosenOf(true, null),
  })
  const bread = patch('Bread taken', [2])
  const door = patch('Door open', [1, 2])
  const lamp = patch('Lamp lit', [1])
  const well = patch('Well covered', [])
  const row = (chosenTake: number | null, ...patches: PatchRow[]) => ({
    chosen: chosenOf(true, chosenTake),
    patches,
    areas: [] as AreaRow[],
  })

  describe('makeAgainOf', () => {
    it('is the patches chosen on another take only, in the game’s order', () => {
      expect(makeAgainOf(row(4, bread, well, lamp)).map((p) => p.title)).toEqual([
        'Bread taken',
        'Lamp lit',
      ])
    })
    it('leaves out a patch chosen on the take in the game too', () => {
      expect(makeAgainOf(row(2, bread, door, lamp)).map((p) => p.title)).toEqual(['Lamp lit'])
    })
    it('keeps a patch whose only choice is on a dropped take, and with no take chosen', () => {
      const gone = patch('Gone', [], true)
      expect(makeAgainOf(row(4, gone, well)).map((p) => p.title)).toEqual(['Gone'])
      expect(makeAgainOf(row(null, bread)).map((p) => p.title)).toEqual(['Bread taken'])
    })
  })

  describe('the patches painted on an earlier take (as-v0bh)', () => {
    const old = (p: PatchRow, from: number): PatchRow => ({ ...p, paintedEarlier: from })
    const none = { takes: [], making: [], failed: [] }
    const ids = (patches: readonly { id: string }[]) => patches.map((p) => p.id)

    it('are those the row marks, but not one that needs making again anyway', () => {
      expect(
        paintedEarlierOf(row(2, old(bread, 1), old(lamp, 1), door)).map((p) => p.title),
      ).toEqual(['Bread taken'])
      expect(paintedEarlierOf({ ...row(2, old(bread, 1)), chosen: NOT_KNOWN })).toEqual([])
    })

    it('does not have a press cover a patch to make again that has a carried take here', () => {
      const work = [{ id: lamp.id, ...none, takes: [{ n: 2, carried: true }] }] as never
      expect(remakeCovered(row(2, lamp), work)).toEqual([])
    })

    it('are covered by a press while they have no new take, nothing being made or failed', () => {
      const image = row(2, lamp, old(bread, 1))
      const carried = { n: 2, carried: true }
      const work = (w: object) => [{ id: bread.id, ...none, ...w }] as never
      expect(ids(remakeCovered(image, work({ takes: [carried] })))).toEqual([lamp.id, bread.id])
      expect(ids(remakeCovered(image, work({ takes: [carried, { n: 3 }] })))).toEqual([lamp.id])
      expect(ids(remakeCovered(image, work({ making: [{}] })))).toEqual([lamp.id])
      expect(ids(remakeCovered(image, work({ failed: [{}] })))).toEqual([lamp.id])
    })
  })

  describe('imageChosen', () => {
    const read = { chosen: chosenOf(true, 2) }
    it('is not known when the list row does not know, whatever the views say', () => {
      expect(imageChosen({ chosen: NOT_KNOWN })).toEqual(NOT_KNOWN)
      expect(imageChosen({ chosen: NOT_KNOWN }, read)).toEqual(NOT_KNOWN)
    })
    it('is not known when any view found the lock unreadable, though the row is older', () => {
      expect(imageChosen(row(2), read, { chosen: NOT_KNOWN })).toEqual(NOT_KNOWN)
    })
    it('is the row’s for views not loaded or in error, and for views that read the lock', () => {
      expect(imageChosen(row(2))).toEqual(chosenOf(true, 2))
      expect(imageChosen(row(null), undefined, null, { ok: false }, read)).toEqual(
        chosenOf(true, null),
      )
    })
  })

  describe('makeAgainOf while the lock is unread', () => {
    it('lists nothing, whatever the patches say', () => {
      expect(makeAgainOf({ ...row(null, bread), chosen: NOT_KNOWN })).toEqual([])
    })
  })

  describe('setAsideQuestion', () => {
    it('asks nothing when the take in the game has no chosen patches', () => {
      expect(setAsideQuestion(row(4, bread, well), { kind: 'choose', n: 2 })).toBeNull()
      expect(setAsideQuestion(row(null, bread), { kind: 'choose', n: 2 })).toBeNull()
      expect(setAsideQuestion(row(4, well), { kind: 'unchoose' })).toBeNull()
    })
    it('names the patches that leave, in the game’s order', () => {
      expect(setAsideQuestion(row(2, bread, well, door), { kind: 'choose', n: 4 })).toEqual({
        from: 2,
        leaving: ['Bread taken', 'Door open'],
        to: 4,
        returning: [],
        leavingAreas: [],
        returningAreas: 0,
      })
    })
    it('names what comes back on the take chosen', () => {
      expect(setAsideQuestion(row(2, bread, door, lamp), { kind: 'choose', n: 1 })).toEqual({
        from: 2,
        leaving: ['Bread taken'],
        to: 1,
        returning: ['Door open', 'Lamp lit'],
        leavingAreas: [],
        returningAreas: 0,
      })
    })
    it('asks nothing when what leaves comes back on the new take', () => {
      expect(setAsideQuestion(row(2, door), { kind: 'choose', n: 1 })).toBeNull()
    })
    it('asks the same on Un-choose, with nothing coming back', () => {
      expect(setAsideQuestion(row(2, bread, door, lamp), { kind: 'unchoose' })).toEqual({
        from: 2,
        leaving: ['Bread taken', 'Door open'],
        to: null,
        returning: [],
        leavingAreas: [],
        returningAreas: 0,
      })
    })
    it('leaves a patch out of the Drop question when it is chosen on the take in the game too', () => {
      expect(
        setAsideQuestion(row(4, patch('Bread taken', [2, 4])), { kind: 'drop', n: 2 }),
      ).toBeNull()
    })
    it('asks on Drop about the patches set aside on that take only', () => {
      expect(setAsideQuestion(row(4, bread, door, lamp), { kind: 'drop', n: 2 })).toEqual({
        from: 2,
        leaving: ['Bread taken', 'Door open'],
        to: null,
        returning: [],
        leavingAreas: [],
        returningAreas: 0,
      })
      expect(setAsideQuestion(row(4, bread, well), { kind: 'drop', n: 3 })).toBeNull()
    })
  })
})

describe('overlapping chosen patches', () => {
  const box = (x: number, y: number, width = 10, height = 10) => ({ x, y, width, height })
  const patch = (title: string, area: PatchArea | null): PatchRow => ({
    id: title.toLowerCase().replace(/ /g, '-'),
    title,
    description: '',
    words: '',
    changed: false,
    gameChanged: false,
    gameWas: null,
    chosenOn: [],
    chosenOnGone: false,
    chosenArea: chosenOf(true, area),
  })

  it('counts areas that share a dot, even only at a corner', () => {
    expect(patchBoxesOverlap(box(0, 0), box(9, 9))).toBe(true)
    expect(patchBoxesOverlap(box(0, 0, 100, 100), box(40, 40))).toBe(true)
  })
  it('does not count areas that only share a border, or lie apart', () => {
    expect(patchBoxesOverlap(box(0, 0), box(10, 0))).toBe(false)
    expect(patchBoxesOverlap(box(0, 0), box(10, 10))).toBe(false)
    expect(patchBoxesOverlap(box(0, 0), box(50, 50))).toBe(false)
  })
  it('lists each pair once in the game’s order, earlier patch first', () => {
    const a = patch('A', box(0, 0))
    const b = patch('B', box(5, 5))
    const c = patch('C', box(8, 8))
    const d = patch('D', box(80, 80))
    expect(overlappingPatches([a, b, d, c]).map((pair) => pair.map((p) => p.title))).toEqual([
      ['A', 'B'],
      ['A', 'C'],
      ['B', 'C'],
    ])
  })
  it('ignores a patch with no chosen area on the take in the game', () => {
    expect(overlappingPatches([patch('A', box(0, 0)), patch('B', null)])).toEqual([])
  })
})

describe('remakeCovered', () => {
  const row = (chosenTake: number | null, patches: Partial<PatchRow>[]) => ({
    chosen: chosenOf(true, chosenTake),
    patches: patches.map((p) => ({ chosenOn: [], chosenOnGone: false, ...p }) as PatchRow),
  })
  const idle = (id: string) => ({ id, takes: [], making: [], failed: [] })

  it('covers a "Make again" patch with no takes on the take in the game', () => {
    const r = row(2, [{ id: 'a', chosenOn: [1] }, { id: 'b' }])
    expect(remakeCovered(r, [idle('a'), idle('b')]).map((p) => p.id)).toEqual(['a'])
  })

  it('leaves out a patch that has takes, takes being made, or a failed take', () => {
    const r = row(2, [
      { id: 'a', chosenOn: [1] },
      { id: 'b', chosenOn: [1] },
      { id: 'c', chosenOn: [1] },
      { id: 'd', chosenOn: [1] },
    ])
    const work = [
      { id: 'a', takes: [{}], making: [], failed: [] },
      { id: 'b', takes: [], making: [{}], failed: [] },
      { id: 'c', takes: [], making: [], failed: [{}] },
      idle('d'),
    ] as never
    expect(remakeCovered(r, work).map((p) => p.id)).toEqual(['d'])
  })

  it('covers nothing when no take of the image is chosen', () => {
    expect(remakeCovered(row(null, [{ id: 'a', chosenOn: [1] }]), [idle('a')])).toEqual([])
  })
})

describe('planRemake', () => {
  const image = { width: 640, height: 400 }
  const take = { width: 1024, height: 640, trim: null }
  const mark = { x: 10, y: 10, width: 100, height: 100 }
  const earlier = { x: 200, y: 200, width: 80, height: 80 }
  const base = { title: 'Bread taken', mark: null, tie: null, earlier: null }

  it('uses the mark the person drew first', () => {
    const tie = { title: 'Loaf', box: { x: 0, y: 0, width: 50, height: 50 } }
    const plan = planRemake([{ ...base, id: 'a', mark, tie, earlier }], image, take)
    expect(plan.make).toEqual([{ id: 'a', title: 'Bread taken', area: mark }])
  })

  it('then the place its named area has now', () => {
    const box = { x: 100, y: 100, width: 100, height: 100 }
    const plan = planRemake(
      [{ ...base, id: 'a', tie: { title: 'Loaf', box }, earlier }],
      image,
      take,
    )
    expect(plan.make[0]!.area).toEqual(markFromArea(box, image, take)!)
  })

  it('then the area the patch was chosen with, also for an area with no place', () => {
    const plan = planRemake(
      [{ ...base, id: 'a', tie: { title: 'Loaf', box: null }, earlier }],
      image,
      take,
    )
    expect(plan.make[0]!.area).toEqual(earlier)
  })

  it('names a patch with nothing to go on and makes the others', () => {
    const plan = planRemake(
      [
        { ...base, id: 'a' },
        { ...base, id: 'b', title: 'Lamp lit', earlier },
      ],
      image,
      take,
    )
    expect(plan.leftOut).toEqual([{ id: 'a', title: 'Bread taken' }])
    expect(plan.make.map((m) => m.id)).toEqual(['b'])
  })

  it('ignores a mark that does not fit the picture', () => {
    const bad = { x: 1000, y: 0, width: 100, height: 100 }
    const plan = planRemake([{ ...base, id: 'a', mark: bad, earlier }], image, take)
    expect(plan.make[0]!.area).toEqual(earlier)
  })
})

describe('named areas set aside', () => {
  const box = { x: 1, y: 1, width: 10, height: 10 }
  const area = (title: string, ...takes: number[]): AreaRow => ({
    id: title.toLowerCase().replace(/ /g, '-'),
    title,
    placed: false,
    box: null,
    boxes: Object.fromEntries(takes.map((n) => [n, box])),
    elsewhere: [],
    elsewhereGone: false,
  })
  const well = area('Well', 2)
  const gate = area('Gate', 1, 2)
  const bell = area('Bell', 1)
  const none = area('Notice')
  const row = (chosenTake: number | null, areas: AreaRow[], patches: PatchRow[] = []) => ({
    chosen: chosenOf(true, chosenTake),
    patches,
    areas,
  })

  it('asks nothing when the take in the game has no placed areas', () => {
    expect(setAsideQuestion(row(4, [well, none]), { kind: 'choose', n: 2 })).toBeNull()
    expect(setAsideQuestion(row(null, [well]), { kind: 'choose', n: 2 })).toBeNull()
    expect(setAsideQuestion(row(4, [none]), { kind: 'unchoose' })).toBeNull()
  })
  it('names the areas that leave, in the game’s order, and counts those that come back', () => {
    expect(setAsideQuestion(row(2, [well, none, gate, bell]), { kind: 'choose', n: 4 })).toEqual({
      from: 2,
      leaving: [],
      to: 4,
      returning: [],
      leavingAreas: ['Well', 'Gate'],
      returningAreas: 0,
    })
    expect(setAsideQuestion(row(2, [well, gate, bell]), { kind: 'choose', n: 1 })).toEqual({
      from: 2,
      leaving: [],
      to: 1,
      returning: [],
      leavingAreas: ['Well'],
      returningAreas: 2,
    })
  })
  it('asks nothing when every area that leaves has a box on the new take too', () => {
    expect(setAsideQuestion(row(2, [gate]), { kind: 'choose', n: 1 })).toBeNull()
  })
  it('asks on Un-choose with nothing coming back', () => {
    expect(setAsideQuestion(row(2, [well, bell]), { kind: 'unchoose' })).toMatchObject({
      from: 2,
      to: null,
      leavingAreas: ['Well'],
      returningAreas: 0,
    })
  })
  it('asks on Drop about the areas set aside on that take only', () => {
    expect(setAsideQuestion(row(4, [well, gate, bell]), { kind: 'drop', n: 2 })).toMatchObject({
      from: 2,
      leavingAreas: ['Well', 'Gate'],
    })
    expect(setAsideQuestion(row(4, [well]), { kind: 'drop', n: 3 })).toBeNull()
    // An area the take in the game has a box for is not set aside by dropping another take.
    expect(setAsideQuestion(row(4, [area('Well', 2, 4)]), { kind: 'drop', n: 2 })).toBeNull()
  })
  it('puts patches and areas in one question', () => {
    const bread: PatchRow = {
      id: 'bread',
      title: 'Bread taken',
      description: '',
      words: '',
      changed: false,
      gameChanged: false,
      gameWas: null,
      chosenOn: [2],
      chosenOnGone: false,
      chosenArea: chosenOf(true, null),
    }
    expect(setAsideQuestion(row(2, [well], [bread]), { kind: 'choose', n: 4 })).toEqual({
      from: 2,
      leaving: ['Bread taken'],
      to: 4,
      returning: [],
      leavingAreas: ['Well'],
      returningAreas: 0,
    })
    // Areas alone ask when only patches would come back.
    expect(setAsideQuestion(row(2, [well], [bread]), { kind: 'unchoose' })).toMatchObject({
      leaving: ['Bread taken'],
      leavingAreas: ['Well'],
    })
  })
})

describe('keptBox', () => {
  const blank = (width: number, height: number): Pixels => ({
    width,
    height,
    data: new Uint8Array(width * height * 4),
  })
  const put = (p: Pixels, x: number, y: number, alpha: number) => {
    p.data[(y * p.width + x) * 4 + 3] = alpha
  }

  it('is none for a picture with nothing visible', () => {
    expect(keptBox(blank(8, 6))).toBeNull()
  })

  it('is the box round every pixel with any alpha, soft edges included', () => {
    const p = blank(10, 8)
    put(p, 2, 3, 255)
    put(p, 6, 5, 1)
    expect(keptBox(p)).toEqual({ x: 2, y: 3, width: 5, height: 3 })
  })

  it('is one pixel for one pixel', () => {
    const p = blank(4, 4)
    put(p, 3, 0, 9)
    expect(keptBox(p)).toEqual({ x: 3, y: 0, width: 1, height: 1 })
  })
})

describe('stackOf: what a patch lies on top of', () => {
  const list = [
    { id: 'vines', title: 'Vines cut' },
    { id: 'stick', title: 'Stick', over: 'vines' },
    { id: 'snare', title: 'Snare', over: 'stick' },
    { id: 'rope', title: 'Rope', over: 'rope' },
    { id: 'a', title: 'A', over: 'b' },
    { id: 'b', title: 'B', over: 'a' },
    { id: 'lost', title: 'Lost', over: 'ghost' },
  ]
  it('is empty for a patch straight on the image', () => {
    expect(stackOf(list, 'vines')).toEqual({ ok: true, under: [] })
  })
  it('lists what lies underneath, bottom first, at any depth', () => {
    expect(stackOf(list, 'stick')).toEqual({ ok: true, under: [list[0]!] })
    expect(stackOf(list, 'snare')).toEqual({ ok: true, under: [list[0]!, list[1]!] })
  })
  it('says exactly what is wrong when the ask cannot be followed', () => {
    const fix = ' Fix the game’s list, then Refresh from the game.'
    expect(stackOf(list, 'lost')).toEqual({
      ok: false,
      kind: 'unknown',
      text:
        'The game asks for this on top of “ghost”, which is not one of this image’s patches.' + fix,
      rowText: 'the game asks for it on top of “ghost”',
    })
    expect(stackOf(list, 'rope')).toMatchObject({
      ok: false,
      kind: 'itself',
      text: 'The game asks for this on top of itself.' + fix,
      rowText: 'the game asks for it on top of itself',
    })
    expect(stackOf(list, 'a')).toMatchObject({
      ok: false,
      kind: 'loop',
      text: 'The game asks for this on top of B, and for B on top of this.' + fix,
      rowText: 'the game asks for it on top of B, and for B on top of it',
    })
  })
  it('leaves a mistake of the patch underneath to that patch', () => {
    const more = [...list, { id: 'on-lost', title: 'On lost', over: 'lost' }]
    expect(stackOf(more, 'on-lost')).toEqual({ ok: true, under: [list[6]!] })
  })
})

describe('choiceOn: whether a chosen take still lies on what is underneath', () => {
  const patches = [
    { id: 'vines', title: 'Vines cut' },
    { id: 'stick', title: 'Stick', over: 'vines' },
    { id: 'snare', title: 'Snare', over: 'stick' },
  ]
  const boards = {
    vines: { chosen: { '1': 3 }, takes: [{ n: 1 }, { n: 3 }] },
    stick: { chosen: { '1': 2 }, takes: [{ n: 2, under: { patch: 'vines', n: 3 } }] },
    snare: { chosen: { '1': 5 }, takes: [{ n: 5, under: { patch: 'stick', n: 2 } }] },
  }
  it('is valid for a patch straight on the image and for a stack that agrees at every depth', () => {
    expect(choiceOn(patches, boards, 'vines', 1)).toEqual({ n: 3, valid: true, on: null })
    expect(choiceOn(patches, boards, 'snare', 1)).toEqual({
      n: 5,
      valid: true,
      on: { patch: 'stick', n: 2 },
    })
  })
  it('is none for a take of the image with no choice', () => {
    expect(choiceOn(patches, boards, 'vines', 2)).toBeNull()
  })
  it('is not valid once the patch underneath chose another take, and that sets aside everything above', () => {
    const moved = { ...boards, vines: { ...boards.vines, chosen: { '1': 1 } } }
    expect(choiceOn(patches, moved, 'stick', 1)).toMatchObject({ valid: false })
    expect(choiceOn(patches, moved, 'snare', 1)).toMatchObject({ valid: false })
    const none = { ...boards, vines: { chosen: {}, takes: boards.vines.takes } }
    expect(choiceOn(patches, none, 'stick', 1)).toMatchObject({ valid: false })
  })
  it('is not valid when painted straight on the image but the game now asks for it on top, or the reverse', () => {
    const straight = { ...boards, stick: { chosen: { '1': 2 }, takes: [{ n: 2 }] } }
    expect(choiceOn(patches, straight, 'stick', 1)).toEqual({ n: 2, valid: false, on: null })
    const flat = [
      { id: 'vines', title: 'Vines cut' },
      { id: 'stick', title: 'Stick' },
    ]
    expect(choiceOn(flat, boards, 'stick', 1)).toMatchObject({ valid: false })
  })
  it('is not valid for an ask that cannot be followed', () => {
    const loop = [
      { id: 'a', title: 'A', over: 'b' },
      { id: 'b', title: 'B', over: 'a' },
    ]
    const b = { a: { chosen: { '1': 1 }, takes: [{ n: 1 }] }, b: { chosen: {}, takes: [] } }
    expect(choiceOn(loop, b, 'a', 1)).toMatchObject({ valid: false })
  })
})

describe('layerPatch: a patch laid over a picture', () => {
  it('blends the patch over the picture by its own transparency and keeps the size', () => {
    const base = plain(2, 1, [0, 0, 0])
    const patch: Pixels = {
      width: 2,
      height: 1,
      data: new Uint8Array([255, 255, 255, 255, 9, 9, 9, 0]),
    }
    const out = layerPatch(base, patch)
    expect([...out.data]).toEqual([255, 255, 255, 255, 0, 0, 0, 255])
    expect([...base.data.slice(0, 3)]).toEqual([0, 0, 0])
  })
})

describe('stacked patches in the rest', () => {
  const patch = (title: string, over?: string): PatchRow => ({
    id: title.toLowerCase(),
    title,
    description: '',
    words: '',
    changed: false,
    gameChanged: false,
    gameWas: null,
    chosenOn: [1],
    chosenOnGone: false,
    chosenArea: chosenOf(true, { x: 0, y: 0, width: 10, height: 10 }),
    ...(over && { over }),
  })
  it('lists a patch set aside as one to make again, though it has a choice on the take in the game', () => {
    const stale = { ...patch('Stick', 'vines'), chosenOn: [], stale: { title: 'Vines cut', n: 1 } }
    expect(
      makeAgainOf({ chosen: chosenOf(true, 1), patches: [patch('Vines'), stale] }).map(
        (p) => p.title,
      ),
    ).toEqual(['Stick'])
    expect(makeAgainOf({ chosen: NOT_KNOWN, patches: [stale] })).toEqual([])
  })
  it('does not warn about a pair of which one lies on top of the other', () => {
    const vines = patch('Vines')
    expect(overlappingPatches([vines, patch('Stick', 'vines')])).toEqual([])
    expect(overlappingPatches([vines, patch('Other')]).length).toBe(1)
  })
})

describe('what lies on a take of a patch', () => {
  const patches = [
    { id: 'vines', title: 'Vines cut' },
    { id: 'stick', title: 'Stick', over: 'vines' },
    { id: 'snare', title: 'Snare', over: 'stick' },
    { id: 'other', title: 'Other' },
  ]
  const choices = {
    vines: [{ n: 1, on: null }],
    stick: [
      { n: 2, on: { patch: 'vines', n: 1 } },
      { n: 4, on: { patch: 'vines', n: 3 } },
    ],
    snare: [{ n: 5, on: { patch: 'stick', n: 2 } }],
    other: [{ n: 1, on: null }],
  }
  it('lists the patches painted on each take, at any depth, in the game’s order', () => {
    expect(carriesOf(patches, choices)).toEqual({
      vines: { 1: ['stick', 'snare'], 3: ['stick'] },
      stick: { 2: ['snare'] },
    })
  })
  it('lists what lies on a take of a patch that has no chosen take of its own now', () => {
    const { vines: _gone, ...rest } = choices
    expect(carriesOf(patches, rest)).toEqual({
      vines: { 1: ['stick', 'snare'], 3: ['stick'] },
      stick: { 2: ['snare'] },
    })
  })
  it('is empty when nothing lies on anything', () => {
    expect(carriesOf(patches, { vines: choices.vines })).toEqual({})
  })

  describe('the question on the patch underneath', () => {
    const row = (chosenTake: number | null) => ({
      chosen: chosenOf(true, chosenTake),
      patches: [
        { ...base('Vines cut'), id: 'vines', carries: { 1: ['stick', 'snare'], 3: ['stick'] } },
        { ...base('Stick'), id: 'stick', over: 'vines', chosenOn: [1] },
        { ...base('Snare'), id: 'snare', over: 'stick', chosenOn: [1] },
      ] as PatchRow[],
    })
    function base(title: string) {
      return {
        id: title,
        title,
        description: '',
        words: '',
        changed: false,
        gameChanged: false,
        gameWas: null,
        chosenOn: [1],
        chosenOnGone: false,
        chosenArea: chosenOf(true, null),
      }
    }
    it('names the patches painted on the take being left, on Choose and Un-choose', () => {
      expect(onTopQuestion(row(1), 'vines', { kind: 'choose', n: 3 }, 1)).toEqual({
        of: 'Vines cut',
        from: 1,
        to: 3,
        leaving: ['Stick', 'Snare'],
      })
      expect(onTopQuestion(row(1), 'vines', { kind: 'unchoose' }, 1)?.leaving).toEqual([
        'Stick',
        'Snare',
      ])
    })
    it('names those painted on a take about to be dropped, whether or not they are shown now', () => {
      expect(onTopQuestion(row(1), 'vines', { kind: 'drop', n: 3 }, 1)?.leaving).toEqual(['Stick'])
    })
    it('asks nothing when no patch lies on the take, or the take is already the chosen one', () => {
      expect(onTopQuestion(row(1), 'vines', { kind: 'choose', n: 4 }, 2)).toBeNull()
      expect(onTopQuestion(row(1), 'vines', { kind: 'choose', n: 1 }, 1)).toBeNull()
      expect(onTopQuestion(row(1), 'stick', { kind: 'unchoose' }, 2)).toBeNull()
    })
  })
})

describe('needTakePatches (as-omjl)', () => {
  const of = (id: string, over?: string, notShown?: true) =>
    ({ id, title: id, ...(over && { over }), ...(notShown && { notShown }) }) as PatchRow

  it('names the patches whose picture is gone, the lower one only of a stack', () => {
    const rows = [of('lamp', 'door'), of('door'), of('well')]
    expect(needTakePatches(rows, new Set(['lamp', 'door']))).toEqual(['door'])
    expect(needTakePatches(rows, new Set(['lamp']))).toEqual(['lamp'])
    expect(needTakePatches(rows, new Set())).toEqual([])
  })

  it('leaves out one the game does not show already, and those lying on it', () => {
    const rows = [of('door', undefined, true), of('lamp', 'door'), of('well')]
    expect(needTakePatches(rows, new Set(['door', 'lamp', 'well']))).toEqual(['well'])
  })
})

describe('a named area’s mark on a take whose worn edges are cut off (as-2pnx)', () => {
  it('lands on the take’s own pixels past the rim that was cut', () => {
    const image = { width: 320, height: 200 }
    const take = { width: 400, height: 250 }
    const trim = { x: 20, y: 10, width: 340, height: 230 }
    const box = { x: 160, y: 100, width: 40, height: 20 }
    const plain = markFromArea(box, image, { ...take, trim: null })!
    const cut = markFromArea(box, image, { ...take, trim })!
    // 160 of 320 is 170 of a 340-wide cut, from 20: 190 of the take, against 200 whole.
    expect(cut.x).toBe(plain.x - 10)
  })
})

describe('remaking a patch from a named area on a cut take (as-2pnx)', () => {
  it('measures the area on the cut picture', () => {
    const image = { width: 320, height: 200 }
    const take = { width: 400, height: 250 }
    const trim = { x: 20, y: 10, width: 340, height: 230 }
    const tie = { box: { x: 160, y: 100, width: 40, height: 20 } } as never
    const candidate = { id: 'p', title: 'P', mark: null, tie, earlier: null }
    const plain = planRemake([candidate], image, { ...take, trim: null }).make[0]!.area
    const cut = planRemake([candidate], image, { ...take, trim }).make[0]!.area
    expect(cut.x).toBe(plain.x - 10)
  })
})
