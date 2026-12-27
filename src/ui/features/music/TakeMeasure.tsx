import { ActionFailedLine } from '../../components/ActionFailedLine'
import { useEffect, useRef } from 'react'
import { measureFailedLine } from '../../../core/musicMeasure'
import type { TakeView } from '../../../core/musicTake'
import { useMeasureMusicTakeAgain, useWaveMusicTake } from '../../api'
import { off } from '../../off'
import type { TakeOrder } from '../../takeOrder'

/** What a button does while a change is on its way. */
const WAIT = 'Wait for the change that is on its way.'

/** One amber chip per mark of a take's measuring, in its heading; none for a take that fits, is not measured or was waved away. */
export function MeasureChips({ take }: { take: TakeView }) {
  const measure = take.measure
  if (measure?.state !== 'measured') return null
  return (
    <>
      {measure.chips.map((chip) => (
        <span key={chip} className="chip chip-warn">
          {chip}
        </span>
      ))}
    </>
  )
}

/**
 * What was measured of a take, under its model name: the facts line for a measured take, with Not a
 * problem for a marked one (and "You said this take is fine." with Undo after it), a faint line for
 * a take waiting or being measured, and the red sentence with Measure again when it failed. Nothing
 * for a take with no measuring (the tools are not on this computer). Focus follows the button
 * pressed: Not a problem to Undo and back.
 */
export function TakeMeasureNote({ trackId, take }: { trackId: string; take: TakeView }) {
  const wave = useWaveMusicTake(trackId)
  const again = useMeasureMusicTakeAgain(trackId)
  const waveButton = useRef<HTMLButtonElement>(null)
  const undoButton = useRef<HTMLButtonElement>(null)
  /** Which button focus is on its way to, once the change has landed. */
  const goTo = useRef<'undo' | 'wave' | null>(null)
  /** Drops the focus move of a change that was refused or failed: nothing will flip to ask for it. */
  const clearUnlessDone = (answer: unknown) => {
    if (!(answer && typeof answer === 'object' && 'ok' in answer && answer.ok)) goTo.current = null
  }
  const measure = take.measure
  const waved = measure?.state === 'measured' && measure.waved
  useEffect(() => {
    if (goTo.current === (waved ? 'undo' : 'wave')) {
      ;(waved ? undoButton : waveButton).current?.focus()
      goTo.current = null
    }
  }, [waved])
  if (!measure) return null
  if (measure.state === 'waiting') {
    return <p className="faint small take-measure">Waiting to be measured.</p>
  }
  if (measure.state === 'measuring') return <p className="faint small take-measure">Measuring…</p>
  if (measure.state === 'failed') {
    return (
      <div className="take-measure take-measure-failed">
        <span className="adopt-error" role="alert">
          {measureFailedLine(measure.message)}
        </span>
        <button
          type="button"
          className="btn btn-small"
          {...off(again.isPending && WAIT)}
          onClick={() => again.mutate(take.file)}
        >
          Measure again
        </button>
        <ActionFailedLine errors={[again.error]} />
      </div>
    )
  }
  return (
    <div className="take-measure">
      <p className="faint small">{measure.facts}</p>
      <ActionFailedLine errors={[wave.error]} />
      {measure.waved ? (
        <p className="faint small">
          You said this take is fine.{' '}
          <button
            type="button"
            ref={undoButton}
            className="patch-back"
            {...off(wave.isPending && WAIT)}
            onClick={() => {
              goTo.current = 'wave'
              wave.mutate({ file: take.file, waved: false }, { onSettled: clearUnlessDone })
            }}
          >
            Undo
          </button>
        </p>
      ) : (
        measure.marked && (
          <div className="take-measure-actions">
            <button
              type="button"
              ref={waveButton}
              className="btn btn-small"
              {...off(wave.isPending && WAIT)}
              onClick={() => {
                goTo.current = 'undo'
                wave.mutate({ file: take.file, waved: true }, { onSettled: clearUnlessDone })
              }}
            >
              Not a problem
            </button>
            <span className="faint small">The marks go away for this take.</span>
          </div>
        )
      )}
    </div>
  )
}

/** "Order" and the two-part switch By number | Best fit first, at the right of the Takes heading. */
export function OrderSwitch({
  order,
  onChange,
}: {
  order: TakeOrder
  onChange: (order: TakeOrder) => void
}) {
  return (
    <div className="takes-order" role="group" aria-label="Order">
      <span className="faint small" aria-hidden="true">
        Order
      </span>
      <span className="setting-seg">
        <button type="button" aria-pressed={order === 'number'} onClick={() => onChange('number')}>
          By number
        </button>
        <button type="button" aria-pressed={order === 'fit'} onClick={() => onChange('fit')}>
          Best fit first
        </button>
      </span>
    </div>
  )
}
