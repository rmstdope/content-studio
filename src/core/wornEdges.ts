/**
 * The soft, worn-page rim some takes come with (§12 decision 8, as-5cth): found on the model's
 * picture, so the game's version can be made without it.
 */
import type { Pixels, Window } from './imagePixels'
import type { ImageBoardTake } from './imageTakes'

/** At least this share of a picture's area must stay after the cut, or it is left as made. */
export const KEEP_AT_LEAST = 0.8

/** A rim thinner than this many pixels is not worth a cut. */
const MIN_RIM = 3

/** How far a line's mean colour may be from the paper's and still be paper (sum of the three channels). */
const PAPER_DISTANCE = 60

/** The paper colour of a picture: the mean of its outermost ring, if that ring is light and pale; else null. */
function paperOf({ width, height, data }: Pixels): [number, number, number] | null {
  let r = 0
  let g = 0
  let b = 0
  let n = 0
  const add = (x: number, y: number) => {
    const i = (y * width + x) * 4
    r += data[i]!
    g += data[i + 1]!
    b += data[i + 2]!
    n++
  }
  for (let x = 0; x < width; x++) {
    add(x, 0)
    add(x, height - 1)
  }
  for (let y = 1; y < height - 1; y++) {
    add(0, y)
    add(width - 1, y)
  }
  const paper: [number, number, number] = [r / n, g / n, b / n]
  const max = Math.max(...paper)
  const min = Math.min(...paper)
  // Light, and not strongly coloured: the colour of paper, not of paint.
  return max >= 170 && max - min <= 70 ? paper : null
}

/** How many lines from one side are paper, `line(i)` giving the mean colour of line i; at most `limit`. */
function rimOf(
  paper: [number, number, number],
  limit: number,
  line: (i: number) => [number, number, number],
): number {
  let depth = 0
  while (depth < limit) {
    const [r, g, b] = line(depth)
    const distance = Math.abs(r - paper[0]) + Math.abs(g - paper[1]) + Math.abs(b - paper[2])
    if (distance > PAPER_DISTANCE) break
    depth++
  }
  return depth
}

/**
 * The part of a picture to keep when paper reaches its edges as a thin rim: the same share cut
 * from every side, so the shape stays. Null when there is no rim worth cutting, or the cut would
 * leave less than `KEEP_AT_LEAST` of the picture (a face fading into the paper, an item on paper).
 */
export function findWornEdges(pixels: Pixels): Window | null {
  const { width, height, data } = pixels
  const paper = paperOf(pixels)
  if (!paper) return null
  const mean = (from: number, to: number, at: (k: number) => number): [number, number, number] => {
    let r = 0
    let g = 0
    let b = 0
    for (let k = from; k < to; k++) {
      const i = at(k) * 4
      r += data[i]!
      g += data[i + 1]!
      b += data[i + 2]!
    }
    const n = to - from
    return [r / n, g / n, b / n]
  }
  const row = (y: number) => mean(0, width, (x) => y * width + x)
  const column = (x: number) => mean(0, height, (y) => y * width + x)
  // Looked at no deeper than the most a cut may take from a side.
  const limit = (side: number) => Math.ceil(side * 0.25)
  const top = rimOf(paper, limit(height), (i) => row(i))
  const bottom = rimOf(paper, limit(height), (i) => row(height - 1 - i))
  const left = rimOf(paper, limit(width), (i) => column(i))
  const right = rimOf(paper, limit(width), (i) => column(width - 1 - i))
  // The same share of every side: the deepest rim, as a share of its own side.
  const share = Math.max(top / height, bottom / height, left / width, right / width)
  const x = Math.ceil(share * width)
  const y = Math.ceil(share * height)
  if (Math.max(top, bottom, left, right) < MIN_RIM) return null
  const kept = ((width - 2 * x) * (height - 2 * y)) / (width * height)
  if (kept < KEEP_AT_LEAST) return null
  return { x, y, width: width - 2 * x, height: height - 2 * y }
}

/** The window of a take's picture the game's version is cut from; null when it is not cut (no rim, or the person kept the edges). */
export function trimOf(take: Pick<ImageBoardTake, 'trim' | 'edges'>): Window | null {
  return take.edges === 'kept' ? null : (take.trim ?? null)
}

/**
 * Whether the studio cuts worn edges at all. Off until every step of as-5cth is in, so that a
 * person never meets a cut they cannot undo; the last step removes it.
 */
export const wornEdgesCut = { on: false }
