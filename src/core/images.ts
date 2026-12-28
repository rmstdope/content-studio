import type { ChosenLost } from './chosenPicture'
import type { Change } from './whatChanged'
import { z } from 'zod'
import { PatchLikeRefSchema, type PatchLikeRef } from './imagePatchLike'
import {
  areaSpace,
  boxNow,
  MIN_AREA_SIZE,
  sameWindow as sameCut,
  sameSize,
  savedHere,
  spotNow,
} from './areaSpace'
import type { CutPicture, Window } from './imagePixels'
import type { LookSize } from './imageLook'
import {
  DiscAskSchema,
  LaidRecordSchema,
  LetteringAskSchema,
  laidState,
  type LetteringState,
  type OverlayAsk,
} from './imageOverlay'
import {
  cutKey,
  describeLook,
  lookChanges,
  lookKey,
  lookKeySize,
  lookOf,
  type Look,
} from './imageLook'
import { weightsCommand, type UpscaleFactor } from './upscale'
import {
  stackOf,
  needTakePatches,
  unshownPatches,
  type Choice,
  type PatchArea,
  type StackProblem,
} from './imagePatches'
import { chosenOf, lockEntry, type Chosen, type LockRead } from './lockRead'
import { problemsFrom, type Problem } from './project'
import {
  commonFolder,
  defaultPlace,
  isJpegName,
  placeProblems,
  placeView,
  samePlace,
  wantedPlace,
  type PlaceDisk,
  type PlaceView,
} from './imagePlaces'

/** The path of the picture the game shows for an image now: inside the project root, and a picture. */
const GameFile = z
  .string()
  .min(1)
  .refine((file) => !/^([/\\]|[a-z]:)/i.test(file) && !file.split(/[/\\]/).includes('..'), {
    error: 'use a path inside the project (no leading / and no ..)',
  })
  .refine((file) => /\.(png|jpe?g|gif|webp)$/i.test(file), {
    error: 'use a picture (.png, .jpg, .gif or .webp)',
  })

/** The slug rule for the ids of images and of their patches. */
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/

/** A patch the game asks for on an image: a small change laid over it. The words are `text` in the game's list. */
const GamePatchSchema = z
  .object({
    id: z.string().regex(SLUG, 'use lower-case letters, digits and - only'),
    title: z.string().min(1),
    /** What should change, in the game's words. */
    text: z.string().min(1),
    /** The id of one of the image's named areas this patch covers; the patch starts from its place. */
    area: z.string().regex(SLUG, 'use lower-case letters, digits and - only').optional(),
    /** The id of the patch of the same image this one lies on top of (as-evwv); the studio follows it, mistakes and all. */
    over: z.string().min(1).optional(),
  })
  .transform(({ text, ...patch }) => ({ ...patch, description: text }))

/** A patch the game asks for on an image; its words are its description inside the studio. */
export type GamePatch = z.infer<typeof GamePatchSchema>

/** A named area the game wants placed on an image: an id and a title, never where it is. */
const GameAreaSchema = z.object({
  id: z.string().regex(SLUG, 'use lower-case letters, digits and - only'),
  title: z.string().min(1),
})

/** A named area the game declares on an image. */
export type GameArea = z.infer<typeof GameAreaSchema>

/** Refines a list of things with ids: an id may be used once, or the later use is a problem at its place. */
function uniqueIds(what: string) {
  return (items: { id: string }[], ctx: z.RefinementCtx) => {
    const seen = new Set<string>()
    items.forEach((item, at) => {
      if (seen.has(item.id)) {
        ctx.addIssue({
          code: 'custom',
          path: [at, 'id'],
          message: `the ${what} id "${item.id}" is used more than once in this image`,
        })
      }
      seen.add(item.id)
    })
  }
}

/** An image as the game lists it. The id names the image everywhere, so it is a slug. */
const ImageShape = z.object({
  id: z.string().regex(SLUG, 'use lower-case letters, digits and - only'),
  title: z.string().min(1),
  /** What the image shows, in the game's words. */
  text: z.string().min(1),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  /** The picture the game shows for it now, when it is not one the studio made. Read only. */
  file: GameFile.optional(),
  /** The supplied lettering to lay on the chosen take, and the box its name sits in. */
  lettering: LetteringAskSchema.optional(),
  /** A disc with a cream rim, on this flat colour, to lay the chosen take in. */
  disc: DiscAskSchema.optional(),
  /**
   * The file in the game's folder a chosen take is saved as, for an image of a list of no act;
   * ignored on an act's. A wrong one is a fault of that image alone, so it is not refused here.
   */
  saveTo: z.string().min(1).optional(),
  /** The patches the game asks for on it, in its order; an id may be used once. */
  patches: z.array(GamePatchSchema).default([]).superRefine(uniqueIds('patch')),
  /** The named areas the game wants placed on it, in its order; an id may be used once. */
  areas: z.array(GameAreaSchema).default([]).superRefine(uniqueIds('area')),
})

/** Refines an image: it carries the name or sits in a disc, not both. */
function oneThingLaidOn(image: z.infer<typeof ImageShape>, ctx: z.RefinementCtx) {
  if (image.lettering && image.disc) {
    ctx.addIssue({
      code: 'custom',
      path: ['disc'],
      message: 'give lettering or disc, not both',
    })
  }
}

/** What the game asks to be laid on an image, or null. */
export function overlayAsk(image: Pick<GameImage, 'lettering' | 'disc'>): OverlayAsk | null {
  if (image.lettering) return { kind: 'lettering', ...image.lettering }
  return image.disc ? { kind: 'disc', colour: image.disc.colour } : null
}

/** Refines an image: a patch may only name one of the image's own named areas. */
function tiesToListedAreas(image: z.infer<typeof ImageShape>, ctx: z.RefinementCtx) {
  const listed = new Set(image.areas.map((area) => area.id))
  image.patches.forEach((patch, at) => {
    if (patch.area !== undefined && !listed.has(patch.area)) {
      ctx.addIssue({
        code: 'custom',
        path: ['patches', at, 'area'],
        message: `the patch "${patch.id}" names the area "${patch.area}", which this image does not list`,
      })
    }
  })
}

/**
 * An image of a list the game writes. The game's words (`text`) are the image's description inside
 * the studio, its pages and its API.
 */
export const ImageSchema = ImageShape.superRefine(tiesToListedAreas)
  .superRefine(oneThingLaidOn)
  .transform(({ text, ...image }) => ({
    ...image,
    description: text,
  }))

/** An act's images, in the game's order (a list that is there and empty means the game asks for none). */
export const ImageListSchema = z.array(ImageSchema)

/**
 * The style every image shares, the studio's own: the look, what is kept out, the palette, and an
 * optional addition per part. It is in the images edits and edited directly.
 */
export const StyleSchema = z.object({
  look: z.string().min(1),
  keepOut: z.string().default(''),
  palette: z.array(z.string().regex(/^#[0-9a-fA-F]{6}$/, 'use a colour like #1a2b3c')).default([]),
  /** How many colours the game's pictures have when no palette is listed; absent means full colour. */
  colourDepth: z.enum(['full', '16-bit', '8-bit']).optional(),
  /** How in-between shades are made when colours are reduced; absent means patterned. */
  dithering: z.enum(['flat', 'patterned', 'scattered']).optional(),
  /** A part's addition to the look, by part id. */
  parts: z.record(z.string(), z.string().min(1)).default({}),
})

/** The user's words for one patch over the game's, with the game's words they were written over. */
const PatchEditSchema = z
  .object({
    text: z.string().min(1).optional(),
    gameWas: z.string().optional(),
    /** The image the patch is to look like (as-87qg.2). */
    like: PatchLikeRefSchema.optional(),
  })
  .refine((edit) => (edit.text === undefined) === (edit.gameWas === undefined), {
    error: 'give text and gameWas together',
    path: ['gameWas'],
  })
  .refine((edit) => edit.text !== undefined || edit.like !== undefined, {
    error: 'give text and gameWas, or like',
    path: ['text'],
  })

/**
 * Where a named area is on its image: a rectangle in the game's pixels (`areaSpace` of the image's
 * size), and optionally its `point`, where the game marks the thing, in the same pixels and inside
 * the rectangle. No point means the centre.
 */
const AreaBoxSchema = z
  .object({
    x: z.number().int(),
    y: z.number().int(),
    width: z.number().int(),
    height: z.number().int(),
    point: z.object({ x: z.number().int(), y: z.number().int() }).strict().optional(),
  })
  .strict()

/** A part of a picture, in its own pixels. */
const WindowSchema = z
  .object({
    x: z.number().int().min(0),
    y: z.number().int().min(0),
    width: z.number().int().positive(),
    height: z.number().int().positive(),
  })
  .strict()

/**
 * The picture a page marked a box on: its size in the game's pixels (`of`), the cut of the take's
 * worn edges (with `of` and no `cut`: the whole picture) and the take. What is left out is as the
 * picture is when the box is saved.
 */
export const BoxPictureSchema = z.object({
  of: z
    .object({ width: z.number().int().positive(), height: z.number().int().positive() })
    .strict()
    .optional(),
  cut: WindowSchema.optional(),
  take: z.number().int().positive().optional(),
})

/** The picture a page marked a box on. */
export type BoxPicture = z.infer<typeof BoxPictureSchema>

/** A box marked for a named area. */
export type AreaBox = z.infer<typeof AreaBoxSchema>

/**
 * A box as the edits keep it: with the size, in the game's pixels, it was marked in (absent for
 * one saved before as-1nhe), so it stays on the same things when the game lists another size.
 */
const StoredAreaBoxSchema = AreaBoxSchema.extend({
  of: z
    .object({ width: z.number().int().positive(), height: z.number().int().positive() })
    .strict()
    .optional(),
  /**
   * The part of the take's own picture the box was marked on when the take's worn edges were cut
   * off (as-2pnx); absent for a box marked on the whole picture. It lets Keep the edges bring a
   * box that fell on the cut rim back.
   */
  cut: WindowSchema.optional(),
})

/** A box as the images edits keep it. */
export type StoredAreaBox = z.infer<typeof StoredAreaBoxSchema>

/** Why a box cannot be kept on an image of this size (outside it, not whole pixels, too small); null when it can. */
export function checkAreaBox(box: AreaBox, size: { width: number; height: number }): string | null {
  const space = areaSpace(size)
  const whole = [box.x, box.y, box.width, box.height].every(Number.isInteger)
  if (!whole) return 'a box is made of whole pixels'
  if (box.width < MIN_AREA_SIZE || box.height < MIN_AREA_SIZE) {
    return `a box is at least ${MIN_AREA_SIZE} pixels each way`
  }
  if (
    box.x < 0 ||
    box.y < 0 ||
    box.x + box.width > space.width ||
    box.y + box.height > space.height
  ) {
    return 'a box lies inside the picture'
  }
  const { point } = box
  if (point) {
    if (!Number.isInteger(point.x) || !Number.isInteger(point.y)) {
      return 'a point is made of whole pixels'
    }
    if (
      point.x < box.x ||
      point.y < box.y ||
      point.x > box.x + box.width ||
      point.y > box.y + box.height
    ) {
      return 'a point lies inside its box'
    }
  }
  return null
}

/** A corner of a spot's shape, as fractions of the picture (0 to 1 across, 0 to 1 down). */
const CornerSchema = z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)])

/** One closed shape of an effect's spot: its corners in order, at least three. */
export const SpotShapeSchema = z.array(CornerSchema).min(3)

/** One closed shape of an effect's spot, as fractions of the picture. */
export type SpotShape = [number, number][]

