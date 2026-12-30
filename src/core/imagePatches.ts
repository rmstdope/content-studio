import { areaSpace } from './areaSpace'
import type { ChosenLost } from './chosenPicture'
import { NOT_KNOWN, type Chosen } from './lockRead'
import type { TakeChange } from './imageSmallMark'
import { z } from 'zod'
import { LikeTakeSchema, type LikeTake, type PatchLike } from './imagePatchLike'
import { EDIT_MODEL_IDS, type EditModelId, type ImageDownload } from './imageModels'
import { marginScale } from './takeLongSide'
import type { AreaBox, AreaRow, ImageRow, PatchRow } from './images'
import type { Look, LookSize } from './imageLook'
import {
  bringToLook,
  cropWindow,
  gameWindow,
  type CutPicture,
  type Pixels,
  type Window,
} from './imagePixels'

/**
 * How many pixels of a default take a mark computed from a named area reaches beyond the area on
 * every side; more on a larger take.
 */
export const PATCH_FEATHER = 24

/** Eases 0 to 1 in and out (a smoothstep). */
const smoothstep = (t: number) => t * t * (3 - 2 * t)

/** The narrowest side a marked area may have, in pixels of the take. */
export const PATCH_SMALLEST = 8

/** The marked area of a take, in whole pixels of the picture the model made. */
export const PatchAreaSchema = z.strictObject({
  x: z.number().int(),
  y: z.number().int(),
  width: z.number().int(),
  height: z.number().int(),
})

/** The marked area of a take. */
export type PatchArea = z.infer<typeof PatchAreaSchema>

/** One take of a patch on its board: a picture beside the board, as big as the image's take it lies over. */
export const PatchTakeSchema = z.strictObject({
  /** Per patch, never reused. */
  n: z.number().int().positive(),
  /** The number of the image's take it was painted on. */
  base: z.number().int().positive(),
  /**
   * For a patch the game asks for on top of another (as-evwv): the take of that patch it was
   * painted over, which itself carries what it lies on. Absent for a take painted straight on the image's take.
   */
  under: z.strictObject({ patch: z.string(), n: z.number().int().positive() }).optional(),
  seed: z.number().int(),
  /** The patch's words it was made from. */
  words: z.string(),
  /** The area it was made with. */
  area: PatchAreaSchema,
  /**
   * Set on a take copied onto a fine-tuned take of the image (as-v0bh): the take of the image its
   * paint was really made on, and whether a fine-tune changed the picture where it lies and the
   * person has not answered that. Absent on a take the model painted here.
   */
  carried: z
    .strictObject({ from: z.number().int().positive(), unanswered: z.boolean() })
    .optional(),
  /** It has been laid over the picture once; a take that has not shows "new". */
  seen: z.boolean().default(false),
  /** What its game version (`<n>.game.png`) was brought to (`lookKey`); absent until it is. */
  look: z.string().optional(),
  /** The edit model that made it; absent on a take made before there was a choice, which klein made. */
  model: z.enum(EDIT_MODEL_IDS).optional(),
  /** The image and take it was made to look like (as-87qg.2); absent for a take made from words alone. */
  like: LikeTakeSchema.optional(),
})

/** One take of a patch. */
export type PatchTake = z.infer<typeof PatchTakeSchema>

/**
 * A patch's board, `content-studio/cache/image-patches/<image>/<patch>/board.json`: the takes made,
 * the next number, and the take chosen on each take of the image (by its number).
 */
export const PatchBoardSchema = z.strictObject({
  next: z.number().int().positive().default(1),
  takes: z.array(PatchTakeSchema).default([]),
  chosen: z.record(z.string(), z.number().int().positive()).default({}),
  /**
   * The take of the patch the game gets on each take of the image: set by Choose, taken away by
   * Un-choose. A choice made before the game got patches is in `chosen` only.
   */
  inGame: z.record(z.string(), z.number().int().positive()).default({}),
})

/** A patch's board. */
export type PatchBoard = z.infer<typeof PatchBoardSchema>

/** How many takes of one patch one press can make. */
export const MAX_PATCH_TAKES_AT_ONCE = 10

/** The body of asking for takes of a patch: this many new ones (1 to 10) of an area, or a failed take again. */
export const MakePatchTakesBody = z.union([
  z.strictObject({
    count: z.number().int().min(1).max(MAX_PATCH_TAKES_AT_ONCE),
    area: PatchAreaSchema,
    /** The edit model for the new takes; klein when left out. */
    model: z.enum(EDIT_MODEL_IDS).optional(),
  }),
  z.strictObject({ retry: z.number().int().positive() }),
])

/** The body of choosing a take of a patch. */
export const ChoosePatchTakeBody = z.strictObject({ n: z.number().int().positive() })

/** The body of keeping patches painted on an earlier take as they are (as-v0bh): their ids. */
export const KeepPatchesBody = z.strictObject({ patches: z.array(z.string()).min(1) })

/** A take of a patch as the page shows it. */
export interface PatchTakeView {
  n: number
  area: PatchArea
  /** Made from words that have since changed. */
  earlier: boolean
  /** What it was made to look like; `earlier` when that image has another take in the game now. */
  like?: LikeTake & { earlier?: true }
  /** Copied onto this take of the image by a fine-tune, not painted on it (as-v0bh). */
  carried?: boolean
  /** Not yet laid over the picture. */
  isNew: boolean
  /**
   * The game's version: brought to the look now, being brought, brought to another look, or not
   * there (never brought, or its file is gone).
   */
  look: 'ready' | 'bringing' | 'old' | 'missing'
  /** While `bringing`: the game already has its picture, brought to this look or to another. */
  held?: 'current' | 'old'
  /** While `missing`: it was brought once and its file is gone, or it waits for upscaler weights not on this computer. */
  why?: 'lost' | 'upscaler'
  /** The game's picture was made for an image of another shape than the one listed now. */
  reshaped?: true
  /** The edit model that made it (klein for a take made before there was a choice). */
  model: EditModelId
  /** The take of the patch underneath it was painted over; absent for a take painted straight on the image's take. */
  under?: { patch: string; n: number } | undefined
  /** The box round what the take keeps, in the model's pixels; none when nothing is kept or its picture cannot be read. */
  kept: PatchArea | null
  /** Nothing, or only a few specks, kept: the model left the marked area (nearly) as it was; absent for a take that changed something or whose picture cannot be read. */
  changed?: TakeChange
}

/** A take of a patch waiting or being made. */
export interface PatchMakingView {
  n: number
  state: 'waiting' | 'making'
  /** Seconds since it started; 0 while it waits. */
  elapsed: number
  /** Seconds an edit is expected to take (a guess). */
  expected: number
  area: PatchArea
  /** The edit model making it. */
  model: EditModelId
  /** The image it is being made to look like. */
  like?: { title: string }
}

/** A take of a patch that failed, kept until it is made again. */
export interface PatchFailedView {
  n: number
  message: string
  area: PatchArea
  /** The edit model that failed. */
  model: EditModelId
  /** The image it was asked to look like, as it stands now; Try again goes by it. */
  like?: PatchLike
}

