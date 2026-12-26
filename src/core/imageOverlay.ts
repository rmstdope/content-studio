import { z } from 'zod'
import { fitToSize, type Pixels } from './imagePixels'
import { parseColour, type LookSize } from './imageLook'

/**
 * What is laid on a chosen take as it is written for the game (as-325c): the supplied lettering,
 * or a pale disc with a cream rim on a flat colour. The game's list says which; nothing here
 * places anything by hand.
 */

/** `Math`, looked up once (as in `imagePixels`). */
const math = Math

/** A box of a picture as fractions of it. */
const Fraction = z.number().min(0).max(1)

/**
 * The game's ask for the supplied lettering: the file in the game's folder (a PNG with nothing
 * behind the name) and the box the name sits in, as fractions of the picture.
 */
export const LetteringAskSchema = z
  .object({
    file: z
      .string()
      .min(1)
      .refine((file) => !/^([/\\]|[a-z]:)/i.test(file) && !file.split(/[/\\]/).includes('..'), {
        error: 'use a path inside the project (no leading / and no ..)',
      })
      .refine((file) => /\.png$/i.test(file), { error: 'use a .png file' }),
    x: Fraction,
    y: Fraction,
    width: Fraction.positive(),
    height: Fraction.positive(),
  })
  .refine((box) => box.x + box.width <= 1.0001 && box.y + box.height <= 1.0001, {
    error: 'keep the box inside the picture',
  })

/** The game's ask for a disc: the flat colour behind it. */
export const DiscAskSchema = z.object({
  colour: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'use a colour like #1a2b3c'),
})

/** What is asked to be laid on one image. */
export type OverlayAsk =
  | { kind: 'lettering'; file: string; x: number; y: number; width: number; height: number }
  | { kind: 'disc'; colour: string }

/** The lettering file as it is now: not usable (and why), or usable, with its own size and content version. */
export type LetteringState =
  | { status: 'missing' | 'unreadable' | 'solid' }
  | { status: 'ok'; width: number; height: number; version: string }

/** What the picture written for the game carries, as the lock records it. */
export const LaidRecordSchema = z.union([
  z.object({
    lettering: z.object({
      file: z.string(),
      x: z.number(),
      y: z.number(),
      width: z.number(),
      height: z.number(),
      version: z.string(),
    }),
  }),
  z.object({ disc: z.object({ colour: z.string() }) }),
])

/** What the picture written for the game carries. */
export type LaidRecord = z.infer<typeof LaidRecordSchema>

/** Where a chosen picture stands with what is laid on it. */
export interface LaidState {
  /** The game does not have the chosen take yet, or has it without the name it should carry. */
  waiting: boolean
  /** It can be written again by itself: the game asks for something else than it carries, or waits no longer. */
  needsLaying: boolean
  /** The game has it with a lettering file that has since changed; only the person lays the new one. */
  oldLettering: boolean
}

/** The part of an ask that the game's list decides, as one comparable string. */
function askKey(ask: OverlayAsk | null): string {
  if (!ask) return ''
  return ask.kind === 'disc'
    ? `disc ${ask.colour.toLowerCase()}`
    : JSON.stringify([ask.file, ask.x, ask.y, ask.width, ask.height])
}

/** The same for what a written picture carries. */
function laidKey(laid: LaidRecord | undefined): string {
  if (!laid) return ''
  if ('disc' in laid) return askKey({ kind: 'disc', colour: laid.disc.colour })
  const { file, x, y, width, height } = laid.lettering
  return JSON.stringify([file, x, y, width, height])
}

/**
 * Where a chosen picture stands: what is asked now, the lettering file now, what the game's file
 * carries, and whether the choice was never written into the game (`unwritten`).
 */
export function laidState(
  ask: OverlayAsk | null,
  lettering: LetteringState | undefined,
  laid: LaidRecord | undefined,
  unwritten = false,
): LaidState {
  const named = ask?.kind === 'lettering'
  const carried = laid && 'lettering' in laid ? laid.lettering : undefined
  const usable = !named || lettering?.status === 'ok'
  const waiting = unwritten || (named && !carried)
  const needsLaying = usable && (askKey(ask) !== laidKey(laid) || waiting)
  const oldLettering =
    named && !needsLaying && carried !== undefined && lettering?.status === 'ok'
      ? carried.version !== lettering.version
      : false
  return { waiting, needsLaying, oldLettering }
}

/** Whether nothing in the picture is see-through: laid on, it would hide the painting. */
export function isSolid(picture: Pixels): boolean {
  for (let i = 3; i < picture.data.length; i += 4) if (picture.data[i] !== 255) return false
  return true
}

