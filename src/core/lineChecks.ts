import type { PaceCheck } from './pace'

/** Why a recorded line is weak, in the order the page lists the reasons. */
export type WeakReason = 'voice' | 'pace' | 'words'

/** How alike two voice prints are, from 0 (nothing alike, or no sound) to 1 (the same). */
export function cosine(a: number[], b: number[]): number {
  let dot = 0
  let na = 0
  let nb = 0
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    dot += a[i]! * b[i]!
    na += a[i]! ** 2
    nb += b[i]! ** 2
  }
  return na && nb ? Math.max(0, dot / Math.sqrt(na * nb)) : 0
}

/** What a clip's three checks found. A check that was not made, or cannot be, is absent and passes. */
export interface Checked {
  /** The share of words Whisper heard. */
  heard: number | undefined
  /** How alike the clip sounds to the cast voice. */
  alike: number | undefined | null
  pace: PaceCheck | null
}

/** The strictness of the checks: the project's `minHeard` and `minAlike`. */
export interface Limits {
  minHeard: number
  minAlike: number
}

/** The checks a clip fails, voice then pace then words. */
export function weakReasons(checked: Checked, limits: Limits): WeakReason[] {
  const reasons: WeakReason[] = []
  if (checked.alike !== undefined && checked.alike !== null && checked.alike < limits.minAlike) {
    reasons.push('voice')
  }
  if (checked.pace && (checked.pace.state === 'slow' || checked.pace.state === 'fast')) {
    reasons.push('pace')
  }
  if (checked.heard !== undefined && checked.heard < limits.minHeard) reasons.push('words')
  return reasons
}
