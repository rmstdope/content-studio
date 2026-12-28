import { useRef } from 'react'
import { ActionFailed } from '../../studioStopped'
import type { ImageTakeView } from '../../../core/imageTakes'
import { useImageEdgesPresses, useSetImageEdges } from '../../api'
import { edgesButton, refusal } from '../../imagesText'
import { off } from '../../off'
import { gameWindow } from '../../../core/imagePixels'
import type { Showing } from './TakePicture'
import { edgesCaption, type Standing } from '../../../core/pictureStanding'

/** What the button does while the game's version is made again. */
const WAIT = 'Wait for the change that is on its way.'

/** A press on the button that keeps a take's worn edges or cuts them off, as it stands. */
export interface EdgesPress {
  /** The game's version is being made again. */
  pending: boolean
  /** Why the last press could not be carried out, or null. */
  failure: string | null
  /** Keeps the edges of a cut take, or cuts kept ones off; `done` runs once it is answered. */
  press: (done: () => void) => void
}

/**
 * The press for the take shown, for whoever shows both its picture and its caption. What is on the
 * way or failed belongs to the take pressed, not to another one compared or pressed meanwhile.
 */
export function useEdgesPress(id: string, take: ImageTakeView): EdgesPress {
  const set = useSetImageEdges(id)
  const last = useImageEdgesPresses(id)(take.n)
  return {
    pending: last?.pending ?? false,
    failure:
      last?.error instanceof ActionFailed
        ? last.error.message
        : last?.answer
          ? refusal(last.answer)
          : null,
    press: (done) =>
      set.mutate({ n: take.n, kept: take.edges?.state === 'cut' }, { onSettled: done }),
  }
}

/**
 * The line under a take's picture: `text` (its size, already worded), then, for a take with a
 * worn rim, what became of the rim and the button that keeps it or cuts it off again. The button
 * changes its words in place, so focus stays on it; a press that could not be carried out leaves
 * the take as it was and says why in red.
 */
export function TakeCaption(props: {
  take: ImageTakeView
  text: string
  showing: Showing
  edges: EdgesPress
  row: Standing
}) {
  // The model's picture of a take whose edges were kept shows its size alone: there is no cut to show.
  const shown =
    props.take.edges && !(props.showing === 'model' && props.take.edges.state === 'kept')
  return shown ? <EdgesCaption {...props} /> : <span className="faint small">{props.text}</span>
}

/** The caption of a take with a worn rim. */
function EdgesCaption({
  take,
  text,
  showing,
  edges: { pending, failure, press },
  row,
}: {
  take: ImageTakeView
  text: string
  showing: Showing
  edges: EdgesPress
  row: Standing
}) {
  const button = useRef<HTMLButtonElement>(null)
  const edges = take.edges!
  return (
    <div className="image-take-caption">
      <span className="faint small">
        {text ? `${text} · ` : ''}
        {edgesCaption(row, edges.state, showing)}
      </span>
      <button
        type="button"
        ref={button}
        className="btn btn-small"
        {...off(pending && WAIT)}
        onClick={() => press(() => button.current?.focus())}
      >
        {edgesButton(edges.state)}
      </button>
      {failure && (
        <span className="adopt-error" role="alert">
          {failure}
        </span>
      )}
    </div>
  )
}

/**
 * The model's picture of a take whose edges are cut, with a dashed line where the game's edge is
 * and the outside dimmed. Any other take's picture is shown as it is.
 */
export function GameEdge({
  take,
  game,
  children,
}: {
  take: ImageTakeView
  game: { width: number; height: number }
  children: React.ReactNode
}) {
  if (take.edges?.state !== 'cut') return <>{children}</>
  const w = gameWindow({ ...take, trim: take.edges.window }, game)
  const pct = (n: number, of: number) => `${(n / of) * 100}%`
  return (
    <div className="image-edge-frame" style={{ maxWidth: take.width }}>
      {children}
      <div
        className="image-edge-line"
        data-testid="game-edge"
        style={{
          left: pct(w.x, take.width),
          top: pct(w.y, take.height),
          width: pct(w.width, take.width),
          height: pct(w.height, take.height),
        }}
      />
    </div>
  )
}
