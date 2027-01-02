import { QUESTION_SIDES } from '../../../core/meshTurn'
import type { TurnMeshTake } from '../../../core/meshTakes'
import { off } from '../../off'
import { routeHref } from '../../route'
import { MeshView, viewsUrl } from './MeshPieces'
import { useSideViews } from './turn/sides'

/**
 * Asks which side of a mesh shows its front, for one no skeleton fits because an arm could not be
 * found: the side it was given as its front, which cannot be pressed, and the other three.
 */
export function FrontQuestion({
  id,
  n,
  old,
  turned,
  ready,
  onPick,
}: {
  id: string
  n: number
  /** The take's sheet of views is still the one of the light of before. */
  old?: boolean
  /** The take was turned already, so the question is whether it still faces the wrong way. */
  turned: boolean
  /** This computer has what turning needs. */
  ready: boolean
  /** The way the front points, as the side pressed says. */
  onPick: (facing: TurnMeshTake['facing']) => void
}) {
  const drawn = useSideViews(id, n)
  // Where 3D cannot be drawn, the sheet's own views stand in; it has none of the right side.
  const picture = (at: number) =>
    drawn ? (
      <img src={drawn[at]} alt="" />
    ) : at < 3 ? (
      <MeshView sheet={viewsUrl(id, n, old)} view={at} label="" />
    ) : (
      <span className="mesh-view" />
    )
  return (
    <div className="mesh-front">
      <span>
        <strong>
          {turned ? 'Is it still facing the wrong way?' : 'It may be facing the wrong way.'}
        </strong>{' '}
        Which one shows its front?
      </span>
      <div className="mesh-front-sides">
        <div className="mesh-front-side mesh-front-now">
          <span aria-hidden="true">{picture(0)}</span>
          <span>Front now</span>
        </div>
        {QUESTION_SIDES.map(({ name, facing }, i) => (
          <button
            key={name}
            className="mesh-front-side"
            type="button"
            data-facing-side={facing}
            aria-label={`${name} view: this is its front`}
            {...off(!ready && 'Something needed to make meshes is missing. See Setup.')}
            onClick={() => ready && onPick(facing)}
          >
            <span aria-hidden="true">{picture(i + 1)}</span>
            <span className="mesh-front-name">{name}</span>
            <span className="mesh-front-say">This is its front</span>
          </button>
        ))}
      </div>
      {!ready && (
        <span>
          Something needed to make meshes is missing.{' '}
          <a href={routeHref({ view: 'setup' })}>See Setup.</a>
        </span>
      )}
    </div>
  )
}
