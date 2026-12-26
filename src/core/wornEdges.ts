/**
 * The soft, worn-page rim some takes come with (§12 decision 8, as-5cth): found on the model's
 * picture, so the game's version can be made without it.
 */
import type { Pixels, Window } from './imagePixels'
import type { ImageBoardTake } from './imageTakes'

/** At least this share of a picture's area must stay after the cut, or it is left as made. */
export const KEEP_AT_LEAST = 0.8

/** Paper that stays within this many pixels of the edge (depths 0 and 1) is a speck, not a rim. */
const MIN_RIM = 3

/** How pale paper is: its lightest channel at least `light`, its channels within `spread`. */
interface Pale {
  light: number
  spread: number
}

/**
 * A worn rim, looked for twice: as light as much worn paper is, and, where that runs deep into a
 * pale picture (a light sky joined to the rim), near white only.
 */
const RIMS: Pale[] = [
  { light: 215, spread: 32 },
  { light: 235, spread: 32 },
]

/** The paper a picture is painted on: darker than the rim can be, and still pale. */
const PAGE = { light: 190, spread: 45 }

/** A picture whose kept part still has this share of page round its own edge is painted on paper. */
const PAINTED_ON_PAPER = 0.6

/** How deep the kept part's edge is looked at for page, as a share of its shorter side. */
const EDGE_DEPTH = 0.04

/** Whether the pixel at byte `i` is at least this light and this pale. */
function isPale(data: Uint8Array, i: number, { light, spread }: Pale): boolean {
  const r = data[i]!
  const g = data[i + 1]!
  const b = data[i + 2]!
  const max = Math.max(r, g, b)
  return max >= light && max - Math.min(r, g, b) <= spread
}

/**
 * Puts the pixels beside `at` that are inside the picture in `near` and gives how many there are.
 * The list is the caller's, so nothing is allocated: this runs for every pixel of every picture.
 */
function beside(at: number, width: number, height: number, near: Int32Array): number {
  const x = at % width
  let count = 0
  if (x > 0) near[count++] = at - 1
  if (x < width - 1) near[count++] = at + 1
  if (at >= width) near[count++] = at - width
  if (at < width * (height - 1)) near[count++] = at + width
  return count
}

/**
 * The paper-pale pixels joined to the picture's edge, 1 each: the rim, and whatever pale runs into
 * it. A thread one pixel wide joins nothing: only paper with paper all round it is followed, and
 * the followed part is then given its own outline back.
 */
function paperFromEdges({ width, height, data }: Pixels, rim: Pale): Uint8Array {
  const size = width * height
  const pale = new Uint8Array(size)
  for (let at = 0; at < size; at++) pale[at] = isPale(data, at * 4, rim) ? 1 : 0
  const near = new Int32Array(4)
  const solid = new Uint8Array(size)
  for (let at = 0; at < size; at++) {
    if (!pale[at]) continue
    let n = beside(at, width, height, near)
    while (n > 0 && pale[near[n - 1]!]) n--
    solid[at] = n === 0 ? 1 : 0
  }
  const followed = new Uint8Array(size)
  const queue = new Int32Array(size)
  let end = 0
  const take = (at: number) => {
    if (followed[at] || !solid[at]) return
    followed[at] = 1
    queue[end++] = at
  }
  for (let x = 0; x < width; x++) {
    take(x)
    take((height - 1) * width + x)
  }
  for (let y = 1; y < height - 1; y++) {
    take(y * width)
    take(y * width + width - 1)
  }
  for (let next = 0; next < end; next++) {
    const count = beside(queue[next]!, width, height, near)
    for (let n = 0; n < count; n++) take(near[n]!)
  }
  const paper = followed.slice()
  for (let next = 0; next < end; next++) {
    const count = beside(queue[next]!, width, height, near)
    for (let n = 0; n < count; n++) if (pale[near[n]!]) paper[near[n]!] = 1
  }
  return paper
}

/** Whether any paper lies `MIN_RIM` pixels or more into the picture. */
function reachesIn(paper: Uint8Array, width: number, height: number): boolean {
  const margin = MIN_RIM - 1
  for (let y = margin; y < height - margin; y++) {
    for (let x = margin; x < width - margin; x++) if (paper[y * width + x]) return true
  }
  return false
}

/**
 * The largest window of the picture's shape that holds no paper and at least `KEEP_AT_LEAST` of the
 * picture, as near the middle as it fits; null when there is none.
 */
