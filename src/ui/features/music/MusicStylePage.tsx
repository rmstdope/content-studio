import { useEffect, useRef, useState } from 'react'
import type { MusicListSummary, MusicStyleSummary, MusicSummary } from '../../../core/music'
import { MAX_STYLE_CHARS } from '../../../core/musicStyle'
import { Problems } from '../../components/Problems'
import { useAcceptStyle, useSetStyleWords } from '../../api'
import { off } from '../../off'
import {
  acceptLabel,
  acceptQuestion,
  acceptedLine,
  confirmLabel,
  olderAdvice,
  olderByList,
  olderLine,
  olderStyle,
  stillLine,
  type ListTracks,
} from '../../musicStyleText'
import { routeHref } from '../../route'
import { containerKeys } from '../../components/containerKeys'
import { useFocusWhenClosed } from '../../components/useFocusWhenClosed'
import { WordsField } from '../images/WordsField'

const EXAMPLE = 'e.g. small folk group: lute, recorder, hand drum, warm and close'

/**
 * The Music Style page: the words every track is made from, for the whole game and per act, and
 * the tracks whose chosen take was made from other words.
 */
export function MusicStylePage({ music }: { music: MusicSummary }) {
  const style = music.style
  const heading = useRef<HTMLHeadingElement>(null)
  return (
    <>
      <header className="page-header">
        <div>
          <span className="crumbs">Music</span>
          <h1 tabIndex={-1} ref={heading}>
            Style
          </h1>
          <span className="muted">
            Added to the brief of every track, stingers too, when its takes are made.
          </span>
        </div>
      </header>
      {!style ? null : !style.readable ? (
        <section className="panel no-music">
          <strong>The style cannot be read</strong>
          <span>
            See the problems above. Until it can be, takes are made from each track&apos;s own brief
            alone.
          </span>
        </section>
      ) : (
        <>
          <OlderTracks lists={music.lists} style={style} onClose={() => heading.current?.focus()} />
          <GamePanel style={style} />
          {style.acts.length > 0 && <ActsPanel acts={style.acts} />}
        </>
      )}
    </>
  )
}

/** The words for the whole game. */
function GamePanel({ style }: { style: MusicStyleSummary }) {
  const [saved, setSaved] = useState(false)
  const save = useSetStyleWords(null)
  const refused = save.isError || save.data?.ok === false
  const none = !style.game && style.acts.every((act) => !act.words)
  return (
    <section className="panel brief-panel">
      <div className="brief-panel-head">
        <h2>The whole game</h2>
        {saved && !refused && (
          <span className="saved" role="status">
            Saved
          </span>
        )}
      </div>
      <WordsField
        label="What it should sound like"
        words={style.game}
        save={save}
        onSaved={() => setSaved(true)}
        onEdit={() => setSaved(false)}
        errorLead="Could not be saved. "
        placeholder={EXAMPLE}
        maxLength={MAX_STYLE_CHARS}
      />
      {none && (
        <span className="muted small">
          Until there are words here or for an act, each track is made from its own brief alone.
        </span>
      )}
    </section>
  )
}

/** The words added for each act's loops, all the acts together. */
function ActsPanel({ acts }: { acts: MusicStyleSummary['acts'] }) {
  const [saved, setSaved] = useState(false)
  return (
    <section className="panel brief-panel">
      <div className="brief-panel-head">
        <h2>Added per act</h2>
        {saved && (
          <span className="saved" role="status">
            Saved
          </span>
        )}
      </div>
      <span className="muted small">
        Stingers belong to no act: they get the words for the whole game and nothing more.
      </span>
      {acts.map((act) => (
        <ActRow key={act.id} act={act} onSaved={setSaved} />
      ))}
    </section>
  )
}

/** One act's box, its title beside it. */
function ActRow({
  act,
  onSaved,
}: {
  act: MusicStyleSummary['acts'][number]
  onSaved: (saved: boolean) => void
}) {
  const save = useSetStyleWords(act.id)
  return (
    <div className="style-act-row">
      <WordsField
        label={act.title}
        words={act.words}
        save={save}
        onSaved={() => onSaved(true)}
        onEdit={() => onSaved(false)}
        errorLead="Could not be saved. "
        placeholder="nothing added"
        maxLength={MAX_STYLE_CHARS}
        minRows={1}
      />
    </div>
  )
}

