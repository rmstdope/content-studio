import type { ReactNode } from 'react'
import { STUDIO_STOPPED } from '../studioStopped'

/**
 * The words of a failure box: its heading and body, unless `reason` is that no studio was reached,
 * which is then said alone.
 */
export function NoticeText({
  reason,
  heading,
  children,
}: {
  reason?: string
  heading: ReactNode
  children: ReactNode
}) {
  return (
    <div className="notice-text">
      {reason === STUDIO_STOPPED ? (
        <span>{STUDIO_STOPPED}</span>
      ) : (
        <>
          <strong>{heading}</strong>
          <span className="muted">{children}</span>
        </>
      )}
    </div>
  )
}
