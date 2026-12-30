import { useLineChecks } from '../../api'
import { routeHref } from '../../route'

/**
 * The red box of a narration page on a Linux PC where no line can be recorded or checked: why, and
 * the way to Setup. Nothing when lines can be recorded.
 */
export function LinesWaitBox() {
  const why = useLineChecks().data?.why
  if (!why) return null
  return (
    <div className="errbox" role="alert">
      <div className="errbox-text">
        <strong>Lines can&apos;t be recorded yet.</strong>
        <span className="muted small">{why}</span>
      </div>
      <a className="btn" href={routeHref({ view: 'setup' })}>
        Open Setup
      </a>
    </div>
  )
}