/** One patch of an image with its takes on the image's chosen take. */
export interface PatchWorkView {
  id: string
  /** The image the patch is to look like, as it stands now; absent for words alone. */
  like?: PatchLike
  takes: PatchTakeView[]
  making: PatchMakingView[]
  failed: PatchFailedView[]
  /** The patch is in the game, in another look than the style asks for now. */
  oldLook: boolean
  /** The edit models whose last take of this patch failed, until one of theirs works. */
  failedModels: EditModelId[]
  /**
   * What the game asks it to lie on top of, the bottom patch first, each with the take chosen on
   * the image's take in the game (null while it has none); absent for a patch straight on the
   * image and while the ask cannot be followed.
   */
  under?: { id: string; n: number | null }[] | undefined
  /**
   * The take of the patch chosen on the image's take in the game, or none; not known while the
   * images lock cannot be read.
   */
  chosen: Chosen
}

/** The image's take the patches lie over. */
export interface PatchedTake {
  n: number
  width: number
  height: number
  cropped: boolean
  /** The part of its picture the game's version is cut from when its worn edges are cut off; null when they are not. */
  trim: Window | null
}

/** The patches of an image as the page shows them: those made on the take the game shows. */
export interface ImagePatchesView {
  ok: true
  /**
   * The chosen take the patches lie over and its size, none when there is no picture of one to
   * patch; not known while the images lock cannot be read.
   */
  chosen: Chosen<PatchedTake>
  /** The size the game shows the image at. */
  game: { width: number; height: number }
  /** Why the takes cannot be brought to the game's look (the style); null when they can. */
  lookError: string | null
  /** What the game's versions are brought to now (`lookKey`); null when the style cannot be used. */
  lookKey: string | null
  /** The chosen take whose picture is lost, so nothing is painted on it. */
  chosenLost?: ChosenLost
  /** Whether takes of patches can be made on this computer, and why not if they cannot. */
  maker: { ok: true } | { ok: false; message: string; fix?: string; notYet?: true }
  /** Edit models this computer can't run, which no menu lists. */
  hidden?: EditModelId[]
  /** How much of each edit model's download is on this computer. */
  models: Record<EditModelId, ImageDownload>
  /** The image's patches the game lists, each with its takes. */
  patches: PatchWorkView[]
  /** What the press "Remake patches on this take" needs to know and has done. */
  remake: RemakeView
}

/** The latest press of "Remake patches on this take" on an image, as the page shows it. */
export interface RemakePressView {
  /** Takes the press queued, and the patches (ids, in the game's order) they are of. */
  total: number
  ids: string[]
  /** How many takes failed; `failed` names their patches. */
  failedTakes: number
  /** Takes of the press on the board, those stopped before they were made, and the patches with a failed take. */
  made: number
  stopped: number
  failed: string[]
  /** Any take of the press is waiting or being made. */
  running: boolean
  /** Seconds the takes still to make are expected to take (a guess). */
  left: number
  /** The edit model every take of the press is made with, but those `alsoKlein` names. */
  model: EditModelId
  /** Some patches of the press look like another image, so FLUX.2 klein makes theirs. */
  alsoKlein?: true | undefined
  /**
   * When the press remakes patches painted on an earlier take (as-v0bh): the takes of the image
   * they were painted on, ascending, and whether that is all it makes. Absent when it remakes none.
   */
  replaces?: { from: number[]; all: boolean } | undefined
}

/** What the page needs for the press: the area of the earlier choice of each patch, and the latest press. */
export interface RemakeView {
  /** By patch id: the area of the take chosen on the newest earlier take of the image. */
  earlier: Record<string, PatchArea>
  press: RemakePressView | null
  /** The edit models whose last take of any patch of the image failed. */
  failedModels: EditModelId[]
}

/** The body of the press: how many takes of each patch, and the marks the person drew (by patch id). */
export const RemakePatchesBody = z.strictObject({
  count: z.number().int().min(1).max(MAX_PATCH_TAKES_AT_ONCE),
  marks: z.record(z.string(), PatchAreaSchema),
  /** The edit model for every take of the press; klein when left out. */
  model: z.enum(EDIT_MODEL_IDS).optional(),
})

/** The named area the game ties a patch to, with the place it has now; null for a patch with no tie. */
export function tieOf(row: Pick<ImageRow, 'areas'>, patch: PatchRow): PatchTie | null {
  const area = patch.area === undefined ? undefined : row.areas.find((a) => a.id === patch.area)
  return area ? { title: area.title, box: area.box } : null
}

/** The mark over the whole of a picture of this size. */
export function wholeArea(size: { width: number; height: number }): PatchArea {
  return { x: 0, y: 0, width: size.width, height: size.height }
}

/** Whether a mark is the whole picture's: the link's, the key's, or a drag from edge to edge. */
export function isWholeArea(
  area: PatchArea | null,
  size: { width: number; height: number },
): boolean {
  return (
    area !== null &&
    area.x === 0 &&
    area.y === 0 &&
    area.width === size.width &&
    area.height === size.height
  )
}

/** Why this area cannot be patched on a picture of this size, or null when it can. */
export function checkPatchArea(
  area: PatchArea,
  size: { width: number; height: number },
): string | null {
  if (
    area.x < 0 ||
    area.y < 0 ||
    area.x + area.width > size.width ||
    area.y + area.height > size.height
  ) {
    return 'The marked area must be inside the picture.'
  }
  if (area.width < PATCH_SMALLEST || area.height < PATCH_SMALLEST) {
    return 'The marked area is too small to patch.'
  }
  return null
}

/** Out of 255 on the worst colour channel (smoothed), how far the edit must differ from the take outside the mark to count as changed. */
export const PATCH_CHANGED = 30

/** The same inside the mark, lower: what the edit was asked to change there, faint parts included (a hen's pale remnant, a fire's glow). */
export const PATCH_CHANGED_INSIDE = 14

/** The radius in pixels over which the difference is averaged, so that grain and dither do not count. */
const CHANGE_SMOOTH = 3

/**
 * A changed region at most this many pixels (of the smoothed difference) from one with a change
 * inside the mark is kept with it: a part parted from the rest only by a thin line of no change (a
 * black cat's neck against black shadow) stays on.
 */
const CHANGE_GAP = 12

/** A changed region of fewer pixels than this is a speck and is left alone. */
const CHANGE_SMALLEST = 40

/** The radius of each of the two blurs that soften the edge of what is kept. */
const KEEP_SOFT = 5

/** How many pixels a patch fades out over towards a side of the window that lies inside the picture. */
const WINDOW_FADE = 16

/** At a side of the window inside the picture, this many pixels never count as changed: a model's own edge. */
const WINDOW_BORDER = 4

/** Which sides of a picture continue into more of the take (it is a window of it): a patch fades out there. */
export interface OpenSides {
  left: boolean
  right: boolean
  top: boolean
  bottom: boolean
}

const CLOSED: OpenSides = { left: false, right: false, top: false, bottom: false }

