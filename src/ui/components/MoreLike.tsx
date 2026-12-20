import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import {
  CLOSENESS,
  CLOSENESS_LABEL,
  CLOSENESS_LINE,
  DEFAULT_CLOSENESS,
  likeLine,
  makeLikeLabel,
  moreLikeHeading,
  notStarted,
  type Closeness,
  type LikeView,
} from '../../core/moreLike'
import { WAIT_FOR_CHANGE } from '../musicTakesText'
import { off } from '../off'
import { containerKeys } from './containerKeys'

/**
 * The state of "More like this…" on a takes panel: which take's choices are open, the step and the
 * number picked (which hold while the page stays open, on whichever take they are opened next), and
 * the buttons to give focus back to.
 */
export function useMoreLike(startCount: number) {
  const [open, setOpen] = useState<number | null>(null)
  const [closeness, setCloseness] = useState<Closeness>(DEFAULT_CLOSENESS)
  const [count, setCount] = useState(startCount)
  const openers = useRef(new Map<number, HTMLButtonElement>())
  const refocus = useRef<number | null>(null)
  useEffect(() => {
    if (open === null && refocus.current !== null) {
      openers.current.get(refocus.current)?.focus()
      refocus.current = null
    }
  }, [open])
  return {
    open,
    setOpen,
    closeness,
    setCloseness,
    count,
    setCount,
    /** Closes the choices and returns focus to the take's More like this…. */
    close(n: number) {
      refocus.current = n
      setOpen(null)
    },
    /** Hands a take's More like this… button to the panel. */
    opener: (n: number) => (button: HTMLButtonElement | null) => {
      if (button) openers.current.set(n, button)
      else openers.current.delete(n)
    },
  }
}

/** What a take card or the In the game block shows of "More like this…". */
export interface LikeSlots {
  button: ReactNode
  /** The open choices, which stand in for the buttons. */
  choices?: ReactNode
  /** Where the take came from. */
  origin?: ReactNode
}

/** "More like this…" on a take: off, saying why, while nothing can be made from it. */
export function MoreLikeButton({
  why,
  opener,
  onOpen,
}: {
  why: string | false | null
  opener?: (button: HTMLButtonElement | null) => void
  onOpen: () => void
}) {
  return (
    <button type="button" ref={opener} className="btn btn-small" {...off(why)} onClick={onOpen}>
      More like this…
    </button>
  )
}

/** The three steps of "How close", as one choice: arrow keys move between them. */
function Steps({ value, onPick }: { value: Closeness; onPick: (value: Closeness) => void }) {
  const picked = useRef<HTMLButtonElement>(null)
  // Opening the choices puts focus on the picked step.
  useEffect(() => picked.current?.focus(), [])
  const key = (event: KeyboardEvent<HTMLDivElement>) => {
    const by = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key]
    if (!by) return
    event.preventDefault()
    const next = (CLOSENESS.indexOf(value) + by + CLOSENESS.length) % CLOSENESS.length
    onPick(CLOSENESS[next]!)
    const radios = event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]')
    radios[next]?.focus()
  }
  return (
    <div className="like-steps" role="radiogroup" aria-label="How close" onKeyDown={key}>
      {CLOSENESS.map((step) => (
        <button
          key={step}
          type="button"
          role="radio"
          aria-checked={step === value}
          tabIndex={step === value ? 0 : -1}
          ref={step === value ? picked : undefined}
          onClick={() => onPick(step)}
        >
          {CLOSENESS_LABEL[step]}
        </button>
      ))}
    </div>
  )
}

/**
 * The choices of "More like this…", in place of a take's buttons: how close, the model and the
 * number of takes (`menus`), Cancel and Make. While a press is on its way they stay open.
 */
export function MoreLikeChoices({
  n,
  closeness,
  onCloseness,
  menus,
  count,
  earlier,
  switched,
  failure,
  pending,
  makeWhy,
  onMake,
  onCancel,
}: {
  /** The number of the take new ones are like. */
  n: number
  closeness: Closeness
  onCloseness: (value: Closeness) => void
  menus: ReactNode
  count: number
  /** The line saying the take was made from earlier words; null when it was not. */
  earlier: string | null
  /** The line saying why another model is picked than the one that made the take. */
  switched: string | null
  /** Why the last press started nothing. */
  failure: string | null
  /** A press is on its way. */
  pending: boolean
  /** Why Make cannot be pressed now, apart from a press on its way. */
  makeWhy: string | false | null
  onMake: () => void
  onCancel: () => void
}) {
  return (
    <div
      className="editor like-editor"
      {...containerKeys({ onEscape: pending ? undefined : onCancel })}
    >
      <b>{moreLikeHeading(n)}</b>
      <div className="like-how">
        <span className="small muted">How close</span>
        <Steps value={closeness} onPick={onCloseness} />
      </div>
      <span className="faint small">{CLOSENESS_LINE[closeness]}</span>
      {earlier && <span className="small muted">{earlier}</span>}
      <div className="like-menus">{menus}</div>
      {switched && <span className="small muted">{switched}</span>}
      {failure && (
        <span className="adopt-error" role="alert">
          {notStarted(failure)}
        </span>
      )}
      <div className="take-row editor-actions">
        <span className="grow" />
        <button
          type="button"
          className="btn btn-small"
          {...off(pending && WAIT_FOR_CHANGE)}
          onClick={onCancel}
        >
          Cancel
        </button>
        <button
          type="button"
          className="btn btn-small btn-primary"
          {...off(makeWhy, pending && WAIT_FOR_CHANGE)}
          onClick={onMake}
        >
          {makeLikeLabel(count)}
        </button>
      </div>
    </div>
  )
}

/**
 * Where a take came from: a button that plays the source as its own play button would while it is
 * here (`onPlay`), else a faint line; on a take being made it is only a line.
 */
export function OriginLine({
  like,
  playing = false,
  onPlay,
}: {
  like: LikeView
  playing?: boolean
  /** Plays or stops the source; absent when it cannot be played. */
  onPlay?: () => void
}) {
  if (!onPlay) return <span className="faint small">{likeLine(like)}</span>
  return (
    <button type="button" className="like-origin small" onClick={onPlay}>
      {playing ? '■' : '▶'} {likeLine(like)}
    </button>
  )
}
