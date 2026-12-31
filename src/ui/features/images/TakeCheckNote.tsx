import { ActionFailedLine } from '../../components/ActionFailedLine'
import { useEffect, useRef } from 'react'
import type { ImageTakeView } from '../../../core/imageTakes'
import { checkFailedLine, findLine } from '../../../core/takeChecks'
import { useCheckImageTakeAgain, useWaveImageTake } from '../../api'
import { off } from '../../off'

/** What a button does while a change is on its way. */
const WAIT = 'Wait for the change that is on its way.'

/**
 * What the check found on a take, under its large picture: the note with its finds and Not a
 * problem, the faint lines for a take waiting, being checked or with nothing found, "You said this
 * take is fine." with Undo after Not a problem, and the red sentence with Check again when the
 * check failed. Nothing for a take with no check (the checking model is not on this computer).
 * Focus follows the button pressed: Not a problem to Undo and back.
 */
export function TakeCheckNote({ id, take }: { id: string; take: ImageTakeView }) {
  const wave = useWaveImageTake(id)
  const again = useCheckImageTakeAgain(id)
  const wave1 = useRef<HTMLButtonElement>(null)
  const undo = useRef<HTMLButtonElement>(null)
  /** Which button focus is on its way to, once the change has landed. */
  const goTo = useRef<'undo' | 'wave' | null>(null)
  /** Drops the focus move of a change that was refused or failed: nothing will flip to ask for it. */
  const clearUnlessDone = (answer: unknown) => {
    if (!(answer && typeof answer === 'object' && 'ok' in answer && answer.ok)) goTo.current = null
  }
  const check = take.check
  const waved = check?.state === 'found' && check.waved
  useEffect(() => {
    if (goTo.current === (waved ? 'undo' : 'wave')) {
      ;(waved ? undo : wave1).current?.focus()
      goTo.current = null
    }
  }, [waved])
  if (!check) return null
  if (check.state === 'waiting')
    return <p className="faint small take-check">Waiting to be checked.</p>
  if (check.state === 'checking') return <p className="faint small take-check">Checking…</p>
  if (check.state === 'no-card') {
    return (
      <p className="faint small take-check">
        Not checked yet. It will be checked once the NVIDIA card is found.
      </p>
    )
  }
  if (check.state === 'failed') {
    return (
      <div className="take-check take-check-failed">
        <span className="adopt-error" role="alert">
          {checkFailedLine(check.message)}
        </span>
        <button
          type="button"
          className="btn btn-small"
          {...off(again.isPending && WAIT)}
          onClick={() => again.mutate(take.n)}
        >
          Check again
        </button>
        <ActionFailedLine of={[again]} />
      </div>
    )
  }
  if (check.finds.length === 0) {
    return <p className="faint small take-check">The check found nothing.</p>
  }
  if (check.waved) {
    return (
      <>
        <p className="faint small take-check">
          You said this take is fine.{' '}
          <button
            type="button"
            ref={undo}
            className="patch-back"
            {...off(wave.isPending && WAIT)}
            onClick={() => {
              goTo.current = 'wave'
              wave.mutate({ n: take.n, waved: false }, { onSettled: clearUnlessDone })
            }}
          >
            Undo
          </button>
        </p>
        <ActionFailedLine of={[wave]} />
      </>
    )
  }
  return (
    <div className="take-check take-check-found">
      <p>
        <b>The check found</b>
      </p>
      <ul>
        {check.finds.map((find) => (
          <li key={find.kind}>{findLine(find)}</li>
        ))}
      </ul>
      <div className="take-check-actions">
        <button
          type="button"
          ref={wave1}
          className="btn btn-small"
          {...off(wave.isPending && WAIT)}
          onClick={() => {
            goTo.current = 'undo'
            wave.mutate({ n: take.n, waved: true }, { onSettled: clearUnlessDone })
          }}
        >
          Not a problem
        </button>
        <span className="faint small">The mark goes away for this take.</span>
      </div>
      <ActionFailedLine of={[wave]} />
    </div>
  )
}
