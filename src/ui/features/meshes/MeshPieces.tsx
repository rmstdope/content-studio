import { useEffect, useRef, useState } from 'react'
import {
  MESH_VIEWS,
  type MakingStage,
  type MeshPageView,
  type MeshTakeStage,
} from '../../../core/meshTakes'
import { Overlay } from '../../components/Overlay'
import { off } from '../../off'
import { REDRAWING, makingFrom, notRedrawnLine, timeLeftLine, waitingLine } from '../../meshesText'

/** Where a take's picture, or its sheet of views, is read from. */
export const takeUrl = (id: string, stage: MeshTakeStage, n: number) =>
  `/api/meshes/${encodeURIComponent(id)}/takes/${stage}/${n}`

/**
 * Where a mesh take's sheet of views is read from. The number tells a sheet of the light of now
 * from the one it replaces, so the browser reads it anew.
 */
export const viewsUrl = (id: string, n: number, old?: boolean) =>
  `${takeUrl(id, 'mesh', n)}${old ? '' : '?light=2'}`

/** Where the chosen picture is read from, which is there also when its take is not. */
export const chosenPictureUrl = (id: string, n: number) =>
  `/api/meshes/${encodeURIComponent(id)}/picture?v=${n}`

/** One side of a mesh, cut from the take's sheet, which holds the four side by side. */
export function MeshView({ sheet, view, label }: { sheet: string; view: number; label: string }) {
  return (
    <span
      className="mesh-view"
      role="img"
      aria-label={label}
      style={{
        backgroundImage: `url("${sheet}")`,
        backgroundPosition: `${(view * 100) / (MESH_VIEWS.length - 1)}% 0`,
      }}
    />
  )
}

/** The mark on a view that says the mesh can be turned. */
const TurnMark = () => (
  <svg
    className="mesh-turn-mark"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M20 12a8 8 0 1 1-2.6-5.9" />
    <path d="M20.5 2.5v4.6h-4.6" />
  </svg>
)

/** A mesh take as a row of its four views, each opening full screen, where it can be turned. */
export function MeshViews({
  id,
  n,
  old,
  onFull,
}: {
  id: string
  n: number
  /** The sheet is still the one of the light of before. */
  old?: boolean
  onFull: (view: number) => void
}) {
  return (
    <div className="mesh-views">
      {MESH_VIEWS.map((name, view) => (
        <button
          key={name}
          className="mesh-shot"
          type="button"
          aria-label={`${name} view of take ${n}, press to turn it`}
          onClick={() => onFull(view)}
        >
          <MeshView sheet={viewsUrl(id, n, old)} view={view} label={`${name} view of take ${n}`} />
          <TurnMark />
          <span className="muted">{name}</span>
        </button>
      ))}
    </div>
  )
}

/**
 * What is said above the takes while views are drawn again in the light of now, and of those that
 * could not be.
 */
export function RedrawLine({
  redraw,
  onRetry,
}: {
  redraw: MeshPageView['redraw']
  onRetry: () => void
}) {
  const failed = redraw?.failed ?? []
  return (
    <div role="status">
      {redraw?.drawing && <p className="mesh-notice mesh-redraw">{REDRAWING}</p>}
      {failed.length > 0 && (
        <div className="mesh-notice mesh-notice-warn mesh-redraw">
          <span>{notRedrawnLine(failed)}</span>
          <button className="btn" type="button" onClick={onRetry}>
            Try again
          </button>
        </div>
      )}
    </div>
  )
}