/** Where an effect's light comes from, as fractions of the picture; absent: the middle of its shapes. */
export type SpotMark = [number, number]

/**
 * One effect of an image as the studio keeps it: whether it is in the game, and every setting's
 * value, kept while off; and its spot, the shapes it plays inside (none: the whole picture).
 */
export const EffectEditSchema = z.object({
  /** What the renderer called it when it was saved, to name it when the renderer is not there. */
  title: z.string().optional(),
  on: z.boolean(),
  /** The id of the patch it is tied to: the game shows it only while that patch is laid. */
  patch: z.string().optional(),
  /** The title of the patch it is tied to, either way, to name it once the game stops listing it. */
  patchTitle: z.string().optional(),
  /** The id of the patch it shows without: the game shows it only while that patch is not laid. */
  unlessPatch: z.string().optional(),
  settings: z.record(z.string(), z.number().finite()),
  spot: z.array(SpotShapeSchema).min(1).optional(),
  /** Where its light comes from, when moved from the middle of the shapes; kept with the spot. */
  mark: CornerSchema.optional(),
  /**
   * The size, in the game's pixels, the spot and mark were drawn at (absent for one saved before
   * as-4zq6), so they stay on the same things when the game lists another size.
   */
  of: z
    .object({ width: z.number().int().positive(), height: z.number().int().positive() })
    .strict()
    .optional(),
  /** The part of the take's own picture the spot was drawn on when its worn edges were cut off (as-2pnx); absent for the whole picture. */
  cut: WindowSchema.optional(),
  /**
   * The spot no longer fitted when the take it is measured on was replaced: it is not read through
   * another take's picture, so it stays asked for until the listed shape is its own again.
   */
  anotherTake: z.literal(true).optional(),
  /** Set when the renderer said, at the last save, that the game cannot place this effect elsewhere: its shape is kept but not exported. */
  fixed: z.literal(true).optional(),
})

/** An image's slow zoom as the studio saves it: whether it is on, and the two values kept for when it is. No range is checked, so a value edited by hand still loads. */
export const ZoomEditSchema = z.object({
  on: z.boolean(),
  seconds: z.number().finite(),
  percent: z.number().finite(),
})

/** The slow zoom an image has saved. */
export type SavedZoom = z.infer<typeof ZoomEditSchema>

/** The effects an image has saved, by effect type: the type's values, whether or not the renderer still has it. */
export type SavedEffects = Record<string, z.infer<typeof EffectEditSchema>>

/**
 * The studio's change to one image: its own words over the game's (`text`, with the game's words
 * it was written over, `gameWas`), which part's addition it uses (`partStyle`: a part id, or
 * null for none; absent is the first part that lists it), and its own words for the patches the
 * game asks for (`patches`, by patch id, kept even when the game stops asking for one), and the
 * boxes marked for its named areas: `takeAreas` by take number then area id, each take keeping its
 * own, and `areas`, by area id, the boxes of no take yet (placed before takes kept their own, or
 * with no take chosen), which go with the take chosen. All kept even when the game stops asking.
 */
const ImageEditSchema = z
  .object({
    text: z.string().min(1).optional(),
    gameWas: z.string().optional(),
    partStyle: z.string().nullable().optional(),
    patches: z.record(z.string(), PatchEditSchema).optional(),
    areas: z.record(z.string(), StoredAreaBoxSchema).optional(),
    effects: z.record(z.string(), EffectEditSchema).optional(),
    zoom: ZoomEditSchema.optional(),
    takeAreas: z
      .record(z.string().regex(/^\d+$/, 'a take number'), z.record(z.string(), StoredAreaBoxSchema))
      .optional(),
  })
  .refine((edit) => (edit.text === undefined) === (edit.gameWas === undefined), {
    error: 'give text and gameWas together',
  })

/** `content-studio/images/edits.json`: the style every image shares, and the studio's changes to images. */
export const ImageEditsSchema = z.object({
  style: StyleSchema.optional(),
  images: z.record(z.string(), ImageEditSchema).default({}),
})

/** What reading the images edits gave: what could be used, whether the style could not, and why. */
export interface ImageEditsRead {
  edits: ImageEdits
  /** There is a style, but it cannot be read (its problems are among `problems`). */
  styleBroken: boolean
  problems: Problem[]
}

/**
 * The images edits from their JSON, the style and each image checked apart: a bad image is left
 * out with a problem at its path, and a bad style is none (with `styleBroken`), so the rest stays
 * usable. A file that is not an object holds nothing usable.
 */
export function readImageEditsValue(raw: unknown, file: string): ImageEditsRead {
  const problems: Problem[] = []
  const isObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)
  if (!isObject(raw)) {
    problems.push({ file, path: '', message: 'must be an object' })
    return { edits: { images: {} }, styleBroken: true, problems }
  }
  const style = z.object({ style: StyleSchema.optional() }).safeParse({ style: raw.style })
  if (!style.success) problems.push(...problemsFrom(file, style.error))
  const images: ImageEdits['images'] = {}
  if (raw.images !== undefined && !isObject(raw.images)) {
    problems.push({ file, path: 'images', message: 'must be an object, by image id' })
  } else {
    for (const [id, entry] of Object.entries(raw.images ?? {})) {
      const one = z.object({ images: z.record(z.string(), ImageEditSchema) })
      const read = one.safeParse({ images: { [id]: entry } })
      if (read.success) images[id] = read.data.images[id]!
      else problems.push(...problemsFrom(file, read.error))
    }
  }
  return {
    edits: { ...(style.data?.style && { style: style.data.style }), images },
    styleBroken: !style.success,
    problems,
  }
}

/**
 * The images edits as text: the style first, its keys in a fixed order and those at their default
 * left out, then the images by id, so changes make small diffs.
 */
export function formatImageEdits(edits: ImageEdits): string {
  const out: Record<string, unknown> = {}
  if (edits.style) {
    const { look, keepOut, palette, colourDepth, dithering, parts } = edits.style
    out.style = {
      look,
      ...(keepOut !== '' && { keepOut }),
      ...(palette.length && { palette }),
      ...(colourDepth && { colourDepth }),
      ...(dithering && { dithering }),
      ...(Object.keys(parts).length && { parts }),
    }
  }
  out.images = Object.fromEntries(
    Object.keys(edits.images)
      .sort()
      .map((id) => {
        const { text, gameWas, partStyle, patches, areas, takeAreas, effects, zoom } =
          edits.images[id]!
        const sorted =
          patches &&
          Object.fromEntries(
            Object.keys(patches)
              .sort()
              .map((patch) => [patch, patches[patch]]),
          )
        const keyed = (boxesOf: Record<string, StoredAreaBox>) =>
          Object.fromEntries(
            Object.keys(boxesOf)
              .sort()
              .map((area) => {
                const { x, y, width, height, point, of, cut } = boxesOf[area]!
                return [
                  area,
                  {
                    x,
                    y,
                    width,
                    height,
                    ...(point && { point: { x: point.x, y: point.y } }),
                    ...(of && { of: { width: of.width, height: of.height } }),
                    ...(cut && { cut }),
                  },
                ]
              }),
          )
        const perTake =
          takeAreas &&
          Object.fromEntries(
            Object.keys(takeAreas)
              .sort((a, b) => Number(a) - Number(b))
              .map((take) => [take, keyed(takeAreas[take]!)]),
          )
        return [
          id,
          {
            text,
            gameWas,
            partStyle,
            patches: sorted,
            areas: areas && keyed(areas),
            takeAreas: perTake,
            effects: effects && keyedEffects(effects),
            zoom: zoom && { on: zoom.on, seconds: zoom.seconds, percent: zoom.percent },
          },
        ]
      }),
  )
  return `${JSON.stringify(out, null, 2)}\n`
}

/**
 * An image's effects as its pages show them: the spot and mark where they are on the picture as it
 * is listed now, or, when they no longer fit it, left out with `lost` set (the edits keep them).
 */
export type RowEffects = Record<string, z.infer<typeof EffectEditSchema> & { lost?: true }>

/** The saved effects of an image on the picture as it is listed now (`spotNow`). */
export function effectsNow(
  effects: SavedEffects,
  image: LookSize,
  take?: CutPicture,
  madeFor?: LookSize,
): RowEffects {
  const now = take?.trim
  return Object.fromEntries(
    Object.entries(effects).map(([type, effect]) => {
      const { spot, mark, of, cut, anotherTake, ...rest } = effect
      if (!spot) return [type, effect]
      // A spot of another take is judged on the listed size alone, and never fits a cut picture.
      const moved =
        anotherTake && now
          ? null
          : spotNow({ spot, mark, of, cut }, image, anotherTake ? undefined : take, madeFor)
      return [
        type,
        moved
          ? { ...rest, ...moved, of: areaSpace(image), ...(now && { cut: now }) }
          : { ...rest, lost: true },
      ]
    }),
  )
}

/**
 * The effects to save when the pages send `sent` for an image showing `shown`, over what the edits
 * keep: a spot left as it was shown stays as it was saved, one drawn or changed is measured on the
 * size sent with it (`of`; none: the picture as listed, `size`) and on the cut sent with that (none:
 * the whole picture; with no size either, the picture as it is cut now, `cut`), and one that no
 * longer fits is kept until another is drawn over it.
 */
export function effectsToSave(
  sent: SavedEffects,
  shown: RowEffects,
  stored: SavedEffects,
  size: LookSize,
  cut: Window | null,
): SavedEffects {
  return Object.fromEntries(
    Object.entries(sent).map(([type, effect]) => {
      // `anotherTake` is the studio's to keep (`rebaseSpots`): a spot drawn now is of this take.
      const { spot, mark, of, cut: sentCut, anotherTake: _old, ...rest } = effect
      const was = stored[type]
      const before = shown[type]
      const kept = was?.spot && {
        spot: was.spot,
        ...(was.mark && { mark: was.mark }),
        ...(was.of && { of: was.of }),
        ...(was.cut && { cut: was.cut }),
        ...(was.anotherTake && { anotherTake: was.anotherTake }),
      }
      if (!spot) return [type, before?.lost ? { ...rest, ...kept } : rest]
      const drawn = { spot, ...(mark && { mark }) }
      // The page says what size and cut its fractions are of: it may not have heard of new ones yet.
      const drawnOn = of || sentCut ? sentCut : cut
      const unchanged =
        before?.spot &&
        was?.of &&
        sameCut(drawnOn ?? undefined, before.cut) &&
        JSON.stringify([spot, mark, of]) === JSON.stringify([before.spot, before.mark, before.of])
      return [
        type,
        {
          ...rest,
          ...(unchanged
            ? kept
            : { ...drawn, of: of ?? areaSpace(size), ...(drawnOn && { cut: drawnOn }) }),
        },
      ]
    }),
  )
}

/** Saved effects with their types and settings in a fixed order, so changes make small diffs. */
function keyedEffects(effects: SavedEffects): SavedEffects {
  return Object.fromEntries(
    Object.keys(effects)
      .sort()
      .map((type) => {
        const {
          title,
          on,
          patch,
          unlessPatch,
          patchTitle,
          settings,
          spot,
          mark,
          of,
          cut,
          anotherTake,
          fixed,
        } = effects[type]!
        const sortedSettings = Object.fromEntries(
          Object.keys(settings)
            .sort()
            .map((id) => [id, settings[id]!]),
        )
        return [
          type,
          {
            ...(title !== undefined && { title }),
            on,
            ...(patch !== undefined && { patch }),
            ...(unlessPatch !== undefined && { unlessPatch }),
            ...(patchTitle !== undefined && { patchTitle }),
            settings: sortedSettings,
            ...(spot && { spot }),
            ...(mark && { mark }),
            ...(of && { of: { width: of.width, height: of.height } }),
            ...(cut && { cut }),
            ...(anotherTake && { anotherTake }),
            ...(fixed && { fixed }),
          },
        ]
      }),
  )
}

