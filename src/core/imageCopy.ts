import type { Chosen } from './lockRead'
import { z } from 'zod'
import { MAX_CLOSER, START_FIT, type CopyFit, type FitWay } from './imageFit'
import { isCropped } from './imagePixels'

const share = (name: string) =>
  z
    .number()
    .min(0, `${name} must be between 0 and 1.`)
    .max(1, `${name} must be between 0 and 1.`)
    .optional()

const closerRange = `closer must be between 1 and ${MAX_CLOSER}.`

/**
 * The body of copying another image's picture as a take: the image to copy from, and how its
 * picture is fitted to this one. What is left out is as the copy window starts.
 */
export const CopyImageBody = z
  .object({
    from: z.string().min(1),
    way: z
      .enum(['crop', 'whole', 'stretch'], { error: 'way must be crop, whole or stretch.' })
      .optional()
      .meta({
        description:
          'crop fills this image’s shape (the start), whole shows all of the picture with borders, stretch pulls it to the shape',
      }),
    x: share('x').meta({ description: 'crop only: the part kept, 0 left, 0.5 middle, 1 right' }),
    y: share('y').meta({ description: 'crop only: the part kept, 0 top, 0.5 middle, 1 bottom' }),
    closer: z
      .number()
      .min(1, closerRange)
      .max(MAX_CLOSER, closerRange)
      .optional()
      .meta({ description: `crop only: how much closer in, 1 to ${MAX_CLOSER}` }),
    colour: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/, 'colour must be written #rrggbb.')
      .optional()
      .meta({ description: 'whole only: the borders, else the colour of the picture’s edges' }),
  })
  .strict()
  .superRefine((body, context) => {
    const way = body.way ?? START_FIT.way
    if (way !== 'crop' && [body.x, body.y, body.closer].some((v) => v !== undefined))
      context.addIssue({ code: 'custom', message: 'x, y and closer go with way crop only.' })
    if (way !== 'whole' && body.colour !== undefined)
      context.addIssue({ code: 'custom', message: 'colour goes with way whole only.' })
  })

/** The fit a copy's body asks for. */
export function fitOfBody({ from: _, ...fit }: z.infer<typeof CopyImageBody>): CopyFit {
  return { ...START_FIT, ...fit }
}

/** The body that asks for `fit`: only what its way uses, and nothing that is as the window starts. */
export function copyFitBody(from: string, fit: CopyFit): z.infer<typeof CopyImageBody> {
  const differs = <K extends 'way' | 'x' | 'y' | 'closer'>(key: K) =>
    fit[key] !== START_FIT[key] && { [key]: fit[key] }
  return {
    from,
    ...differs('way'),
    ...(fit.way === 'crop' && { ...differs('x'), ...differs('y'), ...differs('closer') }),
    ...(fit.way === 'whole' && fit.colour !== undefined && { colour: fit.colour }),
  }
}

/** What `copySources` needs of an image row. */
export interface CopySourceRow {
  id: string
  ownList?: true
  title: string
  chosen: Chosen
  width: number
  height: number
}

/** An image of the game that can be copied from. */
export interface CopySource {
  id: string
  title: string
  /** The take in the game, or chosen for a list of no act (the one that is copied). */
  take: number
  /** The listed size, "W × H". */
  size: string
  /** Its shape is not this image's. */
  cropped: boolean
  /** Its shape is this image's but its size is not. */
  scaled: boolean
  /** It is of a list of no act: its take is chosen, not in the game. */
  ownList?: true
}

/** The copyable images of one act, in the game's order. */
export interface CopyGroup {
  id: string
  title: string
  images: CopySource[]
}

/**
 * The images to copy from, by act in the game's order: those with a chosen take, never the image
 * itself, an image several acts list once (under the first). An act left with none is not listed.
 * `into` is this image's size, to mark the other shapes.
 */
export function copySources(
  acts: readonly {
    id: string
    title: string
    rows: readonly CopySourceRow[]
  }[],
  imageId: string,
  into: { width: number; height: number },
): CopyGroup[] {
  const seen = new Set<string>()
  const groups: CopyGroup[] = []
  for (const act of acts) {
    const images: CopySource[] = []
    for (const r of act.rows) {
      // An image whose choice is not known has no picture known to copy.
      const take = r.chosen.known ? r.chosen.take : null
      if (r.id === imageId || take === null || seen.has(r.id)) continue
      seen.add(r.id)
      const cropped = isCropped(r, into)
      images.push({
        id: r.id,
        title: r.title,
        take,
        size: `${r.width} × ${r.height}`,
        cropped,
        scaled: !cropped && (r.width !== into.width || r.height !== into.height),
        ...(r.ownList && { ownList: true as const }),
      })
    }
    if (images.length) groups.push({ id: act.id, title: act.title, images })
  }
  return groups
}

