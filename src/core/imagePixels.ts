import type { Look, LookSize, Rgb } from './imageLook'
import { marginScale } from './takeLongSide'

/**
 * `Math`, looked up once. Reached through the global object, the loops over every pixel run dozens
 * of times slower under `bun test` once a UI test has registered and removed happy-dom's globals.
 */
const math = Math

/** A picture as opaque RGBA bytes, row by row. */
export interface Pixels {
  width: number
  height: number
  data: Uint8Array
}

/** The 8 × 8 ordered-dither matrix (Bayer), values 0 to 63. */
const BAYER = (() => {
  let n = 1
  let grid = [[0]]
  while (n < 8) {
    const next: number[][] = Array.from({ length: n * 2 }, () => new Array<number>(n * 2).fill(0))
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const v = grid[y]![x]! * 4
        next[y]![x] = v
        next[y]![x + n] = v + 2
        next[y + n]![x] = v + 3
        next[y + n]![x + n] = v + 1
      }
    }
    grid = next
    n *= 2
  }
  return grid
})()

/** Whether bringing a picture of this size to `size` cuts the edges off (it is another shape). */
export function isCropped(from: LookSize, to: LookSize): boolean {
  return from.width * to.height !== from.height * to.width
}

/**
 * Whether two sizes are one shape to within a rounded pixel, so that one picture written at both
 * keeps its boxes and spots where they are.
 */
export function sameShape(from: LookSize, to: LookSize): boolean {
  return Math.abs((from.width * to.height) / from.height - to.width) < 1
}

/** The part of a picture of size `src` that bringing it to `size` keeps: the target's shape, whole pixels, the middle. */
export function cropWindow(
  src: LookSize,
  size: LookSize,
): { x: number; y: number; width: number; height: number } {
  let width = src.width
  let height = src.height
  if (src.width * size.height > src.height * size.width) {
    width = math.max(1, math.floor((src.height * size.width) / size.height))
  } else {
    height = math.max(1, math.floor((src.width * size.height) / size.width))
  }
  return {
    x: math.floor((src.width - width) / 2),
    y: math.floor((src.height - height) / 2),
    width,
    height,
  }
}

/**
 * How wide a picture marked on is drawn, the same on Fine-tune, Patches and Named areas, whichever
 * of the two shapes a tab shows, the whole take or the image's cut of it: the narrower shape of the
 * two, so that either fits a window whole at that width, and no more pixels than the image keeps
 * across, so that neither is ever enlarged.
 */
export function markedFit(take: LookSize, image: LookSize): { ratio: number; pixels: number } {
  return {
    ratio: math.min(take.width / take.height, image.width / image.height),
    pixels: cropWindow(take, image).width,
  }
}

/** A rectangle of a picture, in pixels. */
export interface Window {
  x: number
  y: number
  width: number
  height: number
}

/** A take's own picture: its size, and the cut of its worn edges (null: not cut). */
export interface CutPicture extends LookSize {
  trim: Window | null
}

/**
 * The part of a take's own picture that a picture of size `size` is cut from: cropped to its shape,
 * from what the cut worn edges leave when they are cut (as-2pnx). Everything placed on the game's
 * picture (named areas, effect spots, patch marks) is measured on this.
 */
export function gameWindow(take: CutPicture, size: LookSize): Window {
  const base = take.trim ?? { x: 0, y: 0, width: take.width, height: take.height }
  const inner = cropWindow(base, size)
  return { x: base.x + inner.x, y: base.y + inner.y, width: inner.width, height: inner.height }
}

/**
 * The context an edit is given around the marked area: at least this many pixels of a default take
 * (more on a larger picture), or half the area's side.
 */
const EDIT_CONTEXT = 96

/**
 * The part of a picture an edit model is given for a marked area: the area with context around it,
 * inside the picture, its sides in multiples of 16 (what the model takes) except where it is the
 * picture's own whole side. A smaller picture for the model is faster and shows what is marked larger.
 */
