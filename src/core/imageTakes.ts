import type { Chosen } from './lockRead'
import type { ChosenLost } from './chosenPicture'
import type { Window } from './imagePixels'
import { z } from 'zod'
import { LikeTakeSchema, type LikeSeen, type LikeTake, type PatchLike } from './imagePatchLike'
import type { ImagesSummary } from './images'
import { outOfDateReasons, type ChosenEntry, type MadeFrom } from './images'
import { LIKE_WAYS } from './imageMakeLike'
import { IMAGE_MODEL_IDS, MAX_IMAGE_SIDE, type ImageModelId } from './imageModels'
import { DEFAULT_TAKE_LONG_SIDE } from './takeLongSide'
import { FindingSchema, type CheckView } from './takeChecks'

/**
 * The size a take is made at: the image's shape with the longer side `longSide` (the project's
 * `images.takeSize.longSide`, 1024 without one), each side a multiple of 16 (the models' rule) and
 * at least 16. The game's listed sizes are not multiples of 16; bringing a take to the listed size
 * is as-yag.5's.
 */
export function takeSize(
  image: { width: number; height: number },
  longSide: number = DEFAULT_TAKE_LONG_SIDE,
): {
  width: number
  height: number
} {
  const scale = longSide / Math.max(image.width, image.height)
  const side = (pixels: number) =>
    Math.min(MAX_IMAGE_SIDE, Math.max(16, Math.round((pixels * scale) / 16) * 16))
  return { width: side(image.width), height: side(image.height) }
}

/**
 * What a take made on Make was to look like: `layout` when it was started from that picture for
 * its layout (as-6qpr.3); without it, the same character or thing.
 */
export const MakeLikeTakeSchema = LikeTakeSchema.extend({ layout: z.literal(true).optional() })

/** What a take made on Make was to look like. */
export type MakeLikeTake = z.infer<typeof MakeLikeTakeSchema>

/** A take on an image's board: made, its picture a PNG beside the board. */
export const BoardTakeSchema = z.object({
  /** Per image, never reused. */
  n: z.number().int().positive(),
  seed: z.number().int().nonnegative(),
  /** The `--model` name of the model that made it. */
  model: z.string(),
  /** The size of the picture the model made. */
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  /**
   * What it was made from: the words, the style and the size asked for. What it counts as made
   * from may differ after an accept: ask `countedFrom`.
   */
  madeFrom: z.object({
    words: z.string(),
    style: z.string(),
    width: z.number(),
    height: z.number(),
  }),
  /**
   * The words and style the take was accepted for, kept when the lock's entry for it was last
   * replaced or removed (`keepAccept`); they come back with it. Read through `countedFrom`.
   */
  accepted: z.object({ words: z.string(), style: z.string() }).optional(),
  /** What the game's version was brought to (`lookKey`); absent until it is. */
  look: z.string().optional(),
  /**
   * The part of the model's picture that is not worn rim (`findWornEdges`), in its pixels; null: it
   * has none worth cutting; absent: not looked at yet.
   */
  trim: z
    .object({
      x: z.number().int().nonnegative(),
      y: z.number().int().nonnegative(),
      width: z.number().int().positive(),
      height: z.number().int().positive(),
    })
    .nullable()
    .optional(),
  /** The picture has the borders of a copy's Whole picture, or comes from a take that had them. */
  bordered: z.literal(true).optional(),
  /** The person pressed Keep the edges: the game gets the take with its rim. */
  edges: z.literal('kept').optional(),
  /** It has been shown on the right once; a take that has not shows "new". */
  seen: z.boolean().default(false),
  /** When it was last in the game, as a count per board (`noteInGame`): the higher, the later. */
  inGameAt: z.number().int().positive().optional(),
  /** Set on a take that is a fine-tune: the take it was made from (null: the game's own image) and the words. */
  fineTunedFrom: z
    .object({
      take: z.number().int().positive().nullable(),
      words: z.string(),
      /** The image and take it was made to look like. */
      like: LikeTakeSchema.optional(),
    })
    .optional(),
  /** Set on a take that is a copy of another image's picture: that image, its title then and its take. */
  copiedFrom: z
    .object({ image: z.string(), title: z.string(), take: z.number().int().positive() })
    .optional(),
  /** The image and take it was made to look like (Make, as-6qpr.2). */
  like: MakeLikeTakeSchema.optional(),
  /** What the check found, against the words the take was made from; absent until it has been checked. */
  check: z.object({ found: FindingSchema, words: z.string() }).optional(),
  /** The person said the marks of the check are not a problem for this take. */
  waved: z.literal(true).optional(),
  /** That was said while the frame was left out of the finds, its edges being cut off (as-nm2w): it does not cover the frame. */
  wavedUnframed: z.literal(true).optional(),
})