/** The band above the takes: the take being made, its parts, the time left and Cancel. */
export function MakingBand({
  making,
  onCancel,
}: {
  making: MakingStage
  onCancel: (ns: number[]) => void
}) {
  const { current, waiting, secondsLeft } = making
  const done = current?.parts.filter((part) => part.state === 'done').length ?? 0
  const takes = waiting.length + (current ? 1 : 0)
  return (
    <section className="panel mesh-band" aria-label="Takes being made" data-band tabIndex={-1}>
      {current && (
        <>
          <div className="mesh-band-head">
            <strong>
              Making take {current.n}
              {current.picture !== undefined && ` from picture ${current.picture}`}
              {current.from && makingFrom(current.from)}
            </strong>
            <button className="btn" type="button" onClick={() => onCancel([current.n])}>
              Cancel
            </button>
          </div>
          <progress className="mesh-bar" value={done} max={current.parts.length} />
          <ul className="mesh-parts">
            {current.parts.map((part) => (
              <li key={part.name} className={`mesh-part-${part.state}`}>
                {part.state === 'done' ? '✓ ' : part.state === 'now' ? '● ' : ''}
                {part.name}
              </li>
            ))}
          </ul>
          <span className="muted">{timeLeftLine(secondsLeft, takes)}</span>
        </>
      )}
      {waiting.length > 0 && (
        <div className="mesh-band-head">
          <span>{waitingLine(waiting)}</span>
          <button className="btn" type="button" onClick={() => onCancel(waiting)}>
            Cancel
          </button>
        </div>
      )}
    </section>
  )
}

/** What full screen shows: a take, and for a mesh one of its views. */
export interface FullScreenAt {
  n: number
  view: number
}

/**
 * One picture take filling the screen, for looking only: ← → show the other takes; Esc, F or a
 * press goes back. A mesh take's full screen is `turn/TurnScreen`, where it can be turned.
 */
export function MeshFullScreen({
  id,
  takes,
  from,
  onLook,
  onClose,
}: {
  id: string
  /** The takes that can be shown, in order. */
  takes: number[]
  from: FullScreenAt
  /** Called for each take the screen shows. */
  onLook: (n: number) => void
  onClose: (last: number) => void
}) {
  const [at, setAt] = useState(from)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => box.current?.focus(), [])
  useEffect(() => onLook(at.n), [at.n])
  const stepTake = (by: number) =>
    setAt((was) => {
      const index = takes.indexOf(was.n)
      return { ...was, n: takes[(index + by + takes.length) % takes.length]! }
    })
  const title = `Take ${at.n}`
  return (
    <Overlay>
      <div
        ref={box}
        className="mesh-full"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        onClick={() => onClose(at.n)}
        onKeyDown={(event) => {
          const keys: Record<string, () => void> = {
            ArrowLeft: () => stepTake(-1),
            ArrowRight: () => stepTake(1),
            Escape: () => onClose(at.n),
            f: () => onClose(at.n),
            F: () => onClose(at.n),
          }
          const act = keys[event.key]
          if (!act || event.ctrlKey || event.metaKey || event.altKey) return
          event.preventDefault()
          event.stopPropagation()
          act()
        }}
      >
        <img className="mesh-full-picture" src={takeUrl(id, 'picture', at.n)} alt={title} />
        <strong>{title}</strong>
        <span className="muted">← → takes · Esc back</span>
      </div>
    </Overlay>
  )
}

/** The menu of how many takes to make and its button, with the estimate under it. */
export function MakeTakes({
  stage,
  most,
  start,
  more,
  estimate,
  why,
  onMake,
}: {
  stage: MeshTakeStage
  most: number
  start: number
  /** There are takes already, so these are more. */
  more: boolean
  estimate: (count: number) => string
  /** Why Make is off, if it is. */
  why: React.ReactNode
  onMake: (count: number) => void
}) {
  const [count, setCount] = useState(start)
  const noun = count === 1 ? 'take' : 'takes'
  return (
    <>
      <div className="mesh-make">
        <select
          className="btn mesh-count"
          aria-label={stage === 'picture' ? 'Picture takes to make' : 'Mesh takes to make'}
          value={count}
          onChange={(event) => setCount(Number(event.target.value))}
        >
          {Array.from({ length: most }, (_, i) => i + 1).map((n) => (
            <option key={n} value={n}>
              {n === 1 ? '1 take' : `${n} takes`}
            </option>
          ))}
        </select>
        <button
          className="btn btn-primary"
          type="button"
          {...off(why ? 'Make is off; the reason is below.' : false)}
          onClick={() => onMake(count)}
        >
          Make {count} {more ? 'more ' : ''}
          {noun}
        </button>
      </div>
      <span className="muted">{why || estimate(count)}</span>
    </>
  )
}
