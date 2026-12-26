import { useEffect, useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useBringAll, useImageNotices } from '../../api'
import { off } from '../../off'
import { beingPutText } from '../../../core/imageFineTunes'
import { usePutting } from './ImageBusy'
import {
  bringFailureText,
  bringingText,
  bringReasons,
  lookNoticeText,
  upscaleNoticeText,
  WAIT_FOR_CHANGE,
} from '../../imagesText'

/**
 * The notices above an act's images about takes the game has not got as they should be. When the
 * game's look changed, one button brings every take and chosen image to it from the model's stored
 * pictures. When takes wait for the upscaler, the commands that download it, or, once it is there,
 * one button that brings them. While a run goes it counts, and it carries on across a reload;
 * images it could not bring are named. The notices are checked afresh for each `page` they are
 * reached on, and nothing shows until the check is back; a check that fails says so.
 */
export function LookNotice({
  page,
  image,
  ownList,
}: {
  page: string
  /** The image is of a list of no act. */
  ownList?: true | undefined
  /** The image whose page this is, when it is one: bringing waits while it is being changed. */
  image?: string | undefined
}) {
  const reading = useImageNotices(page)
  const bring = useBringAll()
  const put = usePutting(image ?? '')
  const busy = put.putting && beingPutText(put.putting.n, ownList)
  const client = useQueryClient()
  // The "Old look" badges come from the project: when what the notices say changes, or a run is
  // found, what carries the badges is read again.
  const said = reading.data && JSON.stringify(reading.data)
  const hasRun = Boolean(reading.data?.run)
  const before = useRef<string>(undefined)
  useEffect(() => {
    if (said === undefined) return
    const changed = before.current === undefined ? hasRun : before.current !== said
    before.current = said
    if (!changed) return
    void client.invalidateQueries({ queryKey: ['project'] })
    void client.invalidateQueries({ queryKey: ['image-takes'] })
    void client.invalidateQueries({ queryKey: ['image-patches'] })
  }, [said, hasRun, client])

  // A fetch after a failure clears the query's error, so the times say whether the last one failed.
  if (reading.errorUpdatedAt > reading.dataUpdatedAt) {
    return (
      <section className="notice notice-err" aria-label="The takes could not be checked">
        <div className="notice-text">
          <span>
            <strong>Couldn't check whether every take has reached the game.</strong>
          </span>
        </div>
        <div className="notice-actions">
          <button
            className="btn"
            type="button"
            {...off(reading.isFetching && 'Wait for the check to finish.')}
            onClick={() => void reading.refetch()}
          >
            Try again
          </button>
        </div>
      </section>
    )
  }
  if (!reading.data) return null
  const { lookNotice: notice, upscaleNotice: upscale, run } = reading.data

  if (run?.running) {
    return (
      <section
        className="notice notice-warn"
        aria-label={notice ? 'Bringing images to the new look' : 'Bringing takes to the game'}
        role="status"
      >
        <div className="notice-text">
          <span>{bringingText(run.done, run.total, notice !== null)}</span>
        </div>
      </section>
    )
  }
  const refused =
    bring.data && !bring.data.ok && 'message' in bring.data ? bring.data.message : null
  /** The button that starts a run, with what stopped it from starting. */
  const bringButton = (label: string, className: string) => (
    <div className="notice-actions">
      <button
        className={className}
        type="button"
        {...off(busy, bring.isPending && WAIT_FOR_CHANGE)}
        onClick={() => bring.mutate()}
      >
        {label}
      </button>
      {bring.isError && <span className="adopt-error">{bring.error.message}</span>}
      {refused && <span className="adopt-error">{refused}</span>}
    </div>
  )

  let look = null
  // A failure is shown while something still has the old look; once nothing does it is moot.
  if (run && run.failed.length && notice) {
    const text = bringFailureText(run.total, run.failed)
    look = (
      <section className="notice notice-err" aria-label="Some images could not be brought">
        <div className="notice-text">
          <span>
            <strong>{text.head}</strong> {text.rest}
          </span>
        </div>
        {bringButton('Try again', 'btn')}
      </section>
    )
  } else if (notice) {
    const { count, changed, takesOnly, unshown, needTake, needImageTake } = notice
    const text = lookNoticeText(count, changed, takesOnly, unshown, needTake, needImageTake)
    look = (
      <section className="notice notice-warn" aria-label="The game's look changed">
        <div className="notice-text">
          <span>
            <strong>{text.head}</strong>
            {text.what}. {text.rest}
          </span>
        </div>
        {bringButton('Bring all to the new look', 'btn btn-primary')}
      </section>
    )
  }

  let waiting = null
  if (upscale) {
    const missing = upscale.download.length > 0
    const text = upscaleNoticeText(upscale.count, missing)
    // With the look notice up, its own failure says why; here only for a run about these takes.
    const failed = !notice && run?.failed.length ? bringReasons(run.failed) : null
    waiting = (
      <section className="notice notice-warn" aria-label="Takes waiting for the upscaler">
        <div className="notice-text">
          <span>
            <strong>{text.head}</strong> {text.rest}
            {!missing &&
              notice &&
              !run?.failed.length &&
              ' Bring all to the new look brings them too.'}
          </span>
          {upscale.download.map((command) => (
            <code key={command} className="setup-fix mono">
              {command}
            </code>
          ))}
          {failed && <span>Couldn't be brought: {failed}.</span>}
        </div>
        {!missing && !notice && bringButton('Bring them to the game', 'btn btn-primary')}
      </section>
    )
  }
  return (
    <>
      {look}
      {waiting}
    </>
  )
}
