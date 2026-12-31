import { EditModelMenu } from './EditModelMenu'
import { CHOSEN_UNPATCHABLE } from '../../../core/chosenPicture'
import { EDIT_SETUP_LINE, editModel, type EditModelId } from '../../../core/imageModels'
import { likeRemakeKlein, likeRemakeNone } from '../../../core/imagePatchLike'
import { useEffect, useRef, useState } from 'react'
import {
  paintedEarlierOf,
  planRemake,
  remakeCovered,
  tieOf,
  type ImagePatchesView,
  MAX_PATCH_TAKES_AT_ONCE,
} from '../../../core/imagePatches'
import type { ImageRow, PatchRow } from '../../../core/images'
import type { PatchArea } from '../../../core/imagePatches'
import {
  notStartedLine,
  StudioStopped,
  useClearedStoppedLine,
  useCloseRemake,
  useRemakePatches,
  useStopRemake,
} from '../../api'
import { ActionFailed } from '../../studioStopped'
import { off } from '../../off'
import { modelMissingWhy, WAIT_FOR_CHANGE } from '../../imagesText'
import { useImageBusy } from './ImageBusy'
import { useStopFocus } from '../../components/useStopFocus'
import {
  bothSentence,
  keepLabel,
  leftOutLine,
  paintedSentence,
  REMAKE_USES,
  remakeProgress,
  remakeSentence,
  remakeSummary,
  waitingSentence,
} from '../../remakeText'

/** The id of a patch's row button, where focus goes after Close. */
export const patchRowId = (id: string) => `game-patch-row-${id}`

/** What a Stop or Close of the press says when it reached no studio or a file failed it. */
function StoppedLine({ error }: { error: Error | null }) {
  if (!(error instanceof StudioStopped || error instanceof ActionFailed)) return null
  return (
    <span className="adopt-error" role="alert">
      {error.message}
    </span>
  )
}

/**
 * The line under "Patches the game asks for": one press that remakes every patch marked "Make
 * again" that has no takes on the take in the game (1 to 10 each), the progress of that press with
 * Stop, then its summary until Close. Nothing is chosen by it and nothing reaches the game.
 */
