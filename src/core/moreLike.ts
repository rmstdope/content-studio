import { NEEDS_GIT } from './computer'
import { z } from 'zod'
import type { EffectModelId } from './effectModels'
import type { MusicModelId } from './musicModels'
import type { Wav } from './wav'

/** "More like this…": new takes that start from a take's sound (docs/architecture.md, §8.12). */

/** How close the new takes stay to the one they start from. */
export const CLOSENESS = ['close', 'similar', 'looser'] as const

/** One of the three steps of "How close". */
export type Closeness = (typeof CLOSENESS)[number]

/** The step the choices start on each time the page is opened. */
export const DEFAULT_CLOSENESS: Closeness = 'similar'

/** The steps as the buttons name them. */
export const CLOSENESS_LABEL: Record<Closeness, string> = {
  close: 'Close',
  similar: 'Similar',
  looser: 'Looser',
}

/** The line under the steps: what the picked one means. */
export const CLOSENESS_LINE: Record<Closeness, string> = {
  close: 'Nearly the same, with small differences.',
  similar: 'The same idea, with its own turns.',
  looser: 'Keeps the feel and goes its own way.',
}

/** A model that can make takes, of music or of sound effects. */
export type LikeModelId = MusicModelId | EffectModelId

/** A model's numbers for close, similar and looser. */
type Strengths = readonly [number, number, number]

/** ACE-Step's `cover_noise_strength`: how much of the take is kept, 1 being all of it.
 * Turbo's 8 steps tell only some values apart (0.2 and 0.3 give the same take), hence the gaps. */
const ACE_STEP: Strengths = [0.6, 0.2, 0.1]

/**
 * What each model is asked for at each step, set by measuring its takes against the one they
 * started from (§8.12): the noise level added to the take for the Stable Audio models, how much of
 * it is kept for ACE-Step. A model with none can't start from a take.
 */
const STRENGTHS: Record<LikeModelId, Strengths | null> = {
  balanced: ACE_STEP,
  quick: ACE_STEP,
  quickest: ACE_STEP,
  careful: ACE_STEP,
  short: [0.5, 1.5, 4],
  shortest: [0.2, 0.35, 0.48],
  eleven: null,
  'small-sfx': [0.22, 0.42, 0.58],
  'open-1': [0.5, 1.5, 4],
}

/** What to ask the model for at this step; null when it can't start from a take. */
export function likeStrength(model: LikeModelId, closeness: Closeness): number | null {
  return STRENGTHS[model]?.[CLOSENESS.indexOf(closeness)] ?? null
}

/** Whether the model can start a take from another take's sound. */
export function canStartFromTake(model: LikeModelId): boolean {
  return STRENGTHS[model] !== null
}

/**
 * The model the choices open on: the one that made the take, else the project's, else the first
 * that can; null when none can. `usable` says whether a model can start from a take and run here.
 */
export function likeModel<M extends string>(
  made: M | null,
  project: M,
  all: readonly M[],
  usable: (model: M) => boolean,
): M | null {
  return (
    [made, project, ...all].find((model): model is M => model !== null && usable(model)) ?? null
  )
}

/** Why the model that made a take was passed over. */
export type Passed = 'cant' | 'absent' | 'long'

/** The line saying the choices opened on another model than the one that made the take. */
export function switchedLine(made: string, to: string, why: Passed | 'card' | 'git'): string {
  const reason = {
    card: 'needs the NVIDIA card',
    git: NEEDS_GIT,
    cant: 'can’t start from a take',
    absent: 'isn’t on this computer',
    long: 'can’t make a track this long',
  }[why]
  return `${made} ${reason}, so these are made with ${to}.`
}

/** A menu entry of a model that can't start from a take. */
export function cantStartEntry(name: string): string {
  return `${name} — can’t start from a take`
}

/**
 * The starting sound at the length a new take is asked at, so it can follow a length changed since:
 * a loop wraps round, as it plays; anything else is followed by silence, or cut. A loop's first
 * sample is laid `leadSeconds` in, its end leading up to it, for a take that is cut from there.
 */
