import { useRef, useState, type PointerEvent } from 'react'
import { MARK_SMALLEST } from '../../../core/imageSmallMark'
import { TAKE_COUNTS, type FailedMeshTake, type MeshMark } from '../../../core/meshTakes'
import { off } from '../../off'
import { takeUrl } from './MeshPieces'

/** The picture's own side, which a mark's smallness is judged by. */
const PICTURE_SIDE = 1024
/** The narrowest side a press must cover to be a mark, as a share of the picture. */
const LEAST_DRAG = 0.01

/** What is typed and marked for a change of one take. */
export interface ChangeDraft {
  words: string
  area: MeshMark | null
}

/** What is typed and marked, by mesh and take, until the page is reloaded or a take is chosen. */
const drafts = new Map<string, ChangeDraft>()

/** The draft kept for a change of a take. */
export const changeDraft = (mesh: string, take: number): ChangeDraft =>
  drafts.get(`${mesh}/${take}`) ?? { words: '', area: null }

/** Keeps what is typed and marked for a change of a take. */
export const keepChangeDraft = (mesh: string, take: number, draft: ChangeDraft) =>
  void drafts.set(`${mesh}/${take}`, draft)

/** Forgets what was typed and marked for every take of a mesh. */
export function forgetChangeDrafts(mesh: string) {
  for (const key of drafts.keys()) if (key.startsWith(`${mesh}/`)) drafts.delete(key)
}

const clamp = (value: number) => Math.min(1, Math.max(0, value))

/** Whether a mark is too small for the edit model to be sure to change anything. */
export const markTooSmall = (mark: MeshMark | null) =>
  mark !== null &&
  (mark.width * PICTURE_SIDE < MARK_SMALLEST || mark.height * PICTURE_SIDE < MARK_SMALLEST)

/** The picture drawn large, on which a drag marks the part to change. */
export function MarkedPicture({
  id,
  n,
  area,
  onMark,
}: {
  id: string
  n: number
  area: MeshMark | null
  onMark: (area: MeshMark) => void
}) {
  const start = useRef<{ x: number; y: number } | null>(null)
  const [announced, setAnnounced] = useState('')
  const at = (event: PointerEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    return {
      x: clamp((event.clientX - box.left) / box.width),
      y: clamp((event.clientY - box.top) / box.height),
    }
  }
  const drag = (event: PointerEvent<HTMLElement>) => {
    if (!start.current) return null
    const from = start.current
    const to = at(event)
    const mark = {
      x: Math.min(from.x, to.x),
      y: Math.min(from.y, to.y),
      width: Math.abs(to.x - from.x),
      height: Math.abs(to.y - from.y),
    }
    // A press without a drag changes nothing.
    if (mark.width < LEAST_DRAG || mark.height < LEAST_DRAG) return null
    onMark(mark)
    return mark
  }
  const small = markTooSmall(area)
  const percent = (share: number) => `${share * 100}%`
  return (
    <div
      className="mesh-mark-stage"
      onPointerDown={(event) => {
        if (event.button !== 0 || event.ctrlKey) return
        event.preventDefault()
        event.currentTarget.setPointerCapture?.(event.pointerId)
        start.current = at(event)
        setAnnounced('')
      }}
      onPointerMove={drag}
      onPointerUp={(event) => {
        const mark = drag(event)
        if (mark && markTooSmall(mark)) {
          setAnnounced('Too small. Make it bigger, or nothing may change.')
        }
        start.current = null
      }}
      onPointerCancel={() => {
        start.current = null
      }}
    >
      <img
        className="mesh-picture"
        src={takeUrl(id, 'picture', n)}
        alt={`Picture take ${n}`}
        draggable={false}
      />
      {area && (
        <span
          className={`mesh-mark${small ? ' mesh-mark-small' : ''}`}
          style={{
            left: percent(area.x),
            top: percent(area.y),
            width: percent(area.width),
            height: percent(area.height),
          }}
        />
      )}
      {small && (
        <span className="mesh-mark-tag">Too small. Make it bigger, or nothing may change.</span>
      )}
      <span className="sr-only" aria-live="polite">
        {small ? announced : ''}
      </span>
    </div>
  )
}