/** The sides of `window` that lie inside a picture of `size` rather than on its edge. */
export function openSides(
  window: { x: number; y: number; width: number; height: number },
  size: { width: number; height: number },
): OpenSides {
  return {
    left: window.x > 0,
    right: window.x + window.width < size.width,
    top: window.y > 0,
    bottom: window.y + window.height < size.height,
  }
}

/** The values averaged over a square of radius `r` round each place (stopping at the edges). */
function boxBlur(values: Float32Array, width: number, height: number, r: number): Float32Array {
  const across = new Float32Array(values.length)
  const out = new Float32Array(values.length)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const from = Math.max(0, x - r)
      const to = Math.min(width - 1, x + r)
      let sum = 0
      for (let k = from; k <= to; k++) sum += values[y * width + k]!
      across[y * width + x] = sum / (to - from + 1)
    }
  }
  for (let y = 0; y < height; y++) {
    const from = Math.max(0, y - r)
    const to = Math.min(height - 1, y + r)
    for (let x = 0; x < width; x++) {
      let sum = 0
      for (let k = from; k <= to; k++) sum += across[k * width + x]!
      out[y * width + x] = sum / (to - from + 1)
    }
  }
  return out
}

/** Out of 255, how near black or white an edited value is left out of the drift outside the mark: a model's drift does not move them. */
const DRIFT_CLIPPED = 8

/** Out of 255, the tones nearest black and white over which the drift outside the mark eases out. */
const DRIFT_EASE = 32

/**
 * The edited picture with the drift of its colours taken away outside the mark: every pixel there
 * moved by the median offset (take minus edit, per channel) of them all, black and white left out.
 * `matchToTake` matches the mark itself first; this matches what lies round it, so a drift of the
 * whole picture is no change and an object kept past the mark is in the same colours on both sides
 * of its edge. The move eases out towards black and white, which a drift of the middle tones leaves
 * where they are, so outlines, shadows and highlights do not read as changed.
 */
export function matchOutside(edited: Pixels, take: Pixels, area: PatchArea): Pixels {
  const { width, height } = edited
  const inMark = (x: number, y: number) =>
    x >= area.x && x < area.x + area.width && y >= area.y && y < area.y + area.height
  // The median by counting: an offset is one of 511 values.
  const counts = [0, 1, 2].map(() => new Uint32Array(511))
  const totals = [0, 0, 0]
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (inMark(x, y)) continue
      const i = (y * width + x) * 4
      for (let c = 0; c < 3; c++) {
        const v = edited.data[i + c]!
        if (v < DRIFT_CLIPPED || v > 255 - DRIFT_CLIPPED) continue
        counts[c]![take.data[i + c]! - v + 255]!++
        totals[c]!++
      }
    }
  }
  const offset = counts.map((count, c) => {
    let seen = 0
    for (let v = 0; v < count.length; v++) {
      seen += count[v]!
      if (seen * 2 > totals[c]!) return v - 255
    }
    return 0 // no tone between black and white to measure
  })
  const data = new Uint8Array(edited.data)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (inMark(x, y)) continue
      const i = (y * width + x) * 4
      for (let c = 0; c < 3; c++) {
        const v = data[i + c]!
        const ease = Math.min(1, v / DRIFT_EASE, (255 - v) / DRIFT_EASE)
        data[i + c] = Math.max(0, Math.min(255, Math.round(v + offset[c]! * ease)))
      }
    }
  }
  return { width, height, data }
}

/**
 * The part of an edited picture to keep: what the edit changed. Every connected region where the
 * edit differs from the take (worst channel, averaged over a few pixels) by more than
 * `PATCH_CHANGED`, or `PATCH_CHANGED_INSIDE` inside the mark, and that touches the mark, is kept in
 * the edit's colours with a soft edge, and so is a region within `CHANGE_GAP` of one of those (one
 * step, no further); everything else is transparent, so the take shows. An object
 * the edit grew past the mark is kept whole, and the few levels a model drifts inside the mark leave
 * no rectangle. A side in `open` lies inside the take (the picture is a window of it): the patch
 * fades out towards it, so a change reaching it shows no line. Specks are left alone.
 */
export function keepChanged(
  edited: Pixels,
  take: Pixels,
  area: PatchArea,
  open: OpenSides = CLOSED,
): Pixels {
  const { width, height } = edited
  const count = width * height
  const inMark = (x: number, y: number) =>
    x >= area.x && x < area.x + area.width && y >= area.y && y < area.y + area.height
  const difference = new Float32Array(count)
  for (let p = 0; p < count; p++) {
    let most = 0
    for (let c = 0; c < 3; c++) {
      most = Math.max(most, Math.abs(edited.data[p * 4 + c]! - take.data[p * 4 + c]!))
    }
    difference[p] = most
  }
  const smooth = boxBlur(difference, width, height, CHANGE_SMOOTH)
  const changed = new Uint8Array(count)
  const left = open.left ? WINDOW_BORDER : 0
  const right = width - (open.right ? WINDOW_BORDER : 0)
  const top = open.top ? WINDOW_BORDER : 0
  const bottom = height - (open.bottom ? WINDOW_BORDER : 0)
  for (let y = top; y < bottom; y++) {
    for (let x = left; x < right; x++) {
      const bar = inMark(x, y) ? PATCH_CHANGED_INSIDE : PATCH_CHANGED
      if (smooth[y * width + x]! > bar) changed[y * width + x] = 1
    }
  }

  /** Calls `each` with the places of every connected region of those `inside` says belong. */
  const regions = (inside: (p: number) => boolean, each: (changes: number[]) => void) => {
    const seen = new Uint8Array(count)
    const stack: number[] = []
    const visit = (q: number) => {
      if (seen[q] || !inside(q)) return
      seen[q] = 1
      stack.push(q)
    }
    for (let start = 0; start < count; start++) {
      if (seen[start] || !inside(start)) continue
      seen[start] = 1
      stack.push(start)
      const changes: number[] = []
      while (stack.length > 0) {
        const p = stack.pop()!
        changes.push(p)
        const x = p % width
        if (x > 0) visit(p - 1)
        if (x < width - 1) visit(p + 1)
        if (p >= width) visit(p - width)
        if (p + width < count) visit(p + width)
      }
      each(changes)
    }
  }

  // The regions with a change inside the mark are kept; a region parted from one of them only by
  // a thin line of no change is kept with it, one step only, so that nothing chains on from there.
  const keep = new Float32Array(count)
  const others: number[][] = []
  regions(
    (p) => changed[p] === 1,
    (changes) => {
      if (changes.length < CHANGE_SMALLEST) return
      if (changes.some((p) => inMark(p % width, Math.floor(p / width)))) {
        for (const p of changes) keep[p] = 1
      } else {
        others.push(changes)
      }
    },
  )
  const near = boxBlur(keep, width, height, CHANGE_GAP)
  for (const changes of others) {
    if (changes.some((p) => near[p]! > 0)) for (const p of changes) keep[p] = 1
  }

  const soft = boxBlur(boxBlur(keep, width, height, KEEP_SOFT), width, height, KEEP_SOFT)
  const data = new Uint8Array(count * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x
      // More than the blur's share, so the kept region is whole a little inside its edge.
      let t = Math.min(1, soft[p]! * 1.6)
      const toSide = Math.min(
        open.left ? x + 0.5 : Infinity,
        open.right ? width - x - 0.5 : Infinity,
        open.top ? y + 0.5 : Infinity,
        open.bottom ? height - y - 0.5 : Infinity,
      )
      t *= smoothstep(Math.min(1, toSide / WINDOW_FADE))
      const alpha = Math.round(255 * smoothstep(t))
      if (alpha === 0) continue
      data.set(
        [edited.data[p * 4]!, edited.data[p * 4 + 1]!, edited.data[p * 4 + 2]!, alpha],
        p * 4,
      )
    }
  }
  return { width, height, data }
}

