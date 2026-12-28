import type { FailedDrop } from './useDropAtOnce'

/**
 * Why the last drop did not go through, to stand under the strip the take comes back to: the
 * studio's refusal, else the failed request. Nothing when no drop has failed.
 */
export function DropFailedLine({ failure }: { failure: FailedDrop | null }) {
  const why = failure?.problem ?? failure?.error?.message
  if (!why) return null
  return (
    <p className="adopt-error drop-failed" role="alert">
      {why}
    </p>
  )
}
