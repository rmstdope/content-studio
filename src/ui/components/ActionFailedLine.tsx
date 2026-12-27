import { ActionFailed } from '../studioStopped'

/**
 * The red line for an action with no words of its own for a failure: the folder or file that could
 * not be read or written, and why. Nothing while none of `errors` is such a failure.
 */
export function ActionFailedLine({ errors }: { errors: (Error | null)[] }) {
  const failed = errors.find((error) => error instanceof ActionFailed)
  return failed ? (
    <p className="adopt-error" role="alert">
      {failed.message}
    </p>
  ) : null
}