/** How many pixels outside a side of the marked area are compared with the take. */
export const PATCH_MATCH_BAND = 8

/** The difference from the take inside the area once the drift is corrected, out of 255 on the worst colour channel, above which a patch is taken as asked for. */
export const PATCH_BIG_DIFFERENCE = 30

/** The distance in pixels over which a big difference eases in from the sides. */
export const PATCH_EASE = 48

/** How many positions each way along a side the median is taken over, so that one speck does not set the colour. */
const MATCH_SMOOTH = 24

/** Out of 255, how far a place along a side may differ from the drift around the area and still be followed in full. */
const MATCH_FOLLOW = 22

/** Out of 255, how far beyond `MATCH_FOLLOW` a place may differ before it is not followed at all: it is something the edit painted there. */
const MATCH_IGNORE = 8

/** The median of the values, which it sorts in place. */
const middle = (values: number[]) => values.sort((x, y) => x - y)[values.length >> 1]!

/** Out of 255, how close two offsets must be on every channel to count as the same tone when grouping the places. */
const MATCH_SAME = 8

/** At most this many offsets are compared with each other when grouping the places. */
const MATCH_SAMPLES = 400

/** Whether two offsets are within `limit` of each other on every channel. */
const within = (a: number[], b: number[], limit: number) =>
  [0, 1, 2].every((c) => Math.abs(a[c]! - b[c]!) <= limit)

/**
 * The offset to take as the drift around the area: of the tones that many places agree on (within
 * `MATCH_SAME` on every channel; any group at least a quarter as big as the biggest), the one
 * nearest `anchor`, the median offset of the whole picture, as the median of that group, or the anchor itself when that group is more than `MATCH_FOLLOW` from it and at least a tenth of the places agree with the anchor (within `MATCH_SAME`). The whole
 * picture is mostly untouched by the edit, so its median is the drift even where objects cover most
 * of the strip around the area, unless no place of the strip agrees with it (a sky shifted far while the rest stayed), when the strip's own tone is taken, and among tones that are about equally common (a gradual drift) it
 * keeps the middle one instead of an end.
 */
function driftAround(offsets: [number, number, number][], anchor: number[]): number[] {
  const step = Math.max(1, Math.ceil(offsets.length / MATCH_SAMPLES))
  const sample = offsets.filter((_, k) => k % step === 0)
  const groups = sample.map((o) => sample.filter((other) => within(o, other, MATCH_SAME)))
  const biggest = Math.max(...groups.map((g) => g.length))
  let best: number[] = anchor
  let nearest = Infinity
  for (const group of groups) {
    if (group.length * 4 < biggest) continue
    const centre = [0, 1, 2].map((c) => middle(group.map((o) => o[c]!)))
    const gap = [0, 1, 2].reduce((sum, c) => sum + Math.abs(centre[c]! - anchor[c]!), 0)
    if (gap < nearest) {
      nearest = gap
      best = centre
    }
  }
  if (within(best, anchor, MATCH_FOLLOW)) return best
  // A tone far from the picture's own median is objects, not drift, when the strip holds a real
  // cluster of places at that median (a few blended or stray places are not one). With none, the
  // edit changed all of what lies around the area (a sky shifted while the rest of the picture
  // stayed) and the strip's own tone is the drift.
  const atAnchor = sample.filter((o) => within(o, anchor, MATCH_SAME)).length
  return atAnchor * 10 >= sample.length ? anchor : best
}

/** One side of the marked area with the colour offset (take minus edit) measured next to it. */
interface MatchSide {
  /** The distance in pixels from a point of the area to this side. */
  distance: (x: number, y: number) => number
  /** The offset by colour channel next to the place along the side that this point is nearest. */
  offsetAt: (x: number, y: number) => [number, number, number]
}

/**
 * The edited picture with its colours matched to the take around the marked area, so that the patch
 * shows no seam. Along each side of the area that is not on the picture's edge, the strip just
 * outside it tells how far the edit's colours drift from the take there, place by place, so an area
 * across a horizon is matched against the sky and the grass separately. A small difference (the drift is all
 * there is) is corrected across the whole area; a big one (above `PATCH_BIG_DIFFERENCE`, left inside the area once the drift outside is corrected) is what was asked for, so only the
 * sides are brought to the take and the difference eases in from them. An area with no side to
 * look at is returned as painted.
 */
