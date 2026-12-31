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
