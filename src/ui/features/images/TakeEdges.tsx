import { useRef, useState } from 'react'
import type { ImageTakeView } from '../../../core/imageTakes'
import { useSetImageEdges } from '../../api'
import { edgesButton, edgesCaption, refusal } from '../../imagesText'
import { off } from '../../off'
import { gameWindow } from '../../patchGameSpace'
import type { Showing } from './TakePicture'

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
 * The press for the take shown, held by whoever shows both its picture and its caption. What is on
 * the way or failed belongs to the take pressed, not to another one compared meanwhile.
 */
export function useEdgesPress(id: string, take: ImageTakeView): EdgesPress {
  const set = useSetImageEdges(id)
  const [failed, setFailed] = useState<{ n: number; message: string } | null>(null)
  return {
    pending: set.isPending && set.variables?.n === take.n,
    failure: failed?.n === take.n ? failed.message : null,
    press: (done) => {
      const n = take.n
      setFailed(null)
      set.mutate(
        { n, kept: take.edges?.state === 'cut' },
        {
          onSuccess: (answer) => {
            const message = refusal(answer)
            setFailed(message ? { n, message } : null)
          },
          onSettled: done,
        },
      )
    },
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
}: {
  take: ImageTakeView
  text: string
  showing: Showing
  edges: EdgesPress
}) {
  const button = useRef<HTMLButtonElement>(null)
  const edges = take.edges!
  return (
    <div className="image-take-caption">
      <span className="faint small">
        {text ? `${text} · ` : ''}
        {edgesCaption(edges.state, showing)}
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
  const w = gameWindow(take, game, take.edges.window)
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
