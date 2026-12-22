import { cropWindow, sameShape, type Window } from './imagePixels'
import type { AreaBox, SpotMark, SpotShape, StoredAreaBox } from './images'
import type { LookSize } from './imageLook'
import { clampUnit } from './spot'

/**
 * The most the game's own pixels measure across and down: it places everything on a picture in
 * them, whatever size the picture's file is (RetroQuest's `PICTURE_SPACE`).
 */
const GAME_PIXELS = { width: 1920, height: 1080 }

/** The smallest side of a box marked for a named area, in the game's pixels. */
export const MIN_AREA_SIZE = 4

/**
 * The size, in the game's pixels, that a picture's named areas are measured in: the listed size,
 * or for a larger one its shape fitted inside 1920 × 1080, so writing the picture larger moves
 * no box.
 */
export function areaSpace({ width, height }: { width: number; height: number }): {
  width: number
  height: number
} {
  const scale = Math.min(1, GAME_PIXELS.width / width, GAME_PIXELS.height / height)
  return { width: Math.round(width * scale), height: Math.round(height * scale) }
}

/**
 * Where a box saved for a picture is now that the game may list another size for it: `image` is
 * the listed size and `take` the size of the take's own picture, which every listed size is cut
 * from (absent: not known, and then only a picture of the shape the box was marked on can be told).
 * Null when the thing it framed is no longer wholly on the picture, or cannot be told: the area is
 * to be placed again. Cutting or keeping the take's worn edges is the exception (as-y1xu): a box
 * that reaches into the edge is trimmed to it while more than half of it is left. The saved box
 * stays as it was, so the whole of it comes back.
 *
 * A box saved with no size of its own (before as-1nhe) is kept as it is while its take was made
 * for this shape of measure (`madeFor`), and placed again when it was made for another: which of
 * the two it was marked in cannot be told.
 */
export function boxNow(
  { of, cut, ...box }: StoredAreaBox,
  image: LookSize,
  take?: LookSize,
  madeFor?: LookSize,
  now?: Window | null,
): AreaBox | null {
  const space = areaSpace(image)
  const from = of ?? (madeFor ? areaSpace(madeFor) : space)
  const sameSize = from.width === space.width && from.height === space.height
  if (sameSize && sameWindow(cut, now)) return inside(box, space) ? box : null
  if (!of && !sameSize) return null
  const was = of ?? space
  /**
   * The box on the listed picture as it is cut at `window`, in pixels and in the unrounded `lies`
   * it is rounded from; null when that cannot be told.
   */
  const movedTo = (window?: Window | null): { pixels: AreaBox; lies: AreaBox } | null => {
    const onNew = recut(was, space, take, cut, window)
    if (!onNew) return null
    const moveBy = (round: (n: number) => number): AreaBox => {
      const across = (x: number) => round(onNew.across(x / was.width) * space.width)
      const down = (y: number) => round(onNew.down(y / was.height) * space.height)
      const x = across(box.x)
      const y = down(box.y)
      return {
        x,
        y,
        width: across(box.x + box.width) - x,
        height: down(box.y + box.height) - y,
        ...(box.point && { point: { x: across(box.point.x), y: down(box.point.y) } }),
      }
    }
    return { pixels: moveBy(Math.round), lies: moveBy((n) => n) }
  }
  const moved = movedTo(now)
  if (!moved) return null
  if (inside(moved.pixels, space)) return moved.pixels
  if (sameWindow(cut, now)) return null
  // Cutting or keeping the worn edges trims it, but only a box another size or shape did not lose.
  const asMarked = movedTo(cut)
  if (!asMarked || !inside(asMarked.pixels, space)) return null
  return shareOn(moved.lies, space) > 0.5 + ROUNDING ? trimmed(moved.pixels, space) : null
}

/** What floating point may add to a share that is exactly half. */
const ROUNDING = 1e-9

/** How much of a box's surface lies on a picture measuring `space`, from 0 to 1. */
function shareOn(box: AreaBox, space: LookSize): number {
  const across = Math.min(box.x + box.width, space.width) - Math.max(box.x, 0)
  const down = Math.min(box.y + box.height, space.height) - Math.max(box.y, 0)
  return (Math.max(across, 0) * Math.max(down, 0)) / (box.width * box.height)
}

/**
 * A box that reaches past a picture measuring `space`, cut to its edge; its point goes to the
 * nearest place on the new box. Null when what is left is too small to be a box.
 */
