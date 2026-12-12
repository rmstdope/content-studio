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
 * The red line under a failed action on a page with its own words for it: `line`, unless the
 * request reached no studio, which is said instead.
 */
export function orStudioStopped<L>(error: unknown, line: L): L | string {
  return error instanceof StudioStopped ? error.message : line
}

/**
 * `orStudioStopped` where only the reason is left, as text: `line`, which may quote `why`, unless
 * `why` is the studio line, which is then said alone.
 */
export function unlessStopped(why: string, line: string): string {
  return why === STUDIO_STOPPED ? why : line
}
