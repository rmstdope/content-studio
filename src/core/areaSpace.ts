import { cropWindow, sameShape } from './imagePixels'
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
 * to be placed again.
 *
 * A box saved with no size of its own (before as-1nhe) is kept as it is while its take was made
 * for this shape of measure (`madeFor`), and placed again when it was made for another: which of
 * the two it was marked in cannot be told.
 */
export function boxNow(
  { of, ...box }: StoredAreaBox,
  image: LookSize,
  take?: LookSize,
  madeFor?: LookSize,
): AreaBox | null {
  const space = areaSpace(image)
  const from = of ?? (madeFor ? areaSpace(madeFor) : space)
  if (from.width === space.width && from.height === space.height) {
    return inside(box, space) ? box : null
  }
  if (!of) return null
  const onNew = recut(of, space, take)
  if (!onNew) return null
  const across = (x: number) => Math.round(onNew.across(x / of.width) * space.width)
  const down = (y: number) => Math.round(onNew.down(y / of.height) * space.height)
  const x = across(box.x)
  const y = down(box.y)
  const moved = {
    x,
    y,
    width: across(box.x + box.width) - x,
    height: down(box.y + box.height) - y,
    ...(box.point && { point: { x: across(box.point.x), y: down(box.point.y) } }),
  }
  return inside(moved, space) ? moved : null
}

/**
 * How a fraction of a picture measuring `from` reads as a fraction of one measuring `to`, both cut
 * from the take's own picture `take`. Null when that cannot be told: without the take's picture,
 * only plain scaling can, since another shape may show more.
 */
function recut(
  from: LookSize,
  to: LookSize,
  take?: LookSize,
): { across: (x: number) => number; down: (y: number) => number } | null {
  const source = take ?? (sameShape(from, to) ? from : null)
  if (!source) return null
  const was = cropWindow(source, from)
  const is = cropWindow(source, to)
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
  { spot, mark, of }: { spot: SpotShape[]; mark?: SpotMark | undefined; of?: LookSize | undefined },
  image: LookSize,
  take?: LookSize,
  madeFor?: LookSize,
): { spot: SpotShape[]; mark?: SpotMark } | null {
  const space = areaSpace(image)
  const from = of ?? (madeFor ? areaSpace(madeFor) : space)
  const kept = { spot, ...(mark && { mark }) }
  if (from.width === space.width && from.height === space.height) return kept
  const onNew = of ? recut(of, space, take) : null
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