/** The links to the lists a count names, "Act I 16 · Stingers 1". */
function ListCounts({ lists }: { lists: ListTracks[] }) {
  return (
    <span className="style-counts">
      {lists.map((list, i) => (
        <span key={list.id}>
          {i > 0 && ' · '}
          <a
            href={routeHref(
              list.kind === 'stingers'
                ? { view: 'music', page: 'stingers', show: 'attention' }
                : { view: 'music', page: 'act', part: list.id, show: 'attention' },
            )}
          >
            {list.name} {list.tracks.length}
          </a>
        </span>
      ))}
    </span>
  )
}

/**
 * The amber box saying how many tracks play a take made before this style, with Accept all, the
 * question it asks in its place, and the green line saying what accepting did.
 */
function OlderTracks({
  lists,
  style,
  onClose,
}: {
  lists: MusicListSummary[]
  style: MusicStyleSummary
  onClose: () => void
}) {
  const accept = useAcceptStyle()
  const [asking, setAsking] = useState(false)
  const [done, setDone] = useState<{ accepted: string[]; stillMarked: string[] } | null>(null)
  const opener = useRef<HTMLButtonElement>(null)
  const doneLine = useRef<HTMLElement>(null)
  const closedQuestion = useFocusWhenClosed(asking, opener)
  useEffect(() => {
    if (done) doneLine.current?.focus()
  }, [done])

  if (!style.lockRead) {
    return (
      <div className="warnbox" role="status">
        Which tracks were made in this style is not known: the music lock could not be read.
      </div>
    )
  }
  const older = olderByList(lists, olderStyle)
  const tracks = older.flatMap((list) => list.tracks)
  const n = tracks.length
  // Nothing left to ask about: the question is not kept for the next time something is older.
  if (asking && n === 0) setAsking(false)
  const cancel = () => {
    accept.reset()
    closedQuestion()
    setAsking(false)
  }
  const confirm = () =>
    accept.mutate(
      tracks.map((t) => t.id),
      {
        onSuccess: (result) => {
          if (!result.ok) return
          setAsking(false)
          setDone(result)
        },
      },
    )
  const failure =
    accept.error?.message ??
    (accept.data && !accept.data.ok && 'message' in accept.data ? accept.data.message : null)
  const stillIds = new Set(done?.stillMarked)
  return (
    <>
      {done && (
        <section ref={doneLine} tabIndex={-1} className="notice notice-ok" role="status">
          <div className="notice-text">
            <strong>{acceptedLine(done.accepted.length - done.stillMarked.length)}</strong>
            {done.stillMarked.length > 0 && (
              <span className="muted">
                {stillLine(done.stillMarked.length)}{' '}
                <ListCounts lists={olderByList(lists, (t) => stillIds.has(t.id))} />
              </span>
            )}
          </div>
          <div className="notice-actions">
            <button
              type="button"
              className="btn"
              onClick={() => {
                setDone(null)
                onClose()
              }}
            >
              Close
            </button>
          </div>
        </section>
      )}
      {n > 0 &&
        (asking ? (
          <div
            className="warnbox"
            role="alertdialog"
            aria-label={acceptLabel(n)}
            {...containerKeys({ onEscape: accept.isPending ? undefined : cancel })}
          >
            <strong>{acceptQuestion(n, tracks[0]!.title)}</strong>
            <div className="warnbox-actions">
              <button
                type="button"
                className="btn btn-small"
                {...off(accept.isPending && 'Wait for the current change to finish.')}
                onClick={confirm}
              >
                {confirmLabel(n)}
              </button>
              <button
                type="button"
                className="btn btn-small btn-ghost"
                autoFocus
                {...off(accept.isPending && 'Wait for the current change to finish.')}
                onClick={cancel}
              >
                Cancel
              </button>
            </div>
            {failure && <span className="adopt-error">{failure}</span>}
            {accept.data && !accept.data.ok && 'problems' in accept.data && (
              <Problems title="The tracks could not be accepted" problems={accept.data.problems} />
            )}
          </div>
        ) : (
          <div className="warnbox" role="status">
            <strong>{olderLine(n)}</strong>
            <span className="muted small">{olderAdvice(n)}</span>
            {n === 1 ? (
              <a
                href={routeHref({ view: 'music', page: 'track', track: tracks[0]!.id })}
                className="small"
              >
                {tracks[0]!.title}
              </a>
            ) : (
              <ListCounts lists={older} />
            )}
            <div className="warnbox-actions">
              <button
                ref={opener}
                type="button"
                className="btn btn-small"
                onClick={() => {
                  setDone(null)
                  setAsking(true)
                }}
              >
                {acceptLabel(n)}
              </button>
            </div>
          </div>
        ))}
    </>
  )
}
