import { useFollowsLooked } from './useFollowsLooked'
import { CHOSEN_UNPATCHABLE } from '../../../core/chosenPicture'
import { fieldOwnsKeys, useDocumentKeys, usePendingFocus } from './useWorkbenchKeys'
import { useImageBusy } from './ImageBusy'
import { WholeMarkLink } from './WholeMarkLink'
import { useDropAtOnce } from './useDropAtOnce'
import { DropFailedLine } from './DropFailedLine'
import { useWorkbenchMark } from './useWorkbenchMark'
import { wholeKeyText } from '../../wholeMark'
import { useAfterSaved } from '../../useAfterSaved'
import { useJobOpen } from './ImageJobTabs'
import { FitPicture } from './FitPicture'
import { isFullScreenKey, questionOpen } from './useFullScreenLook'
import { patchTakeSource, takeSource } from './patchPictures'
import type { FullSpot } from './patchFull'
import { ChangeBadge, ChangeNote } from './MarkTag'
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import {
  checkPatchArea,
  markFromArea,
  onTopQuestion,
  type ImagePatchesView,
  type PatchTie,
  type SetAsideAsk,
  type PatchArea,
  type PatchMakingView,
  type PatchTakeView,
  type PatchWorkView,
  MAX_PATCH_TAKES_AT_ONCE,
} from '../../../core/imagePatches'
import { isJpegPicture, type ImageRow } from '../../../core/images'
import { EDIT_SETUP_LINE, editModel, type EditModelId } from '../../../core/imageModels'
import { EditModelMenu } from './EditModelMenu'
import { likeCardText, MOVED_FROM_WORDS_ONLY } from '../../../core/imagePatchLike'
import { LookingLike } from './LikeLine'
import { likeMakeOff } from '../../../core/pictureStanding'
import { rightAfterDrop, stepRight } from '../../../core/imageTakes'
import {
  useChoosePatchTake,
  useDropPatchTake,
  useImageTakes,
  useMakePatchTakes,
  useSavingImagePatchLike,
  useMarkPatchTakeSeen,
  useStopPatchTakes,
  useUnchoosePatchTake,
} from '../../api'
import { Confirm } from '../../components/Confirm'
import { useFocusWhenClosed } from '../../components/useFocusWhenClosed'
import { off } from '../../off'
import { sameArea } from '../../imagePatchArea'
import {
  gameCaption,
  areaNoPlaceText,
  backToAreaText,
  BRINGING_WHY,
  makeTakesText,
  STYLE_BROKEN_WHY,
  IMAGE_TAKE_UNKNOWN,
  modelCaption,
  chosenTakeLabel,
  onTopCaption,
  onTopQuestionDim,
  onTopQuestionLead,
  onTopTake,
  setAsideTitle,
  modelMissingWhy,
  patchMakeWhy,
  patchMenuWhy,
  WAIT_FOR_CHANGE,
  markedFromAreaText,
  MARK_WHOLE_ALONE,
  MARK_WHOLE_LINK,
  PATCH_WHOLE,
  patchMarkHint,
  TIED_WHOLE,
  refusal,
  takeCountText,
} from '../../imagesText'
import { gameSpace, modelSpace, type PatchSpace } from '../../patchGameSpace'
import { gameWaitText } from './TakePicture'
import { otherShape } from '../../gameLook'
import { GameWait } from './GameLook'
import { failureLine, progressOf } from '../../musicTakesText'
import { imageTimeLeftText } from '../../imageTakesText'
import { closeUp, closeUpBox, closeUpLayer } from '../../patchCloseUp'

/** The keys a patch hears when focus is inside it. */
const PATCH_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'c', 'd', 's'])

/**
 * What the game asks of a patch that lies on top of another (as-evwv): the patches underneath it,
 * bottom first, each with its chosen take, laid over the image's take in every picture; the line
 * the open patch shows; or why no takes can be made, with the box that stands in for the picture.
 */
export type PatchStack =
  | { kind: 'problem'; text: string; empty: string }
  | { kind: 'none'; text: string; empty: string }
  | { kind: 'on'; under: { id: string; title: string; n: number }[] }

/** Where the pictures of a patch are, as the large view and the close-ups draw them. */
interface Sources {
  /** The image's chosen take; null when its game picture was made for another shape. */
  base: string | null
  /** The chosen takes of the patches underneath, bottom first, laid over it. */
  lower: string[]
  /** A take of the patch laid over it; null while there is no picture of it to lay. */
  patch: (n: number, look: PatchTakeView['look']) => string | null
}

