import { cutLine, type Trim, type TrimRules } from './musicTrim'

/** What a sound effect keeps of its near-silence and the least it bothers to cut: effects are short. */
export const EFFECT_TRIM_RULES: TrimRules = { keep: 0.01, minCut: 0.02 }

/** The line on a trimmed effect take: `cutLine` in hundredths of a second, since effects are short. */
export function effectCutLine(trim: Trim): string {
  return cutLine(trim, 2)
}

/** Whether Trim silence is offered on a take: made to play once, on an effect that plays once. */
export function effectTrimOffered(take: { loops: boolean }, effectLoops: boolean): boolean {
  return !take.loops && !effectLoops
}
