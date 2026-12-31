import { parseCards, type NvidiaCard } from '../core/computer'

/** The NVIDIA cards that answer now. */
export type ReadCards = () => Promise<NvidiaCard[]>

const NVIDIA_SMI = ['nvidia-smi', '--query-gpu=name,memory.total', '--format=csv,noheader,nounits']

/**
 * The cards `nvidia-smi` lists. No driver, no answer within `timeoutMs` or a failing command all
 * mean the same here: no card was found. `command` replaces nvidia-smi (tests).
 */
export async function readCards(
  command: string[] = NVIDIA_SMI,
  timeoutMs = 10_000,
): Promise<NvidiaCard[]> {
  try {
    const run = Bun.spawn(command, { stdout: 'pipe', stderr: 'ignore' })
    const limit = setTimeout(() => run.kill('SIGKILL'), timeoutMs)
    try {
      const [output, code] = await Promise.all([new Response(run.stdout).text(), run.exited])
      return code === 0 ? parseCards(output) : []
    } finally {
      clearTimeout(limit)
    }
  } catch {
    return []
  }
}

/** Whether no card answers, asked twice: one slow answer of nvidia-smi reads as none. */
export async function noCard(cards: ReadCards): Promise<boolean> {
  return !(await cards()).length && !(await cards()).length
}

/** How long one answer of `nvidia-smi` stands for what the pages show. */
const CARD_ASKED_FOR_MS = 2_000

/** Whether the card is gone, as a model's maker asks. */
export interface CardWatch {
  /** As last asked, at most two seconds ago: a page's read and its poll ask `nvidia-smi` once between them. */
  gone(): Promise<boolean>
  /** Asked afresh, as a take does. */
  goneNow(): Promise<boolean>
}

/** A watch over the cards `cards` reads; `now` is the clock (tests). */
export function createCardWatch(cards: ReadCards, now: () => number = Date.now): CardWatch {
  let asked: { at: number; gone: Promise<boolean> } | null = null
  const gone = () => {
    if (!asked || now() - asked.at >= CARD_ASKED_FOR_MS) {
      asked = { at: now(), gone: noCard(cards) }
    }
    return asked.gone
  }
  return {
    gone,
    goneNow() {
      asked = null
      return gone()
    },
  }
}
