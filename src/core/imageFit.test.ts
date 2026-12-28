import { describe, expect, it } from 'bun:test'
import {
  START_FIT,
  edgeColour,
  fitLayout,
  fitMoved,
  fitZoomed,
  fittedPicture,
  isMoved,
  leavesAsItIs,
  pictureBox,
  sameFitShape,
} from './imageFit'
import type { Pixels } from './imagePixels'

const wide = { width: 400, height: 200 }
const square = { width: 100, height: 100 }

/** A picture whose red is the column and green the row. */
function ramp(width: number, height: number): Pixels {
  const data = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) data.set([x % 256, y % 256, 7, 255], (y * width + x) * 4)
  return { width, height, data }
}
const at = (p: Pixels, x: number, y: number) => [
  ...p.data.subarray((y * p.width + x) * 4, (y * p.width + x) * 4 + 3),
]

describe('the fit of a copied picture', () => {
  it('crops to fill the middle to begin with, as copying did before', () => {
    expect(fitLayout(wide, square, START_FIT)).toEqual({
      crop: { x: 100, y: 0, width: 200, height: 200 },
      canvas: { width: 200, height: 200 },
      placed: { x: 0, y: 0, width: 200, height: 200 },
    })
  })

  it('places the part kept by x and y, and takes less of it closer in', () => {
    expect(fitLayout(wide, square, { way: 'crop', x: 1, y: 0, closer: 1 }).crop.x).toBe(200)
    expect(fitLayout(wide, square, { way: 'crop', x: 0, y: 1, closer: 4 }).crop).toEqual({
      x: 0,
      y: 150,
      width: 50,
      height: 50,
    })
  })

  it('shows the whole picture in the middle of a canvas of this shape', () => {
    expect(fitLayout(wide, square, { ...START_FIT, way: 'whole' })).toEqual({
      crop: { x: 0, y: 0, width: 400, height: 200 },
      canvas: { width: 400, height: 400 },
      placed: { x: 0, y: 100, width: 400, height: 200 },
    })
    // A very different shape is not made larger than the bigger of the two sizes.
    const tall = fitLayout(wide, { width: 100, height: 400 }, { ...START_FIT, way: 'whole' })
    expect(tall.canvas).toEqual({ width: 100, height: 400 })
    expect(tall.placed).toEqual({ x: 0, y: 175, width: 100, height: 50 })
  })

  it('stretches all of the picture to this shape, never enlarging it', () => {
    expect(fitLayout(wide, square, { ...START_FIT, way: 'stretch' })).toEqual({
      crop: { x: 0, y: 0, width: 400, height: 200 },
      canvas: { width: 200, height: 200 },
      placed: { x: 0, y: 0, width: 200, height: 200 },
    })
  })

  it('takes a picture within 2% of the shape as the same shape, with no borders or stretch', () => {
    const near = { width: 1024, height: 608 }
    const listed = { width: 500, height: 300 }
    expect(sameFitShape(near, listed)).toBe(true)
    expect(sameFitShape(wide, square)).toBe(false)
    for (const way of ['whole', 'stretch'] as const) {
      expect(fitLayout(near, listed, { ...START_FIT, way })).toEqual(
        fitLayout(near, listed, START_FIT),
      )
    }
  })

  it('leaves a picture of the shape as it is until closer in', () => {
    expect(leavesAsItIs(square, square, START_FIT)).toBe(true)
    expect(leavesAsItIs(square, square, { ...START_FIT, closer: 2 })).toBe(false)
    expect(leavesAsItIs(wide, square, START_FIT)).toBe(false)
  })

  it('keeps the part in view in place going closer in, and clamps the movement to the picture', () => {
    const near = fitZoomed(wide, square, { ...START_FIT, x: 1 }, 2)
    // The centre was at 300 of 400: the window of 100 stays on it.
    expect(fitLayout(wide, square, near).crop.x).toBe(250)
    expect(fitZoomed(wide, square, near, 1).x).toBe(1)
    expect(fitZoomed(square, square, { ...START_FIT, closer: 2, x: 0 }, 1).x).toBe(0.5)
  })

  it('moves the picture the way it is dragged, never leaving the frame unfilled', () => {
    // A frame of 200 source pixels: dragged right by a quarter of it, the window goes 50 left.
    const moved = fitMoved(wide, square, START_FIT, 0.25, 0.25)
    expect(fitLayout(wide, square, moved).crop).toMatchObject({ x: 50, y: 0 })
    expect(moved.y).toBe(0.5)
    expect(fitMoved(wide, square, START_FIT, 5, 0).x).toBe(0)
    expect(isMoved(wide, square, START_FIT)).toBe(false)
    expect(isMoved(wide, square, moved)).toBe(true)
  })

  it('places the whole picture in fractions of the frame for the preview', () => {
    expect(pictureBox(wide, square, START_FIT)).toEqual({ x: -0.5, y: 0, w: 2, h: 1 })
    expect(pictureBox(wide, square, { ...START_FIT, way: 'whole' })).toEqual({
      x: 0,
      y: 0.25,
      w: 1,
      h: 0.5,
    })
  })

  it('averages the outer edges for the border colour', () => {
    const picture = ramp(100, 100)
    for (let i = 0; i < picture.data.length; i += 4) picture.data.set([10, 20, 30, 255], i)
    picture.data.set([250, 250, 250, 255], (50 * 100 + 50) * 4)
    expect(edgeColour(picture)).toBe('#0a141e')
  })

  it('draws borders of one colour round the whole picture, and stretches', () => {
    const picture = ramp(40, 20)
    const whole = fittedPicture(picture, square, { ...START_FIT, way: 'whole', colour: '#ff0000' })
    expect([whole.width, whole.height]).toEqual([40, 40])
    expect(at(whole, 0, 9)).toEqual([255, 0, 0])
    expect(at(whole, 3, 10)).toEqual([3, 0, 7])
    expect(at(whole, 3, 30)).toEqual([255, 0, 0])
    const own = fittedPicture(picture, square, { ...START_FIT, way: 'whole' })
    expect(at(own, 0, 0)).toEqual(
      edgeColour(picture)
        .slice(1)
        .match(/../g)!
        .map((h) => parseInt(h, 16)),
    )
    const stretched = fittedPicture(picture, square, { ...START_FIT, way: 'stretch' })
    expect([stretched.width, stretched.height]).toEqual([20, 20])
    expect(at(stretched, 19, 19)).toEqual([39, 19, 7])
  })
})
