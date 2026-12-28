/**
 * How a failure is said to a person: a file or folder there is no permission for is "permission
 * denied", never the system's code (as-t4pf).
 */

/** What is said where the system refuses for want of permission. */
export const PERMISSION_DENIED = 'permission denied'

/** How `unreadMessage` opens what it says of a file that may not be read for any other reason. */
const UNREAD = 'could not be read ('

/** Whether a system error's code means there is no permission. */
export function isDenied(code: unknown): boolean {
  return code === 'EACCES' || code === 'EPERM'
}

/** What is said, beside its name, of a file that is there and may not be read; `why` is its code. */
export function unreadMessage(why: string): string {
  return isDenied(why) ? PERMISSION_DENIED : `${UNREAD}${why})`
}

/**
 * Whether a problem's message is a file or folder the system refused, not a mistake in the file.
 * "permission denied" is also the reason of a refused write's problem, which this matches too.
 */
export function isUnreadMessage(message: string): boolean {
  return message === PERMISSION_DENIED || message.startsWith(UNREAD)
}

/**
 * A problem where its message is shown without its file: the file is named where the message is a
 * refusal of the system's, which alone would not say what failed.
 */
export function problemLine(
  problem: { file?: string; message: string } | undefined,
): string | undefined {
  if (!problem) return undefined
  return problem.file && isUnreadMessage(problem.message)
    ? `${problem.file}: ${problem.message}`
    : problem.message
}

/**
 * An error's message as a person may read it: a refusal for want of permission is the file it met,
 * by the whole path the system gives, and "permission denied"; any other error its own words.
 */
export function errorText(error: unknown): string {
  const { code, path } = (error ?? {}) as { code?: unknown; path?: unknown }
  if (isDenied(code)) {
    return typeof path === 'string' ? `${path}: ${PERMISSION_DENIED}` : PERMISSION_DENIED
  }
  return error instanceof Error ? error.message : String(error)
}