export function RemakeLine({
  row,
  view,
  marks,
  model,
  onModel,
  onOpen,
  keeping,
  onKeep,
}: {
  row: ImageRow
  view: ImagePatchesView
  /** The marks the person drew, by patch id. */
  marks: Record<string, PatchArea>
  /** The model the press makes its takes with, picked in its own menu (the page keeps the pick). */
  model: EditModelId
  onModel: (model: EditModelId) => void
  /** Opens a patch's row and scrolls to it. */
  onOpen: (id: string) => void
  /** A Keep is being saved. */
  keeping: boolean
  /** Keeps these patches, painted on an earlier take, as they are. */
  onKeep: (ids: string[]) => void
}) {
  const [count, setCount] = useState(2)
  const put = useImageBusy()
  // The red line when the press started nothing, null when none shows.
  const [failed, setFailed] = useState<string | null>(null)
  useClearedStoppedLine(failed, () => setFailed(null))
  const [land, setLand] = useState<'stop' | 'close' | null>(null)
  const make = useRemakePatches(row.id)
  const stop = useStopRemake(row.id)
  const close = useCloseRemake(row.id)
  const stopButton = useRef<HTMLButtonElement>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  const press = view.remake.press
  const stopFocus = useStopFocus(press?.running ?? false, () => setLand('close'))
  useEffect(() => {
    // A press that ended before its Stop was ever shown leaves nothing to focus.
    if (land === 'stop' && press && !press.running) {
      setLand(null)
      return
    }
    if (land === 'stop') stopButton.current?.focus()
    if (land === 'close') closeButton.current?.focus()
    if (land && (land === 'stop' ? stopButton.current : closeButton.current)) setLand(null)
  })

  if (press) {
    const titles = new Map(row.patches.map((p) => [p.id, p.title]))
    // Keyed, so that no button of the press becomes Keep, focus and all, when the press is gone.
    if (press.running) {
      return (
        <div key="press" className="remake">
          <div className="remake-line">
            <span className="remake-grow" role="status">
              {remakeProgress(
                press.total,
                press.ids.length,
                press.left,
                press.model,
                press.alsoKlein,
              )}
            </span>
            <button
              ref={stopButton}
              className="btn"
              type="button"
              {...off(stop.isPending && WAIT_FOR_CHANGE)}
              {...stopFocus}
              onClick={() => stop.mutate()}
            >
              Stop
            </button>
            <StoppedLine error={stop.error} />
          </div>
        </div>
      )
    }
    const said = remakeSummary({ ...press, patches: press.ids.length })
    return (
      <div key="press" className="remake">
        <div className="remake-line">
          <span className="remake-grow" role="status">
            {said.lead}
            {said.failed && (
              <>
                {' '}
                {said.failed.before}
                {press.failed.map((id, i) => (
                  <span key={id}>
                    {i > 0 && ', '}
                    <button type="button" className="link-button" onClick={() => onOpen(id)}>
                      {titles.get(id) ?? id}
                    </button>
                  </span>
                ))}
                {said.failed.after(press.failed.length)}
              </>
            )}
          </span>
          <button
            ref={closeButton}
            className="btn"
            type="button"
            {...off(close.isPending && WAIT_FOR_CHANGE)}
            onClick={() =>
              close.mutate(undefined, {
                onSuccess: () => {
                  // The first row the press made takes for, else the first it tried.
                  const first =
                    press.ids.find((id) => view.patches.find((p) => p.id === id)?.takes.length) ??
                    press.ids[0]
                  if (first) document.getElementById(patchRowId(first))?.focus()
                },
              })
            }
          >
            Close
          </button>
          <StoppedLine error={close.error} />
        </div>
      </div>
    )
  }

  const covered: PatchRow[] = remakeCovered(row, view.patches)
  // Each patch goes by its own image: with no picture it gets no takes, else klein paints it.
  const likeOf = (id: string) => view.patches.find((p) => p.id === id)?.like
  const lacking = covered.filter((p) => likeOf(p.id) && likeOf(p.id)!.state !== 'ready')
  const usable = covered.filter((p) => !lacking.includes(p))
  const earlier = paintedEarlierOf(row)
  // Nothing is covered without a known take in the game.
  const inGame = row.chosen.known ? row.chosen.take : null
  if (inGame === null) return null
  /** Keep for those of `painted`; `mixed` when the line also covers patches not in the game. */
  const keepButton = (painted: readonly PatchRow[], mixed: boolean) => (
    <button
      className="btn"
      type="button"
      data-keep=""
      {...off(put, keeping && WAIT_FOR_CHANGE)}
      onClick={() => onKeep(painted.map((p) => p.id))}
    >
      {keepLabel(
        painted.map((p) => p.paintedEarlier!),
        mixed,
      )}
    </button>
  )
  if (covered.length === 0) {
    if (earlier.length === 0) return null
    return (
      <div className="remake">
        <div className="remake-line">
          <span className="remake-grow">
            {waitingSentence(earlier.map((p) => p.paintedEarlier!))}
          </span>
          {keepButton(earlier, false)}
        </div>
      </div>
    )
  }
  // Those the press would remake that are in the game, painted on an earlier take.
  const painted = covered.filter((p) => earlier.includes(p))
  const none = lacking.map((p) => likeRemakeNone(p.title))
  const mixed = painted.length < covered.length
  const picture = view.chosen.known ? view.chosen.take : null
  const plan = picture
    ? planRemake(
        usable.map((patch) => ({
          id: patch.id,
          title: patch.title,
          mark: marks[patch.id] ?? null,
          tie: tieOf(row, patch),
          earlier: view.remake.earlier[patch.id] ?? null,
        })),
        row,
        picture,
      )
    : { make: usable.map((p) => ({ id: p.id, title: p.title })), leftOut: [] }
  // The models the press makes takes with: klein for a patch with a picture, else the pick.
  const needed = plan.make.map((p): EditModelId => (likeOf(p.id) ? 'klein' : model))
  const absent = needed.find((id) => view.models[id] !== 'whole')
  const modelHere = absent === undefined
  const kleinLines =
    model === 'klein'
      ? []
      : plan.make.filter((p) => likeOf(p.id)).map((p) => likeRemakeKlein(p.title))
  const likeLines = [...kleinLines, ...none].map((line) => (
    <span className="faint small" key={line}>
      {line}
    </span>
  ))
  const blocked = view.chosenLost ? CHOSEN_UNPATCHABLE : view.maker.ok ? null : view.maker.message
  // A PC's card is told in the box above the patches, and turns the menus off too.
  const boxed = !view.maker.ok && view.maker.box ? view.maker.message : null
  const left = leftOutLine(
    plan.leftOut.map((p) => p.title),
    plan.make.length === 0,
  )
  if (plan.make.length === 0 && (plan.leftOut.length > 0 || lacking.length > 0)) {
    const leftLine = plan.leftOut.length > 0 ? left : ''
    if (painted.length === 0) {
      return (
        <div className="remake-leftout">
          {leftLine && <p className="muted">{leftLine}</p>}
          {likeLines}
        </div>
      )
    }
    return (
      <div className="remake">
        <div className="remake-line">
          <span className="remake-grow">
            {paintedSentence(
              painted.length,
              painted.map((p) => p.paintedEarlier!),
            )}
          </span>
          {keepButton(painted, false)}
        </div>
        {leftLine && <span className="faint small">{leftLine}</span>}
        {likeLines}
      </div>
    )
  }
  const made = painted.filter((p) => plan.make.some((m) => m.id === p.id))
  const froms = made.map((p) => p.paintedEarlier!)
  const sentence =
    made.length === 0
      ? remakeSentence(plan.make.length, inGame)
      : made.length === plan.make.length
        ? paintedSentence(made.length, froms)
        : bothSentence(plan.make.length - made.length, froms, inGame)
  const remake = () => {
    setFailed(null)
    stop.reset()
    close.reset()
    make.mutate(
      { count, marks, model },
      {
        onSuccess: (answer) =>
          answer.ok ? setLand('stop') : setFailed(notStartedLine(answer.message)),
        onError: (error) => setFailed(notStartedLine(error)),
      },
    )
  }
  return (
    <div className="remake">
      <div className="remake-line">
        <span className="remake-grow">{sentence}</span>
        <EditModelMenu
          value={model}
          onChange={onModel}
          downloads={view.models}
          hidden={view.hidden}
          failed={view.remake.failedModels}
          label="Model for the new takes of each patch"
          why={put ?? boxed}
        />
        <select
          className="takes-count"
          aria-label="Takes of each patch"
          value={count}
          {...off(put, boxed !== null && boxed)}
          onChange={(event) => setCount(Number(event.target.value))}
        >
          {Array.from({ length: MAX_PATCH_TAKES_AT_ONCE }, (_, i) => i + 1).map((n) => (
            <option key={n} value={n}>
              {n} {n === 1 ? 'take' : 'takes'} each
            </option>
          ))}
        </select>
        <button
          className="btn btn-primary"
          type="button"
          data-remake=""
          {...off(
            put,
            blocked,
            absent !== undefined && modelMissingWhy(editModel(absent).name),
            make.isPending && WAIT_FOR_CHANGE,
          )}
          onClick={remake}
        >
          Remake patches on this take
        </button>
        {painted.length > 0 && keepButton(painted, mixed)}
      </div>
      {blocked && blocked !== boxed && <span className="muted small">{blocked}</span>}
      {!modelHere && boxed === null && <span className="faint small">{EDIT_SETUP_LINE}</span>}
      <span className="faint small">{REMAKE_USES}</span>
      {plan.leftOut.length > 0 && <span className="faint small">{left}</span>}
      {likeLines}
      {failed && (
        <span className="adopt-error" role="alert">
          {failed}
        </span>
      )}
    </div>
  )
}
