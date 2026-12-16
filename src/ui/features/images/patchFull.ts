/**
 * The rules of the Patches tab's full screen (as-mrxj): which patch is picked, which take each
 * shows and which are switched on. Nothing here reaches the game.
 */

/** A patch as full screen steps it. */
export interface FullPatch {
  id: string
  /** The take numbers on the image's take in the game, ascending. */
  takes: number[]
  /** The take chosen in the game, or none. */
  chosen: number | null
  /** The patch it is asked to lie on top of. */
  over?: string | undefined
}

/** The patch open on the tab: what full screen starts from, and what it leaves behind. */
export interface FullSpot {
  patch: string
  /** The take looked at; null for a patch with no takes. */
  n: number | null
  on: boolean
}

/** What full screen holds: the picked patch, the take each was left at, and which are on. */
export interface FullState {
  pick: string
  at: Readonly<Record<string, number>>
  on: Readonly<Record<string, boolean>>
}

const newest = (patch: FullPatch): number | null => patch.takes.at(-1) ?? null

/**
 * The take a patch shows: the picked one the take stepped to, every other its chosen one, and
 * with none chosen the one it was left at.
 */
export function shownTake(patch: FullPatch, state: FullState): number | null {
  const left = state.at[patch.id]
  const kept = left !== undefined && patch.takes.includes(left) ? left : null
  const picked = patch.id === state.pick ? kept : null
  return picked ?? patch.chosen ?? kept ?? newest(patch)
}

/**
 * Full screen as it opens: the tab's patch as the tab has it, every other patch with a chosen
 * take on at that take, and one with none chosen off at its newest.
 */
export function enterFull(patches: readonly FullPatch[], start: FullSpot): FullState {
  const at: Record<string, number> = {}
  const on: Record<string, boolean> = {}
  for (const patch of patches) {
    const open = patch.id === start.patch
    const n = open ? (start.n ?? newest(patch)) : (patch.chosen ?? newest(patch))
    if (n !== null) at[patch.id] = n
    on[patch.id] = patch.takes.length > 0 && (open ? start.on : patch.chosen !== null)
  }
  return { pick: start.patch, at, on }
}

/** Moves to another patch; the one left goes back to its chosen take, and stays on or off. */
export function goToPatch(patches: readonly FullPatch[], state: FullState, id: string): FullState {
  if (id === state.pick) return state
  const at = { ...state.at }
  for (const patch of patches) {
    const n = patch.id === state.pick ? (patch.chosen ?? shownTake(patch, state)) : null
    if (n !== null) at[patch.id] = n
  }
  const next = patches.find((p) => p.id === id)
  const n = next ? shownTake(next, state) : null
  if (n !== null) at[id] = n
  return { ...state, pick: id, at }
}

/** Steps through all the picked patch's takes, wrapping, and switches it on. */
export function stepTakes(patches: readonly FullPatch[], state: FullState, by: -1 | 1): FullState {
  const patch = patches.find((p) => p.id === state.pick)
  if (!patch || patch.takes.length < 2) return state
  const here = patch.takes.indexOf(shownTake(patch, state)!)
  const n = patch.takes[(here + by + patch.takes.length) % patch.takes.length]!
  return {
    ...state,
    at: { ...state.at, [patch.id]: n },
    on: { ...state.on, [patch.id]: true },
  }
}

/** Switches a patch on or off; one with no takes stays as it is. */
export function flipPatch(patches: readonly FullPatch[], state: FullState, id: string): FullState {
  if (!patches.find((p) => p.id === id)?.takes.length) return state
  return { ...state, on: { ...state.on, [id]: !state.on[id] } }
}

/** What "of" counts to: the newest take's number, so that a take keeps the name it has on the tab. */
export function takeCount(patch: FullPatch): number {
  return newest(patch) ?? 0
}

/** The patches as they are laid over the picture: the game's order, one on top of another after it. */
export function drawOrder<T extends FullPatch>(patches: readonly T[]): T[] {
  const byId = new Map(patches.map((p) => [p.id, p]))
  const seen = new Set<string>()
  const out: T[] = []
  const lay = (patch: T) => {
    if (seen.has(patch.id)) return
    seen.add(patch.id)
    const under = patch.over === undefined ? undefined : byId.get(patch.over)
    if (under) lay(under)
    out.push(patch)
  }
  patches.forEach(lay)
  return out
}