/** A close-up of a take: the image's take with the patch take laid over it, only the area joined with what the take keeps, and a little around it. */
function CloseUp({
  sources,
  space,
  look,
  n,
  area,
  kept,
}: {
  sources: Sources
  /** The picture it is cut from. */
  space: PatchSpace
  /** The state of the patch take's game version when the game's version is shown; ready otherwise. */
  look: PatchTakeView['look']
  /** The patch take laid over the picture; none shows the picture alone (a take still to be made). */
  n: number | null
  area: PatchArea
  /** The box round what the take keeps, in the model's pixels; none frames the area alone. */
  kept: PatchArea | null
}) {
  const crop = closeUp(space.place(area), space, kept && space.place(kept))
  const layer = closeUpLayer(crop, space)
  const over = n === null ? null : sources.patch(n, look)
  if (sources.base === null || (n !== null && over === null)) {
    return <span className="patch-closeup patch-closeup-empty" style={closeUpBox(crop)} />
  }
  return (
    <span className="patch-closeup" style={closeUpBox(crop)}>
      <img
        src={sources.base}
        style={{ ...layer, imageRendering: 'pixelated' }}
        alt=""
        draggable={false}
      />
      {sources.lower.map((src) => (
        <img
          key={src}
          src={src}
          style={{ ...layer, imageRendering: 'pixelated' }}
          alt=""
          draggable={false}
        />
      ))}
      {over && (
        <img
          src={over}
          style={{ ...layer, imageRendering: 'pixelated' }}
          alt=""
          draggable={false}
        />
      )}
    </span>
  )
}

/** A take waiting or being made, in the grid: its place, its time and a progress bar. */
function MakingThumb({
  making,
  space,
  imageId,
  patchId,
}: {
  making: PatchMakingView
  space: PatchSpace
  imageId: string
  patchId: string
}) {
  const crop = closeUp(space.place(making.area), space)
  return (
    <div className="patch-thumb patch-thumb-making">
      <span className="patch-closeup patch-closeup-empty" style={closeUpBox(crop)} />
      <span className="patch-thumb-label">
        <span className="grow">Take {making.n}</span>
      </span>
      <span className="faint small patch-thumb-model">{editModel(making.model).short}</span>
      {making.like && (
        <span className="faint small patch-thumb-model">{likeCardText(making.like.title)}</span>
      )}
      <span className="faint small">{imageTimeLeftText(making)}</span>
      <div
        className="bar"
        role="progressbar"
        aria-label={`Take ${making.n} of ${patchId} on ${imageId}`}
      >
        <i style={{ width: `${Math.round(progressOf(making) * 100)}%` }} />
      </div>
    </div>
  )
}

/**
 * An open patch: the image's chosen take as one large picture to mark and to lay the patch's
 * takes over, and beside it the patch's words, Make controls and takes. The mark is the page's,
 * kept by the caller so that it outlives closing the row. Without a picture to patch it is only
 * the words and a line saying why.
 */