function trimmed({ point, ...box }: AreaBox, space: LookSize): AreaBox | null {
  const x = Math.max(box.x, 0)
  const y = Math.max(box.y, 0)
  const right = Math.min(box.x + box.width, space.width)
  const bottom = Math.min(box.y + box.height, space.height)
  const width = right - x
  const height = bottom - y
  if (width < MIN_AREA_SIZE || height < MIN_AREA_SIZE) return null
  return {
    x,
    y,
    width,
    height,
    ...(point && {
      point: {
        x: Math.min(Math.max(point.x, x), right),
        y: Math.min(Math.max(point.y, y), bottom),
      },
    }),
  }
}

/** Whether two cuts of a take's picture are the same one (none is none). */
export function sameWindow(a?: Window | null, b?: Window | null): boolean {
  if (!a || !b) return !a && !b
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height
}

/**
 * The part of a take's own picture that a picture of size `size` is cut from: from the picture as
 * it is cut for the game (`cut`, the worn edges off) or, with no cut, from the whole of it.
 */
function windowOn(take: LookSize, size: LookSize, cut?: Window | null): Window {
  const base = cut ?? { x: 0, y: 0, width: take.width, height: take.height }
  const inner = cropWindow(base, size)
  return { x: base.x + inner.x, y: base.y + inner.y, width: inner.width, height: inner.height }
}

/**
 * How a fraction of a picture measuring `from` reads as a fraction of one measuring `to`, both cut
 * from the take's own picture `take`, the first as it was cut (`wasCut`) and the second as it is
 * now (`nowCut`). Null when that cannot be told: without the take's picture, only plain scaling
 * of an uncut picture can, since another shape may show more.
 */
function recut(
  from: LookSize,
  to: LookSize,
  take?: LookSize,
  wasCut?: Window | null,
  nowCut?: Window | null,
): { across: (x: number) => number; down: (y: number) => number } | null {
  const cuts = !sameWindow(wasCut, nowCut)
  const source = take ?? (!cuts && sameShape(from, to) ? from : null)
  if (!source) return null
  const was = windowOn(source, from, wasCut)
  const is = windowOn(source, to, nowCut)
  return {
    across: (x) => (was.x + x * was.width - is.x) / is.width,
    down: (y) => (was.y + y * was.height - is.y) / is.height,
  }
}

/**
 * Where an effect's spot and light saved for a picture are now that the game may list another size
 * for it, as `boxNow` answers for a named area: the corners and the mark are fractions of the
 * picture. Null when any of them is no longer on the picture, or that cannot be told: the spot is
 * to be drawn again.
 */
export function spotNow(
  {
    spot,
    mark,
    of,
    cut,
  }: {
    spot: SpotShape[]
    mark?: SpotMark | undefined
    of?: LookSize | undefined
    cut?: Window | null | undefined
  },
  image: LookSize,
  take?: LookSize,
  madeFor?: LookSize,
  now?: Window | null,
): { spot: SpotShape[]; mark?: SpotMark } | null {
  const space = areaSpace(image)
  const from = of ?? (madeFor ? areaSpace(madeFor) : space)
  const kept = { spot, ...(mark && { mark }) }
  const sameSize = from.width === space.width && from.height === space.height
  if (sameSize && sameWindow(cut, now)) return kept
  const onNew = of || sameSize ? recut(of ?? space, space, take, cut, now) : null
  if (!onNew) return null
  // Half a game pixel past the edge is rounding, not a corner off the picture.
  let off = false
  const held = (n: number, side: number) => {
    if (n < -0.5 / side || n > 1 + 0.5 / side) off = true
    return clampUnit(n)
  }
  const move = ([x, y]: [number, number]): [number, number] => [
    held(onNew.across(x), space.width),
    held(onNew.down(y), space.height),
  ]
  const moved = {
    spot: spot.map((shape) => shape.map(move)),
    ...(mark && { mark: move(mark) }),
  }
  return off ? null : moved
}

/** Whether a box is wholly on a picture measuring `space`, and still large enough to be one. */
function inside(box: AreaBox, space: LookSize): boolean {
  return (
    box.x >= 0 &&
    box.y >= 0 &&
    box.width >= MIN_AREA_SIZE &&
    box.height >= MIN_AREA_SIZE &&
    box.x + box.width <= space.width &&
    box.y + box.height <= space.height
  )
}
