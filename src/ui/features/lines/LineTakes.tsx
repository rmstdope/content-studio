import { Read } from '../../components/ReadFailedNotice'
import { useEffect, useRef } from 'react'
import { payWords } from '../../agreed'
import { off } from '../../off'
import { takeUseWhy } from '../../linesText'
import { lineTakeUrl, useLineTakeActions, useLineTakes, useLinesWaitWhy } from '../../api'
import { PauseIcon, PlayIcon } from '../../components/icons'
import { Problems } from '../../components/Problems'
import { percent, seconds } from '../../status'
import { extraTakeWords } from '../../takes'
import { containerKeys } from '../../components/containerKeys'

/**
 * A line's extra takes, under its row: each played, compared by its score and length, and made
 * the line's clip or dropped; Another take records one more with the draft model into the cache,
 * on a paid one only after the user pays the most it can cost. A take made before the line changed is marked stale: it can be heard but not used.
 */
export function LineTakes({
  partId,
  lineKey,
  language,
  draftModel,
  minAlike,
  paceLimit,
  playing,
  toggle,
}: {
  partId: string
  lineKey: string
  /** The language of the line, in a project with several. */
  language?: string
  draftModel: string
  playing: string | null
  toggle: (id: string, url: string) => void
  /** How alike a take must sound to the cast voice to pass; its value is shown in the weak colour below. */
  minAlike: number
  /** How many times slower or faster than usual a take may be and pass. */
  paceLimit: number
}) {
  const list = useLineTakes(partId, lineKey, language)
  const {
    take,
    use,
    drop,
    refused: failed,
    toConfirm,
    refusal,
    cancel,
  } = useLineTakeActions(partId, lineKey, language)
  const words = extraTakeWords(draftModel)
  const waits = useLinesWaitWhy()
  const pay = useRef<HTMLButtonElement>(null)
  const another = useRef<HTMLButtonElement>(null)
  // The price appearing takes focus, so Enter pays; backing out returns it to Another take.
  useEffect(() => {
    if (toConfirm !== null) pay.current?.focus()
  }, [toConfirm])
  const back = () => {
    cancel()
    // Another take is rendered again by the time the browser can focus it.
    setTimeout(() => another.current?.focus(), 0)
  }
  const playId = (id: string) => `take/${lineKey}/${id}`
  return (
    <div className="line-takes">
      <Read
        query={list}
        what="The takes could not be read"
        little
        loading={<span className="muted">Loading takes…</span>}
      >
        {(read) =>
          !read.ok ? (
            <Problems title="The takes cannot be listed" problems={read.problems} />
          ) : read.takes.length === 0 ? (
            <span className="muted">{words.empty}</span>
          ) : (
            <ol className="take-list">
              <li className="take-head muted" aria-hidden="true">
                <span className="icon-btn" />
                <span className="mono num">Length</span>
                <span className="mono num">Heard</span>
                <span className="mono num" title="How alike the take sounds to the cast voice">
                  Voice
                </span>
                <span
                  className="mono num"
                  title="How long the take is against the character's usual pace: 1× is usual"
                >
                  Pace
                </span>
              </li>
              {read.takes.map((t) => (
                <li key={t.id} className={t.current ? undefined : 'stale'}>
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label={playing === playId(t.id) ? 'Stop' : 'Play the take'}
                    onClick={() =>
                      toggle(playId(t.id), lineTakeUrl(partId, lineKey, t.id, language))
                    }
                  >
                    {playing === playId(t.id) ? <PauseIcon /> : <PlayIcon />}
                  </button>
                  <span className="mono num">{seconds(t.seconds)}</span>
                  <span className="mono num" title="Share of the words Whisper heard">
                    {percent(t.heard)}
                  </span>
                  <span
                    className={`mono num${t.alike !== null && t.alike < minAlike ? ' take-weak' : ''}`}
                    title="How alike the take sounds to the cast voice"
                  >
                    {percent(t.alike)}
                  </span>
                  <span
                    className={`mono num${t.pace !== null && (t.pace > paceLimit || t.pace < 1 / paceLimit) ? ' take-weak' : ''}`}
                    title="How long the take is against the character's usual pace: 1× is usual"
                  >
                    {t.pace === null ? '—' : `${t.pace.toFixed(1)}×`}
                  </span>
                  <span className="muted take-when">
                    {new Date(t.at).toLocaleString()}
                    {t.current ? '' : ' · made before the line changed'}
                  </span>
                  <span className="row-actions">
                    <button
                      type="button"
                      className="btn"
                      {...off(
                        takeUseWhy({
                          current: t.current,
                          pending: use.isPending,
                          changes: t.changes,
                        }),
                      )}
                      title={
                        t.current &&
                        !takeUseWhy({
                          current: t.current,
                          pending: use.isPending,
                          changes: t.changes,
                        })
                          ? 'Make this take the line’s clip: encoded and written as a recording is'
                          : undefined
                      }
                      onClick={() => use.mutate(t.id)}
                    >
                      {use.isPending && use.variables === t.id ? 'Using…' : 'Use this take'}
                    </button>
                    <button
                      type="button"
                      className="btn"
                      {...off(drop.isPending && 'A take is being dropped. Wait for it to finish.')}
                      onClick={() => {
                        if (playing === playId(t.id)) toggle(playId(t.id), '')
                        drop.mutate(t.id)
                      }}
                    >
                      Drop
                    </button>
                  </span>
                  {t.notChecked && (
                    <span className="take-unchecked">
                      Not checked. {t.notChecked} Using it makes it the line’s clip, which you can
                      then measure.
                    </span>
                  )}
                </li>
              ))}
            </ol>
          )
        }
      </Read>
      <div
        className="row-actions take-actions"
        // Only while a price is asked: the idle row takes no focus, and no keys, of its own.
        {...(toConfirm !== null && containerKeys({ onEscape: back }))}
      >
        {toConfirm !== null ? (
          <>
            <button
              ref={pay}
              type="button"
              className="btn btn-primary"
              title={
                toConfirm.unit === 'usd'
                  ? 'The most this take can cost on your Fish account'
                  : 'The most this take can take of your ElevenLabs plan'
              }
              {...off(waits)}
              onClick={() => take.mutate(toConfirm)}
            >
              {payWords(toConfirm)}
            </button>
            <button type="button" className="btn" onClick={back}>
              Cancel
            </button>
          </>
        ) : (
          <button
            ref={another}
            type="button"
            className="btn"
            {...off(waits, take.isPending && 'A take is being recorded. Wait for it to finish.')}
            title={waits || take.isPending ? undefined : words.hover}
            onClick={() => take.mutate(undefined)}
          >
            {take.isPending ? 'Recording…' : 'Another take'}
          </button>
        )}
      </div>
      {refusal && <span className="adopt-error">{refusal}</span>}
      {failed && 'problems' in failed.answer && (
        <Problems title={failed.what} problems={failed.answer.problems} />
      )}
      {failed && 'message' in failed.answer && (
        <span className="adopt-error">{failed.answer.message}</span>
      )}
      {(take.isError || use.isError || drop.isError) && (
        <span className="adopt-error">{(take.error ?? use.error ?? drop.error)?.message}</span>
      )}
    </div>
  )
}
