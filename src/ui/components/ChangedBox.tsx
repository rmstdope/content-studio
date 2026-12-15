import type { ReactNode } from 'react'
import { changedPieces, type Change } from '../../core/whatChanged'
import { off, type Why } from '../off'
import { useTrackActions } from '../trackActions'
import { Pieces } from './Pieces'

/** The Accept action of a take's change: the mutation's state and how to run it. */
export type AcceptAction = {
  isPending: boolean
  data?: { ok: boolean; message?: string } | undefined
  error: Error | null
  mutate: () => void
}

/**
 * The box under a take's page saying what changed since the take was chosen: the line of changes,
 * the advice, and, when the change can be accepted, Accept with the reason it was refused. Music and
 * sound effects both show it; each says its own `advice`, and `wait` is why Accept is off while a
 * change is being made.
 */
export function ChangedBox({
  changes,
  advice,
  canAccept,
  accept,
  wait,
  unaccepted,
}: {
  changes: Change[]
  advice: ReactNode
  canAccept: boolean
  accept: AcceptAction
  wait: Why
  unaccepted: string
}) {
  const actions = useTrackActions()
  return (
    <div className="warnbox" role="status">
      <strong>
        <Pieces pieces={changedPieces(changes)} />
      </strong>{' '}
      <span className="muted small">{advice}</span>{' '}
      {canAccept && (
        <div className="warnbox-actions">
          <button
            type="button"
            className="btn btn-small"
            {...off(accept.isPending && wait)}
            onClick={() => {
              actions.press('accept')
              accept.mutate()
            }}
          >
            Accept
          </button>{' '}
          {accept.data && !accept.data.ok && actions.shows('accept') && (
            <span className="adopt-error">{accept.data.message ?? unaccepted}</span>
          )}
          {accept.error && actions.shows('accept') && (
            <span className="adopt-error">{accept.error.message}</span>
          )}
        </div>
      )}
    </div>
  )
}