export function matchToTake(edited: Pixels, take: Pixels, area: PatchArea): Pixels {
  const { width, height } = edited
  const right = area.x + area.width
  const bottom = area.y + area.height
  const offsetAtPixel = (x: number, y: number): [number, number, number] => {
    const i = (y * width + x) * 4
    return [
      take.data[i]! - edited.data[i]!,
      take.data[i + 1]! - edited.data[i + 1]!,
      take.data[i + 2]! - edited.data[i + 2]!,
    ]
  }
  /** The offsets along one side: for each position, the mean over the strip's depth. */
  const along = (
    count: number,
    start: number,
    pixel: (position: number, depth: number) => [number, number, number],
    depths: number,
  ): [number, number, number][] =>
    Array.from({ length: count }, (_, k) => {
      const sum: [number, number, number] = [0, 0, 0]
      for (let d = 0; d < depths; d++) {
        const o = pixel(start + k, d)
        sum[0] += o[0]
        sum[1] += o[1]
        sum[2] += o[2]
      }
      return sum.map((v) => v / depths) as [number, number, number]
    })
  /** The offsets with each position replaced by the median over its neighbours: it follows a step such as a horizon instead of smearing it. */
  const smooth = (raw: [number, number, number][]): [number, number, number][] =>
    raw.map((_, k) => {
      const window = raw.slice(
        Math.max(0, k - MATCH_SMOOTH),
        Math.min(raw.length, k + MATCH_SMOOTH + 1),
      )
      return [0, 1, 2].map((c) => middle(window.map((o) => o[c]!))) as [number, number, number]
    })

  const band = (room: number) => Math.min(PATCH_MATCH_BAND, room)
  const strips: {
    offsets: [number, number, number][]
    distance: MatchSide['distance']
    index: (x: number, y: number) => number
  }[] = []
  if (area.x > 0) {
    const offsets = along(
      area.height,
      area.y,
      (y, d) => offsetAtPixel(area.x - 1 - d, y),
      band(area.x),
    )
    strips.push({ offsets, distance: (x) => x - area.x + 0.5, index: (_x, y) => y - area.y })
  }
  if (right < width) {
    const offsets = along(
      area.height,
      area.y,
      (y, d) => offsetAtPixel(right + d, y),
      band(width - right),
    )
    strips.push({ offsets, distance: (x) => right - x - 0.5, index: (_x, y) => y - area.y })
  }
  if (area.y > 0) {
    const offsets = along(
      area.width,
      area.x,
      (x, d) => offsetAtPixel(x, area.y - 1 - d),
      band(area.y),
    )
    strips.push({ offsets, distance: (_x, y) => y - area.y + 0.5, index: (x) => x - area.x })
  }
  if (bottom < height) {
    const offsets = along(
      area.width,
      area.x,
      (x, d) => offsetAtPixel(x, bottom + d),
      band(height - bottom),
    )
    strips.push({ offsets, distance: (_x, y) => bottom - y - 0.5, index: (x) => x - area.x })
  }

  // Something the edit painted just outside the area (a bird, a cloud) is far from the drift
  // around the area, and carried inward it would streak the area: such a place takes that
  // tone instead, gradually, so no hard step shows. This is judged before smoothing, so that
  // objects covering most of a side cannot outvote the sky.
  if (strips.length > 0) {
    // The median offset of the whole picture outside the area, from a sparse grid of places.
    const grid: [number, number, number][] = []
    const stride = Math.max(1, Math.floor(Math.sqrt((width * height) / MATCH_SAMPLES)))
    for (let y = 0; y < height; y += stride) {
      for (let x = 0; x < width; x += stride) {
        if (x >= area.x && x < right && y >= area.y && y < bottom) continue
        grid.push(offsetAtPixel(x, y))
      }
    }
    const basis = grid.length > 0 ? grid : strips.flatMap((strip) => strip.offsets)
    const anchor = [0, 1, 2].map((c) => middle(basis.map((o) => o[c]!)))
    const reference = driftAround(
      strips.flatMap((strip) => strip.offsets),
      anchor,
    )
    for (const { offsets } of strips) {
      for (const o of offsets) {
        for (let c = 0; c < 3; c++) {
          const t = Math.max(
            0,
            Math.min(1, (Math.abs(o[c]! - reference[c]!) - MATCH_FOLLOW) / MATCH_IGNORE),
          )
          o[c] = o[c]! + (reference[c]! - o[c]!) * smoothstep(t)
        }
      }
    }
  }
  const sides: MatchSide[] = strips.map((strip) => {
    const offsets = smooth(strip.offsets)
    return { distance: strip.distance, offsetAt: (x, y) => offsets[strip.index(x, y)]! }
  })

  const data = new Uint8Array(edited.data)
  if (sides.length === 0) return { width, height, data }

  // The correction at each pixel of the area: the sides' offsets, weighted by closeness.
  const correction = new Float32Array(area.width * area.height * 3)
  const nearest = new Float32Array(area.width * area.height)
  for (let y = area.y; y < bottom; y++) {
    for (let x = area.x; x < right; x++) {
      const sum = [0, 0, 0]
      let weights = 0
      let near = Infinity
      for (const side of sides) {
        const d = side.distance(x, y)
        near = Math.min(near, d)
        const w = 1 / ((d + 1) * (d + 1))
        const o = side.offsetAt(x, y)
        sum[0]! += w * o[0]
        sum[1]! += w * o[1]
        sum[2]! += w * o[2]
        weights += w
      }
      const k = (y - area.y) * area.width + (x - area.x)
      for (let c = 0; c < 3; c++) correction[k * 3 + c] = sum[c]! / weights
      nearest[k] = near
    }
  }

  // How far the edit still differs from the take inside the area once the drift outside is
  // corrected: what the instruction asked for. Little is a drift; a lot is taken as asked for.
  const residual = [0, 0, 0]
  for (let y = area.y; y < bottom; y++) {
    for (let x = area.x; x < right; x++) {
      const k = (y - area.y) * area.width + (x - area.x)
      const i = (y * width + x) * 4
      for (let c = 0; c < 3; c++) {
        residual[c]! += Math.abs(edited.data[i + c]! + correction[k * 3 + c]! - take.data[i + c]!)
      }
    }
  }
  const big = Math.max(...residual) / (area.width * area.height) > PATCH_BIG_DIFFERENCE

  for (let y = area.y; y < bottom; y++) {
    for (let x = area.x; x < right; x++) {
      const k = (y - area.y) * area.width + (x - area.x)
      let strength = 1
      if (big) {
        const t = Math.min(1, nearest[k]! / PATCH_EASE)
        strength = 1 - smoothstep(t)
      }
      const i = (y * width + x) * 4
      for (let c = 0; c < 3; c++) {
        const v = edited.data[i + c]! + strength * correction[k * 3 + c]!
        data[i + c] = Math.max(0, Math.min(255, Math.round(v)))
      }
    }
  }
  return { width, height, data }
}

/** The named area the game ties a patch to: its title, and where it is (null while it is not placed). */
export interface PatchTie {
  title: string
  box: AreaBox | null
}

/** A mark drawn on a picture of one size, in the pixels of another of the same shape, kept inside it. */
export function scaleArea(
  area: PatchArea,
  from: { width: number; height: number },
  to: { width: number; height: number },
): PatchArea {
  if (from.width === to.width && from.height === to.height) return area
  const sx = to.width / from.width
  const sy = to.height / from.height
  const x = Math.min(to.width, Math.round(area.x * sx))
  const y = Math.min(to.height, Math.round(area.y * sy))
  return {
    x,
    y,
    width: Math.min(to.width, Math.round((area.x + area.width) * sx)) - x,
    height: Math.min(to.height, Math.round((area.y + area.height) * sy)) - y,
  }
}

/**
 * The mark a named area gives a patch on a take: the area (a box in the game's pixels, `areaSpace`
 * of the image's size, scaled to the part of the take the game's picture is cut from, `gameWindow`), grown on every side by `PATCH_FEATHER` (scaled to the take) so the model sees the whole thing with a
 * margin and the lower bar for a change covers it, and stopping at the picture's edges. Null when
 * the result cannot be patched.
 */
export function markFromArea(
  box: AreaBox,
  image: { width: number; height: number },
  take: CutPicture,
): PatchArea | null {
  const space = areaSpace(image)
  const on = gameWindow(take, image)
  const sx = on.width / space.width
  const sy = on.height / space.height
  const margin = Math.round(PATCH_FEATHER * marginScale(take))
  const x1 = Math.max(0, on.x + Math.round(box.x * sx) - margin)
  const y1 = Math.max(0, on.y + Math.round(box.y * sy) - margin)
  const x2 = Math.min(take.width, on.x + Math.round((box.x + box.width) * sx) + margin)
  const y2 = Math.min(take.height, on.y + Math.round((box.y + box.height) * sy) + margin)
  const mark = { x: x1, y: y1, width: x2 - x1, height: y2 - y1 }
  return checkPatchArea(mark, take) ? null : mark
}

