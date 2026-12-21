/** How many of a character's recorded lines it takes to know the character's usual pace. */
export const MIN_PACE_LINES = 8

/** The fewest letters and digits a line needs to be judged for its pace. */
export const MIN_PACE_LETTERS = 12

/** A recorded line as the pace sees it. */
export interface PacedLine {
  speaker: string
  text: string
  /** The length of the kept clip, in seconds. */
  seconds: number
}

/** A character's usual pace: the median seconds per letter of their recorded lines, and how many there were. */
export interface UsualPace {
  perLetter: number
  recorded: number
}

/** How a take's pace stands against the character's usual one. */
export interface PaceCheck {
  /** `short` and `few` are lines not judged; they always pass. */
  state: 'ok' | 'slow' | 'fast' | 'short' | 'few'
  /** The take's seconds per letter over the usual (1 is usual); null when not judged. */
  ratio: number | null
  seconds: number
  /** What the usual pace would take for this line; null when not judged. */
  usualSeconds: number | null
  /** How many of the character's lines the usual pace rests on. */
  recorded: number
}

/** The letters and digits of a line's shown text: what the pace counts as its length. */
export function spokenLength(text: string): number {
  return (text.match(/[\p{L}\p{N}]/gu) ?? []).length
}

/** The middle of the values (the mean of the two in the middle when there is an even number of them). */
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = sorted.length >> 1
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2
}

/** Each speaker's usual pace over the recorded lines given, lines too short to judge left out. */
export function usualPaces(lines: PacedLine[]): Record<string, UsualPace> {
  const by = new Map<string, number[]>()
  for (const line of lines) {
    const length = spokenLength(line.text)
    if (length < MIN_PACE_LETTERS || !(line.seconds > 0)) continue
    by.set(line.speaker, [...(by.get(line.speaker) ?? []), line.seconds / length])
  }
  return Object.fromEntries(
    [...by].map(([speaker, rates]) => [
      speaker,
      { perLetter: median(rates), recorded: rates.length },
    ]),
  )
}

/** Judges a line's pace against its speaker's usual one: more than `limit` times slower or faster is not ok. */
export function paceCheck(
  line: PacedLine,
  usual: Record<string, UsualPace | undefined>,
  limit: number,
): PaceCheck {
  const length = spokenLength(line.text)
  const known = usual[line.speaker]
  const recorded = known?.recorded ?? 0
  const base = { seconds: line.seconds, recorded, ratio: null, usualSeconds: null }
  if (length < MIN_PACE_LETTERS) return { ...base, state: 'short' }
  if (!known || recorded < MIN_PACE_LINES) return { ...base, state: 'few' }
  const usualSeconds = known.perLetter * length
  const ratio = line.seconds / usualSeconds
  const state = ratio > limit ? 'slow' : ratio < 1 / limit ? 'fast' : 'ok'
  return { state, seconds: line.seconds, recorded, usualSeconds, ratio }
}
