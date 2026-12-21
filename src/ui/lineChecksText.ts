import type { LineState } from '../core/planner'
import { MIN_PACE_LINES } from '../core/pace'
import { displayName } from '../core/summary'
import { percent } from './status'

/** One of a line's three checks as the checks panel says it: weak, passing, or not judged. */
export interface CheckRow {
  tone: 'weak' | 'ok' | 'muted'
  sentence: string
  /** The numbers under the sentence; null when there are none. */
  detail: string | null
}

/** A length in seconds as `4.9 s`. */
const secondsText = (value: number) => `${value.toFixed(1)} s`

/** The voice check: how alike the line sounds to its character's cast voice. */
export function voiceRow(line: LineState, minAlike: number, hasCastTake: boolean): CheckRow {
  const name = displayName(line.speaker)
  if (line.alike === null) {
    return {
      tone: 'muted',
      sentence: hasCastTake
        ? 'Not checked yet. Check the voices from the Generate panel above.'
        : `Can't compare: ${name}'s cast voice has no take kept to compare with. Audition ${name} again to have one.`,
      detail: null,
    }
  }
  return line.alike < minAlike
    ? {
        tone: 'weak',
        sentence: `Doesn't sound like ${name}'s cast voice.`,
        detail: `${percent(line.alike)} alike; ${percent(minAlike)} or more passes.`,
      }
    : {
        tone: 'ok',
        sentence: `Sounds like ${name}'s cast voice.`,
        detail: `${percent(line.alike)} alike.`,
      }
}

/** The pace check: the line's length against what its character's usual pace would take. */
export function paceRow(line: LineState, limit: number): CheckRow {
  const name = displayName(line.speaker)
  const pace = line.pace
  if (!pace) {
    return {
      tone: 'muted',
      sentence: "Its length is not known, so its pace can't be judged.",
      detail: null,
    }
  }
  if (pace.state === 'short') {
    return { tone: 'muted', sentence: 'Too short to judge its pace.', detail: null }
  }
  if (pace.state === 'few') {
    return {
      tone: 'muted',
      sentence: `Too few of ${name}'s lines to know ${name}'s usual pace: ${pace.recorded} recorded, ${MIN_PACE_LINES} needed.`,
      detail: null,
    }
  }
  const detail = `${secondsText(pace.seconds)}, where ${name}'s usual pace takes ${secondsText(pace.usualSeconds!)}; up to ${limit} times slower or faster passes.`
  if (pace.state === 'ok') return { tone: 'ok', sentence: `As ${name} usually speaks.`, detail }
  return {
    tone: 'weak',
    sentence: `${pace.state === 'slow' ? 'Slower' : 'Faster'} than ${name} usually speaks.`,
    detail,
  }
}

/** The words check: how much of the line Whisper heard. */
export function wordsRow(line: LineState, minHeard: number): CheckRow {
  if (line.heard === null) {
    return { tone: 'muted', sentence: 'Whisper has not heard this take.', detail: null }
  }
  if (line.heard >= 1) return { tone: 'ok', sentence: 'All heard.', detail: null }
  return {
    tone: line.heard < minHeard ? 'weak' : 'ok',
    sentence: `Whisper heard ${percent(line.heard)} of the words.`,
    detail: `${percent(minHeard)} or more passes.`,
  }
}