/**
 * How many dots of the game's picture round what a patch keeps may still differ in its game
 * version. An upscaler reads widely round each pixel, so the change spreads faintly over the whole
 * picture; further out than this it is left to the picture underneath.
 */
export const PATCH_GAME_MARGIN = 8

/** The dots of the game's picture a patch may change: round what it keeps, or null when nothing. */
function patchReach(patch: Pixels, size: LookSize): PatchArea | null {
  const box = keptBox(patch)
  if (!box) return null
  const crop = cropWindow(patch, size)
  const side = (start: number, length: number, from: number, cut: number, whole: number) => {
    const scale = whole / cut
    const low = Math.max(0, Math.floor((start - from) * scale) - PATCH_GAME_MARGIN)
    const high = Math.min(whole, Math.ceil((start + length - from) * scale) + PATCH_GAME_MARGIN)
    return { low, length: Math.max(0, high - low) }
  }
  const across = side(box.x, box.width, crop.x, crop.width, size.width)
  const down = side(box.y, box.height, crop.y, crop.height, size.height)
  return { x: across.low, y: down.low, width: across.length, height: down.length }
}

/**
 * The patch as the game gets it: a transparent picture of the game's size that keeps only the dots
 * the patch changes. The take with the patch painted in (the patch blended over it by its own
 * transparency) and the take alone are both brought to the look, and a dot of the first that
 * differs from the second is kept, fully solid, when it is at or within `PATCH_GAME_MARGIN` of
 * what the patch keeps; every other dot is fully transparent. The soft edge thus fades out in the
 * look's own dither, and laid over the take's game version the result is the painted take brought
 * to the look, round the patch exactly. `sources` are the two pictures brought from, upscaled when
 * the take is smaller than the game's size; `take` and `patch` are always at the take's size.
 */
export function gamePatch(
  take: Pixels,
  patch: Pixels,
  look: Look,
  size: LookSize,
  sources: { take: Pixels; painted: Pixels } = { take, painted: layerPatch(take, patch) },
): Pixels {
  const data = new Uint8Array(size.width * size.height * 4)
  const reach = patchReach(patch, size)
  if (!reach) return { width: size.width, height: size.height, data }
  const before = bringToLook(sources.take, look, size)
  const after = bringToLook(sources.painted, look, size)
  for (let y = reach.y; y < reach.y + reach.height; y++) {
    for (let x: number = reach.x; x < reach.x + reach.width; x++) {
      const i = (y * size.width + x) * 4
      if (
        before.data[i] === after.data[i] &&
        before.data[i + 1] === after.data[i + 1] &&
        before.data[i + 2] === after.data[i + 2]
      ) {
        continue
      }
      data.set([after.data[i]!, after.data[i + 1]!, after.data[i + 2]!, 255], i)
    }
  }
  return { width: size.width, height: size.height, data }
}

/** What the page asks first about: choosing a take, un-choosing the chosen one, or dropping a take. */
export type SetAsideAsk =
  { kind: 'choose'; n: number } | { kind: 'unchoose' } | { kind: 'drop'; n: number }

/** What a question about patches set aside names: the titles that leave, and those that come back. */
export interface SetAsideQuestion {
  /** The take the leaving patches were chosen on (the take in the game, or the one dropped). */
  from: number
  /** Titles of the chosen patches of `from`, in the game's order. */
  leaving: string[]
  /** The take being chosen; null on Un-choose and Drop. */
  to: number | null
  /** Titles of the patches chosen on `to`, which come back. */
  returning: string[]
  /** Titles of the named areas with a box on `from`, in the game's order. */
  leavingAreas: string[]
  /** How many named areas have a box on `to`, which come back. */
  returningAreas: number
}

/** What an image's view says of its choice, or an answer that is not a view. */
type ChoiceAnswer = { chosen: Chosen<unknown> } | { ok: false } | null | undefined

/**
 * What is chosen for an image: the list row's answer, not known when the row does not know or when
 * any of the image's own views (takes, patches; each may be unloaded, or an error) found the lock
 * unreadable. The list can be older than the views, so either says it. The one answer every page
 * asks before saying what is chosen.
 */
export function imageChosen(
  row: Pick<ImageRow, 'chosen'>,
  ...views: readonly ChoiceAnswer[]
): Chosen {
  const unread = views.some((view) => !!view && 'chosen' in view && !view.chosen.known)
  return unread ? NOT_KNOWN : row.chosen
}

/**
 * The patches the game still asks for that need making again: one with a take chosen on a take of
 * the image other than the one in the game, and none on that one, in the game's order. Nothing
 * while what is chosen is not known: that is not the same as none being chosen.
 */
export function makeAgainOf(row: Pick<ImageRow, 'chosen' | 'patches'>): PatchRow[] {
  if (!row.chosen.known) return []
  const { take } = row.chosen
  return row.patches.filter(
    (patch) =>
      !(take !== null && patch.chosenOn.includes(take)) &&
      (patch.chosenOn.length > 0 || patch.chosenOnGone || patch.stale !== undefined),
  )
}

/**
 * The patches in the game that were painted on an earlier take than the one they lie on, where a
 * fine-tune changed the picture under them and the person has not answered that, in the game's
 * order (as-v0bh). One that needs making again is left out: that already says more.
 */
export function paintedEarlierOf(row: Pick<ImageRow, 'chosen' | 'patches'>): PatchRow[] {
  if (!row.chosen.known) return []
  const again = new Set(makeAgainOf(row))
  return row.patches.filter((patch) => patch.paintedEarlier !== undefined && !again.has(patch))
}

/**
 * Those of the patches `ids` names that lie on no other of them, in the game's order: a new take of
 * that one is what is asked.
 */
export function lowestOf(patches: readonly PatchRow[], ids: ReadonlySet<string>): PatchRow[] {
  return patches.filter((patch) => {
    if (!ids.has(patch.id)) return false
    const stack = stackOf(patches, patch.id)
    return !stack.ok || !stack.under.some((under) => ids.has(under.id))
  })
}

/**
 * The titles of the patches the game does not show because a picture is gone (`notShown`), without
 * those lying on another of them (`lowestOf`).
 */
export function unshownPatches(patches: readonly PatchRow[]): string[] {
  const unshown = new Set(patches.filter((p) => p.notShown).map((p) => p.id))
  return lowestOf(patches, unshown).map((patch) => patch.title)
}

/**
 * The titles of the patches the game still shows but cannot be brought to the look, the picture of
 * one of `gone` being needed for it (as-omjl). One the game already does not show is left to
 * `unshownPatches`, as is one lying on such a patch.
 */
export function needTakePatches(patches: readonly PatchRow[], gone: ReadonlySet<string>): string[] {
  const without = patches.filter((p) => p.notShown || gone.has(p.id)).map((p) => p.id)
  return lowestOf(patches, new Set(without))
    .filter((patch) => !patch.notShown)
    .map((patch) => patch.title)
}

