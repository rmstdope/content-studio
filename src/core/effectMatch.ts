import { z } from 'zod'
import type { EffectModelId } from './effectModels'
import { LOCAL_MODELS } from './localModels'

/** The model that compares a sound with words: CLAP, music and audio (Apache-2.0, commercial use allowed). */
export const MATCH_REPO = LOCAL_MODELS.matcher.repo

/** The command that downloads the matching model, once. */
export const MATCH_DOWNLOAD = `uvx --from huggingface_hub hf download ${MATCH_REPO}`

/** What the download weighs, as Setup says it. */
export const MATCH_SIZE = 'about 0.6 GB'

/**
 * Where the lines between close, fair and far fall, as the cosine of the sound's and the words'
 * embeddings. Set by ear on 56 takes of RetroQuest's effects (as-ilrs), where the score agreed
 * with the ear only loosely; the scores are kept raw, so moving these re-words every take without
 * comparing again.
 */
export const MATCH_CLOSE = 0.4
/** A score below this is far; from here to `MATCH_CLOSE` is fair. */
export const MATCH_FAR = 0.3
/** The score a bar of full length stands for, and the one an empty bar stands for. */
const BAR_FULL = 0.7
const BAR_EMPTY = 0.1

/** How many takes Small SFX makes for each one shown (it is cheap); Open 1.0 makes only what is asked. */
export const SMALL_SFX_TAKES_PER_SHOWN = 3

/**
 * A take's comparison with the description, kept on its board entry: the cosine score and the
 * words it was compared with.
 */
export const EffectMatchSchema = z.object({ score: z.number(), against: z.string() })

/** A take's comparison as kept. */
export type EffectMatch = z.infer<typeof EffectMatchSchema>

/** A take's match as its view says it. */
export type MatchView =
  { state: 'scored'; score: number } | { state: 'comparing' } | { state: 'failed' }

/** A take's word: close, fair or far. */
export function matchWord(score: number): 'close' | 'fair' | 'far' {
  return score >= MATCH_CLOSE ? 'close' : score >= MATCH_FAR ? 'fair' : 'far'
}

/** The bar's length, 0 to 1. */
export function matchBar(score: number): number {
  return Math.min(1, Math.max(0, (score - BAR_EMPTY) / (BAR_FULL - BAR_EMPTY)))
}

/**
 * The match a stored comparison has for the words in use: the score when it was made against
 * them, comparing when it was made against other words (it is compared again), failed when its
 * comparison failed.
 */
export function matchOf(
  stored: EffectMatch | undefined,
  description: string,
  standing: 'waiting' | 'checking' | { failed: string } | null,
): MatchView {
  if (stored && stored.against === description) return { state: 'scored', score: stored.score }
  if (standing && typeof standing === 'object') return { state: 'failed' }
  return { state: 'comparing' }
}

/** How many takes a press makes for the `asked` the person chose. */
export function takesMade(model: EffectModelId, asked: number, extras: boolean): number {
  return model === 'small-sfx' && extras ? asked * SMALL_SFX_TAKES_PER_SHOWN : asked
}

/**
 * About how long `takes` takes take, in whole seconds as a menu says them: exact under 15 s, then
 * to the nearest 5 s (12 takes of 2 s are "about 25 s").
 */
export function makeSeconds(takes: number, secondsPerTake: number): number {
  const seconds = takes * secondsPerTake
  return seconds < 15 ? Math.round(seconds) : Math.round(seconds / 5) * 5
}

/** An effect's takes put in order: the shown ones, then the rest in the fold. */
export interface Ranked<T> {
  shown: T[]
  rest: T[]
}

/**
 * The takes that are not chosen, best first: scored ones by score (made order on a tie), those
 * being compared after them, those that could not be compared last. The first `asked` scored takes
 * are shown, with the ones being compared at their end (takes that could not be compared fill
 * what is short of the number asked); every other take is in the fold. Fewer
 * takes than asked are all shown. Without a matching model (`ranked` false) nothing is put in
 * order or folded: the takes stay as made.
 */
export function rankTakes<T extends { n: number; match?: MatchView }>(
  takes: T[],
  asked: number,
  ranked: boolean,
): Ranked<T> {
  const byN = [...takes].sort((a, b) => a.n - b.n)
  if (!ranked) return { shown: byN, rest: [] }
  const scored = byN
    .filter((t) => t.match?.state === 'scored')
    .sort(
      (a, b) =>
        (b.match as { score: number }).score - (a.match as { score: number }).score || a.n - b.n,
    )
  const comparing = byN.filter((t) => t.match?.state !== 'scored' && t.match?.state !== 'failed')
  const failed = byN.filter((t) => t.match?.state === 'failed')
  if (takes.length <= asked) return { shown: [...scored, ...comparing, ...failed], rest: [] }
  const shown = [...scored.slice(0, asked), ...comparing]
  // Takes that could not be compared fill the shown up to the number asked, so a model that fails shows takes.
  const fill = Math.max(0, asked - shown.length)
  return {
    shown: [...shown, ...failed.slice(0, fill)],
    rest: [...scored.slice(asked), ...failed.slice(fill)],
  }
}

/** The fold's button: "▸ 8 more takes, further from the description", "▾ …" when open. */
export function foldLabel(count: number, open: boolean): string {
  return `${open ? '▾' : '▸'} ${count} more ${count === 1 ? 'take' : 'takes'}, further from the description`
}

/** The head line above the takes of an effect that is not being made. */
export function matchHeadLine(input: {
  /** How many takes have been made, the dropped and chosen ones included. */
  made: number
  /** How many takes are in the list the line stands above. */
  listed: number
  asked: number
  batches: number
  /** Some take was made from words the effect no longer has. */
  reworded: boolean
}): string {
  const { made, listed, asked, batches, reworded } = input
  const count =
    batches > 1 && made >= asked ? `${asked} takes asked for, ${made} made.` : `Made ${made}.`
  const closest =
    asked === 1 || listed < asked
      ? 'The closest to the description is first.'
      : `The ${asked} closest to the description are first.`
  const again = reworded ? ' Put in order again for the new description.' : ''
  return `${count} ${closest}${again}`
}

/** The head line while takes are made: "Making 12 takes · 5 made, about 15 s left. …" (`left` as `waitOf` words it). */
export function matchMakingLine(input: { total: number; made: number; left: string }): string {
  const { total, made, left } = input
  return `Making ${total} ${total === 1 ? 'take' : 'takes'} · ${made} made, about ${left} left. The best so far are first; the order changes as takes come in.`
}

/** The amber line when the matching model is not on this computer. */
export const MATCH_MISSING_LINE =
  'Takes aren’t put in order: the model that compares a sound with its description isn’t on this computer.'
