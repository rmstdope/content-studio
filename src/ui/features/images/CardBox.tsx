import type { ChangeMaker } from '../../../core/pcImages'
import { routeHref } from '../../route'

/**
 * The red box on the Patches and Fine-tune tabs while a PC's card or uv stops what they make: what
 * can't be made, why, and the way to Setup. Nothing for any other maker answer.
 */
export function CardBox({ maker }: { maker: ChangeMaker }) {
  if (maker.ok || !maker.box) return null
  return (
    <div className="errbox" role="alert">
      <div className="errbox-text">
        <strong>{maker.box.heading}</strong>
        <span className="muted small">{maker.box.why}</span>
      </div>
      <a className="btn" href={routeHref({ view: 'setup' })}>
        Open Setup
      </a>
    </div>
  )
}