/** What a chosen take was made from; the lock records it, and staleness compares it. */
const MadeFromSchema = z.object({
  words: z.string(),
  style: z.string(),
  width: z.number(),
  height: z.number(),
})

/** What the lock keeps of the chosen take: what it was made from, and which take it is. */
export const ChosenEntrySchema = MadeFromSchema.extend({
  /** The number of the take on the image's board. */
  take: z.number().int().positive().optional(),
  seed: z.number().optional(),
  model: z.string().optional(),
  /** What the game's picture was brought to (`lookKey`); absent for one chosen before looks. */
  look: z.string().optional(),
  /** When it was chosen (ISO time). */
  at: z.string().optional(),
  /** What the game's picture carries over the take; absent when nothing was laid on it. */
  laid: LaidRecordSchema.optional(),
  /** The take is chosen but was never written into the game: it waits for its lettering. */
  unwritten: z.literal(true).optional(),
  /** A file the user said the waiting take may replace, and its hash then. */
  replaces: z.object({ file: z.string(), sha: z.string() }).optional(),
  /** The file the studio saved it as, and its hash (a list of no act's image, as-rr9a). */
  saved: z.object({ file: z.string(), sha: z.string() }).optional(),
})

/**
 * What a chosen picture was brought to, as the style's own fields, and the size it was brought to
 * when that is not the entry's own (a take made before the game's list changed its size).
 */
