import type { NvidiaCard } from '../core/computer'
import { checkTrouble, lineWait, type CheckTrouble, type LineWait } from '../core/lineChecking'
import type { Project } from '../core/project'
import { errorText } from '../core/failure'
import type { ReadCards } from './nvidia'

/**
 * What a Linux PC asks of its NVIDIA card around checking lines. The studio has one only on such a
 * PC; without it (a Mac) lines are recorded and checked as they always were.
 */
export interface LineChecking {
  /** Why no line can be recorded or checked in this project now; null when they can. */
  wait(narration: Project['narration']): Promise<LineWait | null>
  /** Whether a card answers now, asked before each take so none is paid for that can't be checked. */
  cardThere(): Promise<boolean>
  /** What a failed check's error means. */
  trouble(error: unknown): Promise<CheckTrouble>
}

/** The checking of a PC whose cards `cards` reads; nothing of them is remembered. */
export function createLineChecking(cards: ReadCards): LineChecking {
  const found = (): Promise<NvidiaCard[]> => cards()
  return {
    async wait({ generate }) {
      if (generate.transcriber === 'none') return null
      return lineWait({
        transcriber: generate.transcriber,
        cards: await found(),
        model: generate.whisperModel,
      })
    },
    cardThere: async () => (await found()).length > 0,
    trouble: async (error) => checkTrouble(errorText(error), (await found()).length > 0),
  }
}