export function PatchWorkbench({
  imageId,
  patchId,
  title,
  view,
  work,
  words,
  saveWords,
  mark,
  onMark,
  onBackToArea,
  tie,
  imageSize,
  game,
  onGame,
  model,
  onModel,
  stack,
  imageRow,
  titleOf,
  arrive,
  onArrived,
  onFull,
}: {
  /** Where full screen left this patch: the take to look at, and the patch on or off. */
  arrive: FullSpot | null
  onArrived: () => void
  /** F was pressed where there is a picture to show. */
  onFull: (spot: { n: number | null; on: boolean }) => void
  imageId: string
  patchId: string
  /** The patch's title, as the game names it. */
  title: string
  /** What the patch lies on top of; null for a patch straight on the image. */
  stack: PatchStack | null
  /** The image's takes and patches, for the question on a patch others lie on. */
  imageRow: Pick<
    ImageRow,
    'chosen' | 'patches' | 'gameFile' | 'place' | 'look' | 'laidOn' | 'looksOld'
  >
  /** The title of a patch of the image by id. */
  titleOf: (id: string) => string
  view: ImagePatchesView
  work: PatchWorkView
  /** The patch's field of words. */
  words: ReactNode
  /** Sees the field of words saved: whether it was, or null with nothing to save. */
  saveWords: () => Promise<boolean> | null
  /** The mark the person made their own; none starts the patch from its named area, if it has one. */
  mark: PatchArea | null
  onMark: (area: PatchArea) => void
  /** Gives the mark back to the named area. */
  onBackToArea: () => void
  tie: PatchTie | null
  /** The image's size, the pixels its named areas are in. */
  imageSize: { width: number; height: number }
  /** Whether the game's version is shown (the box "What the game gets"), kept by the page. */
  game: boolean
  onGame: (on: boolean) => void
  /** The model new takes are made with, picked in the menu (the page keeps the pick). */
  model: EditModelId
  onModel: (model: EditModelId) => void
}) {
  // While a fine-tune is being put in the game, nothing that would be lost can be done.
  const put = useImageBusy()
  const make = useMakePatchTakes(imageId, patchId)
  const stop = useStopPatchTakes(imageId, patchId)
  const choose = useChoosePatchTake(imageId, patchId)
  const { mutateAsync: sendDrop } = useDropPatchTake(imageId, patchId)
  const dropping = useDropAtOnce(imageId, patchId, sendDrop)
  const unchoose = useUnchoosePatchTake(imageId, patchId)
  const seen = useMarkPatchTakeSeen(imageId, patchId)
  const jobOpen = useJobOpen()
  const [looking, setLooking] = useState<number | null>(arrive?.n ?? null)
  const [showing, setShowing] = useState(arrive?.on ?? true)
  const [count, setCount] = useState(2)
  const [asking, setAsking] = useState(false)
  // The question on a patch that others lie on top of, before it changes its chosen take.
  const [onTop, setOnTop] = useState<SetAsideAsk | null>(null)
  const focusOn = usePendingFocus<number | 'heading' | 'marked'>((want) => {
    if (want === 'heading') return heading.current
    if (typeof want === 'number') return thumbs.current.get(want)
    // After the whole picture is marked: the way back to the named area, else Make, else the heading.
    const make = makeButton.current
    return (
      backButton.current ??
      (make && make.getAttribute('aria-disabled') !== 'true' ? make : heading.current)
    )
  })
  const { waiting: waitingForWords, afterSaved: afterWordsSaved } = useAfterSaved(saveWords)
  // Focus goes to Make once a stopped press has left it free again.
  const [landOnMake, setLandOnMake] = useState(false)
  const asked = useRef(new Set<number>())
  // A choice asked for by a key and not yet settled: a second press waits for it.
  const changing = useRef(false)
  const lookedNow = useRef<number | null>(null)
  const heading = useRef<HTMLSpanElement>(null)
  const gameBox = useRef<HTMLInputElement>(null)
  const unchooseButton = useRef<HTMLButtonElement>(null)
  const makeButton = useRef<HTMLButtonElement>(null)
  const backButton = useRef<HTMLButtonElement>(null)
  const markOn = useWorkbenchMark()
  // The takes say which game pictures of the image's own were made for another shape.
  const takesView = useImageTakes(imageId)
  // The patch's keys are heard anywhere on the page, but only while this tab is the open one.
  const pageKeys = useDocumentKeys(jobOpen)
  const thumbs = useRef(new Map<number, HTMLButtonElement>())
  const refocusUnchoose = useFocusWhenClosed(asking, unchooseButton)
  // A Make before the pick is saved would paint from what the patch looked like before. Like every
  // hook, it stays above the return for a picture not yet there, or the page blanks.
  const likeSaving = useSavingImagePatchLike(imageId, patchId)

  const { lookError } = view
  const take = view.chosen.known ? view.chosen.take : null
  const { making, failed } = work
  // A dropped take is off the page from the press, before the studio has answered.
  const takes = work.takes.filter((t) => !dropping.hidden(t.n))
  // The patch's chosen take on the take in the game; the workbench below is drawn only while that
  // take is known.
  const chosenN = work.chosen.known ? work.chosen.take : null
  const strip = takes.map((t) => t.n)
  const fallback = (takes.find((t) => t.n === chosenN) ?? takes.at(-1))?.n ?? null
  const lookingAt = looking !== null && strip.includes(looking) ? looking : fallback
  const shown = takes.find((t) => t.n === lookingAt) ?? null

  // Looking stays where it is put: it is pinned to the first take there is, and moves only when
  // its take leaves the grid.
  useEffect(() => {
    if (lookingAt !== looking) setLooking(lookingAt)
  })
  useEffect(() => {
    if (!arrive) return
    setLooking(arrive.n)
    setShowing(arrive.on)
    onArrived()
  }, [arrive]) // eslint-disable-line react-hooks/exhaustive-deps
  // A take laid over the picture once is no longer "new".
  useEffect(() => {
    if (jobOpen && shown?.isNew && !asked.current.has(shown.n)) {
      asked.current.add(shown.n)
      seen.mutate(shown.n)
    }
  })
  // The grid scrolls on its own: the take looked at is kept in view as ← and → step.
  useFollowsLooked(thumbs, lookingAt)
  useEffect(() => {
    if (landOnMake && work.making.length === 0) {
      makeButton.current?.focus()
      setLandOnMake(false)
    }
  })

  pageKeys.current = () => {}
  if (!take) {
    return (
      <>
        <h3 className="patch-title">{title}</h3>
        {words}
        <span className="muted small">
          {view.chosenLost
            ? CHOSEN_UNPATCHABLE
            : !view.chosen.known
              ? IMAGE_TAKE_UNKNOWN
              : 'Choose a take of the image first. Patches are painted onto the take the game shows.'}
        </span>
      </>
    )
  }

  const space = game ? gameSpace(take, view.game) : modelSpace(take)
  // An old game picture of another shape is not shown, on the stage or in a close-up: a mark would
  // lie beside what it is drawn on.
  const imageTake =
    takesView.data && 'takes' in takesView.data
      ? takesView.data.takes.find((t) => t.n === take.n)
      : undefined
  const baseGone = game ? otherShape(imageTake) : null
  // Until the takes have answered, it is not known whether the picture is of the shape listed now.
  const baseUnknown = game && takesView.isPending
  // The same for the patches underneath, which are laid over it.
  const lowerGone =
    game && stack?.kind === 'on'
      ? stack.under
          .map((u) =>
            otherShape(view.patches.find((p) => p.id === u.id)?.takes.find((t) => t.n === u.n)),
          )
          .find(Boolean)
      : null
  const sources: Sources = {
    base:
      game && (baseUnknown || baseGone || lowerGone)
        ? null
        : takeSource(imageId, take.n, game, {
            lookKey: imageRow.look.key,
            take: imageTake,
            row: imageRow,
          }),
    lower:
      stack?.kind === 'on'
        ? stack.under.map((u) => {
            const under = view.patches.find((p) => p.id === u.id)?.takes.find((t) => t.n === u.n)
            return patchTakeSource(imageId, u.id, u.n, game, {
              lookKey: view.lookKey,
              take: under,
            })
          })
        : [],
    patch: (n, look) =>
      game &&
      (look === 'bringing' || look === 'missing' || otherShape(takes.find((t) => t.n === n)))
        ? null
        : patchTakeSource(imageId, patchId, n, game, {
            lookKey: view.lookKey,
            take: takes.find((t) => t.n === n),
          }),
  }
  // A mark that is not the person's own starts from the named area, so it follows the area.
  const fromArea = tie?.box ? markFromArea(tie.box, imageSize, take) : null
  const own = mark && !checkPatchArea(mark, take) ? mark : null
  const marked = own ?? fromArea
  const atArea = marked !== null && fromArea !== null && sameArea(marked, fromArea)
  const busy = making.length > 0
  const hasTakes = takes.length > 0 || busy
  // A picture to look like is painted by klein alone: the menu moves there, the pick is kept.
  const like = work.like
  const used: EditModelId = like ? 'klein' : model
  const moved = !!like && model === 'qwen-edit'
  const likeWhy = likeSaving ? WAIT_FOR_CHANGE : like ? likeMakeOff(like) : null
  const modelHere = view.models[used] === 'whole'
  // Setup only says "Not yet" where images can't be made at all.
  const absentLine = modelHere || (!view.maker.ok && view.maker.notYet) ? null : EDIT_SETUP_LINE
  const menuWhy =
    put ??
    patchMenuWhy({
      makerMessage: view.maker.ok ? null : view.maker.message,
      making: busy || make.isPending,
      savingWords: waitingForWords,
    })
  const makeWhy = patchMakeWhy({
    makerMessage: view.maker.ok ? null : view.maker.message,
    modelName: editModel(used).name,
    modelHere,
    mark: marked === null ? 'none' : 'placed',
    areaTitle: tie ? tie.title : null,
    making: busy || make.isPending,
    savingWords: waitingForWords,
  })
  const stackWhy = stack && stack.kind !== 'on' ? stack.text : false
  const canDrop = !put && !choose.isPending
  const canChange = canDrop && !dropping.going
  const changeWhy = put ?? WAIT_FOR_CHANGE
  const canChoose = canChange && lookError === null && shown !== null && shown.look !== 'bringing'
  const chooseWhy = !canChange ? changeWhy : lookError !== null ? STYLE_BROKEN_WHY : BRINGING_WHY
  const overlaid = showing ? shown : null
  const marking = markOn({
    take,
    mark: marked,
    onMark,
    shown: space,
    covered: marked !== null && overlaid !== null && sameArea(marked, overlaid.area),
    // The link goes once the whole picture is marked: focus moves to the next control.
    onLinkGone: () => focusOn('marked', true),
  })
  // Why a drop failed stands under the strip the take comes back to (as-je02).
  const problem = refusal(make.data) ?? refusal(choose.data)
  const error = make.error ?? choose.error ?? stop.error
  // Un-choose answers beside its own button, and only while the chosen take is the one shown.
  const shownChosen = !!shown && shown.n === chosenN
  const unchooseProblem = shownChosen
    ? (refusal(unchoose.data) ?? unchoose.error?.message)
    : undefined
  const beforeChange = () => {
    for (const mutation of [make, choose, unchoose]) if (!mutation.isPending) mutation.reset()
    dropping.clear()
  }

  // Others lie on top of this patch: what changing its take sets aside, asked first.
  const askOnTop = (ask: SetAsideAsk) => {
    if (!onTopQuestion(imageRow, patchId, ask, chosenN)) return false
    beforeChange()
    setOnTop(ask)
    return true
  }
  const onChoose = (n: number) => {
    beforeChange()
    changing.current = true
    choose.mutate(n, {
      onSettled: () => {
        changing.current = false
        // Quietly: the picture and the take's row stay in view, the strip may be far below.
        focusOn(lookingAt ?? 'heading', true)
      },
    })
  }
  // Where the page looks now, for a failed drop that is answered renderings later.
  lookedNow.current = lookingAt
  const onDrop = (n: number) => {
    const next = rightAfterDrop(strip, n)
    const before = lookingAt
    beforeChange()
    setLooking(next)
    dropping.drop(n, () => {
      // A failed drop looks at the take it did, unless the page has moved on since.
      if (lookedNow.current !== next) return
      setLooking(before)
      if (!fieldOwnsKeys(document.activeElement)) focusOn(before ?? 'heading', true)
    })
    focusOn(next ?? 'heading', true)
  }
  const pick = (t: PatchTakeView) => {
    setLooking(t.n)
    onMark(t.area)
  }
  const stepTake = (by: -1 | 1) => {
    const next = stepRight(strip, lookingAt, by)
    if (next !== null) setLooking(next)
  }
  pageKeys.current = (event) => {
    // With no picture shown there is nothing to mark, look at or choose.
    if (stack && stack.kind !== 'on') return
    if (marking.wholeKey(event) || event.defaultPrevented) return
    if (isFullScreenKey(event)) {
      event.preventDefault()
      onFull({ n: lookingAt, on: showing })
      return
    }
    const target = event.target
    if (event.metaKey || event.ctrlKey || event.altKey) return
    if (!PATCH_KEYS.has(event.key.toLowerCase()) && !PATCH_KEYS.has(event.key)) return
    // Keys typed into a field or menu are its own.
    if (fieldOwnsKeys(target)) return
    // A question or dialog on the page keeps the keys.
    if (asking || questionOpen()) return
    event.preventDefault()
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      stepTake(event.key === 'ArrowLeft' ? -1 : 1)
      return
    }
    const key = event.key.toLowerCase()
    if (key === 's') {
      if (shown) setShowing((on) => !on)
      return
    }
    // Held down, C and D would choose back and forth, or drop take after take.
    if (!shown || event.repeat || changing.current || !canDrop) return
    if (key === 'c' && !shownChosen && canChoose) {
      if (!askOnTop({ kind: 'choose', n: shown.n })) onChoose(shown.n)
    }
    if (key === 'd' && !shownChosen) {
      if (!askOnTop({ kind: 'drop', n: shown.n })) onDrop(shown.n)
    }
  }

  /** What a take was painted on, by title: a take of the patch underneath, or null for the image's take. */
  const onOf = (t: PatchTakeView) =>
    t.under ? { title: titleOf(t.under.patch), n: t.under.n } : null
  const onTopQ = onTop ? onTopQuestion(imageRow, patchId, onTop, chosenN) : null
  const row =
    onTop && onTopQ ? (
      <Confirm
        title={setAsideTitle(onTop, onTopQ.from)}
        effects={[onTopQuestionLead(onTop, onTopQ)]}
        note={onTop.kind === 'drop' ? undefined : onTopQuestionDim(onTopQ)}
        back="Cancel"
        onBack={() => setOnTop(null)}
      >
        <button
          className="btn btn-primary"
          type="button"
          autoFocus
          {...off(put)}
          onClick={() => {
            const ask = onTop
            setOnTop(null)
            if (ask.kind === 'choose') onChoose(ask.n)
            else if (ask.kind === 'drop') onDrop(ask.n)
            else unchoose.mutate(undefined)
          }}
        >
          {onTop.kind === 'choose'
            ? `Choose take ${onTop.n}`
            : onTop.kind === 'drop'
              ? `Drop take ${onTop.n}`
              : 'Un-choose'}
        </button>
      </Confirm>
    ) : asking && shown ? (
      <Confirm
        title={`Un-choose take ${shown.n}?`}
        effects={[]}
        note={`The game shows the image without this patch until you choose another. Take ${shown.n} stays among the takes.`}
        back="Cancel"
        backDisabled={unchoose.isPending}
        onBack={() => {
          refocusUnchoose()
          setAsking(false)
        }}
      >
        <button
          className="btn btn-primary"
          type="button"
          autoFocus
          {...off(put, unchoose.isPending && WAIT_FOR_CHANGE)}
          onClick={() =>
            unchoose.mutate(undefined, {
              onSuccess: (answer) => {
                if (answer.ok) focusOn(lookingAt ?? 'heading', true)
                else refocusUnchoose()
                setAsking(false)
              },
              onError: () => {
                refocusUnchoose()
                setAsking(false)
              },
            })
          }
        >
          {unchoose.isPending ? 'Un-choosing…' : 'Un-choose'}
        </button>
      </Confirm>
    ) : (
      <div className="patch-row">
        <div className="patch-looking">
          {shown ? (
            <>
              <span className="lbl" ref={heading} tabIndex={-1}>
                Looking at
              </span>
              <b>Take {shown.n}</b>
              <span className="faint small">
                {stack || shown.under
                  ? onTopTake(editModel(shown.model).short, onOf(shown))
                  : editModel(shown.model).short}
              </span>
              {shown.like && <LookingLike like={shown.like} />}
              {shown.changed && <ChangeNote change={shown.changed} />}
              {shownChosen && <span className="chip chip-ok">Chosen</span>}
              {shownChosen && work.oldLook && <span className="chip chip-warn">Old look</span>}
            </>
          ) : (
            <span className="lbl" ref={heading} tabIndex={-1}>
              {chosenTakeLabel(stack?.kind === 'on' ? stack.under : [])}
            </span>
          )}
        </div>
        {shown && (
          <div className="patch-controls">
            <button type="button" className="btn" onClick={() => setShowing((on) => !on)}>
              {showing ? 'Patch off' : 'Patch on'} <kbd>S</kbd>
            </button>
            {shownChosen ? (
              <button
                type="button"
                className="btn"
                ref={unchooseButton}
                {...off(!canChange && changeWhy)}
                onClick={() => {
                  unchoose.reset()
                  if (!askOnTop({ kind: 'unchoose' })) setAsking(true)
                }}
              >
                Un-choose
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className="btn btn-ghost"
                  {...off(!canDrop && changeWhy)}
                  onClick={() => {
                    if (!askOnTop({ kind: 'drop', n: shown.n })) onDrop(shown.n)
                  }}
                >
                  Drop <kbd>D</kbd>
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  {...off(!canChoose && chooseWhy)}
                  onClick={() => {
                    if (!askOnTop({ kind: 'choose', n: shown.n })) onChoose(shown.n)
                  }}
                >
                  Choose <kbd>C</kbd>
                </button>
              </>
            )}
          </div>
        )}
      </div>
    )

  const blocked = stack && stack.kind !== 'on' ? stack : null
  // The game's version of the take looked at, while it is not there to lay over the picture.
  const notShown =
    game && (lookError !== null || shown?.look === 'bringing' || shown?.look === 'missing')
      ? (lookError ?? gameWaitText(shown!.look))
      : null
  const reshaped =
    lookError !== null
      ? null
      : (baseGone ?? lowerGone ?? (game && showing && shown ? otherShape(shown) : null))
  const layers = (
    <>
      {sources.base && (
        <img
          className="patch-take"
          src={sources.base}
          alt="The chosen take of the image"
          draggable={false}
        />
      )}
      {sources.lower.map((src) => (
        <img key={src} className="patch-over" src={src} alt="" draggable={false} />
      ))}
      {overlaid && sources.patch(overlaid.n, overlaid.look) && (
        <img
          className="patch-over"
          src={sources.patch(overlaid.n, overlaid.look)!}
          alt={`Take ${overlaid.n}`}
          draggable={false}
        />
      )}
    </>
  )
  const pixels = game ? ({ imageRendering: 'pixelated' } as CSSProperties) : undefined
  const picture = (
    <>
      <FitPicture
        className={reshaped ? 'patch-picture game-wait-frame' : 'patch-picture'}
        shape={space}
        take={take}
        game={view.game}
      >
        {reshaped ? (
          <GameWait
            state={reshaped}
            onShowModel={() => onGame(false)}
            box={() => gameBox.current}
          />
        ) : notShown !== null ? (
          <div
            className={`look-empty${lookError !== null ? ' look-empty-err' : ''}`}
            role={lookError !== null ? 'alert' : 'status'}
          >
            {notShown}
          </div>
        ) : (
          <div className="patch-stage" style={pixels} {...marking.stage}>
            {layers}
            {marking.drawn}
          </div>
        )}
      </FitPicture>
      <span className="faint small">
        {game
          ? gameCaption(
              view.game.width,
              view.game.height,
              !reshaped && notShown === null && isJpegPicture(imageRow),
            )
          : modelCaption(take.width, take.height, take.cropped)}
      </span>
      {stack?.kind === 'on' && (
        <span className="faint small">
          {onTopCaption(
            title,
            stack.under.map(({ title: t, n }) => ({ title: t, n })),
          )}
        </span>
      )}
    </>
  )

  const items = [
    ...takes.map((t) => ({ n: t.n, take: t, making: null as PatchMakingView | null })),
    ...making.map((m) => ({ n: m.n, take: null as PatchTakeView | null, making: m })),
  ].sort((a, b) => a.n - b.n)

  // The line under the words: how the picture is marked, and the other ways to mark it. A patch
  // whose picture is not shown has no link.
  const link = blocked === null
  const wholeLink = (label: string, after?: string) => (
    <WholeMarkLink label={label} after={after} onPress={() => marking.markWhole(true)} />
  )
  const backToArea = tie && (
    <button
      type="button"
      className="patch-back"
      ref={backButton}
      onClick={() => {
        onBackToArea()
        // Make may be off (no model, takes being made): focus then goes to the heading.
        if (makeButton.current && makeButton.current.getAttribute('aria-disabled') !== 'true')
          makeButton.current.focus()
        else focusOn('heading')
      }}
    >
      {backToAreaText(tie.title)}
    </button>
  )
  let markLine: ReactNode = null
  if (tie && atArea) {
    markLine = (
      <>
        {markedFromAreaText(tie.title, link)}
        {link && wholeLink(MARK_WHOLE_LINK, '.')}
      </>
    )
  } else if (tie && fromArea) {
    markLine = (
      <>
        {link && marking.whole && `${TIED_WHOLE} `}
        {backToArea} {link && !marking.whole && wholeLink(MARK_WHOLE_ALONE)}
      </>
    )
  } else if (!marked) {
    // A patch of its own says nothing of marking while no takes can be made: the maker says why.
    if (tie || view.maker.ok) {
      markLine = (
        <>
          {tie ? areaNoPlaceText(tie.title, link) : patchMarkHint(link)}
          {link && wholeLink(MARK_WHOLE_LINK, '.')}
        </>
      )
    }
  } else if (link && (tie || view.maker.ok)) {
    markLine = marking.whole ? PATCH_WHOLE : wholeLink(MARK_WHOLE_ALONE)
  }

  return (
    <div className="patch-bench">
      <div className="patch-band">
        <div className="patch-band-words">
          <h3 className="patch-title">{title}</h3>
          {words}
          {markLine && <span className="muted small patch-mark-line">{markLine}</span>}
          {!view.maker.ok && !view.maker.notYet && (
            <span className="takes-missing small" role="status">
              {view.maker.message}
            </span>
          )}
          {problem && <span className="adopt-error">{problem}</span>}
          {error && <span className="adopt-error">{error.message}</span>}
          {/* A take that could not be made is told in the band, in view with the picture (as-uucl.3). */}
          {failed.map((f) => (
            <div className="errbox" role="alert" key={f.n}>
              <div className="errbox-text">
                <strong>Take {f.n} could not be made.</strong>
                <span className="muted small">{failureLine(f.message, takes.length > 0)}</span>
              </div>
              <button
                type="button"
                className="btn"
                {...off(
                  put,
                  !view.maker.ok && view.maker.message,
                  f.like && likeMakeOff(f.like),
                  view.models[f.model] !== 'whole' && modelMissingWhy(editModel(f.model).name),
                  make.isPending && WAIT_FOR_CHANGE,
                )}
                onClick={() => {
                  dropping.clear()
                  make.mutate({ retry: f.n })
                }}
              >
                Try again
              </button>
            </div>
          ))}
        </div>
        <div className="patch-band-tools">
          <EditModelMenu
            value={used}
            wordsOnly={!!like}
            onChange={onModel}
            downloads={view.models}
            hidden={view.hidden}
            failed={work.failedModels}
            label="Model for new takes"
            why={menuWhy}
          />
          {moved && <span className="faint small patch-moved">{MOVED_FROM_WORDS_ONLY}</span>}
          <div className="patch-make">
            <select
              className="takes-count"
              aria-label="Number of new takes"
              value={count}
              {...off(menuWhy)}
              onChange={(event) => setCount(Number(event.target.value))}
            >
              {Array.from({ length: MAX_PATCH_TAKES_AT_ONCE }, (_, i) => i + 1).map((n) => (
                <option key={n} value={n}>
                  {takeCountText(n)}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn btn-primary"
              {...off(put, stackWhy, likeWhy, makeWhy)}
              ref={makeButton}
              onClick={() => {
                if (!marked) return
                // The button is off while takes are made, and the browser drops focus from it; focus
                // goes to the take looked at in the grid, so ← and → keep stepping it.
                focusOn(lookingAt ?? 'heading', true)
                dropping.clear()
                afterWordsSaved(() => make.mutate({ count, area: marked, model: used }))
              }}
            >
              {makeTakesText(count, hasTakes)}
            </button>
            {busy && (
              <button
                type="button"
                className="btn btn-ghost"
                {...off(stop.isPending && WAIT_FOR_CHANGE)}
                onClick={() => {
                  dropping.clear()
                  stop.mutate(undefined, { onSuccess: () => setLandOnMake(true) })
                }}
              >
                Stop
              </button>
            )}
          </div>
          {absentLine && <span className="faint small">{absentLine}</span>}
          <span className="faint small patch-keys">
            <kbd>←</kbd> <kbd>→</kbd> take · <kbd>C</kbd> choose · <kbd>D</kbd> drop · <kbd>S</kbd>{' '}
            patch off/on · <kbd>{wholeKeyText()}</kbd> whole picture
            {!blocked && (
              <>
                {' '}
                · <kbd>F</kbd> full screen
              </>
            )}
          </span>
        </div>
      </div>
      <div className="patch-bench-left">
        {blocked ? null : row}
        {unchooseProblem && <span className="adopt-error">{unchooseProblem}</span>}
        {shown && lookError !== null && (
          <span className="faint small">Fix the style to choose this take.</span>
        )}
        {blocked ? <div className="takes-empty patch-blocked">{blocked.empty}</div> : picture}
      </div>
      <div className="patch-takes" hidden={blocked !== null}>
        <div className="patch-takes-head">
          <h3>{takes.length === 0 ? 'Takes' : `Takes · ${takes.length}`}</h3>
          <label className="check">
            <input
              ref={gameBox}
              type="checkbox"
              checked={game}
              onChange={(event) => onGame(event.target.checked)}
            />
            What the game gets
          </label>
        </div>
        {items.length === 0 ? (
          <div className="takes-empty">
            No takes yet. Each take is a new try at this change, painted with the part of the
            picture around the mark in view.
          </div>
        ) : (
          <>
            <div className="patch-thumbs">
              {items.map(({ n, take: t, making: m }) =>
                t ? (
                  <button
                    key={n}
                    type="button"
                    className={`patch-thumb mark-card${t.changed ? ' patch-thumb-flagged' : ''}`}
                    data-marked={n === lookingAt ? 'true' : undefined}
                    aria-pressed={n === lookingAt}
                    ref={(el) => {
                      if (el) thumbs.current.set(n, el)
                      else thumbs.current.delete(n)
                    }}
                    onClick={() => pick(t)}
                  >
                    <CloseUp
                      sources={sources}
                      space={space}
                      look={t.look}
                      n={n}
                      area={t.area}
                      kept={t.kept}
                    />
                    {t.changed && <ChangeBadge change={t.changed} />}
                    <span className="patch-thumb-label">
                      <span className="grow">Take {n}</span>
                      {t.n === chosenN && <span className="chip chip-ok">Chosen</span>}
                      {t.isNew && <span className="chip chip-new">new</span>}
                      {t.earlier && <span className="faint small">earlier words</span>}
                    </span>
                    <span className="faint small patch-thumb-model">
                      {editModel(t.model).short}
                    </span>
                    {t.like && (
                      <span className="faint small patch-thumb-model">
                        {likeCardText(t.like.title, t.like.earlier)}
                      </span>
                    )}
                    {(stack || t.under) && (
                      <span className="faint small patch-thumb-model">
                        {t.under
                          ? `on ${titleOf(t.under.patch)} take ${t.under.n}`
                          : 'on the image’s take'}
                      </span>
                    )}
                  </button>
                ) : (
                  <MakingThumb
                    key={n}
                    making={m!}
                    space={space}
                    imageId={imageId}
                    patchId={patchId}
                  />
                ),
              )}
            </div>
            <span className="faint small">
              Press a take, or use ← →, to lay it over the picture.
            </span>
          </>
        )}
      </div>
      <DropFailedLine failure={dropping.failure} />
    </div>
  )
}
