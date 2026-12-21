import type { ReactNode } from 'react'
import type { Problem } from '../../core/project'
import { off } from '../off'
import { useTrackActions } from '../trackActions'
import { Failure } from './Failure'

/**
 * The head of a Takes panel for music or a sound effect: the heading, Stop while takes are made,
 * the menus and Make, and directly under them the red line of Stop or Make, whichever was pressed
 * last. At the foot of the panel a line is out of sight below the takes, so it is drawn only here.
 * Pressing Make (the key `make`) is the panel's to say: Make is also in the empty state and on a
 * failed take's Try again.
 */
export function TakesHead({
  stop,
  make,
  order,
  children,
}: {
  stop: {
    /** Takes are being made or waiting, so there is something to stop. */
    making: boolean
    pending: boolean
    /** Why Stop is greyed while it is on its way. */
    pendingWhy: string
    title?: string
    run: () => void
    error: Error | null
  }
  make: {
    /** What the last Make answered. */
    result: { ok: boolean; problems?: Problem[]; message?: string } | undefined
    error: Error | null
  }
  /** The Order switch, between the heading and the controls; none where takes have no order to choose. */
  order?: ReactNode
  /** The menus and Make; false while the empty state below holds them. */
  children: ReactNode
}) {
  const actions = useTrackActions()
  return (
    <>
      <div className="takes-head">
        <h2>Takes</h2>
        {order}
        {children && (
          <div className="takes-controls">
            {stop.making && (
              <button
                type="button"
                className="btn btn-ghost"
                {...off(stop.pending && stop.pendingWhy)}
                title={stop.title}
                onClick={() => {
                  actions.press('stop')
                  stop.run()
                }}
              >
                Stop
              </button>
            )}
            {children}
          </div>
        )}
      </div>
      {actions.shows('stop') && stop.error && (
        <span className="adopt-error">{stop.error.message}</span>
      )}
      {actions.shows('make') && (
        <>
          <Failure title="The takes could not be made" result={make.result} />
          {make.error && <span className="adopt-error">{make.error.message}</span>}
        </>
      )}
    </>
  )
}