/** An image's board, `content-studio/cache/images/<id>.json`: the takes made, and the next number. */
export const ImageBoardSchema = z.object({
  next: z.number().int().positive().default(1),
  takes: z.array(BoardTakeSchema).default([]),
})

/** A take on a board. */
export type ImageBoardTake = z.infer<typeof BoardTakeSchema>
/** An image's board. */
export type ImageBoard = z.infer<typeof ImageBoardSchema>

/**
 * What a take was made from before any accept: its own words, style and size. Only for what means
 * exactly that; whoever asks what a take counts as made from calls `countedFrom`.
 */
export function madeBeforeAccept(take: ImageBoardTake): MadeFrom {
  return take.madeFrom
}

/**
 * Whether a lock entry is of a take: its number, and the seed, model and size the entry records. A
 * copy's entry records the image's size when it was chosen, so its size says nothing.
 */
function isEntryOf(entry: ChosenEntry, take: ImageBoardTake): boolean {
  const own = madeBeforeAccept(take)
  return (
    entry.take === take.n &&
    (entry.seed === undefined || entry.seed === take.seed) &&
    (entry.model === undefined || entry.model === take.model) &&
    (take.copiedFrom !== undefined || (entry.width === own.width && entry.height === own.height))
  )
}

/**
 * What a take counts as made from, given the lock's chosen entry for its image (undefined with
 * none): its own size, with the words and style the entry holds when it is of this take (the take
 * is in the game), else those the board remembers it was accepted for, else its own.
 */
export function countedFrom(take: ImageBoardTake, chosen: ChosenEntry | undefined): MadeFrom {
  const accepted =
    chosen && isEntryOf(chosen, take) ? { words: chosen.words, style: chosen.style } : take.accepted
  return { ...madeBeforeAccept(take), ...accepted }
}

/**
 * Keeps on the take the lock's chosen entry names the words and style the entry counts it as made
 * from, where they differ from the take's own, so an accept stays with its take; an entry back at
 * the take's own forgets them. Called before the entry is replaced or removed. Nothing is kept for
 * a copy, or for an entry that is not of that take. Answers whether the board changed.
 */
export function keepAccept(board: ImageBoard, chosen: ChosenEntry | undefined): boolean {
  const take = board.takes.find((t) => t.n === chosen?.take)
  if (!chosen || !take || take.copiedFrom || !isEntryOf(chosen, take)) return false
  const counted = countedFrom(take, chosen)
  const next = outOfDateReasons(counted, madeBeforeAccept(take)).length
    ? { words: counted.words, style: counted.style }
    : undefined
  if (next?.words === take.accepted?.words && next?.style === take.accepted?.style) return false
  take.accepted = next
  if (!next) delete take.accepted
  return true
}

/**
 * Whether a take is behind on the words: made from other words than the image has now, and not
 * counted up to date with them by an accept (`countedFrom`). A copy is never behind.
 */
export function takeIsEarlier(
  take: ImageBoardTake,
  chosen: ChosenEntry | undefined,
  wordsNow: string,
): boolean {
  // Words put back to those the picture was really made from are not earlier, accepted or not.
  if (take.copiedFrom || madeBeforeAccept(take).words === wordsNow) return false
  return countedFrom(take, chosen).words !== wordsNow
}

/**
 * Notes that take `n` is the one last in the game: its number becomes one more than the highest any
 * other take holds. Answers whether anything changed (false for a take that is not there, or already the latest).
 */
export function noteInGame(
  takes: { n: number; inGameAt?: number }[],
  n: number | undefined,
): boolean {
  const take = takes.find((t) => t.n === n)
  if (!take) return false
  const others = Math.max(0, ...takes.filter((t) => t !== take).map((t) => t.inGameAt ?? 0))
  if ((take.inGameAt ?? 0) > others) return false
  take.inGameAt = others + 1
  return true
}

