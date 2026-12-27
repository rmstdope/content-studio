import { useEffect, useRef } from 'react'
import { ActionFailed } from '../../studioStopped'
import type { ImageRow, ImagesAct, ImagesSummary } from '../../../core/images'
import { useLayOn } from '../../api'
import {
  IN_A_DISC_ON,
  laidNewText,
  layNewText,
  letteringListLine,
  letteringWarning,
  NAME_GOES_HERE,
  NAME_LAID_ON,
  oldLetteringText,
} from '../../imagesText'
import { off } from '../../off'

/** The box the name sits in and the lettering's state, for a picture whose name cannot be laid now. */
function unusable(row: ImageRow) {
  const ask = row.laidOn?.ask
  const state = row.laidOn?.lettering
  if (ask?.kind !== 'lettering' || !state || state.status === 'ok') return null
  return { ask, status: state.status }
}

/** What a picture's subtitle says is laid on it, after its size and look. */
export function LaidLook({ row }: { row: ImageRow }) {
  const ask = row.laidOn?.ask
  if (!ask) return null
  if (ask.kind === 'lettering') return <> · {NAME_LAID_ON}</>
  return (
    <>
      {' '}
      · {IN_A_DISC_ON} <span className="laid-swatch" style={{ background: ask.colour }} />{' '}
      {ask.colour}
    </>
  )
}

/** The amber line above the stage, while a picture's lettering cannot be used. */
export function LetteringWarning({ row }: { row: ImageRow }) {
  const found = unusable(row)
  if (!found) return null
  return (
    <p className="image-lettering notice-warn">{letteringWarning(found.status, found.ask.file)}</p>
  )
}

/**
 * A take's game picture with the place of the name outlined while its lettering cannot be used;
 * the picture alone otherwise, as when it is the game's own file, which carries the name already
 * (`carried`). `width` is the most the picture is drawn at.
 */
export function NameSlot({
  row,
  width,
  carried = false,
  children,
}: {
  row: ImageRow
  width: number
  carried?: boolean
  children: React.ReactNode
}) {
  const found = carried ? null : unusable(row)
  if (!found) return children
  const percent = (fraction: number) => `${Math.round(fraction * 1000) / 10}%`
  const { x, y, width: boxWidth, height } = found.ask
  return (
    <div className="name-frame" style={{ maxWidth: width }}>
      {children}
      <span
        className="name-slot"
        style={{
          left: percent(x),
          top: percent(y),
          width: percent(boxWidth),
          height: percent(height),
        }}
      >
        {NAME_GOES_HERE}
      </span>
    </div>
  )
}

/**
 * Above an act's list: one line for each lettering file its pictures name, and, once the file has
 * changed, the notice that lays the new one on the pictures that still carry the old.
 */
export function LetteringLines({ act }: { act: ImagesAct }) {
  const lay = useLayOn()
  const files = new Map<string, ImageRow[]>()
  for (const row of act.rows) {
    const ask = row.laidOn?.ask
    if (ask?.kind === 'lettering') files.set(ask.file, [...(files.get(ask.file) ?? []), row])
  }
  const old = act.rows.filter((row) => row.laidOn?.oldLettering).length
  const failed = lay.data && !lay.data.ok && 'message' in lay.data ? lay.data.message : null
  return (
    <>
      {[...files].map(([file, rows]) => {
        const state = rows[0]!.laidOn!.lettering!
        return (
          <p
            key={file}
            className={
              state.status === 'ok'
                ? 'muted images-lettering'
                : 'notice notice-warn images-lettering'
            }
          >
            {letteringListLine(rows.length, file, state)}
          </p>
        )
      })}
      {old > 0 && (
        <section className="notice notice-warn images-old-lettering">
          <div className="notice-text">
            <span>{oldLetteringText(old)}</span>
            {(failed || lay.error) && (
              <span className="adopt-error" role="alert">
                {failed ?? lay.error?.message}
              </span>
            )}
          </div>
          <div className="notice-actions">
            <button
              className="btn"
              type="button"
              {...off(lay.isPending && 'Wait for the pictures to be written.')}
              onClick={() => lay.mutate({ act: act.id, old: true })}
            >
              {layNewText(old)}
            </button>
          </div>
        </section>
      )}
      {old === 0 && lay.data?.ok && (
        <p className="saved images-laid" role="status">
          {laidNewText(lay.data.laid)}
        </p>
      )}
    </>
  )
}

/**
 * Has the pictures that can be written with what is laid on them written, as soon as a page sees
 * them: a lettering that has arrived, or a change in what the game asks. Each set is asked for
 * once; a failure is said here.
 */
export function LayWaiting({ images }: { images: ImagesSummary }) {
  const lay = useLayOn()
  const { mutate } = lay
  const wanted = images.acts
    .flatMap((act) => act.rows)
    .filter((row) => row.laidOn?.needsLaying)
    .map((row) => [row.id, row.laidOn])
  const signature = wanted.length ? JSON.stringify(wanted) : null
  const asked = useRef<string | null>(null)
  useEffect(() => {
    if (signature === null || asked.current === signature) return
    asked.current = signature
    mutate({ old: false })
  }, [signature, mutate])
  const refused = lay.data && !lay.data.ok && 'message' in lay.data ? lay.data.message : null
  const failed = refused ?? (lay.error instanceof ActionFailed ? lay.error.message : null)
  // A failure is only news while something still waits to be written.
  return failed && signature !== null ? (
    <p className="notice notice-err" role="alert">
      {failed}
    </p>
  ) : null
}