/**
 * `src` at `size`, each pixel the average of what it covers, the colours weighed by their opacity
 * so that see-through pixels lend none of theirs.
 */
function scaleWithAlpha(src: Pixels, size: LookSize): Pixels {
  const data = new Uint8Array(size.width * size.height * 4)
  for (let y = 0; y < size.height; y++) {
    const top = (y * src.height) / size.height
    const bottom = ((y + 1) * src.height) / size.height
    for (let x = 0; x < size.width; x++) {
      const left = (x * src.width) / size.width
      const right = ((x + 1) * src.width) / size.width
      let r = 0
      let g = 0
      let b = 0
      let a = 0
      let area = 0
      for (let sy = math.floor(top); sy < math.ceil(bottom); sy++) {
        const wy = math.min(sy + 1, bottom) - math.max(sy, top)
        for (let sx = math.floor(left); sx < math.ceil(right); sx++) {
          const w = wy * (math.min(sx + 1, right) - math.max(sx, left))
          const i = (sy * src.width + sx) * 4
          const opacity = src.data[i + 3]! * w
          r += src.data[i]! * opacity
          g += src.data[i + 1]! * opacity
          b += src.data[i + 2]! * opacity
          a += opacity
          area += w
        }
      }
      const o = (y * size.width + x) * 4
      if (a > 0) {
        data[o] = math.round(r / a)
        data[o + 1] = math.round(g / a)
        data[o + 2] = math.round(b / a)
        data[o + 3] = math.round(a / area)
      }
    }
  }
  return { width: size.width, height: size.height, data }
}

/** The painting with the lettering fitted whole inside `box`, centred in it, its shape kept. */
export function layLettering(
  painting: Pixels,
  lettering: Pixels,
  box: { x: number; y: number; width: number; height: number },
): Pixels {
  const boxWidth = box.width * painting.width
  const boxHeight = box.height * painting.height
  const scale = math.min(boxWidth / lettering.width, boxHeight / lettering.height)
  const size = {
    width: math.max(1, math.round(lettering.width * scale)),
    height: math.max(1, math.round(lettering.height * scale)),
  }
  const name = scaleWithAlpha(lettering, size)
  const left = math.round(box.x * painting.width + (boxWidth - size.width) / 2)
  const top = math.round(box.y * painting.height + (boxHeight - size.height) / 2)
  const data = painting.data.slice()
  for (let y = 0; y < size.height; y++) {
    if (top + y < 0 || top + y >= painting.height) continue
    for (let x = 0; x < size.width; x++) {
      if (left + x < 0 || left + x >= painting.width) continue
      const from = (y * size.width + x) * 4
      const to = ((top + y) * painting.width + left + x) * 4
      const a = name.data[from + 3]! / 255
      for (let c = 0; c < 3; c++) {
        data[to + c] = math.round(name.data[from + c]! * a + data[to + c]! * (1 - a))
      }
    }
  }
  return { width: painting.width, height: painting.height, data }
}

/** The disc's outer edge from each side, and the rim's width, as shares of the shorter side. */
const DISC_INSET = 0.08
const RIM_WIDTH = 0.025
/** The rim's cream. */
const RIM: readonly [number, number, number] = [233, 217, 176]

/**
 * The painting in a disc with a thin cream rim, inset from each side, on the flat colour: the
 * painting's own pale ground is the pale disc.
 */
export function layDisc(painting: Pixels, colour: string): Pixels {
  const { width, height } = painting
  const short = math.min(width, height)
  const outer = short / 2 - short * DISC_INSET
  const inner = outer - math.max(1, math.round(short * RIM_WIDTH))
  const side = math.max(1, math.ceil(inner * 2))
  const inside = fitToSize(painting, { width: side, height: side })
  const left = math.floor((width - side) / 2)
  const top = math.floor((height - side) / 2)
  const ground = parseColour(colour)
  const data = new Uint8Array(width * height * 4)
  /** How much of a pixel at distance `d` from the middle lies inside `radius`. */
  const covered = (radius: number, d: number) => math.max(0, math.min(1, radius - d + 0.5))
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const d = math.hypot(x + 0.5 - width / 2, y + 0.5 - height / 2)
      const disc = covered(outer, d)
      const paint = covered(inner, d)
      const sx = math.max(0, math.min(side - 1, x - left))
      const sy = math.max(0, math.min(side - 1, y - top))
      const from = (sy * side + sx) * 4
      const o = (y * width + x) * 4
      for (let c = 0; c < 3; c++) {
        const rimmed = RIM[c]! * disc + ground[c]! * (1 - disc)
        data[o + c] = math.round(inside.data[from + c]! * paint + rimmed * (1 - paint))
      }
      data[o + 3] = 255
    }
  }
  return { width, height, data }
}
