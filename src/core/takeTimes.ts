import { z } from 'zod'
import type { ImageModelId } from './imageModels'
import { DEFAULT_TAKE_LONG_SIDE } from './takeLongSide'

/**
 * What image takes are timed for: each model apart, and FLUX.2 klein's patches apart from its
 * takes, since they do different work and can read differently. So are its takes made to look like
 * another image, given the picture (`klein-like`) or started from it (`klein-layout`).
 */
export const TIME_KEYS = [
  'klein',
  'z-image-turbo',
  'qwen-image',
  'qwen-edit',
  'klein-edit',
  'klein-like',
  'klein-layout',
  'mesh-concept',
  'mesh-cutout',
  'mesh-mesh',
  'mesh-colour',
  'mesh-solid',
  'mesh-clean',
  'mesh-clean-painted',
  'mesh-views',
] as const

/** One of the things image takes are timed for. */
export type TimeKey = (typeof TIME_KEYS)[number]

/** What a take is said to take before this computer has timed one: a guess, in seconds. */
export const STARTING_SECONDS: Record<TimeKey, number> = {
  klein: 20,
  'z-image-turbo': 60,
  'qwen-image': 240,
  'qwen-edit': 480,
  'klein-edit': 20,
  // Given a picture, klein measured about 1.3 times its time from words; started from one, no
  // difference was measured (docs/architecture.md §12, item 13).
  'klein-like': 25,
  'klein-layout': 20,
  // The steps of a mesh job (as-hbbz): 20 s a picture and about 4 min a mesh on the development Mac.
  'mesh-concept': 18,
  'mesh-cutout': 2,
  'mesh-mesh': 170,
  'mesh-colour': 20,
  'mesh-solid': 10,
  // Cleaning takes seconds, unless it also paints the mesh all round, for which the picture model
  // draws its sides (about 47 s on the reference machine; the 5 s is a guess at "a few seconds").
  'mesh-clean': 5,
  'mesh-clean-painted': 47,
  'mesh-views': 20,
}

/** How many of a model's last finished takes its figure is the middle of. */
export const TIMED_TAKES = 5

/**
 * The file of the seconds of the last finished takes on this computer, for each thing timed
 * (oldest first). A value that is not a number is read, and dropped by `cleanTimes`.
 */
export const TakeTimesSchema = z.partialRecord(z.enum(TIME_KEYS), z.array(z.unknown()))

/** The saved timings. */
export type TakeTimes = Partial<Record<TimeKey, number[]>>

/** A figure: the seconds a take is said to take, and whether it is still only a guess. */
export interface Figure {
  seconds: number
  guess: boolean
}

/** The figures of every thing timed, as the pages read them. */
export type Figures = Record<TimeKey, Figure>

/** The timings with one more finished take; a time that is not a positive number is ignored. */
export function recordTime(times: TakeTimes, key: TimeKey, seconds: number): TakeTimes {
  if (!Number.isFinite(seconds) || seconds <= 0) return times
  const rounded = Math.round(seconds * 10) / 10
  return cleanTimes({ ...times, [key]: [...(times[key] ?? []), rounded] })
}

/**
 * The middle (median) of the last five finished takes, or the starting guess when there are none:
 * `starting` holds this computer's guesses where they differ (a Linux PC).
 */
export function figureOf(
  times: TakeTimes,
  key: TimeKey,
  starting: Partial<Record<TimeKey, number>> = {},
): Figure {
  const taken = times[key] ?? []
  if (taken.length === 0) return { seconds: starting[key] ?? STARTING_SECONDS[key], guess: true }
  const sorted = [...taken].sort((a, b) => a - b)
  const mid = sorted.length >> 1
  const seconds = sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2
  return { seconds, guess: false }
}

/**
 * Every thing timed with its figure. A guess is for a take of the default size: with takes painted
 * at `longSide` it grows (or shrinks) with the number of pixels. A time measured here is as measured.
 */
export function figuresOf(
  times: TakeTimes,
  longSide: number = DEFAULT_TAKE_LONG_SIDE,
  starting: Partial<Record<TimeKey, number>> = {},
): Figures {
  const pixels = (longSide / DEFAULT_TAKE_LONG_SIDE) ** 2
  return Object.fromEntries(
    TIME_KEYS.map((key) => {
      const figure = figureOf(times, key, starting)
      // A mesh step's guess does not go by the size of an image take.
      return [
        key,
        figure.guess && !key.startsWith('mesh-')
          ? { ...figure, seconds: Math.round(figure.seconds * pixels) }
          : figure,
      ]
    }),
  ) as Figures
}

/**
 * A time as the pages round it: under a minute to five seconds (at least 5), a minute and over to
 * whole minutes. A menu rounds to the nearest; a time left rounds up.
 */
export function roundedSeconds(seconds: number, how: 'nearest' | 'up'): number {
  const round = how === 'up' ? Math.ceil : Math.round
  const fives = Math.max(5, round(seconds / 5) * 5)
  if (fives < 60) return fives
  return Math.max(60, round(seconds / 60) * 60)
}

/** A time as a person reads it: "25 s", "1 min", "14 min" (never hours). */
export function timeText(seconds: number, how: 'nearest' | 'up'): string {
  const s = roundedSeconds(seconds, how)
  return s < 60 ? `${s} s` : `${s / 60} min`
}

/** What a menu says a take takes: "a guess: about 20 s a take", or "about 25 s a take". */
export function perTakeText(figure: Figure): string {
  return `${figure.guess ? 'a guess: ' : ''}about ${timeText(figure.seconds, 'nearest')} a take`
}

/** What the line under a Make button says `n` takes take: "about 1 min for 4 takes". */
export function forTakesText(figure: Figure, n: number): string {
  const takes = n === 1 ? 'take' : 'takes'
  return `${figure.guess ? 'a guess: ' : ''}about ${timeText(figure.seconds * n, 'nearest')} for ${n} ${takes}`
}

/**
 * The saved timings as read: only positive numbers, only the last five of each, the keys in a
 * fixed order.
 */
export function cleanTimes(file: z.infer<typeof TakeTimesSchema>): TakeTimes {
  const clean: TakeTimes = {}
  for (const key of TIME_KEYS) {
    const taken = (file[key] ?? []).filter(
      (s): s is number => typeof s === 'number' && Number.isFinite(s) && s > 0,
    )
    if (taken.length) clean[key] = taken.slice(-TIMED_TAKES)
  }
  return clean
}

/** What an edit model's patch takes are timed as: klein's patches apart from klein's takes. */
export function timeKeyOfEdit(model: 'qwen-edit' | 'klein'): TimeKey {
  return model === 'klein' ? 'klein-edit' : 'qwen-edit'
}

/**
 * What a take on Make is timed as: its model, or its way when it is to look like another image
 * (which only FLUX.2 klein makes).
 */
export function timeKeyOfTake(
  model: ImageModelId,
  like?: { layout?: boolean | undefined },
): TimeKey {
  if (!like) return model
  return like.layout ? 'klein-layout' : 'klein-like'
}