/** Whether two marked areas of one take share at least one dot; areas that only share a border do not. */
export function patchBoxesOverlap(a: PatchArea, b: PatchArea): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

/**
 * The pairs of patches whose chosen takes (on the take of the image in the game) were made with
 * areas that overlap, each pair once with the earlier patch first, ordered by the first then the
 * second, in the game's order.
 */
export function overlappingPatches(patches: readonly PatchRow[]): [PatchRow, PatchRow][] {
  const pairs: [PatchRow, PatchRow][] = []
  const areaOf = (patch: PatchRow) => (patch.chosenArea.known ? patch.chosenArea.take : null)
  patches.forEach((first, i) => {
    const firstArea = areaOf(first)
    if (!firstArea) return
    for (const second of patches.slice(i + 1)) {
      // A patch on top of another is meant to lie over it.
      const stacked = (a: PatchRow, b: PatchRow) => {
        const stack = stackOf(patches, a.id)
        return stack.ok && stack.under.some((p) => p.id === b.id)
      }
      if (stacked(first, second) || stacked(second, first)) continue
      const area = areaOf(second)
      if (area && patchBoxesOverlap(firstArea, area)) {
        pairs.push([first, second])
      }
    }
  })
  return pairs
}

/**
 * What to ask before the ask changes the image's takes, or null when nothing needs asking: the
 * chosen patches and the placed named areas of the take in the game leave on Choose and Un-choose
 * (unless they come back on the new take), and those chosen or placed on a dropped take can no
 * longer be brought back.
 */
export function setAsideQuestion(
  row: Pick<ImageRow, 'chosen' | 'patches' | 'areas'>,
  ask: SetAsideAsk,
): SetAsideQuestion | null {
  // While it is not known no take is known to be in the game; nothing can be chosen then.
  const inGame = row.chosen.known ? row.chosen.take : null
  const from = ask.kind === 'drop' ? ask.n : inGame
  if (from === null) return null
  const to = ask.kind === 'choose' ? ask.n : null
  const back = (patch: PatchRow) => to !== null && patch.chosenOn.includes(to)
  const backArea = (area: AreaRow) => to !== null && area.boxes[to] !== undefined
  // Dropping a take sets nothing aside for what the game still has through its own take.
  const dropShown = (has: boolean) => ask.kind === 'drop' && inGame !== null && has
  const leaving = row.patches.filter(
    (p) => p.chosenOn.includes(from) && !back(p) && !dropShown(p.chosenOn.includes(inGame!)),
  )
  const leavingAreas = row.areas.filter(
    (a) =>
      a.boxes[from] !== undefined && !backArea(a) && !dropShown(a.boxes[inGame!] !== undefined),
  )
  if (leaving.length === 0 && leavingAreas.length === 0) return null
  return {
    from,
    leaving: leaving.map((p) => p.title),
    to,
    returning: row.patches.filter(back).map((p) => p.title),
    leavingAreas: leavingAreas.map((a) => a.title),
    returningAreas: row.areas.filter(backArea).length,
  }
}

/**
 * The patches one press of "Remake patches on this take" covers, in the game's order: those that
 * need making again (`makeAgainOf`) and have no take on the take in the game, none finished,
 * waiting, being made or failed; and those painted on an earlier take (`paintedEarlierOf`) with no
 * take the model painted here, nothing waiting, being made or failed (the take carried over to it
 * does not count).
 */
export function remakeCovered(
  row: Pick<ImageRow, 'chosen' | 'patches'>,
  work: readonly Pick<PatchWorkView, 'id' | 'takes' | 'making' | 'failed'>[],
): PatchRow[] {
  // No take in the game, or not known: there is nothing to make again on.
  if (!row.chosen.known || row.chosen.take === null) return []
  const again = new Set(makeAgainOf(row))
  const painted = new Set(paintedEarlierOf(row))
  return row.patches.filter((patch) => {
    if (!again.has(patch) && !painted.has(patch)) return false
    const w = work.find((p) => p.id === patch.id)
    if (!w) return true
    const takes = painted.has(patch) ? w.takes.filter((t) => !t.carried) : w.takes
    return !takes.length && !w.making.length && !w.failed.length
  })
}

/** What is known of a covered patch's place: the person's mark, its named area, the area it was chosen with. */
export interface RemakeCandidate {
  id: string
  title: string
  /** A mark the person drew on the patch and has not yet used. */
  mark: PatchArea | null
  /** The named area the game ties the patch to, with where it is now. */
  tie: PatchTie | null
  /** The area of the take chosen on the newest earlier take of the image. */
  earlier: PatchArea | null
}

/** What a press makes: each patch with the area to make it from, and those left out for lack of one. */
export interface RemakePlan {
  make: { id: string; title: string; area: PatchArea }[]
  leftOut: { id: string; title: string }[]
}

/**
 * The area each covered patch is remade from, the first of these that exists and fits the picture:
 * the person's own mark, the place its named area has now, the area it was chosen with. A patch
 * with none is left out. Nothing here moves a saved area or a named area.
 */
export function planRemake(
  candidates: readonly RemakeCandidate[],
  image: { width: number; height: number },
  take: CutPicture,
): RemakePlan {
  const plan: RemakePlan = { make: [], leftOut: [] }
  const fits = (area: PatchArea | null) => (area && !checkPatchArea(area, take) ? area : null)
  for (const c of candidates) {
    const area =
      fits(c.mark) ?? (c.tie?.box ? markFromArea(c.tie.box, image, take) : null) ?? fits(c.earlier)
    if (area) plan.make.push({ id: c.id, title: c.title, area })
    else plan.leftOut.push({ id: c.id, title: c.title })
  }
  return plan
}

/**
 * The box round everything a patch take keeps: every pixel with any opacity, its soft edge
 * included, in the take's own pixels. None when nothing is visible.
 */
export function keptBox(pixels: Pixels): PatchArea | null {
  let left = pixels.width
  let top = pixels.height
  let right = -1
  let bottom = -1
  for (let y = 0; y < pixels.height; y++) {
    for (let x = 0; x < pixels.width; x++) {
      if (pixels.data[(y * pixels.width + x) * 4 + 3] === 0) continue
      if (x < left) left = x
      if (x > right) right = x
      if (y < top) top = y
      if (y > bottom) bottom = y
    }
  }
  if (right < 0) return null
  return { x: left, y: top, width: right - left + 1, height: bottom - top + 1 }
}

/** What `stackOf` needs of a patch. */
export interface Stackable {
  id: string
  title: string
  /** The id of the patch the game asks this one to lie on top of. */
  over?: string | undefined
}

/** Why the game's ask for a patch on top of another cannot be followed. */
export interface StackProblem {
  kind: 'unknown' | 'itself' | 'loop'
  /** The red line on the open patch. */
  text: string
  /** The words in the act's row, after the patch's title. */
  rowText: string
}

/**
 * What a patch lies on top of: the patches underneath it, the bottom one first (none for a patch
 * straight on the image), or why the game's ask cannot be followed: a patch the image does not
 * have, the patch itself, or a loop through it. A mistake of a patch further down is that patch's.
 */