/** How many takes one press of Make can ask for. */
export const MAX_IMAGE_TAKES_AT_ONCE = 10

/**
 * The body of asking for takes: this many new ones (1 to 10), with the model to make them with
 * (the project's, else the one that is here, when it is left out), or the failed take with this
 * number again.
 */
export const MakeImageTakesBody = z.union([
  z
    .object({
      count: z.number().int().min(1).max(MAX_IMAGE_TAKES_AT_ONCE),
      model: z.enum(IMAGE_MODEL_IDS).optional(),
      /** The id of another image whose chosen take the new takes are painted to look like. */
      like: z.string().min(1).optional(),
      /** How they are to look like it; the same character or thing when it does not say. */
      same: z.enum(LIKE_WAYS).optional(),
    })
    .strict(),
  z.object({ retry: z.number().int().positive() }).strict(),
])

/** The body of the request to keep a take's worn edges (`kept`) or cut them off (as-2pnx). */
export const SetEdgesBody = z.object({ kept: z.boolean() }).strict()

/** The body of the request to choose a take. */
export const ChooseImageTakeBody = z
  .object({
    n: z.number().int().positive(),
    /** The yes to replacing a file, in the picture's own place, that the studio did not save. */
    replace: z.boolean().optional(),
  })
  .strict()

/** The body of Move it and Save it again. */
export const PlaceImageBody = z.object({ replace: z.boolean().optional() }).strict()

/** A take as the page shows it. */
export interface ImageTakeView {
  n: number
  width: number
  height: number
  /** The model that made it; null for a name the studio does not know. */
  model: ImageModelId | null
  /** Made from words that have since changed, and not accepted for the words now. */
  earlier: boolean
  /** Not yet shown on the right. */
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
  /** The model's picture has another shape than the image, so the game's version cuts its edges. */
  cropped: boolean
  /** Present on a take whose picture has a worn rim: whether the game gets it cut off or kept, and the part of the picture the cut keeps. */
  edges?: { state: 'cut' | 'kept'; window: Window }
  /** When it was last in the game (`noteInGame`); absent for one that never was, or not noted. */
  inGameAt?: number
  /** Set on a fine-tuned take: what it was fine-tuned from (null take: the game's own image) and the words. */
  fineTunedFrom?: { take: number | null; words: string; like?: LikeTake }
  /** Set on a copy of another image's picture: the image's title and the take copied. */
  copiedFrom?: { title: string; take: number }
  /** What it was made to look like. */
  like?: LikeSeen
  /** Where the check of the take stands; absent while the checking model is not on this computer. */
  check?: CheckView
}

/** A take waiting or being made. */
export interface ImageMakingView {
  n: number
  state: 'waiting' | 'making'
  /** Seconds since it started; 0 while it waits. */
  elapsed: number
  /** Seconds a take of this model is expected to take (a guess). */
  expected: number
  /** The image it is being made to look like. */
  like?: { title: string; layout?: true }
}

/** A take that failed, kept until it is made again. */
export interface ImageFailedView {
  n: number
  message: string
  /** The image it was to look like, as it stands now: Try again paints from it. */
  like?: PatchLike & { layout?: true }
}

/** One place in the row of an image's takes: a take made, being made or failed. */
export type RowEntry<T> =
  | { kind: 'take'; n: number; take: T }
  | { kind: 'making'; n: number; making: ImageMakingView }
  | { kind: 'failed'; n: number; failed: ImageFailedView }

/**
 * The row of an image's takes in number order, made, being made and failed alike, so a take keeps
 * its place from the press that asks for it until it is dropped.
 */
export function rowOrder<T extends { n: number }>(
  takes: readonly T[],
  making: readonly ImageMakingView[],
  failed: readonly ImageFailedView[],
): RowEntry<T>[] {
  return [
    ...takes.map((take): RowEntry<T> => ({ kind: 'take', n: take.n, take })),
    ...making.map((m): RowEntry<T> => ({ kind: 'making', n: m.n, making: m })),
    ...failed.map((f): RowEntry<T> => ({ kind: 'failed', n: f.n, failed: f })),
  ].sort((a, b) => a.n - b.n)
}

