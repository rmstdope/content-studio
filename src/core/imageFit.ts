import type { LookSize } from './imageLook'
import { cropWindow, scaleWindow, type Pixels, type Window } from './imagePixels'

/**
 * `Math`, looked up once, as `imagePixels` does: the loops over pixels are far slower through the
 * global object under `bun test`.
 */
const math = Math

/** How another image's picture is fitted to this image's shape when it is copied. */
export type FitWay = 'crop' | 'whole' | 'stretch'

/** The most "Closer in" goes: the part kept is this many times smaller than the most that fills. */
export const MAX_CLOSER = 4

/** A picture's fit: the way, and for Crop to fill where the part kept is and how close. */
export interface CopyFit {
  way: FitWay
  /** Where the part kept is: 0 at the left or top, 0.5 in the middle, 1 at the right or bottom. */
  x: number
  y: number
  /** 1 keeps as much of the picture as fills the shape; up to `MAX_CLOSER`. */
  closer: number
  /** The borders of the whole picture, `#rrggbb`; without it the picture's edge colour. */
  colour?: string
}

/** Where a copy starts: crop to fill, the middle kept, not closer in. */
export const START_FIT: CopyFit = { way: 'crop', x: 0.5, y: 0.5, closer: 1 }

/**
 * What a fit takes and where it puts it: `crop` of the source picture, laid at `placed` on a new
 * picture of size `canvas` in this image's shape; the rest of the canvas is border.
 */
export interface FitLayout {
  crop: Window
  canvas: LookSize
  placed: Window
}

/** How far the two shapes may differ and still be one: takes are rounded to multiples of 16. */
const SHAPE_TOLERANCE = 0.02

/** Whether a picture has this image's shape, so there is nothing to border or stretch. */
export function sameFitShape(picture: LookSize, target: LookSize): boolean {
  const ratio = (picture.width * target.height) / (picture.height * target.width)
  return math.abs(ratio - 1) < SHAPE_TOLERANCE
}

const clamp = (value: number, low: number, high: number) => math.min(high, math.max(low, value))

/** All of a picture of size `size`. */
const all = (size: LookSize): Window => ({ x: 0, y: 0, width: size.width, height: size.height })

/** The part of the picture Crop to fill keeps: its size, and how far it can travel each way. */
function keptSize(picture: LookSize, target: LookSize, closer: number) {
  const most = cropWindow(picture, target)
  const width = math.max(1, math.round(most.width / closer))
  const height = math.max(1, math.round(most.height / closer))
  return { width, height, travelX: picture.width - width, travelY: picture.height - height }
}

/** Where the picture's parts go: see `FitLayout`. */
export function fitLayout(picture: LookSize, target: LookSize, fit: CopyFit): FitLayout {
  // A whole or stretched picture of the same shape is the picture cropped from the middle.
  const way = fit.way !== 'crop' && sameFitShape(picture, target) ? START_FIT : fit
  if (way.way === 'crop') {
    const kept = keptSize(picture, target, way.closer)
    const size = { width: kept.width, height: kept.height }
    const crop = {
      x: math.floor(kept.travelX * way.x),
      y: math.floor(kept.travelY * way.y),
      ...size,
    }
    return { crop, canvas: size, placed: all(size) }
  }
  if (way.way === 'stretch') {
    // The side that is squeezed gets smaller; nothing is enlarged.
    const { width, height } = cropWindow(picture, target)
    return { crop: all(picture), canvas: { width, height }, placed: all({ width, height }) }
  }
  const wider = picture.width * target.height > picture.height * target.width
  const full = wider
    ? { width: picture.width, height: (picture.width * target.height) / target.width }
    : { width: (picture.height * target.width) / target.height, height: picture.height }
  // Very different shapes would make a huge picture: never larger than the bigger of the two.
  const limit = math.max(picture.width, picture.height, target.width, target.height)
  const scale = math.min(1, limit / math.max(full.width, full.height))
  const side = (n: number) => math.max(1, math.round(n * scale))
  const canvas = { width: side(full.width), height: side(full.height) }
  const width = math.min(canvas.width, side(picture.width))
  const height = math.min(canvas.height, side(picture.height))
  const placed = {
    x: math.floor((canvas.width - width) / 2),
    y: math.floor((canvas.height - height) / 2),
    width,
    height,
  }
  return { crop: all(picture), canvas, placed }
}