export function likeSource(wav: Wav, seconds: number, loops: boolean, leadSeconds = 0): Wav {
  const frame = (wav.format.bitsPerSample / 8) * wav.format.channels
  const data = new Uint8Array(Math.round(seconds * wav.format.sampleRate) * frame)
  if (!loops) data.set(wav.data.subarray(0, data.length))
  else if (wav.data.length) {
    const lead = Math.round(leadSeconds * wav.format.sampleRate) * frame
    const skip = (wav.data.length - (lead % wav.data.length)) % wav.data.length
    for (let at = -skip; at < data.length; at += wav.data.length) {
      const from = Math.max(0, -at)
      data.set(wav.data.subarray(from, data.length - at), at + from)
    }
  }
  return { format: wav.format, data }
}

/** What a take keeps of the take it was made from. */
export const LikeSchema = z.object({
  /** The track or effect both were made for, and its title then. */
  track: z.string(),
  title: z.string(),
  /** The source's number there. */
  n: z.number().int().positive(),
  /** The source's `uid`, which stays with it when it moves. */
  uid: z.string(),
  closeness: z.enum(CLOSENESS),
})

/** What a take keeps of the take it was made from. */
export type Like = z.infer<typeof LikeSchema>

/** Where a take came from, as its page says it now. */
export interface LikeView {
  /** The source's number: now, while it is here, else as it was. */
  n: number
  closeness: Closeness
  /** `elsewhere`: the take itself has left the track they were made for. */
  state: 'here' | 'dropped' | 'moved' | 'elsewhere'
  /** The track the source moved to, or for `elsewhere` the one both were made for. */
  place?: string
  /** The source's file on this board, to play; only while it is `here`. */
  file?: string
}

/**
 * Where a take came from now: `id` is the track or effect the take is on, `takes` that board's,
 * and `movedTo` the title of the track a take with this `uid` is on, if another has it.
 */
export function likeOf(
  like: Like,
  id: string,
  takes: readonly { n: number; uid?: string; file: string }[],
  movedTo: (uid: string) => string | null,
): LikeView {
  const { n, closeness } = like
  if (like.track !== id) return { n, closeness, state: 'elsewhere', place: like.title }
  const here = takes.find((take) => take.uid === like.uid)
  if (here) return { n: here.n, closeness, state: 'here', file: here.file }
  const place = movedTo(like.uid)
  return place === null
    ? { n, closeness, state: 'dropped' }
    : { n, closeness, state: 'moved', place }
}

/** "like Take 3 · similar", and what became of the source. */
export function likeLine({ n, closeness, state, place }: LikeView): string {
  const source = {
    here: `like Take ${n}`,
    dropped: `like Take ${n}, since dropped`,
    moved: `like Take ${n}, since moved to ${place}`,
    elsewhere: `like Take ${n} of ${place}`,
  }[state]
  return `${source} · ${closeness}`
}

/** The heading of the choices. */
export function moreLikeHeading(n: number): string {
  return `More like Take ${n}`
}

/** The main button of the choices: "Make 2 takes". */
export function makeLikeLabel(count: number): string {
  return `Make ${count} ${count === 1 ? 'take' : 'takes'}`
}

/** The line in the choices for a take made before the brief or description changed. */
export function earlierLikeLine(
  n: number,
  words: 'brief' | 'description' | 'style' | 'brief and style',
): string {
  const follow = words === 'brief and style' ? 'as they are now' : 'as it is now'
  return `Take ${n} was made from an earlier ${words}. These follow the ${words} ${follow}.`
}

/** The heading of the box for a take that could not be made from another. */
export function likeFailedHeading(n: number, source: number): string {
  return `Take ${n}, like Take ${source}, could not be made.`
}

/** Why Try again is off once the source has left. */
export function goneWhy(n: number): string {
  return `Take ${n} is no longer here, so this take cannot be made again.`
}

/** Why nothing can be made from a take whose sound file is gone. */
export function noSoundWhy(n: number): string {
  return `The sound of Take ${n} is missing, so nothing can be made from it.`
}

/** Why the button is off when no model that can start from a take is here. */
export const NO_LIKE_MODEL =
  'None of the models that can start from a take are on this computer. Setup says how to download one.'

/** What a press that started nothing says, from the reason it has. */
export function notStarted(reason: string): string {
  const why = reason.replace(/^No takes were (made|started): /, '').replace(/\.$/, '')
  return `No takes were started: ${why}.`
}