/** The groups narrowed to the images whose title has `query` in it (case-insensitive); acts with none drop out. */
export function filterCopySources(groups: readonly CopyGroup[], query: string): CopyGroup[] {
  const q = query.trim().toLowerCase()
  if (!q) return [...groups]
  return groups
    .map((g) => ({ ...g, images: g.images.filter((i) => i.title.toLowerCase().includes(q)) }))
    .filter((g) => g.images.length)
}

/** The title of the window. */
export const copyWindowTitle = (image: string) => `Copy another image into ${image}`

/** The footer's left side once an image is picked. */
export const copyFooter = (source: string, take: number) =>
  `${source} · Take ${take} — its picture only. Its patches and named areas stay with it.`

/** The line under a cell of another shape. */
export const otherShapeLine = (size: string) => `${size} · another shape`

/** The heading of the window's right side. */
export const HOW_IT_WILL_LOOK = 'How it will look'

/** The right side with nothing picked. */
export const PICK_TO_SEE = 'Pick an image to see how it will look here.'

/** The right side when the picked picture's file is not there. */
export const PICTURE_GONE = 'This picture is gone from this computer, so it cannot be copied.'

/** The three ways, as the row names them. */
export const WAY_NAMES: Record<FitWay, string> = {
  crop: 'Crop to fill',
  whole: 'Whole picture',
  stretch: 'Stretch',
}

/** The line under Crop to fill: `still` with a picture of this shape and nothing to drag. */
export const cropLine = (still: boolean) =>
  still
    ? 'The same shape as this image, so nothing is cut off. Go closer in to keep only a part.'
    : 'Drag the picture to choose the part that is kept.'

/** The line under Whole picture. */
export const wholeLine = (same: boolean) =>
  same ? 'The same shape as this image, so there are no borders.' : 'Nothing is cut off.'

/** The line under Stretch: what the picture looks in this shape; null for the same shape. */
export const stretchLine = (looks: 'wider' | 'narrower' | null) =>
  looks === null
    ? 'The same shape as this image, so nothing changes.'
    : `Nothing is cut off, but everything in it looks ${looks} than it is.`

/** The slider and its value. */
export const CLOSER_IN = 'Closer in'
export const closerValue = (closer: number) => `${closer.toFixed(1)} ×`

/** The link that moves a moved picture back. */
export const BACK_TO_MIDDLE = 'Back to the middle'

/** The borders' label, what their colour is, and the link back to the edge colour. */
export const BORDERS = 'Borders'
export const EDGE_COLOUR_WORDS = "the colour of the picture's edges"
export const OWN_COLOUR_WORDS = 'your own colour'
export const BACK_TO_EDGE_COLOUR = 'Back to the edge colour'

/** The green line after a copy. */
export const copiedLine = (source: string, n: number) =>
  `Copied ${source}'s picture as Take ${n}. Choose it, then fine-tune it on the Fine-tune tab.`

/** The faint line while the copy is made. */
export const copyingLine = (source: string) => `Copying ${source}'s picture…`

/** The red line when the copy failed. */
export const copyFailure = (source: string, reason: string) =>
  `${source}'s picture could not be copied: ${reason}. Nothing was added; try again.`

/**
 * The red line for the studio's own sentence: one that already starts with the source's name is
 * shown as it is, so the name is not said twice; any other keeps the opening.
 */
export const copyRefusal = (source: string, sentence: string) =>
  sentence.startsWith(source)
    ? `${sentence} Nothing was added; try again.`
    : copyFailure(source, sentence.replace(/\.$/, ''))

/** The take's caption: where it was copied from. */
export const copiedFromCaption = (source: string, take: number) =>
  `Copied from ${source} · Take ${take}`

/** The line under a take's thumb in the strip. */
export const copiedFromThumb = (source: string) => `copied from ${source}`

/** What the window says when the search matches nothing. */
export const NO_COPY_MATCH = (query: string) => `No image matches “${query}”.`

/** What the window says when no other image has a picture. */
export const NOTHING_TO_COPY =
  'No other image in the game has a picture yet. Choose a take on another image first.'

/** The line beside the button when no other image has a picture. */
export const NO_OTHER_PICTURE = 'No other image has a picture yet.'

/** Why the button is off while the images record (the lock) cannot be read. */
export const COPY_LOCK_WHY =
  'The images lock cannot be read, so a picture cannot be copied. Fix the lock file, then reload.'

/** Why the button is off while the style has a problem: the copy could not be brought to the game's look. */
export const COPY_STYLE_WHY = 'The style needs fixing first. Fix it to copy a picture.'

/** Why the button is off while a copy is being made. */
export const COPYING_WHY = 'A picture is being copied. This turns on when it is done.'
