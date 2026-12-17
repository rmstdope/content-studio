import { fineTuneHistory } from './imageFineTunes'
import type { ImageTakeView } from './imageTakes'

/** What of a take says which chain it is in, and when it was last in the game. */
export type ChainTake = Pick<ImageTakeView, 'n' | 'fineTunedFrom' | 'inGameAt'>

/** Which takes the Make tab shows, and what it says about the others. */
export interface TakesOnMake {
  /** The takes shown, by number. */
  shown: number[]
  /** The takes not shown: each is a step in the History of a shown one. */
  hidden: number[]
  /** The shown takes whose History holds a hidden one. */
  owners: number[]
  /** Every hidden take comes after the take it belongs to (an undo went back past it). */
  later: boolean
}

/**
 * Make shows one take of a chain of fine-tunes: a take is hidden when the History of a shown one
 * leads to it. The take in the game shows first, then those in the game more recently, then newer
 * ones; so a chain keeps showing the take the user was last at, and every branch History does not
 * follow shows its own. `inGame` is null when no take is known to be in the game.
 */
export function takesOnMake(takes: ChainTake[], inGame: number | null): TakesOnMake {
  const order = [...takes].sort(
    (a, b) =>
      Number(b.n === inGame) - Number(a.n === inGame) ||
      (b.inGameAt ?? 0) - (a.inGameAt ?? 0) ||
      b.n - a.n,
  )
  const covered = new Set<number>()
  /** For each shown take, the steps of its History and where in it the take itself is. */
  const histories: { n: number; steps: number[]; at: number }[] = []
  for (const { n } of order) {
    if (covered.has(n)) continue
    const history = fineTuneHistory(takes, n)
    const steps = history.steps.flatMap((s) => (s.kind === 'take' ? [s.n] : []))
    histories.push({ n, steps, at: history.at })
    for (const step of steps) covered.add(step)
  }
  const shown = histories.map((h) => h.n).sort((a, b) => a - b)
  const hidden = takes.map((t) => t.n).filter((n) => !shown.includes(n))
  const links = histories.flatMap((h) =>
    h.steps.flatMap((step, i) => (hidden.includes(step) ? [{ n: h.n, after: i > h.at }] : [])),
  )
  return {
    shown,
    hidden: hidden.sort((a, b) => a - b),
    owners: [...new Set(links.map((l) => l.n))].sort((a, b) => a - b),
    later: links.length > 0 && links.every((l) => l.after),
  }
}
