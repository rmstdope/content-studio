import { useEffect, useRef, useState } from 'react'

/** The one line said wherever something failed because no studio was reached. */
export const STUDIO_STOPPED =
  'The studio is not running. Start content-studio again in the terminal.'

/** A request that reached no studio, saying so and what to do. */
export class StudioStopped extends Error {
  constructor() {
    super(STUDIO_STOPPED)
  }
}

/**
 * An action that failed because a folder or file could not be read or written: its message names
 * it and why. A page's line that does not say that already has it added.
 */
export class ActionFailed extends Error {
  constructor(message: string) {
    super(message)
    failures.add(message)
  }
}

/** The messages of the `ActionFailed`s so far, for the lines that only keep a reason as text. */
const failures = new Set<string>()

/**
 * The red line under a failed action on a page with its own words for it: `line`, unless the
 * request reached no studio, which is said instead. A file that could not be read or written is
 * added to a line that does not already say it.
 */
export function orStudioStopped<L>(error: unknown, line: L): L | string {
  if (error instanceof StudioStopped) return error.message
  if (error instanceof ActionFailed && typeof line === 'string') {
    return unlessStopped(error.message, line)
  }
  return line
}

/**
 * `orStudioStopped` where only the reason is left, as text: `line`, which may quote `why`, unless
 * `why` is the studio line, which is then said alone.
 */
export function unlessStopped(why: string, line: string): string {
  if (why === STUDIO_STOPPED) return why
  return failures.has(why) && !line.includes(why) ? `${line} ${why}` : line
}

const listeners = new Set<() => void>()

/** Hears of each later action (`studioAction`); returns what stops the hearing. */
export function onStudioAction(listener: () => void): () => void {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

/**
 * Says that an action reached the studio, or was refused for want of one: a "not running" line
 * from before is stale, or the newer action's own line is the one to show.
 */
export function studioAction(): void {
  for (const listener of [...listeners]) listener()
}

/**
 * Calls `clear` at the next action, while `shown` holds what puts a "not running" line on the page
 * (null while there is no such line).
 */
export function useClearedByNextAction(shown: unknown, clear: () => void): void {
  const latest = useRef(clear)
  latest.current = clear
  useEffect(() => {
    if (!shown) return
    return onStudioAction(() => latest.current())
  }, [shown])
}

/**
 * Whether an action has come since `shown` put its "not running" line on the page, for a line read
 * from something the page cannot clear (`shown` is that thing, a new one at every failure).
 */
export function useGoneAfterNextAction(shown: object | null): boolean {
  const [gone, setGone] = useState<object | null>(null)
  useClearedByNextAction(shown === gone ? null : shown, () => setGone(shown))
  return shown !== null && shown === gone
}

/** `useClearedByNextAction` for a line kept as text. */
export function useClearedStoppedLine(line: string | null, clear: () => void): void {
  useClearedByNextAction(line === STUDIO_STOPPED ? line : null, clear)
}

/** `useClearedByNextAction` for lines kept by key: the "not running" ones are dropped. */
export function useClearedStoppedLines(
  lines: Readonly<Record<string, string>>,
  set: (change: (now: Record<string, string>) => Record<string, string>) => void,
): void {
  useClearedByNextAction(Object.values(lines).includes(STUDIO_STOPPED) ? lines : null, () =>
    set((now) =>
      Object.fromEntries(Object.entries(now).filter(([, line]) => line !== STUDIO_STOPPED)),
    ),
  )
}