export function editWindow(area: Window, size: LookSize): Window {
  const context = math.round(EDIT_CONTEXT * marginScale(size))
  const side = (start: number, length: number, whole: number) => {
    const pad = math.max(context, math.ceil(length / 2))
    const from = math.max(0, start - pad)
    const to = math.min(whole, start + length + pad)
    const wanted = math.ceil((to - from) / 16) * 16
    if (wanted >= whole) return { at: 0, length: whole }
    // Grow towards whichever edge has room, so the area stays inside.
    const at = math.max(0, math.min(from, whole - wanted))
    return { at, length: wanted }
  }
  const h = side(area.x, area.width, size.width)
  const v = side(area.y, area.height, size.height)
  return { x: h.at, y: v.at, width: h.length, height: v.length }
}

/** The pixels of `window`, as a picture of its own. */
export function cropPixels(src: Pixels, window: Window): Pixels {
  const data = new Uint8Array(window.width * window.height * 4)
  for (let y = 0; y < window.height; y++) {
    const from = ((window.y + y) * src.width + window.x) * 4
    data.set(src.data.subarray(from, from + window.width * 4), y * window.width * 4)
  }
  return { width: window.width, height: window.height, data }
}

/** A copy of `base` with `part` laid in at `window`. */
export function pastePixels(base: Pixels, part: Pixels, window: Window): Pixels {
  const data = base.data.slice()
  for (let y = 0; y < window.height; y++) {
    const to = ((window.y + y) * base.width + window.x) * 4
    data.set(part.data.subarray(y * part.width * 4, (y + 1) * part.width * 4), to)
  }
  return { width: base.width, height: base.height, data }
}

/**
 * `part` laid over `base` (the same size) by its opacity, as a patch lies over its take: where the
 * part is transparent the base shows. The result is opaque.
 */
export function layOver(base: Pixels, part: Pixels): Pixels {
  const data = new Uint8Array(base.data.length)
  for (let i = 0; i < data.length; i += 4) {
    const a = part.data[i + 3]! / 255
    for (let c = 0; c < 3; c++) {
      data[i + c] = math.round(part.data[i + c]! * a + base.data[i + c]! * (1 - a))
    }
    data[i + 3] = 255
  }
  return { width: base.width, height: base.height, data }
}

/**
 * The part `window` of a picture scaled to exactly `size`: each new pixel is the average of the
 * source area it covers, so the result never depends on the machine.
 */
export function scaleWindow(src: Pixels, window: Window, size: LookSize): Pixels {
  const { x: x0, y: y0, width: cw, height: ch } = window
  const out = new Uint8Array(size.width * size.height * 4)
  for (let y = 0; y < size.height; y++) {
    const sy0 = y0 + (y * ch) / size.height
    const sy1 = y0 + ((y + 1) * ch) / size.height
    for (let x = 0; x < size.width; x++) {
      const sx0 = x0 + (x * cw) / size.width
      const sx1 = x0 + ((x + 1) * cw) / size.width
      let r = 0
      let g = 0
      let b = 0
      let weight = 0
      for (let sy = math.floor(sy0); sy < math.ceil(sy1); sy++) {
        const wy = math.min(sy + 1, sy1) - math.max(sy, sy0)
        for (let sx = math.floor(sx0); sx < math.ceil(sx1); sx++) {
          const w = wy * (math.min(sx + 1, sx1) - math.max(sx, sx0))
          const i = (sy * src.width + sx) * 4
          r += src.data[i]! * w
          g += src.data[i + 1]! * w
          b += src.data[i + 2]! * w
          weight += w
        }
      }
      const o = (y * size.width + x) * 4
      out[o] = math.round(r / weight)
      out[o + 1] = math.round(g / weight)
      out[o + 2] = math.round(b / weight)
      out[o + 3] = 255
    }
  }
  return { width: size.width, height: size.height, data: out }
}

