import type { PlaceView } from '../../../core/imagePlaces'
import { SAVED_TO } from '../../imagesText'
import { off, type Why } from '../../off'

/** A path set apart in a line of words; a long one wraps. */
export const Path = ({ file }: { file: string }) => <span className="mono images-path">{file}</span>

/**
 * What a chosen picture's place says under it (as-rr9a): the file it is saved as, that the game
 * wants it elsewhere now, with Move it, or that it is not there any more, with Save it again.
 */
export function PlaceLines({
  place,
  busy,
  onPlace,
  button,
  takeLost,
}: {
  place: PlaceView
  /** Why the picture cannot be moved or saved now. */
  busy: Why
  onPlace: () => void
  button: React.RefObject<HTMLButtonElement | null>
  /** The take's picture is gone too, so a file that is not there cannot be saved again. */
  takeLost?: boolean
}) {
  const { saved, file, gone, old, problem } = place
  if (saved === null) return null
  const press = (words: string) =>
    problem === null && (
      <button type="button" ref={button} className="btn btn-small" {...off(busy)} onClick={onPlace}>
        {words}
      </button>
    )
  return (
    <>
      {!gone && (
        <span className="muted small images-saved-to">
          {SAVED_TO} <Path file={saved} />
        </span>
      )}
      {gone ? (
        <div className="notice notice-warn images-place-note">
          <span>
            <Path file={saved} /> is not there any more.
          </span>
          {!takeLost && press('Save it again')}
        </div>
      ) : (
        old && (
          <div className="notice notice-warn images-place-note">
            <span>
              The game wants it in <Path file={file} /> now.
            </span>
            {press('Move it')}
          </div>
        )
      )}
    </>
  )
}
