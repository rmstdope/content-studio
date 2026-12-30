import { z } from 'zod'
import { fingerprint, staleChanges, staleReasons, type ClipInputs } from './fingerprint'
import { MadeSchema } from './resources'
import type { Change } from './whatChanged'

/**
 * One of a line's extra takes, as kept in the tool cache beside its WAV: when and from what it was
 * made, and what Whisper made of it. Saved files are checked against this schema when read back.
 */
export const LineTakeSchema = z.object({
  version: z.literal(1),
  /** The take's id: the name of its two files. */
  id: z.string().regex(/^[0-9a-f]{16}$/),
  at: z.string(),
  /** The fingerprint of the line's inputs when the take was made; another now makes it stale. */
  fp: z.string(),
  model: z.string(),
  /** The voice and values the take was made from; absent on a take made before they were kept. */
  voice: z.string().optional(),
  made: MadeSchema.optional(),
  seconds: z.number().nonnegative(),
  /** The share of words heard, or null for a take not checked. */
  heard: z.number().min(0).max(1).nullable(),
  /** How alike the take sounds to the cast voice; null or absent when not checked. */
  alike: z.number().min(0).max(1).nullable().optional(),
  /** The take's pace over the character's usual one (1 is usual); null or absent when not judged. */
  pace: z.number().nonnegative().nullable().optional(),
  timed: z.array(z.object({ word: z.string(), start: z.number(), end: z.number() })),
  words: z.array(z.string()),
  missed: z.array(z.number().int().min(0)),
  /** Why a take that should have been checked was not (a Linux PC); absent on any other. */
  notChecked: z.string().optional(),
})

/** One of a line's extra takes, as kept. */
export type LineTake = z.infer<typeof LineTakeSchema>

/** A take as the lines page lists it. */
export interface LineTakeView {
  id: string
  at: string
  seconds: number
  heard: number | null
  /** Why the check failed, on a take kept unchecked. */
  notChecked?: string
  /** How alike the take sounds to the cast voice; null when not checked. */
  alike: number | null
  /** The take's pace over the character's usual one (1 is usual); null when not judged. */
  pace: number | null
  /** Made from the line's inputs as they are now; a stale take can be heard but not used. */
  current: boolean
  /** For a take that is not current: what changed since it was made; null when that is not known. */
  changes?: Change[] | null
}

/** What a take is compared with to name what changed: the line's inputs now, and voices' names. */
export interface LineNow {
  inputs: ClipInputs
  names?: Record<string, string>
}

/** What changed since a take was made, or null when the take does not say what it was made from. */
export function takeChanges(take: LineTake, now: LineNow | undefined): Change[] | null {
  const { made, voice, model } = take
  if (!now || !made || voice === undefined) return null
  const { hashes } = fingerprint({ ...made, inside: made.inside ?? [], voice, model })
  const was = { voice, model, made, hashes }
  const changes = staleChanges(staleReasons(was, now.inputs), was, now.inputs, now.names)
  return changes.length ? changes : null
}

/** The takes as listed: newest first, each marked current when made from today's inputs (`fp`). */
export function takesView(takes: LineTake[], fp: string, now?: LineNow): LineTakeView[] {
  return [...takes]
    .sort((a, b) => b.at.localeCompare(a.at))
    .map((take) => {
      const { id, at, seconds, heard, fp: made } = take
      const { alike = null, pace = null } = take
      const current = made === fp
      return {
        id,
        at,
        seconds,
        heard,
        ...(take.notChecked !== undefined && { notChecked: take.notChecked }),
        alike,
        pace,
        current,
        ...(current ? {} : { changes: takeChanges(take, now) }),
      }
    })
}