function largestClear(paper: Uint8Array, width: number, height: number): Window | null {
  // sums[y][x]: how much paper lies above and left of (x, y).
  const stride = width + 1
  const sums = new Int32Array(stride * (height + 1))
  for (let y = 0; y < height; y++) {
    let row = 0
    for (let x = 0; x < width; x++) {
      row += paper[y * width + x]!
      sums[(y + 1) * stride + x + 1] = sums[y * stride + x + 1]! + row
    }
  }
  const heightAt = (w: number) => Math.round((w * height) / width)
  const clear = (w: number): Window | null => {
    const h = heightAt(w)
    let best: Window | null = null
    let off = Infinity
    for (let y = 0; y <= height - h; y++) {
      for (let x = 0; x <= width - w; x++) {
        const top = y * stride + x
        const bottom = (y + h) * stride + x
        if (sums[bottom + w]! - sums[bottom]! - sums[top + w]! + sums[top]! !== 0) continue
        const far = (x - (width - w) / 2) ** 2 + (y - (height - h) / 2) ** 2
        if (far < off) {
          off = far
          best = { x, y, width: w, height: h }
        }
      }
    }
    return best
  }
  let low = Math.floor(width * Math.sqrt(KEEP_AT_LEAST))
  while (low * heightAt(low) < KEEP_AT_LEAST * width * height) low++
  // A window that fits means every smaller one does, so the widest is found by halving.
  let high = width
  let best: Window | null = null
  while (low <= high) {
    const middle = Math.floor((low + high) / 2)
    const found = clear(middle)
    if (found) {
      best = found
      low = middle + 1
    } else high = middle - 1
  }
  return best
}

/** The share of the window's own outer edge that is page. */
function pageShare({ width, data }: Pixels, window: Window): number {
  const depth = Math.max(MIN_RIM, Math.round(Math.min(window.width, window.height) * EDGE_DEPTH))
  let page = 0
  let all = 0
  for (let y = 0; y < window.height; y++) {
    for (let x = 0; x < window.width; x++) {
      if (Math.min(x, y, window.width - 1 - x, window.height - 1 - y) >= depth) continue
      all++
      if (isPale(data, ((window.y + y) * width + window.x + x) * 4, PAGE)) page++
    }
  }
  return page / all
}

/**
 * Whether paper starts anywhere on the picture's border: a pale pixel there with only pale pixels
 * beside it, which is where `paperFromEdges` begins to follow.
 */
function paperAtEdge({ width, height, data }: Pixels, rim: Pale): boolean {
  const near = new Int32Array(4)
  const solid = (at: number) => {
    if (!isPale(data, at * 4, rim)) return false
    let n = beside(at, width, height, near)
    while (n > 0 && isPale(data, near[n - 1]! * 4, rim)) n--
    return n === 0
  }
  for (let x = 0; x < width; x++) {
    if (solid(x) || solid((height - 1) * width + x)) return true
  }
  for (let y = 1; y < height - 1; y++) {
    if (solid(y * width) || solid(y * width + width - 1)) return true
  }
  return false
}

/**
 * The part of a picture to keep when paper reaches its edges as a thin rim: the largest window of
 * the picture's shape without it, so the shape stays. The rim is ragged and mostly in the corners,
 * so it is followed pixel by pixel from the edges. Null when there is no rim worth cutting, when
 * the cut would leave less than `KEEP_AT_LEAST` of the picture (a face fading into the paper, a
 * pale sky running into the rim), or when the picture is painted on paper (an item).
 *
 * Its answers are kept between starts: a change that makes it answer differently bumps
 * `WORN_RIMS_VERSION`.
 */
export function findWornEdges(pixels: Pixels): Window | null {
  const { width, height } = pixels
  // Most pictures are painted to their edges: told from the border alone, without the rest. The
  // first of RIMS is the loosest, so none of them finds paper where it finds none.
  if (!paperAtEdge(pixels, RIMS[0]!)) return null
  for (const rim of RIMS) {
    const paper = paperFromEdges(pixels, rim)
    if (!reachesIn(paper, width, height)) return null
    const window = largestClear(paper, width, height)
    if (window) return pageShare(pixels, window) <= PAINTED_ON_PAPER ? window : null
  }
  return null
}

/** The window of a take's picture the game's version is cut from; null when it is not cut (no rim, or the person kept the edges). */
export function trimOf(take: Pick<ImageBoardTake, 'trim' | 'edges'>): Window | null {
  return take.edges === 'kept' ? null : (take.trim ?? null)
}