/** A take that could not be made, in place of the picture. */
export function FailedBox({
  failed,
  ready,
  onRetry,
}: {
  failed: FailedMeshTake
  ready: boolean
  onRetry: () => void
}) {
  const gone = failed.gone && failed.from
  return (
    <div className="panel mesh-failed" role="status">
      <strong>Could not be made</strong>
      <span>{failed.reason}</span>
      <ul className="mesh-parts">
        {failed.parts.map((part) => {
          const stopped = part.name === failed.part
          return (
            <li key={part.name} className={`mesh-part-${stopped ? 'failed' : part.state}`}>
              {stopped ? '! ' : part.state === 'done' ? '✓ ' : ''}
              {part.name}
            </li>
          )
        })}
      </ul>
      {gone && (
        <span className="muted">
          Take {failed.from!.take} is no longer here, so this take cannot be made again.
        </span>
      )}
      <div className="mesh-make">
        <button
          className="btn mesh-retry"
          type="button"
          {...off(
            !ready && 'Something needed to make meshes is missing.',
            Boolean(gone) && 'Its take is no longer here.',
          )}
          onClick={() => ready && !gone && onRetry()}
        >
          Try again
        </button>
        <span className="muted">Starts again at {failed.part}.</span>
      </div>
    </div>
  )
}

/** The panel beside the big picture: what to change, the mark, and Make. */
export function ChangePanel({
  source,
  looked,
  draft,
  onDraft,
  count,
  onCount,
  more,
  why,
  estimate,
  onMake,
  onBack,
  onChangeInstead,
  box,
}: {
  /** The take that is changed. */
  source: number
  /** The take looked at. */
  looked: number | null
  draft: ChangeDraft
  onDraft: (draft: ChangeDraft) => void
  count: number
  onCount: (count: number) => void
  /** There are takes made from that picture already. */
  more: boolean
  /** Why Make is off, besides nothing being written. */
  why: React.ReactNode
  estimate: (count: number) => string
  onMake: () => void
  onBack: () => void
  onChangeInstead: (take: number) => void
  box: React.RefObject<HTMLTextAreaElement | null>
}) {
  const written = draft.words.trim() !== ''
  const reason = why || (!written && 'Say what to change first.')
  const noun = count === 1 ? 'take' : 'takes'
  return (
    <>
      <h2 className="section-title">Changing take {source}</h2>
      {looked !== null && looked !== source && (
        <button type="button" className="link-button" onClick={() => onChangeInstead(looked)}>
          Change take {looked} instead
        </button>
      )}
      <label className="muted" htmlFor="mesh-change">
        What to change
      </label>
      <textarea
        ref={box}
        id="mesh-change"
        className="mesh-words"
        rows={3}
        placeholder="Say what to add, remove or change"
        value={draft.words}
        onChange={(event) => onDraft({ ...draft, words: event.target.value })}
      />
      {draft.area ? (
        <span className="muted">
          Only the marked part changes.{' '}
          <button
            type="button"
            className="link-button"
            onClick={() => {
              onDraft({ ...draft, area: null })
              box.current?.focus()
            }}
          >
            Clear the mark
          </button>
        </span>
      ) : (
        <span className="muted">
          No place marked: the whole picture may change. Drag on the picture to keep the change to
          one place.
        </span>
      )}
      <div className="mesh-make">
        <select
          className="btn mesh-count"
          aria-label="Takes to make of the change"
          value={count}
          onChange={(event) => onCount(Number(event.target.value))}
        >
          {Array.from({ length: TAKE_COUNTS.picture.most }, (_, i) => i + 1).map((n) => (
            <option key={n} value={n}>
              {n === 1 ? '1 take' : `${n} takes`}
            </option>
          ))}
        </select>
        <button
          className="btn btn-primary"
          type="button"
          {...off(reason ? 'Make is off; the reason is below.' : false)}
          onClick={() => !reason && onMake()}
        >
          Make {count} {more ? 'more ' : ''}
          {noun}
        </button>
      </div>
      <span className="muted">{reason || estimate(count)}</span>
      <button className="btn" type="button" onClick={onBack}>
        Back <kbd>Esc</kbd>
      </button>
    </>
  )
}
