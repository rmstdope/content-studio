import type { NvidiaCard } from './computer'
import { pcWhisperName } from './whisperModels'

/** Why no line can be recorded or checked on a Linux PC now. */
export type LineWait = 'no-card' | 'model'

/** What stops a line being checked on a Linux PC, and so recorded; null when nothing does. */
export function lineWait({
  transcriber,
  cards,
  model,
}: {
  transcriber: 'mlx-whisper' | 'none'
  cards: readonly NvidiaCard[]
  model: string
}): LineWait | null {
  if (transcriber === 'none') return null
  if (!cards.length) return 'no-card'
  return pcWhisperName(model) === null ? 'model' : null
}

/** The sentence under "Lines can't be recorded yet." */
export function waitSentence(wait: LineWait): string {
  const why =
    wait === 'no-card'
      ? 'No NVIDIA card was found.'
      : "The project's Whisper model can't run on this computer."
  return `${why} Setup says what is missing.`
}

/** Why a check failed: what happened, as a sentence, and which kind of thing it was. */
export interface CheckTrouble {
  kind: 'memory' | 'no-card' | 'other'
  cause: string
}

/** A failed check, from its error's message and whether a card still answers. */
export function checkTrouble(message: string, cardThere: boolean): CheckTrouble {
  if (!cardThere) return { kind: 'no-card', cause: 'No NVIDIA card was found.' }
  if (/out of memory/i.test(message)) {
    return { kind: 'memory', cause: 'The NVIDIA card ran out of memory.' }
  }
  return { kind: 'other', cause: /[.!?]$/.test(message) ? message : `${message}.` }
}

/** What happened and what to do about it, after a recording or after measuring a clip. */
export function troubleWords(trouble: CheckTrouble, after: 'recorded' | 'measuring'): string {
  const then = after === 'recorded' ? 'measure the clip' : 'try again'
  if (trouble.kind === 'memory') {
    return `${trouble.cause} Close other programs that use it, then ${then}.`
  }
  if (trouble.kind === 'no-card') {
    const next = after === 'recorded' ? 'Measure the clip' : 'Try again'
    return `${trouble.cause} ${next} once it is found.`
  }
  return trouble.cause
}
