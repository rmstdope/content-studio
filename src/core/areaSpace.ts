import { cropWindow } from './imagePixels'
import type { AreaBox, StoredAreaBox } from './images'
import type { LookSize } from './imageLook'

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
  // Without the take's own picture, only plain scaling can be told: another shape may show more.
  const sameShape = Math.abs((of.width * space.height) / of.height - space.width) < 1
  const source = take ?? (sameShape ? of : null)
  if (!source) return null
  const was = cropWindow(source, of)
  const is = cropWindow(source, space)
  const across = (x: number) =>
    Math.round(((was.x + (x / of.width) * was.width - is.x) / is.width) * space.width)
  const down = (y: number) =>
    Math.round(((was.y + (y / of.height) * was.height - is.y) / is.height) * space.height)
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
