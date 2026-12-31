import { useEffect, useRef } from 'react'
import { TAKE_COUNTS } from '../../../core/meshTakes'
import {
  CLOSENESS,
  CLOSENESS_LABEL,
  CLOSENESS_LINE,
  makeLikeLabel,
  moreLikeHeading,
  type Closeness,
} from '../../../core/moreLike'
import { off } from '../../off'

/** How close and how many, which stay as set while the page is open. */
export interface LikeChoice {
  closeness: Closeness
  count: number
}

/** "More like take 3", in the panel where Make pictures stands. */
export function LikePanel({
  n,
  choice,
  onChoice,
  earlier,
  why,
  estimate,
  onMake,
  onCancel,
}: {
  n: number
  choice: LikeChoice
  onChoice: (choice: LikeChoice) => void
  /** The take was made from earlier words than these. */
  earlier: boolean
  /** Why Make is off, if it is. */
  why: React.ReactNode
  estimate: (count: number) => string
  onMake: () => void
  onCancel: () => void
}) {
  const steps = useRef<HTMLDivElement>(null)
  const focusPicked = () =>
    steps.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus()
  useEffect(focusPicked, [n])
  const step = (by: number) => {
    const at = CLOSENESS.indexOf(choice.closeness)
    const next = CLOSENESS[(at + by + CLOSENESS.length) % CLOSENESS.length]!
    onChoice({ ...choice, closeness: next })
  }
  useEffect(() => {
    if (steps.current?.contains(document.activeElement)) focusPicked()
  }, [choice.closeness])
  return (
    <>
      <h2 className="section-title">{moreLikeHeading(n).replace('Take', 'take')}</h2>
      <span className="muted">How close</span>
      <div
        ref={steps}
        className="mesh-close"
        role="radiogroup"
        aria-label="How close"
        onKeyDown={(event) => {
          const by = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key]
          if (!by) return
          event.preventDefault()
          event.stopPropagation()
          step(by)
        }}
      >
        {CLOSENESS.map((closeness) => (
          <button
            key={closeness}
            type="button"
            role="radio"
            className="btn"
            aria-checked={closeness === choice.closeness}
            tabIndex={closeness === choice.closeness ? 0 : -1}
            onClick={() => onChoice({ ...choice, closeness })}
          >
            {CLOSENESS_LABEL[closeness]}
          </button>
        ))}
      </div>
      <span className="muted">{CLOSENESS_LINE[choice.closeness]}</span>
      {earlier && (
        <span className="muted">
          Take {n} was made from earlier words. These follow the words as they are now.
        </span>
      )}
      <div className="mesh-make">
        <select
          className="btn mesh-count"
          aria-label="Takes to make like it"
          value={choice.count}
          onChange={(event) => onChoice({ ...choice, count: Number(event.target.value) })}
        >
          {Array.from({ length: TAKE_COUNTS.picture.most }, (_, i) => i + 1).map((count) => (
            <option key={count} value={count}>
              {count === 1 ? '1 take' : `${count} takes`}
            </option>
          ))}
        </select>
        <button className="btn" type="button" onClick={onCancel}>
          Cancel
        </button>
        <button
          className="btn btn-primary"
          type="button"
          {...off(why ? 'Make is off; the reason is below.' : false)}
          onClick={onMake}
        >
          {makeLikeLabel(choice.count)}
        </button>
      </div>
      <span className="muted">{why || estimate(choice.count)}</span>
    </>
  )
}