const LockLookSchema = z.object({
  palette: z.array(z.string().regex(/^#[0-9a-fA-F]{6}$/)).optional(),
  colourDepth: z.enum(['full', '16-bit', '8-bit']).optional(),
  dithering: z.enum(['flat', 'patterned', 'scattered']).optional(),
  width: z.number().optional(),
  height: z.number().optional(),
  /** The worn edges were cut off the take first. */
  edges: z.literal('cut').optional(),
})

/** One entry of `content-studio/images/lock.json`: the chosen take, and what it was made from in the clear. */
const LockEntrySchema = z.object({
  model: z.string().optional(),
  seed: z.number().optional(),
  take: z.number().int().positive().optional(),
  inputs: z.object({
    text: z.string(),
    width: z.number(),
    height: z.number(),
    /** The words the take was made with; absent for a take made without a style. */
    style: z
      .object({ look: z.string(), keepOut: z.string(), part: z.string().nullable() })
      .optional(),
    /** What the game's picture was brought to; absent for one never brought. */
    look: LockLookSchema.optional(),
  }),
  laid: LaidRecordSchema.optional(),
  unwritten: z.literal(true).optional(),
  replaces: z.object({ file: z.string(), sha: z.string() }).optional(),
  at: z.string().optional(),
  saved: z.object({ file: z.string(), sha: z.string() }).optional(),
})

/**
 * The images lock, keyed by image id, read as what each chosen take was made from: the style and
 * the look turned back into the stable keys staleness compares (`styleKey`, `lookKey`).
 */
export const ImageLockSchema = z.record(
  z.string(),
  LockEntrySchema.transform(
    ({ inputs, model, seed, take, laid, unwritten, replaces, at, saved }): ChosenEntry => {
      const { text, width, height, style, look } = inputs
      const lookFields = look && { palette: look.palette ?? [], ...look }
      const lookSize = { width: look?.width ?? width, height: look?.height ?? height }
      return {
        words: text,
        style: style ? JSON.stringify([style.look, style.keepOut, style.part]) : '',
        width,
        height,
        ...(take !== undefined && { take }),
        ...(seed !== undefined && { seed }),
        ...(model !== undefined && { model }),
        ...(saved && { saved }),
        ...(lookFields && { look: lookKey(lookOf(lookFields), lookSize, look?.edges === 'cut') }),
        ...(laid !== undefined && { laid }),
        ...(unwritten && { unwritten }),
        ...(replaces && { replaces }),
        ...(at !== undefined && { at }),
      }
    },
  ),
)

/** The images lock as the studio reads it: the chosen take of each image. */
export type ImageLock = z.infer<typeof ImageLockSchema>

/**
 * A look key (`lookKey`) as the style's own fields, with its size when it is not `size` (the
 * entry's); null for one that is not a key of ours.
 */
function lookFields(
  key: string,
  size: { width: number; height: number },
): z.infer<typeof LockLookSchema> | null {
  try {
    const { w, h, c, d, e } = JSON.parse(key) as {
      w: unknown
      h: unknown
      c: unknown
      d: unknown
      e?: unknown
    }
    const edges = e === 1 ? ({ edges: 'cut' } as const) : {}
    const dithering = LockLookSchema.shape.dithering.safeParse(d).data
    const other =
      typeof w === 'number' && typeof h === 'number' && (w !== size.width || h !== size.height)
        ? { width: w, height: h }
        : {}
    if (Array.isArray(c)) {
      const hex = (rgb: unknown) =>
        `#${String(rgb)
          .split(',')
          .map((n) => Number(n).toString(16).padStart(2, '0'))
          .join('')}`
      return { palette: c.map(hex), ...(dithering && { dithering }), ...other, ...edges }
    }
    if (c === 8 || c === 16) {
      return { colourDepth: `${c}-bit`, ...(dithering && { dithering }), ...other, ...edges }
    }
    if (c === 'full') return { colourDepth: 'full', ...other, ...edges }
  } catch {
    // not a key of ours
  }
  return null
}

/**
 * The images lock as text: one entry per line in id order, each `{ model, seed, take, inputs, at }`
 * with what the take was made from in the clear, so choosing a take is a one-line change.
 */
export function formatImageLock(lock: ImageLock): string {
  const ids = Object.keys(lock).sort()
  if (!ids.length) return '{}\n'
  const lines = ids.map((id) => {
    const entryOf = lock[id]!
    const { words, style, width, height, take, seed, model } = entryOf
    const { look, laid, unwritten, replaces, at, saved } = entryOf
    const parts = style ? styleParts(withoutPalette(style)) : null
    const looked = look === undefined ? null : lookFields(look, { width, height })
    const entry = {
      model,
      seed,
      take,
      inputs: {
        text: words,
        width,
        height,
        ...(parts && {
          style: { look: parts[0], keepOut: parts[1], part: parts[2] ?? null },
        }),
        ...(looked && { look: looked }),
      },
      laid,
      unwritten,
      replaces,
      at,
      saved,
    }
    return ` ${JSON.stringify(id)}: ${JSON.stringify(entry)}`
  })
  return `{\n${lines.join(',\n')}\n}\n`
}

/** An image of a game-written list. */
export type GameImage = z.infer<typeof ImageSchema>
/** The style every image shares. */
export type ImageStyle = z.infer<typeof StyleSchema>
/** The images edits: the style, and the studio's changes to images. */
export type ImageEdits = z.infer<typeof ImageEditsSchema>
/** The studio's change to one image. */
export type ImageEdit = ImageEdits['images'][string]
/** What a take was made from, or what a new one would be made from. */
export type MadeFrom = z.infer<typeof MadeFromSchema>
/** An image's chosen take in the lock. */
export type ChosenEntry = z.infer<typeof ChosenEntrySchema>
/** A style field the user may write over. */
export type StyleField = 'look' | 'keepOut'

/** The style as an image of one part uses it: the look, what is kept out, the palette, plus the part's addition. */
export interface EffectiveStyle {
  look: string
  keepOut: string
  palette: string[]
  addition: string | null
}

/** The style an image of a part is made with; `leaveOut` leaves the part's addition out. Null without a style. */
export function effectiveStyle(
  style: ImageStyle | null,
  partId: string,
  leaveOut = false,
): EffectiveStyle | null {
  if (!style) return null
  return {
    look: style.look,
    keepOut: style.keepOut,
    palette: style.palette,
    addition: leaveOut ? null : (style.parts[partId] ?? null),
  }
}

/** The whole prompt: the words, the act's addition, the look, then what is kept out (empty parts left out). */
export function assemblePrompt(words: string, style: EffectiveStyle | null): string {
  if (!style) return words
  return [words, style.addition, style.look, style.keepOut ? `Kept out: ${style.keepOut}` : null]
    .filter((part): part is string => Boolean(part))
    .join('\n')
}

/**
 * The style as one stable string, to compare what an image was made with. The palette, colour depth
 * and dithering are not in it: they decide how a take is brought to the game's look, not what the
 * model is asked for, so a change of them never needs a take made again.
 */
function styleKey(style: EffectiveStyle | null): string {
  return style ? JSON.stringify([style.look, style.keepOut, style.addition]) : ''
}

/** What a new take of an image would be made from. */
export function madeFromNow(
  words: string,
  image: GameImage,
  style: EffectiveStyle | null,
): MadeFrom {
  return { words, style: styleKey(style), width: image.width, height: image.height }
}

/**
 * A style key without the palette: keys written before the palette left the prompt's style held
 * it as a third entry, which must not make a picture chosen then look out of date.
 */
function withoutPalette(key: string): string {
  try {
    const parts: unknown = JSON.parse(key)
    if (Array.isArray(parts) && parts.length === 4) {
      return JSON.stringify([parts[0], parts[1], parts[3]])
    }
  } catch {
    // not a key of ours: compared as it is
  }
  return key
}

/**
 * The size a chosen take's picture is at: the size its look was brought to, else (a lock with no
 * look) the size it was made at. The one answer to whether a picture is at the game's size.
 */
export function sizeOfPicture(chosen: MadeFrom & { look?: string }): {
  width: number
  height: number
} {
  return (chosen.look === undefined ? null : lookKeySize(chosen.look)) ?? chosen
}

/** What differs between what an image would be made from and what its chosen take was. */
export function outOfDateReasons(
  now: MadeFrom,
  chosen: MadeFrom & { look?: string },
): ImageReason[] {
  const reasons: ImageReason[] = []
  if (now.words !== chosen.words) reasons.push('the words')
  // A picture brought to the size the game asks for needs no new take for it: bringing is enough.
  const at = sizeOfPicture(chosen)
  if (now.width !== at.width || now.height !== at.height) reasons.push('the size')
  const [a, b] = [withoutPalette(now.style), withoutPalette(chosen.style)]
  if (a !== b) {
    const [pa, pb] = [styleParts(a), styleParts(b)]
    if (!pa || !pb) reasons.push('the style')
    else {
      if (pa[0] !== pb[0] || pa[1] !== pb[1]) reasons.push('the style')
      if (pa[2] !== pb[2]) reasons.push('the act style')
    }
  }
  return reasons
}

/**
 * A style key's look and kept-out as one wording, and with `whole` its act addition too; null for a
 * key that is not one of ours.
 */
function styleWords(key: string, whole: boolean): string | null {
  if (key === '') return ''
  const parts = styleParts(key)
  if (!parts) return null
  const [look, keepOut, addition] = parts as [string, string, string | null]
  return [look, keepOut && `Kept out: ${keepOut}`, whole && addition]
    .filter((part) => typeof part === 'string' && part !== '')
    .reduce<string>((said, part) => {
      if (!said) return part as string
      return `${said}${/[.!?…]$/.test(said) ? '' : '.'} ${part as string}`
    }, '')
}

/** A style key's act addition, empty when the act added none. */
function additionWords(key: string): string | null {
  if (key === '') return ''
  const parts = styleParts(key)
  return parts ? ((parts[2] as string | null) ?? '') : null
}

/** What `outOfDateReasons` names, each with its old and new value, in the same order. */
export function outOfDateChanges(now: MadeFrom, chosen: MadeFrom & { look?: string }): Change[] {
  const [a, b] = [withoutPalette(now.style), withoutPalette(chosen.style)]
  // With nothing to compare part by part, the act's addition is told as part of the style.
  const whole = !styleParts(a) || !styleParts(b)
  return outOfDateReasons(now, chosen).map((name): Change => {
    switch (name) {
      case 'the words':
        return { name, was: chosen.words, now: now.words, wording: true }
      case 'the size': {
        const at = sizeOfPicture(chosen)
        return {
          name,
          was: `${at.width}×${at.height}`,
          now: `${now.width}×${now.height}`,
        }
      }
      case 'the style':
        return { name, was: styleWords(b, whole), now: styleWords(a, whole) ?? '', wording: true }
      case 'the act style':
        return { name, was: additionWords(b), now: additionWords(a) ?? '', wording: true }
    }
  })
}

/** What makes an image out of date; 'the act style' is the act's addition, which the page names with the act. */
export type ImageReason = 'the words' | 'the size' | 'the style' | 'the act style'

/** A style key as its look, kept-out and addition; null for a key that is not one of ours. */
function styleParts(key: string): unknown[] | null {
  try {
    const parts: unknown = JSON.parse(key)
    return Array.isArray(parts) && parts.length === 3 ? parts : null
  } catch {
    return null
  }
}

/** The edits with one image's edit replaced; an edit left with nothing in it is removed. */
function withImage(edits: ImageEdits, id: string, edit: ImageEdit): ImageEdits {
  const { [id]: _removed, ...rest } = edits.images
  const kept = Object.values(edit).some((value) => value !== undefined)
  return { ...edits, images: kept ? { ...rest, [id]: edit } : rest }
}

/** The edits with an image's saved effects replaced by `effects`; none takes the key away. The image's other edits stay. */
export function applyEffects(edits: ImageEdits, id: string, effects: SavedEffects): ImageEdits {
  const { effects: _old, ...rest } = edits.images[id] ?? {}
  return withImage(edits, id, Object.keys(effects).length ? { ...rest, effects } : rest)
}

/** The edits with an image's saved slow zoom replaced by `zoom`; null takes the key away. The image's other edits stay. */
export function applyZoom(edits: ImageEdits, id: string, zoom: SavedZoom | null): ImageEdits {
  const { zoom: _old, ...rest } = edits.images[id] ?? {}
  return withImage(edits, id, zoom ? { ...rest, zoom } : rest)
}

/** What the game is told of the zoom: its seconds and percent, null when it is off, nothing when none is saved. */
export function zoomForGame(zoom: SavedZoom | undefined): ImageManifestEntry['zoom'] {
  if (!zoom) return undefined
  return zoom.on ? { seconds: zoom.seconds, percent: zoom.percent } : null
}

/** Whether the game names the image's picture with a JPEG name, so the studio writes it one (as-lnbi). */
export function isJpegPicture(image: Pick<ImageRow, 'gameFile' | 'place'>): boolean {
  // A picture of a list of no act goes by the file it is to be saved as, which `saveTo` may name.
  return isJpegName(image.place?.file ?? image.gameFile?.file ?? '')
}

/** The name of the picture the game gets for an image, in the clips folder: `<id>.jpg` or `<id>.png`. */
export function gameClipName(image: Pick<ImageRow, 'id' | 'gameFile' | 'place'>): string {
  return `${image.id}.${isJpegPicture(image) ? 'jpg' : 'png'}`
}

/**
 * The picture a manifest entry already names, when it is one the studio writes for the image: a
 * game that renamed it since keeps the old one until a picture is written again.
 */
export function listedClipName(
  entry: { file?: unknown } | undefined,
  image: Pick<ImageRow, 'id' | 'gameFile' | 'place'>,
): string {
  const listed = entry?.file
  return listed === `${image.id}.png` || listed === `${image.id}.jpg` ? listed : gameClipName(image)
}

/** One patch of an image as the game's manifest lists it. */
export interface ManifestPatch {
  file: string
  width: number
  height: number
}

/**
 * Every field the studio writes in an image's manifest entry; docs/project-files.md lists each
 * (projectFiles.test.ts).
 */
export interface ImageManifestEntry {
  file: string
  width: number
  height: number
  patches?: Record<string, ManifestPatch>
  areas?: Record<string, AreaFractions>
  effects?: GameEffect[]
  zoom?: { seconds: number; percent: number } | null
}

/** A manifest entry with one of the studio's fields set, or taken away when `value` is undefined. */
function withField<T extends object, K extends keyof ImageManifestEntry>(
  entry: T,
  key: K,
  value: ImageManifestEntry[K] | undefined,
): T {
  const { [key]: _old, ...rest } = entry as T & Partial<ImageManifestEntry>
  return (value === undefined ? rest : { ...rest, [key]: value }) as T
}

/** A manifest entry with its `zoom` set, nulled (no zoom) or taken away (none saved); its other fields stay in place. */
export function withZoom<T extends object>(entry: T, zoom: ImageManifestEntry['zoom']): T {
  return withField(entry, 'zoom', zoom)
}

/** One effect as the game's renderer is asked for it: `setEffects` takes a list of these. */
export interface GameEffect {
  kind: string
  settings: Record<string, number>
  /** The patch it shows with: only while that patch is laid; absent shows always. */
  patch?: string
  /** The patch it shows without: only while that patch is not laid. */
  unlessPatch?: string
  /** The shapes it plays inside, as fractions of the picture; absent: the whole picture. */
  spot?: SpotShape[]
  /** Where its light comes from, with a spot; absent: the middle of the shapes. */
  mark?: SpotMark
}

/**
 * The edits with each spot of an image written as it reads on the listed picture (`size`) through
 * `take`, the take in the game, for before another is chosen: the same fractions then read the same
 * on the new one. One that no longer fits is marked `anotherTake`; one saved without `of` whose
 * take was made for another shape is left, since it cannot be told what it was drawn on.
 */
export function rebaseSpots(
  edits: ImageEdits,
  id: string,
  take: TakeSize,
  size: LookSize,
): ImageEdits {
  const effects = edits.images[id]?.effects
  if (!effects) return edits
  const space = areaSpace(size)
  let changed = false
  const rebased = Object.fromEntries(
    Object.entries(effects).map(([type, effect]) => {
      const { spot, mark, of } = effect
      const cutChanged = !sameCut(effect.cut, take.trim)
      if (
        !spot ||
        effect.anotherTake ||
        (of && savedHere(of, space, effect.cut, take.trim)) ||
        (!of && !cutChanged && !sameSize(areaSpace(take.madeFor), space))
      ) {
        return [type, effect]
      }
      const now = spotNow({ spot, mark, of, cut: effect.cut }, size, take, take.madeFor)
      changed = true
      const { cut: _was, ...bare } = effect
      return [
        type,
        {
          ...bare,
          ...(now
            ? { ...now, of: space, ...(take.trim && { cut: take.trim }) }
            : { anotherTake: true as const }),
        },
      ]
    }),
  )
  return changed ? withImage(edits, id, { ...edits.images[id], effects: rebased }) : edits
}

/** The effects the game plays: those saved as on, by kind, each with every setting saved for it. */
export function effectsForGame(effects: SavedEffects): GameEffect[] {
  return Object.keys(effects)
    .sort()
    .filter((type) => effects[type]!.on)
    .map((type) => {
      const { settings, patch, unlessPatch, spot, mark, fixed } = effects[type]!
      return {
        kind: type,
        settings,
        ...(patch !== undefined && { patch }),
        ...(unlessPatch !== undefined && { unlessPatch }),
        ...(spot && !fixed && { spot }),
        ...(spot && !fixed && mark && { mark }),
      }
    })
}

/**
 * The effects the game gets for an image whose picture in the game is still of another size than
 * the listed one: each spot and light as `entry`, the effects it has now, keeps them, since spots
 * measured on the new size would not be on the same things. An effect new to it gets none.
 */
export function effectsOnOldPicture(
  effects: RowEffects,
  entry: readonly GameEffect[] = [],
): GameEffect[] {
  return effectsForGame(effects).map((effect) => {
    const { spot, mark, ...rest } = effect
    if (!spot && !effects[effect.kind]!.lost) return effect
    const had = entry.find((e) => e.kind === effect.kind)
    return { ...rest, ...(had?.spot && { spot: had.spot }), ...(had?.mark && { mark: had.mark }) }
  })
}

/** A manifest entry with its `effects` set, or taken away when there are none; its other fields stay in place. */
export function withEffects<T extends object>(entry: T, effects: readonly GameEffect[]): T {
  return withField(entry, 'effects', effects.length ? [...effects] : undefined)
}

/** The edits with an image's use of its part's style addition changed: off is `partStyle: null`, ticked again removes it. */
export function applyActStyleChange(edits: ImageEdits, id: string, on: boolean): ImageEdits {
  const { partStyle: _old, ...edit } = edits.images[id] ?? {}
  return withImage(edits, id, on ? edit : { ...edit, partStyle: null })
}

/** The edits with the part whose style a shared image uses changed: null leaves the style out, a part takes it from that part. */
export function applyActStylePick(edits: ImageEdits, id: string, from: string | null): ImageEdits {
  return withImage(edits, id, { ...edits.images[id], partStyle: from })
}

/** The edits with the user's words for an image changed; empty text, or the game's own, removes them. */
export function applyWordsChange(
  edits: ImageEdits,
  id: string,
  text: string | null,
  gameWords: string,
): ImageEdits {
  const words = (text ?? '').trim()
  const { text: _text, gameWas, ...rest } = edits.images[id] ?? {}
  return withImage(
    edits,
    id,
    words === '' || words === gameWords.trim()
      ? rest
      : { text: words, gameWas: gameWas ?? gameWords, ...rest },
  )
}

/**
 * The edits with the style's look or what is kept out set; an empty kept-out is none. Refused,
 * with why, without a style (`no style`) and for an empty look (`empty look`).
 */
export function applyStyleChange(
  edits: ImageEdits,
  field: StyleField,
  text: string | null,
): ImageEdits | 'no style' | 'empty look' {
  const words = (text ?? '').trim()
  if (!edits.style) return 'no style'
  if (field === 'look' && words === '') return 'empty look'
  return { ...edits, style: { ...edits.style, [field]: words } }
}

/**
 * A placed area as the game receives it: the box as fractions of the picture's width and height,
 * and its `mark`, the point the game marks it at, as fractions of the picture too (absent: the
 * middle of the box).
 */
export interface AreaFractions {
  x: number
  y: number
  width: number
  height: number
  mark?: { x: number; y: number }
}

/** A fraction of a side, to six decimals so the file stays small and its diffs stable. */
function fraction(part: number, whole: number): number {
  return Math.round((part / whole) * 1e6) / 1e6
}

/**
 * The placed areas of an image as the game receives them, by area id, in the game's order; none
 * (undefined) when nothing is placed. `areas` are the ones the game currently asks for.
 */
export function areaFractions(
  areas: readonly AreaRow[],
  size: { width: number; height: number },
): Record<string, AreaFractions> | undefined {
  const placed = areas.flatMap((a) => (a.box ? [[a.id, a.box] as const] : []))
  if (!placed.length) return undefined
  const space = areaSpace(size)
  return Object.fromEntries(
    placed.map(([id, b]) => [
      id,
      {
        x: fraction(b.x, space.width),
        y: fraction(b.y, space.height),
        width: fraction(b.width, space.width),
        height: fraction(b.height, space.height),
        ...(b.point && {
          mark: { x: fraction(b.point.x, space.width), y: fraction(b.point.y, space.height) },
        }),
      },
    ]),
  )
}

/** The placed areas as the game receives them when the image's take `take` is the one in the game; none when it has none. */
export function areaFractionsOn(
  areas: readonly AreaRow[],
  take: number,
  size: { width: number; height: number },
): Record<string, AreaFractions> | undefined {
  return areaFractions(
    areas.map((area) => ({ ...area, box: area.boxes[take] ?? null })),
    size,
  )
}

/** A manifest entry with its `areas` set, or taken away when there are none; its other fields stay in place. */
export function withAreas<T extends object>(
  entry: T,
  areas: Record<string, AreaFractions> | undefined,
): T & { areas?: Record<string, AreaFractions> } {
  return withField(entry, 'areas', areas) as T & { areas?: Record<string, AreaFractions> }
}

/**
 * The edits with the boxes of no take yet (`areas`) moved onto `take`; a box the take has already
 * is kept over the one moved. Unchanged when there are none.
 */
export function adoptAreas(edits: ImageEdits, id: string, take: number): ImageEdits {
  const { areas, takeAreas, ...rest } = edits.images[id] ?? {}
  if (!areas) return edits
  const own = { ...areas, ...takeAreas?.[String(take)] }
  return withImage(edits, id, { ...rest, takeAreas: { ...takeAreas, [String(take)]: own } })
}

/**
 * The edits with the boxes of take `from` (the legacy boxes of no take yet among them) also on take
 * `to`, as a fine-tuned take keeps the named areas of the take it came from.
 */
export function carryAreas(edits: ImageEdits, id: string, from: number, to: number): ImageEdits {
  const adopted = adoptAreas(edits, id, from)
  const { takeAreas, ...rest } = adopted.images[id] ?? {}
  const mine = takeAreas?.[String(from)]
  if (!mine || Object.keys(mine).length === 0) return adopted
  return withImage(adopted, id, { ...rest, takeAreas: { ...takeAreas, [String(to)]: { ...mine } } })
}

/**
 * The edits with the box of one named area of an image set, replaced or (null) taken away: on
 * `take` (the boxes of no take yet go onto it first), or among the boxes of no take yet when
 * there is none.
 */
export function applyAreaBox(
  edits: ImageEdits,
  id: string,
  area: string,
  box: StoredAreaBox | null,
  take: number | null = null,
): ImageEdits {
  if (take === null) {
    const { areas, ...rest } = edits.images[id] ?? {}
    const { [area]: _old, ...others } = areas ?? {}
    const next = box ? { ...others, [area]: box } : others
    return withImage(edits, id, Object.keys(next).length ? { ...rest, areas: next } : rest)
  }
  const { takeAreas, ...rest } = adoptAreas(edits, id, take).images[id] ?? {}
  const { [String(take)]: mine, ...others } = takeAreas ?? {}
  const { [area]: _old, ...kept } = mine ?? {}
  const next = box ? { ...kept, [area]: box } : kept
  const all = Object.keys(next).length ? { ...others, [String(take)]: next } : others
  return withImage(edits, id, Object.keys(all).length ? { ...rest, takeAreas: all } : rest)
}

/** The edits with the user's words for one patch of an image set, or taken back (`words` undefined). */
function withPatch(
  edits: ImageEdits,
  id: string,
  patch: string,
  words: z.infer<typeof PatchEditSchema> | undefined,
): ImageEdits {
  const { patches, ...rest } = edits.images[id] ?? {}
  const { [patch]: _old, ...others } = patches ?? {}
  const next = words ? { ...others, [patch]: words } : others
  return withImage(edits, id, Object.keys(next).length ? { ...rest, patches: next } : rest)
}

/** The edits with the user's words for one patch of an image changed; empty text, or the game's own, takes them back. */
export function applyPatchWordsChange(
  edits: ImageEdits,
  id: string,
  patch: string,
  text: string | null,
  gameWords: string,
): ImageEdits {
  const words = (text ?? '').trim()
  const { gameWas, like } = edits.images[id]?.patches?.[patch] ?? {}
  const kept = like && { like }
  return withPatch(
    edits,
    id,
    patch,
    words === '' || words === gameWords.trim()
      ? kept
      : { text: words, gameWas: gameWas ?? gameWords, ...kept },
  )
}

/** The edits with the image a patch is to look like set, or taken away (null); its words stay. */
export function applyPatchLike(
  edits: ImageEdits,
  id: string,
  patch: string,
  like: PatchLikeRef | null,
): ImageEdits {
  const { like: _old, ...words } = edits.images[id]?.patches?.[patch] ?? {}
  const next = { ...words, ...(like && { like }) }
  return withPatch(edits, id, patch, Object.keys(next).length ? next : undefined)
}

/** Settles a patch whose game words changed: keep the user's words (new baseline) or take the game's. */
export function resolvePatchCompare(
  edits: ImageEdits,
  id: string,
  patch: string,
  choice: 'keep' | 'game',
  gameWords: string,
): ImageEdits {
  const own = edits.images[id]?.patches?.[patch]
  if (choice === 'game' || own?.text === undefined) {
    return applyPatchWordsChange(edits, id, patch, null, gameWords)
  }
  return withPatch(edits, id, patch, { ...own, gameWas: gameWords })
}

/** Settles an image whose game description changed: keep the user's words (new baseline) or take the game's. */
export function resolveCompare(
  edits: ImageEdits,
  id: string,
  choice: 'keep' | 'game',
  gameWords: string,
): ImageEdits {
  const own = edits.images[id]
  if (choice === 'game' || own?.text === undefined) {
    return applyWordsChange(edits, id, null, gameWords)
  }
  return withImage(edits, id, { ...own, gameWas: gameWords })
}

/** What differs in the looks the pictures were brought to and the look now, each named once, in a fixed order. */
function lookChangeNames(pairs: [string | null, string][]): string[] {
  const names = new Set(pairs.flatMap(([then, now]) => lookChanges(then, now)))
  const order = [
    'its palette',
    'its colour depth',
    'its dithering',
    "an image's size",
    'worn edges are cut off',
    'its look',
  ]
  return order.filter((name) => names.has(name))
}

/** How a problem names each thing the lists can disagree about. */
const KIND_PHRASE: Record<ConflictKind, string> = {
  words: 'other words',
  patches: 'other patches',
  'named areas': 'other named areas',
  sizes: 'another size',
  names: 'another name',
}

/** An image's patches as one string, by id, so the same patches in another order are the same. */
function patchesKey(image: GameImage): string {
  return JSON.stringify(
    image.patches
      .map(({ id, title, description, area, over }) => [
        id,
        title,
        description,
        area ?? null,
        over ?? null,
      ])
      .sort(([a], [b]) => (a! < b! ? -1 : 1)),
  )
}

/** An image's named areas as one string, by id, so the same areas in another order are the same. */
function areasKey(image: GameImage): string {
  return JSON.stringify(
    image.areas.map(({ id, title }) => [id, title]).sort(([a], [b]) => (a! < b! ? -1 : 1)),
  )
}

/** What differs between the listings of one image, in the order words, sizes, names, patches, named areas. */
function differences(images: GameImage[]): ConflictKind[] {
  const [first, ...rest] = images
  const kinds: ConflictKind[] = []
  if (rest.some((i) => i.description !== first!.description)) kinds.push('words')
  if (rest.some((i) => i.width !== first!.width || i.height !== first!.height)) kinds.push('sizes')
  if (rest.some((i) => i.title !== first!.title)) kinds.push('names')
  if (rest.some((i) => patchesKey(i) !== patchesKey(first!))) kinds.push('patches')
  if (rest.some((i) => areasKey(i) !== areasKey(first!))) kinds.push('named areas')
  return kinds
}

/**
 * Whether what changed since an image's take was chosen can be accepted (the picture kept as it
 * is): changed words or styles; a changed size is settled by bringing the image to the game's look.
 */
export function acceptableReasons(reasons: ImageReason[]): boolean {
  return reasons.length > 0 && !reasons.includes('the size')
}

/**
 * How far an act's images are: those finished (main take chosen and up to date, every patch
 * chosen and every named area placed on the take in the game; `done`) out of all, the ones the
 * game's lists disagree on among them, and the ids of the rest, which need attention.
 */
export function imagesDone(act: {
  rows: readonly { id: string; status: ImageStatus }[]
  conflicts: readonly { id: string }[]
}): { done: number; total: number; needs: string[] } {
  const needs = [
    ...act.rows.filter((r) => r.status !== 'chosen').map((r) => r.id),
    ...act.conflicts.map((c) => c.id),
  ]
  const total = act.rows.length + act.conflicts.length
  return { done: total - needs.length, total, needs }
}

/** One patch of an image as its page shows it. */
export interface PatchRow {
  id: string
  title: string
  /** The game's words. */
  description: string
  /** The words that will be used: the user's, else the game's. */
  words: string
  /** The user's own words are in use. */
  changed: boolean
  /** The game's words changed since the user wrote their own. */
  gameChanged: boolean
  /** The game's words when the user's were written. */
  gameWas: string | null
  /** The id of the named area the game ties it to, if any. */
  area?: string | undefined
  /** The image's takes (still on its board) this patch has a chosen take on, ascending. */
  chosenOn: number[]
  /** The patch has a chosen take on a take of the image that has since been dropped. */
  chosenOnGone: boolean
  /**
   * The area the patch's chosen take on the image's take in the game was made with, none when it
   * has none there; not known while the images lock cannot be read.
   */
  chosenArea: Chosen<PatchArea>
  /**
   * Its chosen take on the image's take in the game was painted on this earlier take, a fine-tune
   * has changed the picture under it since, and the person has not answered that (as-v0bh).
   */
  paintedEarlier?: number | undefined
  /** The id of the patch the game asks this one to lie on top of. */
  over?: string | undefined
  /** The title of that patch, or the id as the game wrote it when the image has no such patch. */
  overTitle?: string | undefined
  /** Why the game's ask to lie on top of another patch cannot be followed; absent when it can, or when there is none. */
  problem?: StackProblem | undefined
  /**
   * Its chosen take on the image's take in the game was painted on something other than what lies
   * underneath it now: the title and take of the patch it was painted on, or null for the image's
   * own take. Such a take is set aside (the game does not show it).
   */
  stale?: { title: string; n: number } | null | undefined
  /**
   * Chosen on the take in the game, yet left out of the game's manifest because a picture it is
   * made from is gone: the game does not show it until a new take is chosen (as-aj5u).
   */
  notShown?: true | undefined
  /** The ids of the patches painted on each take of this one, by take, in the game's order (as-evwv). */
  carries?: Record<number, string[]> | undefined
  /** The image the patch is to look like (as-87qg.2); absent for words alone. */
  like?: PatchLikeRef
}

/** One named area of an image as its page shows it. */
export interface AreaRow {
  id: string
  title: string
  /** The area has been placed on the picture. */
  placed: boolean
  /** Where it is on the take in the game, in the game's pixels (`areaSpace`); null while it is still to place. */
  box: AreaBox | null
  /** The boxes it has on the takes still on the image's board, by take number (the take in the game's too). */
  boxes: Record<number, AreaBox>
  /**
   * Boxed on the worn edge of the take in the game that is cut off, so the box is not used now:
   * it is to be placed again, or comes back when the take's edges are kept (as-2pnx).
   */
  onCutEdge?: true
  /** With no box on the take in the game: the other takes it has one on, ascending (it needs placing again). */
  elsewhere: number[]
  /** With no box on the take in the game: it has one on a take since dropped. */
  elsewhereGone: boolean
}

/**
 * `chosen` means finished: main take chosen and up to date, nothing missing; `incomplete` is the same
 * with patches or areas missing. `unknown` while the images lock cannot be read: the lock is what
 * says a take is chosen.
 */
export type ImageStatus =
  'none yet' | 'chosen' | 'waiting' | 'incomplete' | 'out of date' | 'unknown'

/** What an image still lacks once it has a main take: patches not chosen and named areas not placed, on the take in the game. */
export interface MissingParts {
  patches: number
  areas: number
}

/** What a row says of the thing laid on its picture. */
export interface RowOverlay {
  /** What the game asks for now; null when it asks for nothing and the picture still carries something. */
  ask: OverlayAsk | null
  /** The lettering file now, for a picture that carries the name. */
  lettering?: LetteringState
  /** The chosen take was never written into the game. */
  unwritten?: true
  /** The chosen take can be written again by itself (`laidState`). */
  needsLaying: boolean
  /** The game's picture carries a lettering file that has since changed. */
  oldLettering: boolean
}

/** One image as a page shows it. */
export interface ImageRow {
  id: string
  title: string
  partId: string
  /** It is of a list of no act: its picture is chosen, never said to be in the game. */
  ownList?: true
  description: string
  width: number
  height: number
  /** The words that will be used: the user's, else the game's. */
  words: string
  /** The user's own words are in use. */
  changed: boolean
  /** The game's description changed since the user wrote their own. */
  gameChanged: boolean
  /** The game's description when the user's words were written. */
  gameWas: string | null
  /** The patches the game asks for on it, in the game's order (the first act's, for a shared image). */
  patches: PatchRow[]
  /** The named areas the game wants placed on it, in the game's order (the first act's, for a shared image). */
  areas: AreaRow[]
  /** The effects the studio has saved for it (by effect type), in the game or not; none when nothing is saved. */
  effects: RowEffects
  /** The part of the take in the game's own picture that its worn edges leave (as-2pnx); null when they are not cut. A box or spot saved now is marked on it. */
  cut?: Window | null
  /** The slow zoom the studio has saved for it; none when nothing is saved (the game's own 16 s and 3%). */
  zoom?: SavedZoom | undefined
  /** The whole prompt. */
  prompt: string
  /**
   * The act's style addition and whether this image uses it; null when the act adds none. For an
   * image several acts list: the addition it uses, `choices` the listing acts that add one and
   * `pick` the act it is taken from (null: none); null when no listing act adds one.
   */
  actStyle: { text: string; on: boolean; pick?: string | null; choices?: ActStyleChoice[] } | null
  /** The other acts that list this image, in the game's order; empty for an image of one act. */
  sharedWith: { id: string; title: string }[]
  /** For a shared image out of date because of its act style: the acts now and when it was chosen (null: none). */
  actStyleChange: { now: string | null; was: string | null } | null
  /**
   * The number of the chosen take on the image's board, or none; not known while the images lock
   * cannot be read.
   */
  chosen: Chosen
  /** Where the picture is saved, for a list of no act's image (as-rr9a). */
  place?: PlaceView
  /** The picture the game itself shows for it, and whether it is on disk; null when it names none. */
  gameFile: { file: string; exists: boolean } | null
  /** What a new take would be made from. */
  madeFrom: MadeFrom
  /** What is still missing on the take in the game; none before there is one. */
  missing: MissingParts
  status: ImageStatus
  /** What is laid on the picture as it is written; absent when the game asks for nothing and it carries nothing. */
  laidOn?: RowOverlay
  reasons: ImageReason[]
  /** The same, each with its old and new value, for the notice. */
  changes: Change[]
  /** The game's look for this image: the line under its title, what it is brought to, or why it cannot be. */
  look: { line: string; key: string | null; error: string | null }
  /** The game's picture (the chosen take) was brought to another look than the style asks for now. */
  looksOld: boolean
  /** Some take of the image, chosen or not, was brought to another look than the style asks for now. */
  takesOld: boolean
  /** Takes of the image wait for the upscaler before they can reach the game (`upscaleNotice`). */
  awaitsUpscaler?: boolean
}

/** An act of a shared image that adds a style, and what it adds. */
export interface ActStyleChoice {
  id: string
  title: string
  text: string
}

/** What the acts' lists can disagree about for one image. */
export type ConflictKind = 'words' | 'sizes' | 'names' | 'patches' | 'named areas'

/** An image that several acts list differently: shown in none of them, but in place in each. */
export interface ImageConflict {
  id: string
  title: string
  /** Every page that lists it: the acts in the game's order, then the lists of no act. */
  acts: { id: string; title: string; ownList?: true }[]
  differs: ConflictKind[]
  /** A list of no act holds it besides another: the lists need not differ to clash. */
  apart?: true
}

/** What reading one act's list gave. */
export type ImageListState =
  { status: 'ok'; images: GameImage[] } | { status: 'missing' } | { status: 'invalid' }

/** An act's page, or the page of a list of images that belong to no act (`ownList`). */
export interface ImagesAct {
  id: string
  title: string
  /** A list of no act: named as the game names it, with no act style and nothing game-only. */
  ownList?: true
  file: string
  state: 'ok' | 'missing' | 'invalid'
  addition: string | null
  rows: ImageRow[]
  /** Images the acts' lists disagree about (not among the rows). */
  conflicts: ImageConflict[]
  /** The ids of the list in the game's order, rows and conflicts alike. */
  order: string[]
  /** How many are finished (see `imagesDone`); null while the lock cannot be read, when that is not known. */
  chosen: number | null
  canRefresh: boolean
  /** The folder a list of no act's pictures are all saved in; absent when they share none. */
  folder?: string
  /** A list of no act's pictures that cannot be saved, a sentence each. */
  placeLines?: string[]
}

/** One image of an act as an agent reads it: where it stands and what it still lacks. */
export interface ActImageReport {
  id: string
  title: string
  status: ImageStatus
  /** The ids of the patches not yet chosen, and of the named areas not yet placed, on the take in the game. */
  missing: { patches: string[]; areas: string[] }
  /** Why the take in the game is out of date; empty when it is not. */
  reasons: ImageReason[]
}

/**
 * An act's images for an agent: each one's status, the patches and named areas it still lacks (by
 * id, the same rule as `ImageRow.missing`) and why it is out of date. Says nothing new about what
 * finished means (`imagesDone`).
 */
export function actImageReport(act: {
  id: string
  title: string
  state: ImagesAct['state']
  rows: (Pick<ImageRow, 'id' | 'title' | 'status' | 'reasons' | 'chosen'> & {
    patches: Pick<PatchRow, 'id' | 'chosenOn'>[]
    areas: Pick<AreaRow, 'id' | 'placed'>[]
  })[]
}): { id: string; title: string; state: ImagesAct['state']; images: ActImageReport[] } {
  return {
    id: act.id,
    title: act.title,
    state: act.state,
    images: act.rows.map((row) => {
      const made = row.status !== 'none yet' && row.status !== 'unknown'
      // Not known while the lock is unread: nothing then counts as chosen on it, as `made` says.
      const take = row.chosen.known ? row.chosen.take : null
      return {
        id: row.id,
        title: row.title,
        status: row.status,
        missing: {
          patches: made
            ? row.patches
                .filter((patch) => take === null || !patch.chosenOn.includes(take))
                .map((patch) => patch.id)
            : [],
          areas: made ? row.areas.filter((area) => !area.placed).map((area) => area.id) : [],
        },
        reasons: row.reasons,
      }
    }),
  }
}

/** The Style page. */
export interface StyleView {
  /** The images edits hold a style. */
  present: boolean
  /** The images edits are there but cannot be read. */
  invalid: boolean
  look: string
  keepOut: string
  palette: string[]
  acts: { id: string; title: string; addition: string | null }[]
}

/** The Images pages of a project. */
export interface ImagesSummary {
  /** The acts in the game's order, then the lists of no act in the order the project names them. */
  acts: ImagesAct[]
  style: StyleView
  /**
   * One notice for a change of the game's look; null when every picture is up to date. `unshown`:
   * the titles of the patches the game does not show until a new take is chosen (as-8mbj).
   * `needTake`: of those it still shows but Bring all cannot bring (as-omjl). `needImageTake`: the
   * titles of the images Bring all cannot bring, a picture of the chosen take gone (as-e82d).
   */
  lookNotice: {
    count: number
    takesOnly: number
    changed: string[]
    unshown?: string[]
    needTake?: string[]
    needImageTake?: string[]
  } | null
  /**
   * The images with takes never brought to the look because they need the upscaler first, and the
   * commands that download the weights of it that are not here (none when they all are); null when
   * no take waits for it.
   */
  upscaleNotice: { count: number; download: string[] } | null
}

/** A take brought to a look whose worn edges are cut off, so its look is expected with the cut. */
export interface CutTakeLook {
  look: string | null
  cut: true
}

/** What `summarizeImages` is given. */
export interface ImagesInput {
  parts: { id: string; title: string }[]
  /** One per part, then one per list of no part (`ownList`). */
  lists: {
    id: string
    title: string
    file: string
    state: ImageListState
    canRefresh: boolean
    ownList?: boolean
  }[]
  /** The images edits, which hold the style, for problems. */
  editsFile: string
  /** The images edits are there but cannot be read. */
  editsInvalid?: boolean
  /** The style; null when the edits hold none. */
  style: ImageStyle | null
  /** The studio's changes to images, by image id. */
  edits: ImageEdits['images']
  /** What each image's chosen take was made from, and which take it is. */
  chosen: LockRead<ChosenEntry>
  /** Whether the file each image names as the game's own is there, by image id. */
  gameFiles?: Record<string, boolean>
  /** The look the style asks for; null when it cannot be used (`lookError` says why). */
  look?: Look | null
  lookError?: string
  /**
   * What each image's takes (whose model picture is there) were brought to, by image id; null for
   * never. A take never brought that needs the upscaler is in `takeWaiting` instead.
   */
  takeLooks?: Record<string, (string | null | CutTakeLook)[]>
  /** The chosen take of each image, by image id, when its worn edges are cut off (the take's number). */
  chosenCut?: Record<string, number>
  /** The upscaler weights the takes never brought of each image need, by image id (`takeLooks`). */
  takeWaiting?: Record<string, UpscaleFactor[]>
  /** The upscaler weights that are not on this computer. */
  upscalerMissing?: UpscaleFactor[]
  /** The takes of each image each of its patches has a chosen take on, by image id then patch id. */
  patchChoices?: Record<string, Record<string, number[]>>
  /** The area each patch's chosen take on each take of an image was made with, by image id, patch id, then take of the image. */
  patchAreas?: Record<string, Record<string, Record<number, PatchArea>>>
  /** By image id: the chosen patches the game does not show, a picture of theirs being gone. */
  patchLost?: Record<string, string[]>
  /**
   * By image id: for each patch take the game shows whose patch picture is gone, the patch whose
   * picture it is and what the take's game version was brought to (null for never).
   */
  patchPicturesGone?: Record<string, { patch: string; look: string | null }[]>
  /**
   * By image id: the images whose chosen take cannot be rendered again, its picture being `gone`,
   * or the take `unlisted` on the board (which matters only where the game's picture is old).
   */
  chosenLost?: Record<string, Pick<ChosenLost, 'why'>>
  /** By image id: the images whose pictures there is no permission to read, so nothing is said of their look. */
  unreadable?: Record<string, true>
  /**
   * By image id, patch id, then take of the image: the take the patch's chosen take there was
   * really painted on, where a fine-tune changed the picture under it and that is unanswered.
   */
  patchPainted?: Record<string, Record<string, Record<number, number>>>
  /** By image id, patch id, then take of the image: the patch's chosen take there and whether it still lies on what is underneath (`choiceOn`). */
  patchChoice?: Record<string, Record<string, Record<number, Choice>>>
  /** By image id then patch id: the patches painted on each take of the patch (`carriesOf`), as ids. */
  patchCarries?: Record<string, Record<string, Record<number, string[]>>>
  /** The takes on each image's board, by image id; an image absent here has a board that was not read. */
  imageTakes?: Record<string, number[]>
  /** By image id then take number: each take's picture size and the size it was made for. */
  takeSizes?: Record<string, Record<number, TakeSize>>
  /** The lettering files the lists name, by path, as they are now. */
  letterings?: Record<string, LetteringState>
  /** Where the pictures of lists of no act are to be saved, and what is there now (as-rr9a). */
  places?: {
    clips: string
    manifest: string
    /** The ids the images manifest has an entry for. */
    listed: readonly string[]
    /** The file each of those entries names, by id (as-lnbi). */
    listedFiles?: Readonly<Record<string, string>>
    disk: PlaceDisk
  }
}

/** A take's own picture size, and the listed size it was made for. */
export interface TakeSize extends CutPicture {
  madeFor: { width: number; height: number }
}

/** A list of no act's shared folder and the lines of what cannot be saved. */
function placesOf(
  rows: ImageRow[],
  lines: string[] | undefined,
): Pick<ImagesAct, 'folder' | 'placeLines'> {
  const files = rows.flatMap((row) => (row.place && !row.place.problem ? [row.place.file] : []))
  const folder = commonFolder(files)
  return { ...(folder !== null && { folder }), ...(rows.length > 0 && { placeLines: lines ?? [] }) }
}

/** The Images pages from what was read, and the problems found in it. */
export function summarizeImages(input: ImagesInput): {
  images: ImagesSummary
  problems: Problem[]
} {
  const { parts, style, edits, chosen } = input
  // A list of no part has nothing that only matters inside the game.
  const lists = input.lists.map((list) =>
    list.ownList && list.state.status === 'ok'
      ? {
          ...list,
          state: {
            status: 'ok' as const,
            images: list.state.images.map((image) => ({ ...image, patches: [], areas: [] })),
          },
        }
      : list,
  )
  const problems: Problem[] = []
  const places = input.places
  const placed = places
    ? placeProblems({
        pictures: [
          ...new Map(
            lists.flatMap((list) =>
              (list.state.status === 'ok' ? list.state.images : []).map((image) => [
                image.id,
                {
                  id: image.id,
                  title: image.title,
                  listId: list.ownList ? list.id : null,
                  ...(list.ownList && image.saveTo !== undefined && { saveTo: image.saveTo }),
                  file: image.file,
                },
              ]),
            ),
          ).values(),
        ],
        clips: places.clips,
        manifest: places.manifest,
        letterings: lists.flatMap((list) =>
          (list.state.status === 'ok' ? list.state.images : []).flatMap((image) =>
            image.lettering ? [image.lettering.file] : [],
          ),
        ),
      })
    : null
  /** Whether another image's chosen picture is saved as `file`. */
  const holds = (id: string, file: string) =>
    chosen.read &&
    Object.entries(chosen.entries).some(
      ([other, entry]) =>
        other !== id && listed.has(other) && entry.saved && samePlace(entry.saved.file, file),
    )
  type Listing = { list: ImagesInput['lists'][number]; index: number; image: GameImage }
  const listed = new Map<string, Listing[]>()
  for (const list of lists) {
    if (list.state.status !== 'ok') continue
    list.state.images.forEach((image, index) => {
      listed.set(image.id, [...(listed.get(image.id) ?? []), { list, index, image }])
    })
  }
  /** Ids used twice in one list: a problem with every place, shown nowhere. */
  const repeated = new Set<string>()
  /** Ids the lists give differently, with what differs. */
  const conflicting = new Map<string, ConflictKind[]>()
  /** Ids a list of no part holds together with another list. */
  const apart = new Set<string>()
  for (const [id, places] of listed) {
    if (places.length < 2) continue
    if (new Set(places.map((place) => place.list.id)).size < places.length) {
      repeated.add(id)
      for (const { list, index } of places) {
        problems.push({
          file: list.file,
          path: `[${index}].id`,
          message: `the image id "${id}" is used more than once in the game's lists`,
        })
      }
      continue
    }
    if (places.some((place) => place.list.ownList)) {
      apart.add(id)
      for (const place of places) {
        // Two acts may share an image: an act's problem names the list that makes it a clash.
        const other =
          places.find((o) => o !== place && o.list.ownList) ?? places.find((o) => o !== place)!
        problems.push({
          file: place.list.file,
          path: `[${place.index}].id`,
          message: `the image "${id}" is also in ${other.list.file}: an image belongs to an act or to a list of its own, not both`,
        })
      }
      continue
    }
    const differs = differences(places.map((place) => place.image))
    if (!differs.length) continue
    conflicting.set(id, differs)
    for (const place of places) {
      const other = places.find((o) => differences([place.image, o.image]).length)!
      const kinds = differences([place.image, other.image]).map((kind) => KIND_PHRASE[kind])
      problems.push({
        file: place.list.file,
        path: `[${place.index}].id`,
        message: `the image "${id}" has ${kinds.join(' and ')} in ${other.list.file}`,
      })
    }
  }
  for (const part of Object.keys(style?.parts ?? {})) {
    if (parts.some((known) => known.id === part)) continue
    problems.push({
      file: input.editsFile,
      path: `style.parts.${part}`,
      message: `"${part}" is not one of the project's parts`,
    })
  }

  // By image id: the patches whose picture is gone that Bring all would need (as-omjl).
  const unbrought = new Map<string, Set<string>>()
  const oldIds = new Set<string>()
  // Those of them that need a new take before Bring all can bring them (as-e82d).
  const unmadeIds = new Set<string>()
  const pictureIds = new Set<string>()
  const waitingIds = new Set<string>()
  const waitingFactors = new Set<UpscaleFactor>()
  const lookPairs: [string | null, string][] = []
  /** An image's row as first met; a shared image reuses it in every act. */
  const bases = new Map<string, ImageRow>()
  const baseRow = (list: ImagesInput['lists'][number], image: GameImage): ImageRow => {
    const known = bases.get(image.id)
    if (known) return known
    const group = (listed.get(image.id) ?? []).map((place) => place.list)
    const choices: ActStyleChoice[] = group.flatMap((g) => {
      const text = style?.parts[g.id]
      return text ? [{ id: g.id, title: g.title, text }] : []
    })
    const shared = group.length > 1
    const own = edits[image.id]
    const off = list.ownList === true || own?.partStyle === null
    const wanted = own?.partStyle ?? undefined
    const first = group[0]!.id
    const pick = off
      ? null
      : (choices.find((c) => c.id === wanted)?.id ??
        (choices.some((c) => c.id === first) ? first : null))
    const styleAct = shared ? (pick ?? first) : list.id
    const actEff = effectiveStyle(style, styleAct)
    const eff = effectiveStyle(style, styleAct, off)
    const words = own?.text ?? image.description
    const madeFrom = madeFromNow(words, image, eff)
    const standing = lockEntry(chosen, image.id)
    const made = standing.standing === 'chosen' ? standing.entry : undefined
    const look =
      input.look === undefined
        ? ({ colours: { kind: 'full' }, dithering: 'patterned' } as Look)
        : input.look
    const key = look ? lookKey(look, image) : null
    const reasons = made ? outOfDateReasons(madeFrom, made) : []
    const cutKeyNow = key === null ? null : cutKey(key)
    const chosenCut = made?.take !== undefined && input.chosenCut?.[image.id] === made.take
    const unreadable = input.unreadable?.[image.id] === true
    const thens: { then: string | null; now: string }[] =
      unreadable || key === null || cutKeyNow === null
        ? []
        : [
            ...(made ? [{ then: made.look ?? null, now: chosenCut ? cutKeyNow : key }] : []),
            ...(input.takeLooks?.[image.id] ?? []).map((entry) =>
              typeof entry === 'object' && entry !== null
                ? { then: entry.look, now: cutKeyNow }
                : { then: entry, now: key },
            ),
          ].filter(
            (t, at, all) => all.findIndex((o) => o.then === t.then && o.now === t.now) === at,
          )
    const stale = thens.filter((t) => t.then !== t.now)
    for (const { then, now } of stale) lookPairs.push([then, now])
    // Bringing such a take needs the picture; one already brought to this look needs nothing.
    const lost = (input.patchPicturesGone?.[image.id] ?? []).filter(
      (gone) => key !== null && gone.look !== key,
    )
    if (lost.length) unbrought.set(image.id, new Set(lost.map((gone) => gone.patch)))
    if (stale.length) oldIds.add(image.id)
    // The game's picture is old only when the chosen take is; another take alone does not make it so.
    const pictureOld =
      !unreadable &&
      key !== null &&
      made !== undefined &&
      (made.look ?? null) !== (chosenCut ? cutKeyNow : key)
    if (pictureOld) pictureIds.add(image.id)
    const lostWhy = input.chosenLost?.[image.id]?.why
    if (stale.length && (lostWhy === 'gone' || (lostWhy === 'unlisted' && pictureOld))) {
      unmadeIds.add(image.id)
    }
    // Takes the upscaler has not brought are not an old look: the look did not change (as-0rhu).
    const waiting = key === null ? [] : (input.takeWaiting?.[image.id] ?? [])
    if (waiting.length) {
      waitingIds.add(image.id)
      for (const factor of waiting) waitingFactors.add(factor)
    }
    const wasText = made ? styleParts(withoutPalette(made.style))?.[2] : null
    const boardTakes = input.imageTakes?.[image.id]
    const onBoard = boardTakes ? new Set(boardTakes) : null
    const ask = overlayAsk(image)
    const lettering =
      ask?.kind === 'lettering'
        ? (input.letterings?.[ask.file] ?? { status: 'missing' as const })
        : undefined
    const laid =
      made?.take === undefined ? null : laidState(ask, lettering, made.laid, made.unwritten)
    // Nothing is offered for a chosen take whose pictures are not on this computer.
    // Nor while the listed size is another than the take's: Bring all settles that, patches,
    // areas and all.
    const held =
      unreadable || input.chosenLost?.[image.id] !== undefined || reasons.includes('the size')
    const laidOn: RowOverlay | undefined =
      ask || made?.laid || made?.unwritten
        ? {
            ask,
            ...(lettering && { lettering }),
            ...(made?.unwritten && { unwritten: true as const }),
            needsLaying: !held && (laid?.needsLaying ?? false),
            oldLettering: !held && (laid?.oldLettering ?? false),
          }
        : undefined
    const row: ImageRow = {
      id: image.id,
      title: image.title,
      partId: list.id,
      description: image.description,
      width: image.width,
      height: image.height,
      words,
      changed: own?.text !== undefined,
      gameChanged: own?.text !== undefined && own.gameWas !== image.description,
      gameWas: own?.gameWas ?? null,
      patches: image.patches.map((patch) => {
        const mine = own?.patches?.[patch.id]
        const stack = patch.over === undefined ? null : stackOf(image.patches, patch.id)
        const choice =
          made?.take == null ? undefined : input.patchChoice?.[image.id]?.[patch.id]?.[made.take]
        const stale =
          choice && !choice.valid && !(stack && !stack.ok)
            ? choice.on
              ? {
                  title:
                    image.patches.find((p) => p.id === choice.on!.patch)?.title ?? choice.on.patch,
                  n: choice.on.n,
                }
              : null
            : undefined
        const carried = input.patchCarries?.[image.id]?.[patch.id]
        const paintedEarlier =
          made?.take == null ? undefined : input.patchPainted?.[image.id]?.[patch.id]?.[made.take]
        const bases = input.patchChoices?.[image.id]?.[patch.id] ?? []
        // An image whose board was not read has takes unknown: nothing counts as dropped.
        const known = input.imageTakes?.[image.id]
        const there = new Set(known ?? bases)
        return {
          ...patch,
          words: mine?.text ?? patch.description,
          changed: mine?.text !== undefined,
          gameChanged: mine?.text !== undefined && mine.gameWas !== patch.description,
          gameWas: mine?.gameWas ?? null,
          ...(mine?.like && { like: mine.like }),
          chosenOn: bases.filter((base) => there.has(base)).sort((a, b) => a - b),
          chosenOnGone: bases.some((base) => !there.has(base)),
          chosenArea: chosenOf(
            standing.standing !== 'unknown',
            made?.take == null
              ? null
              : (input.patchAreas?.[image.id]?.[patch.id]?.[made.take] ?? null),
          ),
          ...(patch.over !== undefined && {
            over: patch.over,
            overTitle: image.patches.find((p) => p.id === patch.over)?.title ?? patch.over,
          }),
          ...(stack && !stack.ok && { problem: stack }),
          ...(stale !== undefined && { stale }),
          ...(carried && { carries: carried }),
          ...(paintedEarlier !== undefined && { paintedEarlier }),
          ...(input.patchLost?.[image.id]?.includes(patch.id) && { notShown: true as const }),
        }
      }),
      areas: image.areas.map((area): AreaRow => {
        const boxes: Record<number, AreaBox> = {}
        const take = made?.take ?? null
        /** A saved box of a take (null: of none yet) on the picture as it is listed now. */
        const onPicture = (saved: StoredAreaBox, n: number | null) => {
          const size = n === null ? undefined : input.takeSizes?.[image.id]?.[n]
          // With no board here, the lock still says what the take in the game was made for.
          return boxNow(saved, image, size, size?.madeFor ?? (n === take ? made : undefined))
        }
        let gone = false
        for (const [key, byArea] of Object.entries(own?.takeAreas ?? {})) {
          const mine = byArea[area.id]
          if (!mine) continue
          if (onBoard && !onBoard.has(Number(key))) gone = true
          else {
            const now = onPicture(mine, Number(key))
            if (now) boxes[Number(key)] = now
          }
        }
        const legacy = own?.areas?.[area.id]
        // Boxes of no take yet belong to the take in the game.
        const adopted = legacy && !own?.takeAreas?.[String(take)]?.[area.id]
        const loose = adopted ? onPicture(legacy, take) : null
        if (take !== null && loose) boxes[take] = loose
        const box = take !== null ? (boxes[take] ?? null) : loose
        // Placed on the rim of the take in the game that is cut off now: it comes back with the edges.
        const saved =
          take === null
            ? undefined
            : (own?.takeAreas?.[String(take)]?.[area.id] ?? (adopted ? legacy : undefined))
        const takeSize = take === null ? undefined : input.takeSizes?.[image.id]?.[take]
        const onCutEdge =
          !box &&
          !!saved &&
          !!takeSize?.trim &&
          boxNow(saved, image, { ...takeSize, trim: saved.cut ?? null }, takeSize.madeFor) !== null
        return {
          ...area,
          ...(onCutEdge && { onCutEdge: true as const }),
          placed: box !== null,
          box,
          boxes,
          elsewhere: box
            ? []
            : Object.keys(boxes)
                .map(Number)
                .sort((a, b) => a - b),
          elsewhereGone: box === null && gone,
        }
      }),
      effects: effectsNow(
        own?.effects ?? {},
        image,
        input.takeSizes?.[image.id]?.[made?.take ?? -1],
        input.takeSizes?.[image.id]?.[made?.take ?? -1]?.madeFor ?? made,
      ),
      cut: input.takeSizes?.[image.id]?.[made?.take ?? -1]?.trim ?? null,
      zoom: own?.zoom,
      prompt: assemblePrompt(words, eff),
      actStyle: list.ownList
        ? null
        : shared
          ? choices.length
            ? { text: eff?.addition ?? '', on: pick !== null, pick, choices }
            : null
          : actEff?.addition
            ? { text: actEff.addition, on: eff?.addition != null }
            : null,
      sharedWith: [],
      actStyleChange:
        shared && reasons.includes('the act style')
          ? { now: pick, was: choices.find((c) => c.text === wasText)?.id ?? null }
          : null,
      chosen: chosenOf(standing.standing !== 'unknown', made?.take ?? null),
      ...(places &&
        list.ownList && {
          place: placeView({
            wanted: wantedPlace(places.clips, image),
            current: made
              ? (made.saved?.file ??
                (places.listed.includes(image.id)
                  ? defaultPlace(
                      places.clips,
                      image.id,
                      places.listedFiles?.[image.id] === `${image.id}.jpg`,
                    )
                  : null))
              : null,
            problem: placed?.byId.get(image.id) ?? null,
            saved: made?.saved,
            held: holds(image.id, wantedPlace(places.clips, image)),
            disk: places.disk,
            defaultFile: defaultPlace(places.clips, image.id, isJpegName(image.file ?? '')),
          }),
        }),
      gameFile: image.file
        ? { file: image.file, exists: input.gameFiles?.[image.id] ?? false }
        : null,
      madeFrom,
      missing: { patches: 0, areas: 0 },
      status:
        standing.standing === 'unknown'
          ? 'unknown'
          : !made
            ? 'none yet'
            : laid?.waiting
              ? 'waiting'
              : reasons.length
                ? 'out of date'
                : 'chosen',
      ...(laidOn && { laidOn }),
      reasons,
      changes: made ? outOfDateChanges(madeFrom, made) : [],
      look: {
        line: describeLook(look, image),
        key,
        error: look ? null : (input.lookError ?? "Can't bring this take to the game's look."),
      },
      looksOld: pictureOld,
      takesOld: stale.length > 0,
      ...(waiting.length > 0 && { awaitsUpscaler: true as const }),
    }
    if (made?.take != null) {
      const take = made.take
      row.missing = {
        patches: row.patches.filter((patch) => !patch.chosenOn.includes(take)).length,
        areas: row.areas.filter((area) => !area.placed).length,
      }
    } else if (made) {
      // A take from before takes were numbered: the areas count, no patch can be chosen on it.
      row.missing = {
        patches: row.patches.length,
        areas: row.areas.filter((area) => !area.placed).length,
      }
    }
    if (row.status === 'chosen' && row.missing.patches + row.missing.areas > 0) {
      row.status = 'incomplete'
    }
    bases.set(image.id, row)
    return row
  }
  const acts: ImagesAct[] = lists.map((list) => {
    const actEff = effectiveStyle(style, list.id)
    const images = list.state.status === 'ok' ? list.state.images : []
    const rows: ImageRow[] = []
    const conflicts: ImageConflict[] = []
    const order: string[] = []
    for (const image of images) {
      if (repeated.has(image.id)) continue
      order.push(image.id)
      const group = (listed.get(image.id) ?? []).map((p) => ({
        id: p.list.id,
        title: p.list.title,
        ...(p.list.ownList && { ownList: true as const }),
      }))
      const differs = conflicting.get(image.id)
      if (differs || apart.has(image.id)) {
        conflicts.push({
          id: image.id,
          title: image.title,
          acts: group,
          differs: differs ?? [],
          ...(apart.has(image.id) && { apart: true as const }),
        })
        continue
      }
      rows.push({
        ...baseRow(list, image),
        partId: list.id,
        ...(list.ownList && { ownList: true as const }),
        sharedWith: group.filter((g) => g.id !== list.id),
      })
    }
    return {
      id: list.id,
      title: list.title,
      file: list.file,
      state: list.state.status,
      ...(list.ownList && { ownList: true as const }),
      addition: list.ownList ? null : (actEff?.addition ?? null),
      rows,
      conflicts,
      order,
      chosen: chosen.read ? rows.filter((row) => row.status === 'chosen').length : null,
      canRefresh: list.canRefresh,
      ...(list.ownList && placesOf(rows, placed?.lines.get(list.id))),
    }
  })
  const unshown = [...new Set([...bases.values()].flatMap((row) => unshownPatches(row.patches)))]
  const needTake = [
    ...new Set(
      [...bases.values()].flatMap((row) =>
        needTakePatches(row.patches, unbrought.get(row.id) ?? new Set()),
      ),
    ),
  ]
  const needImageTake = [...bases.values()]
    .filter((row) => unmadeIds.has(row.id))
    .map((row) => row.title)
  return {
    images: {
      acts,
      style: {
        present: style !== null,
        invalid: input.editsInvalid ?? false,
        look: style?.look ?? '',
        keepOut: style?.keepOut ?? '',
        palette: style?.palette ?? [],
        acts: parts.map((part) => ({
          id: part.id,
          title: part.title,
          addition: style?.parts[part.id] ?? null,
        })),
      },
      lookNotice:
        oldIds.size > 0
          ? {
              count: pictureIds.size,
              takesOnly: oldIds.size - pictureIds.size,
              changed: lookChangeNames(lookPairs),
              ...(unshown.length > 0 && { unshown }),
              ...(needTake.length > 0 && { needTake }),
              ...(needImageTake.length > 0 && { needImageTake }),
            }
          : null,
      upscaleNotice:
        waitingIds.size > 0
          ? {
              count: waitingIds.size,
              download: ([2, 4] as const)
                .filter((f) => waitingFactors.has(f) && input.upscalerMissing?.includes(f))
                .map(weightsCommand),
            }
          : null,
    },
    problems,
  }
}

/** The body of a change to an image's own words; null takes them back. */
export const WordsBody = z
  .object({
    words: z.string().nullable().meta({ description: "null takes the game's words back" }),
  })
  .strict()

/** The body of a change to the style's look or what is kept out; null or empty is none (refused for the look). */
export const StyleFieldBody = z.union([
  z.object({ look: z.string().nullable() }).strict(),
  z.object({ keepOut: z.string().nullable() }).strict(),
])

/** What to lay: on which act's pictures (absent: every act's), and whether the old lettering too. */
export const LayOnBody = z.object({ act: z.string().optional(), old: z.boolean() }).strict()

/** The body of settling an image whose game description changed. */
export const CompareBody = z.object({ choice: z.enum(['keep', 'game']) }).strict()

/** The body of a change to an image's use of its act's style. */
export const ActStyleBody = z.union([
  z.object({ on: z.boolean() }).strict(),
  z.object({ from: z.string().nullable() }).strict(),
])

/** A shared image's change of act style, by the acts' names. */
export type ActStyleNames = { now: string | null; was: string | null }

/**
 * What changed, each named as a notice or an agent's answer says it: the image style, and the act's
 * style with the act's name, or for a shared image its change from act to act.
 */
export function namedChanges(
  changes: Change[],
  actName: string,
  change?: ActStyleNames | null,
): Change[] {
  const actStyle = !change
    ? `${actName}'s style`
    : change.now !== null
      ? `${change.now}'s style${change.was !== null && change.was !== change.now ? ` instead of ${change.was}'s` : ''}`
      : change.was !== null
        ? `${change.was}'s style left out`
        : 'the act style'
  return changes.map((c) =>
    'name' in c && c.name === 'the act style'
      ? { ...c, name: actStyle }
      : 'name' in c && c.name === 'the style'
        ? { ...c, name: 'the image style' }
        : c,
  )
}