/** The picture cropped to the target's shape (the middle kept) and scaled to exactly `size`. */
export function fitToSize(src: Pixels, size: LookSize): Pixels {
  return scaleWindow(src, cropWindow(src, size), size)
}

/** The levels per channel of a reduced depth: 8-bit is 8 reds × 8 greens × 4 blues, 16-bit 32 × 64 × 32. */
function levelsOf(bits: 8 | 16): [number, number, number] {
  return bits === 8 ? [8, 8, 4] : [32, 64, 32]
}

/** The channel value nearest to `v` among `n` evenly spread levels. */
function snap(v: number, n: number): number {
  const level = math.min(n - 1, math.max(0, math.round((v * (n - 1)) / 255)))
  return math.round((level * 255) / (n - 1))
}

/** The palette colour nearest to (r, g, b); the lower index wins a tie. */
function nearest(palette: Rgb[], r: number, g: number, b: number): Rgb {
  let best = palette[0]!
  let bestDistance = Infinity
  for (const colour of palette) {
    const d = (colour[0] - r) ** 2 + (colour[1] - g) ** 2 + (colour[2] - b) ** 2
    if (d < bestDistance) {
      best = colour
      bestDistance = d
    }
  }
  return best
}

/** Reduces `pixels` (in place) to the look's colours, with its dithering. */
function reduce(pixels: Pixels, look: Look): void {
  const { colours, dithering } = look
  if (colours.kind === 'full') return
  const { width, height, data } = pixels
  const levels = colours.kind === 'depth' ? levelsOf(colours.bits) : null
  // The ordered dither moves a pixel by up to one step of the colour set before it is matched.
  const spread = levels
    ? levels.map((n) => 255 / (n - 1))
    : new Array<number>(3).fill(
        255 / math.cbrt(colours.kind === 'palette' ? colours.palette.length : 1),
      )
  const match = (r: number, g: number, b: number): Rgb =>
    levels
      ? [snap(r, levels[0]), snap(g, levels[1]), snap(b, levels[2])]
      : nearest((colours as { palette: Rgb[] }).palette, r, g, b)
  // Error diffusion carries the rest of each pixel's rounding to the next ones (Floyd–Steinberg).
  const carry = dithering === 'scattered' ? new Float32Array(width * height * 3) : null
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      let r = data[i]!
      let g = data[i + 1]!
      let b = data[i + 2]!
      if (dithering === 'patterned') {
        const t = (BAYER[y % 8]![x % 8]! + 0.5) / 64 - 0.5
        r += t * spread[0]!
        g += t * spread[1]!
        b += t * spread[2]!
      } else if (carry) {
        const c = (y * width + x) * 3
        r += carry[c]!
        g += carry[c + 1]!
        b += carry[c + 2]!
      }
      const [nr, ng, nb] = match(r, g, b)
      if (carry) {
        const er = r - nr
        const eg = g - ng
        const eb = b - nb
        const push = (dx: number, dy: number, f: number) => {
          const nx = x + dx
          const ny = y + dy
          if (nx < 0 || nx >= width || ny >= height) return
          const c = (ny * width + nx) * 3
          carry[c]! += er * f
          carry[c + 1]! += eg * f
          carry[c + 2]! += eb * f
        }
        push(1, 0, 7 / 16)
        push(-1, 1, 3 / 16)
        push(0, 1, 5 / 16)
        push(1, 1, 1 / 16)
      }
      data[i] = nr
      data[i + 1] = ng
      data[i + 2] = nb
    }
  }
}

/**
 * The game's version of a picture: cropped to fill and scaled to `size`, then brought to the look's
 * colours. The same picture and look always give the same bytes.
 */
export function bringToLook(src: Pixels, look: Look, size: LookSize): Pixels {
  const fitted = fitToSize(src, size)
  reduce(fitted, look)
  return fitted
}
