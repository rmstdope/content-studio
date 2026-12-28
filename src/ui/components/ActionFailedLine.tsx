import { ActionFailed } from '../studioStopped'

/** What of a mutation says when it was last run and how that went. */
export interface ActionRun {
  submittedAt: number
  error: Error | null
}

/**
 * The red line for actions with no words of their own for a failure: the folder or file that could
 * not be read or written, and why. It is the newest run's, so a later action takes an earlier
 * one's line away; nothing while that run did not fail this way.
 */
export function ActionFailedLine({ of }: { of: ActionRun[] }) {
  const latest = of.reduce<ActionRun | null>(
    (newest, run) => (run.submittedAt > (newest?.submittedAt ?? 0) ? run : newest),
    null,
  )
  return latest?.error instanceof ActionFailed ? (
    <p className="adopt-error" role="alert">
      {latest.error.message}
    </p>
  ) : null
}