export function stackOf<T extends Stackable>(
  patches: readonly T[],
  id: string,
): { ok: true; under: T[] } | ({ ok: false } & StackProblem) {
  const fix = ' Fix the game’s list, then Refresh from the game.'
  const byId = new Map(patches.map((p) => [p.id, p]))
  const under: T[] = []
  const seen = new Set([id])
  let at = byId.get(id)?.over
  while (at !== undefined) {
    if (at === id) {
      if (under.length === 0) {
        return {
          ok: false,
          kind: 'itself',
          text: `The game asks for this on top of itself.${fix}`,
          rowText: 'the game asks for it on top of itself',
        }
      }
      // The last is the patch asked for; the first is the one that asks for this patch.
      const next = under[under.length - 1]!
      const first = under[0]!
      return {
        ok: false,
        kind: 'loop',
        text: `The game asks for this on top of ${next.title}, and for ${first.title} on top of this.${fix}`,
        rowText: `the game asks for it on top of ${next.title}, and for ${first.title} on top of it`,
      }
    }
    const patch = byId.get(at)
    if (!patch) {
      if (under.length) break
      return {
        ok: false,
        kind: 'unknown',
        text: `The game asks for this on top of “${at}”, which is not one of this image’s patches.${fix}`,
        rowText: `the game asks for it on top of “${at}”`,
      }
    }
    if (seen.has(at)) break
    seen.add(at)
    under.unshift(patch)
    at = patch.over
  }
  return { ok: true, under }
}

/** What `choiceOn` reads of a patch's board. */
export interface ChoiceBoard {
  chosen: Record<string, number>
  takes: { n: number; under?: { patch: string; n: number } | undefined }[]
}

/** A patch's chosen take on a take of the image, and whether it still lies on what is underneath it. */
export interface Choice {
  n: number
  valid: boolean
  /** What the take was painted on: a take of the patch underneath, or null for the image's own take. */
  on: { patch: string; n: number } | null
}

/**
 * The take a patch has chosen on a take of the image (null when none), and whether the game may
 * show it: it was painted on exactly what lies underneath it now, the chosen take of the patch it
 * is on top of, which must itself be valid, at any depth, or straight on the image's take when it
 * is on top of nothing. Nothing is stored for this: a change underneath, or in the game's list,
 * sets the take aside and the old choice comes back with what it was painted on.
 */
export function choiceOn(
  patches: readonly Stackable[],
  boards: Readonly<Record<string, ChoiceBoard | undefined>>,
  id: string,
  base: number,
): Choice | null {
  const board = boards[id]
  const n = board?.chosen[String(base)]
  if (n === undefined) return null
  const on = board?.takes.find((t) => t.n === n)?.under ?? null
  const over = patches.find((p) => p.id === id)?.over
  const stack = stackOf(patches, id)
  let valid: boolean
  if (!stack.ok) valid = false
  else if (over === undefined) valid = on === null
  else {
    const below = choiceOn(patches, boards, over, base)
    valid = !!below?.valid && on?.patch === over && on.n === below.n
  }
  return { n, valid, on }
}

/** The picture with a patch laid over it by the patch's own transparency, as big as the picture. */
export function layerPatch(take: Pixels, patch: Pixels): Pixels {
  const data = new Uint8Array(take.data)
  for (let i = 0; i < data.length; i += 4) {
    const a = patch.data[i + 3]! / 255
    if (a === 0) continue
    for (let c = 0; c < 3; c++) {
      data[i + c] = Math.round(take.data[i + c]! * (1 - a) + patch.data[i + c]! * a)
    }
  }
  return { ...take, data }
}

/**
 * The patches painted on each take of each patch that has some, by patch id then take: every
 * patch with a chosen take painted on that take, and those painted on those in turn, in the
 * game's order. `choices` is each patch's chosen takes (one per take of the image) with what
 * each was painted on.
 */
export function carriesOf(
  patches: readonly Stackable[],
  choices: Readonly<
    Record<string, readonly { n: number; on: { patch: string; n: number } | null }[]>
  >,
): Record<string, Record<number, string[]>> {
  const direct = (patch: string, n: number) =>
    patches
      .filter((p) => (choices[p.id] ?? []).some((c) => c.on?.patch === patch && c.on.n === n))
      .map((p) => p.id)
  const out: Record<string, Record<number, string[]>> = {}
  for (const { id: patch } of patches) {
    // The takes of this patch something is painted on: the takes of the patches above name them.
    const taken = new Set(
      patches.flatMap((p) =>
        (choices[p.id] ?? []).filter((c) => c.on?.patch === patch).map((c) => c.on!.n),
      ),
    )
    for (const n of taken) {
      const found = new Set<string>()
      const walk = (at: string, m: number) => {
        for (const id of direct(at, m)) {
          if (found.has(id)) continue
          found.add(id)
          for (const c of choices[id] ?? []) {
            if (c.on?.patch === at && c.on.n === m) walk(id, c.n)
          }
        }
      }
      walk(patch, n)
      const ordered = patches.map((p) => p.id).filter((id) => found.has(id))
      if (ordered.length) (out[patch] ??= {})[n] = ordered
    }
  }
  return out
}

/** What to ask before a patch with others painted on it changes its chosen take, or drops one. */
export interface OnTopQuestion {
  /** The title of the patch underneath. */
  of: string
  /** The take the patches on top were painted on. */
  from: number
  /** The take being chosen; null on Un-choose and Drop. */
  to: number | null
  /** Titles of the patches painted on `from`, in the game's order. */
  leaving: string[]
}

/**
 * What to ask on a patch that others lie on top of: choosing another take, un-choosing, or
 * dropping a take sets aside the patches painted on the take it leaves, as a change of the
 * image's take does (`setAsideQuestion`). On Choose and Un-choose only those the game shows now
 * count; a dropped take loses all that were painted on it. Null when none, or nothing changes.
 * `chosen` is the take of that patch chosen on the image's take in the game.
 */
export function onTopQuestion(
  row: Pick<ImageRow, 'chosen' | 'patches'>,
  patchId: string,
  ask: SetAsideAsk,
  chosen: number | null,
): OnTopQuestion | null {
  const patch = row.patches.find((p) => p.id === patchId)
  const from = ask.kind === 'drop' ? ask.n : chosen
  if (!patch || from === null || (ask.kind === 'choose' && ask.n === from)) return null
  const inGame = row.chosen.known ? row.chosen.take : null
  const shown = (id: string) =>
    ask.kind === 'drop' ||
    (inGame !== null && !!row.patches.find((p) => p.id === id)?.chosenOn.includes(inGame))
  const leaving = (patch.carries?.[from] ?? []).filter(shown)
  if (leaving.length === 0) return null
  return {
    of: patch.title,
    from,
    to: ask.kind === 'choose' ? ask.n : null,
    leaving: leaving.map((id) => row.patches.find((p) => p.id === id)?.title ?? id),
  }
}