/** Whether takes can be made on this computer, and what is missing if not. */
export type ImageGeneratorView =
  { ok: true } | { ok: false; message: string; fix: string; why?: string; notYet?: true }

/** An image's takes as its page shows them. */
export interface ImageTakesView {
  ok: true
  generator: ImageGeneratorView
  /** The project's main image model (Setup's). */
  projectModel: ImageModelId
  /** Every image model: whether this computer has its whole download, and whether its last take failed. */
  models: {
    id: ImageModelId
    installed: boolean
    /** How much of its download is here. */
    download: 'whole' | 'partial' | 'absent'
    /** Its last take failed (Setup says how). */
    failed: boolean
    /** This computer makes no takes with it, so no menu lists it. */
    cannotRun?: true
  }[]
  /** The takes of this computer are not checked (not built for it yet). */
  unchecked?: true
  /** Present, with the reason, while the checking model is not on this computer. */
  checker?: { ok: false; message: string }
  takes: ImageTakeView[]
  making: ImageMakingView[]
  failed: ImageFailedView[]
  /**
   * Whether anything is still running for these takes (takes being made, brought to the look or checked): the
   * page asks for them again while it is (`takesPoll`). A new background job on takes adds itself here.
   */
  busy: boolean
  /** Why the takes cannot be brought to the game's look (the style); null when they can. */
  lookError: string | null
  /**
   * The number of the chosen take among those listed here (its picture is there); not known while
   * the images lock cannot be read. A null take is not by itself "none chosen": the lock may name
   * a take that is not listed.
   */
  chosen: Chosen
  /**
   * The chosen take whose own picture is lost, so it is not listed, while the game still has its
   * copy (which `…/current` serves). Also told of a picture of a list of no act whose saved file
   * is gone too (its `place.gone`), where there is no copy to show.
   */
  chosenLost?: ChosenLost
}

/** What is being made for an image, for the act's list. */
export interface ImageMakingSummary {
  takes: number
  /** Seconds left, all together (a guess). */
  left: number
  /** Takes of the image that failed; kept until they are made again or the studio restarts. */
  failed: number
  /** Takes of the image stopped since the studio started (only grows; with a stop the image is listed). */
  stopped: number
}

/**
 * The take one step along the strip from `current` (-1 earlier, 1 later), stopping at its ends.
 * With none on the right the newest comes first. Null when the strip is empty.
 */
export function stepRight(strip: number[], current: number | null, delta: -1 | 1): number | null {
  if (!strip.length) return null
  const at = current === null ? -1 : strip.indexOf(current)
  if (at === -1) return strip[strip.length - 1]!
  return strip[Math.min(strip.length - 1, Math.max(0, at + delta))]!
}

/** The take that comes right after `n` is dropped: the next in the strip, else the previous, else none. */
export function rightAfterDrop(strip: number[], n: number): number | null {
  const at = strip.indexOf(n)
  const rest = strip.filter((m) => m !== n)
  if (!rest.length) return null
  return rest[Math.min(Math.max(at, 0), rest.length - 1)]!
}

/** `manifest.json` of the images clips folder, which the game reads: `{ image: { file, width, height, areas? } }`. */
export const ImageManifestSchema = z.record(
  z.string(),
  z.looseObject({
    file: z.string(),
    width: z.number(),
    height: z.number(),
  }),
)

/** The images manifest. */
export type ImageManifest = z.infer<typeof ImageManifestSchema>

/** Bringing the images and their takes to the game's new look, as the page polls it. */
export interface LookRunView {
  /** Still going. */
  running: boolean
  /** Images to bring, and how many are done (brought or failed). */
  total: number
  done: number
  /** Images that could not be brought, with why. */
  failed: {
    id: string
    title: string
    /** `missing` when a picture the model made of the image cannot be read, else a sentence. */
    reason: 'missing' | string
    /** The patches the game does not show for it, by title, without those lying on one of them. */
    unshown?: string[] | undefined
  }[]
}

/** The notices above an act's images as the disk is now, with the run that may be going. */
export type ImageNotices = Pick<ImagesSummary, 'lookNotice' | 'upscaleNotice'> & {
  run: LookRunView | null
}
