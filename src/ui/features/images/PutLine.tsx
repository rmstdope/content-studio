import { ActionFailedLine } from '../../components/ActionFailedLine'
import { useEffect, useRef } from 'react'
import {
  cameAlongLine,
  notPutTitle,
  putLineTitle,
  putStepText,
  stillInGameText,
} from '../../../core/pictureStanding'
import { useCloseNotPut } from '../../api'
import type { usePutting } from './ImageBusy'
import { type ImageRow } from '../../../core/images'

/** The studio's reason as a sentence, so the one after it does not run on. */
function sentence(reason: string): string {
  return /[.!?]$/.test(reason) ? reason : `${reason}.`
}

/**
 * The line under an image's tabs while a fine-tune is put in the game, with the step it is on, and
 * the red one that takes its place when it could not be, until Close. Screen readers hear it
 * appear, fail and finish.
 */
export function PutLine({
  row,
  view,
  putting,
}: {
  row: ImageRow
} & ReturnType<typeof usePutting>) {
  const close = useCloseNotPut(row.id)
  const notPut = putting ? undefined : view?.useFailed
  // The last one this page saw being put in, so that its finishing is announced.
  const watched = useRef<string | null>(null)
  useEffect(() => {
    if (putting?.id) watched.current = putting.id
  }, [putting?.id])
  const used = view?.used
  const failed =
    notPut && `${sentence(notPut.reason)} ${stillInGameText(row, notPut.n, notPut.base)}`
  const said = putting
    ? putLineTitle(row, putting.n)
    : notPut
      ? `${notPutTitle(row, notPut.n)} ${failed}`
      : used && used.id === watched.current
        ? cameAlongLine(row, used.answer.take, used.answer.carried, used.answer.from)
        : ''
  return (
    <>
      <p className="sr-only" role="status" data-put-said>
        {said}
      </p>
      {putting && (
        <section className="notice put-line put-line-working" aria-label="Fine-tune being put in">
          <span className="put-spinner" aria-hidden="true" />
          <div className="notice-text">
            <strong>{putLineTitle(row, putting.n)}</strong>
            <span>{putStepText(row, putting.step)}</span>
          </div>
        </section>
      )}
      {notPut && (
        <section className="notice notice-err put-line" aria-label="Fine-tune not put in">
          <div className="notice-text">
            <strong>{notPutTitle(row, notPut.n)}</strong>
            <span>{failed}</span>
            <ActionFailedLine errors={[close.error]} />
          </div>
          <div className="notice-actions">
            <button type="button" className="btn btn-ghost" onClick={() => close.mutate()}>
              Close
            </button>
          </div>
        </section>
      )}
    </>
  )
}