/** Whether the fit gives back the picture just as it is, so it need not be written anew. */
export function leavesAsItIs(picture: LookSize, target: LookSize, fit: CopyFit): boolean {
  const { crop, canvas, placed } = fitLayout(picture, target, fit)
  return [crop, canvas, placed].every(
    (part) => part.width === picture.width && part.height === picture.height,
  )
}

/** Where the whole picture lies, in fractions of the frame, for the preview to draw. */
export function pictureBox(picture: LookSize, target: LookSize, fit: CopyFit) {
  const { crop, canvas, placed } = fitLayout(picture, target, fit)
  const scaleX = placed.width / crop.width
  const scaleY = placed.height / crop.height
  return {
    x: (placed.x - crop.x * scaleX) / canvas.width,
    y: (placed.y - crop.y * scaleY) / canvas.height,
    w: (picture.width * scaleX) / canvas.width,
    h: (picture.height * scaleY) / canvas.height,
  }
}

/** Closer in or back out, keeping the middle of the part in view where it was as far as it can. */
export function fitZoomed(
  picture: LookSize,
  target: LookSize,
  fit: CopyFit,
  closer: number,
): CopyFit {
  const next = clamp(closer, 1, MAX_CLOSER)
  const was = keptSize(picture, target, fit.closer)
  const now = keptSize(picture, target, next)
  const place = (travel: number, size: number, wasTravel: number, wasSize: number, at: number) =>
    travel > 0 ? clamp((wasTravel * at + wasSize / 2 - size / 2) / travel, 0, 1) : 0.5
  return {
    ...fit,
    closer: next,
    x: place(now.travelX, now.width, was.travelX, was.width, fit.x),
    y: place(now.travelY, now.height, was.travelY, was.height, fit.y),
  }
}

/**
 * The picture moved by `dx` and `dy`, in frame widths and heights (right and down are positive),
 * never so far that the frame is not filled.
 */
export function fitMoved(
  picture: LookSize,
  target: LookSize,
  fit: CopyFit,
  dx: number,
  dy: number,
): CopyFit {
  const kept = keptSize(picture, target, fit.closer)
  const move = (at: number, by: number, size: number, travel: number) =>
    travel > 0 ? clamp(at - (by * size) / travel, 0, 1) : at
  return {
    ...fit,
    x: move(fit.x, dx, kept.width, kept.travelX),
    y: move(fit.y, dy, kept.height, kept.travelY),
  }
}

/** Whether the picture has been moved off the middle. */
export function isMoved(picture: LookSize, target: LookSize, fit: CopyFit): boolean {
  const kept = keptSize(picture, target, fit.closer)
  const off = (at: number, travel: number) => travel > 0 && math.abs(at - 0.5) > 0.001
  return off(fit.x, kept.travelX) || off(fit.y, kept.travelY)
}

/** The width of the band the edge colour is read from, as a share of the shorter side. */
const EDGE_BAND = 0.05

/** The average colour of the picture's outer edges, `#rrggbb`. */
export function edgeColour({ width, height, data }: Pixels): string {
  const band = math.max(1, math.round(math.min(width, height) * EDGE_BAND))
  const sum = [0, 0, 0]
  let count = 0
  for (let y = 0; y < height; y++) {
    const inside = y >= band && y < height - band
    for (let x = 0; x < width; x++) {
      // Skip the middle of a row that is not all edge.
      if (inside && x === band && width > band * 2) x = width - band
      const i = (y * width + x) * 4
      sum[0]! += data[i]!
      sum[1]! += data[i + 1]!
      sum[2]! += data[i + 2]!
      count++
    }
  }
  return `#${sum
    .map((v) =>
      math
        .round(v / count)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`
}

/** The picture fitted to `target`'s shape, at the source's own scale: what the new take holds. */
export function fittedPicture(source: Pixels, target: LookSize, fit: CopyFit): Pixels {
  const { crop, canvas, placed } = fitLayout(source, target, fit)
  const part = scaleWindow(source, crop, placed)
  if (placed.width === canvas.width && placed.height === canvas.height) return part
  const colour = fit.colour ?? edgeColour(source)
  const rgb = [1, 3, 5].map((at) => parseInt(colour.slice(at, at + 2), 16))
  const data = new Uint8Array(canvas.width * canvas.height * 4)
  for (let i = 0; i < data.length; i += 4) data.set([...rgb, 255], i)
  for (let y = 0; y < placed.height; y++) {
    const to = ((placed.y + y) * canvas.width + placed.x) * 4
    data.set(part.data.subarray(y * placed.width * 4, (y + 1) * placed.width * 4), to)
  }
  return { ...canvas, data }
}
