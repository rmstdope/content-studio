import { useId, useImperativeHandle, type Ref } from 'react'
import type { TrackRow } from '../../../core/music'
import { useSetActStyle } from '../../api'
import { Problems } from '../../components/Problems'
import { routeHref } from '../../route'
import { useLatestSave } from '../../useAfterSaved'
import type { SaveWordsNow } from '../images/WordsField'

/** The link to the Style page, worded as its sentence needs. */
function StyleLink({ children }: { children: string }) {
  return <a href={routeHref({ view: 'music', page: 'style' })}>{children}</a>
}

/**
 * "Added from the style" on a track's page: the words for the whole game, read only, and for a
 * loop whose act has words the tick that adds them.
 */
export function StyleAdded({
  track,
  actName,
  onSaved,
  onEdit,
  saveNow,
}: {
  track: TrackRow
  /** The act's short name, "Act I". */
  actName: string
  onSaved: () => void
  /** The person began changing the tick. */
  onEdit: () => void
  /** Filled with the way to see the tick saved. */
  saveNow: Ref<SaveWordsNow>
}) {
  const save = useSetActStyle(track.id)
  const saving = useLatestSave()
  const id = useId()
  useImperativeHandle(saveNow, () => () => saving.current())
  const style = track.style
  if (!style) return null
  const none = style.readable && !style.game && !style.actWords
  // What was just ticked, until the page is loaded again.
  const on = save.isPending && save.variables !== undefined ? save.variables : style.actOn
  return (
    <div className="brief-field style-added">
      <div className="brief-field-head">
        <span className="label">Added from the style</span>
        {style.readable && !none && (
          <span className="field-tag">
            <StyleLink>Change on the Style page</StyleLink>
          </span>
        )}
      </div>
      {!style.readable ? (
        <span className="adopt-error">
          The style cannot be read, so takes are made from the brief alone.{' '}
          <StyleLink>See the Style page</StyleLink>
        </span>
      ) : none ? (
        <span className="faint small">
          Nothing: there is no style yet. <StyleLink>Write one on the Style page</StyleLink>
        </span>
      ) : (
        <>
          {style.game && (
            <p className="style-words">
              <span className="muted">The whole game</span> {style.game}
            </p>
          )}
          {style.actWords && (
            <label className="style-tick" htmlFor={id}>
              <input
                id={id}
                type="checkbox"
                checked={on}
                onChange={(event) => {
                  onEdit()
                  void saving.track(
                    save
                      .mutateAsync(event.target.checked, {
                        onSuccess: (result) => result.ok && onSaved(),
                      })
                      .then(
                        (result) => result.ok,
                        () => false,
                      ),
                  )
                }}
              />
              <span>Add {actName}&apos;s style to this track</span>
              <span className={on ? 'muted small' : 'faint small style-off'}>{style.actWords}</span>
            </label>
          )}
          {save.data && !save.data.ok && 'problems' in save.data && (
            <Problems title="Could not be saved" problems={save.data.problems} />
          )}
          {save.isError && (
            <span className="adopt-error">Could not be saved. {save.error.message}</span>
          )}
        </>
      )}
    </div>
  )
}
