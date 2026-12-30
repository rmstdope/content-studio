import { cannotRunLine, NOT_YET_HEADING, UNCHECKED_LINE } from '../../../core/pcImages'
import { ReadFailedBox, useReadError } from '../../components/ReadFailedNotice'
import { chosenOf, type Chosen } from '../../../core/lockRead'
import { fieldOwnsKeys, useDocumentKeys, usePendingFocus } from './useWorkbenchKeys'
import { useAfterSaved } from '../../useAfterSaved'
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  MAX_IMAGE_TAKES_AT_ONCE,
  noteInGame,
  rightAfterDrop,
  rowOrder,
  stepRight,
  type ImageFailedView,
  type ImageTakeView,
  type ImageTakesView,
} from '../../../core/imageTakes'
import { dropFromChains, takesOnMake } from '../../../core/takeChains'
import {
  setAsideQuestion,
  type SetAsideAsk,
  type SetAsideQuestion,
} from '../../../core/imagePatches'
import {
  COPYING_WHY,
  COPY_LOCK_WHY,
  COPY_STYLE_WHY,
  NO_OTHER_PICTURE,
  copiedLine,
  copyFailure,
  copyFitBody,
  copyRefusal,
  copyingLine,
  type CopyGroup,
  type CopySource,
} from '../../../core/imageCopy'
import type { CopyFit } from '../../../core/imageFit'
import { forTakesText, timeKeyOfTake } from '../../../core/takeTimes'
import { isJpegPicture, type ImageRow } from '../../../core/images'
import {
  IMAGE_MODEL_IDS,
  defaultTakeModel,
  imageMenuEntry,
  imageModel,
  imageShortEntry,
  imageSwitchedLine,
  type ImageModelId,
} from '../../../core/imageModels'
import {
  LIKE_MODEL,
  LIKE_MODEL_MISSING,
  likeNotReadOff,
  movedFrom,
  wordsOnlyEntry,
} from '../../../core/imageMakeLike'
import {
  orStudioStopped,
  useClearedStoppedLine,
  useChooseImageTake,
  useCopyImage,
  useDropImageTake,
  useFigures,
  useImageTakes,
  useMakeImageTakes,
  useImageEdgesPresses,
  useMarkImageTakeSeen,
  useStopImageTakes,
  useUnchooseImageTake,
  usePlaceImage,
} from '../../api'
import { LetteringWarning } from './LaidOn'
import { Path, PlaceLines } from './PlaceLines'
import { TakeMarks } from './TakeMarks'
import { TakeCheckNote } from './TakeCheckNote'
import { CHECKER_MISSING_LINE } from '../../../core/takeChecks'
import { LookMessage, useFullScreenLook } from './useFullScreenLook'
import { lookedCard, useFollowsLooked } from './useFollowsLooked'
import { Confirm } from '../../components/Confirm'
import { off } from '../../off'
import { MenuFace } from '../../components/MenuFace'
import { useFocusWhenClosed } from '../../components/useFocusWhenClosed'
import {
  gameCaption,
  BRINGING_WHY,
  IMAGES_LOCK_WHY,
  WAITING_CAPTION,
  CHOOSE_SAVES_TO,
  imageMakeWhy,
  replaceLead,
  unchooseDeletesNote,
  imageMenuWhy,
  makeTakesText,
  QUESTION_OPEN_WHY,
  refusal,
  setAsideDim,
  setAsideLead,
  setAsideTitle,
  STYLE_BROKEN_WHY,
  hiddenTakesLine,
  SEE_HISTORY_LINK,
  takeCountText,
  WAIT_FOR_CHANGE,
} from '../../imagesText'
import { routeHref } from '../../route'
import { CopyImageDialog } from './CopyImageDialog'
import { useImageBusy } from './ImageBusy'
import { PendingThumb } from './PendingThumb'
import { useFailedTakeNews } from './useFailedTakeNews'
import { useMakeLike } from './makeLike'
import {
  TakePicture,
  gameSource,
  gameWaitText,
  modelSource,
  type Showing,
  gameShown,
} from './TakePicture'
import {
  chooseFinishHint,
  chooseReplaceHint,
  likeMakeOff,
  lostCopyText,
  lostTakeAlt,
  standingLabel,
  takeUnknownText,
  unchooseNote,
  writtenLabel,
} from '../../../core/pictureStanding'

/** How many takes the count menu starts on. */
const STARTING_COUNT = 4

/**
 * A take's picture. With `limit` it is as wide as its box but never wider than its own `width`,
 * smooth when shrunk; without it, it fills its box (a thumb in the strip).
 */
function Picture({
  src,
  alt,
  width,
  height,
  limit = false,
}: {
  src: string
  alt: string
  width: number
  height: number
  limit?: boolean
}) {
  return (
    <img
      className="image-take-picture"
      src={src}
      alt={alt}
      style={{ maxWidth: limit ? width : undefined, aspectRatio: `${width} / ${height}` }}
    />
  )
}

/** A frame with nothing in it yet, in the picture's shape and never wider than the picture's own width. */
function EmptyFrame({
  title,
  hint,
  width,
  height,
}: {
  title?: string
  hint?: ReactNode
  width: number
  height: number
}) {
  return (
    <div
      className="image-take-empty"
      style={{ aspectRatio: `${width} / ${height}`, maxWidth: width }}
    >
      {title && <b>{title}</b>}
      {hint && <span className="faint small">{hint}</span>}
    </div>
  )
}

/**
 * The body of a question about what is set aside: the sentence, then the titles that leave, one
 * per line; with both patches and areas, two lists each under its small heading, patches first.
 */
function SetAsideLists({ ask, question }: { ask: SetAsideAsk; question: SetAsideQuestion }) {
  const both = question.leaving.length > 0 && question.leavingAreas.length > 0
  const list = (heading: string, titles: string[]) =>
    titles.length > 0 && (
      <>
        {both && <h4 className="confirm-heading">{heading}</h4>}
        <ul className="confirm-effects">
          {titles.map((title) => (
            <li key={title}>{title}</li>
          ))}
        </ul>
      </>
    )
  return (
    <>
      <p>{setAsideLead(ask, question)}</p>
      {list('Patches', question.leaving)}
      {list('Named areas', question.leavingAreas)}
    </>
  )
}

/**
 * The takes once `to` is in the game instead of `from`: both noted as the studio will note them, so
 * that what Make shows does not change again when the takes are next read.
 */
function changedOver(
  takes: ImageTakeView[],
  from: number | null,
  to: number | null,
): ImageTakeView[] {
  const next = takes.map((t) => ({ ...t }))
  noteInGame(next, from ?? undefined)
  noteInGame(next, to ?? undefined)
  return next
}

/**
 * An image's workbench: in a band across the top `prompt` (the image's words) and making takes;
 * under it the image the game uses beside one other take, each under a caption line with its
 * buttons (choosing, un-choosing and dropping, also by C and D) and as wide as its half but never
 * wider than its own size; under both the strip of takes to put on the right. Of a chain of
 * fine-tunes only one take is shown (`takesOnMake`), and a line says which are not. A box switches every
 * take shown between what the model made and what the game gets. Which take is on the right, and
 * what the box says, are this page's, never saved; after a reload it is the newest, and what the
 * game gets.
 */
export function TakesSection({
  row,
  prompt,
  saveWords,
  active = true,
  copyGroups = [],
  onShowHistory,
}: {
  /** Opens Fine-tune with its History open: the link of the line about takes not shown. */
  onShowHistory?: () => void
  row: ImageRow
  /** The images that can be copied from, by act (`copySources`); none when no other has a picture. */
  copyGroups?: CopyGroup[]
  prompt?: ReactNode
  /** Sees the prompt's words saved: whether they were, or null with nothing to save. */
  saveWords?: () => Promise<boolean> | null
  /** Whether the section is on the page: its keys (← → C D) act only then. */
  active?: boolean
}) {
  const id = row.id
  const query = useImageTakes(id)
  const figures = useFigures()
  // While a fine-tune is being put in the game, nothing that would be lost can be done.
  const put = useImageBusy()
  const make = useMakeImageTakes(id)
  const stop = useStopImageTakes(id)
  const choose = useChooseImageTake(id)
  const copy = useCopyImage(id)
  const drop = useDropImageTake(id)
  const unchoose = useUnchooseImageTake(id)
  const seen = useMarkImageTakeSeen(id)
  const edgesPresses = useImageEdgesPresses(id)
  const client = useQueryClient()
  const view = query.data
  const takesUnread = useReadError(query)
  const fullScreen = useFullScreenLook(active)
  // The size of the picture last loaded in full screen.
  const [lookLoaded, setLookLoaded] = useState<{
    src: string
    width: number
    height: number
  } | null>(null)
  const [right, setRight] = useState<number | null>(null)
  const [wasChosen, setWasChosen] = useState<number | null>(null)
  const [count, setCount] = useState(STARTING_COUNT)
  // The image new takes are to look like (`MakeLikeLine` picks it).
  const makeLike = useMakeLike(id)
  const [picked, setPicked] = useState<ImageModelId | null>(() => makeLike.pick?.menu ?? null)
  useEffect(() => {
    if (makeLike.pick && (makeLike.pick.menu ?? null) !== picked)
      makeLike.setPick({ ...makeLike.pick, menu: picked })
  })
  // A refusal of the last press is about the pick it was made with.
  useEffect(() => make.reset(), [makeLike.pick?.image, makeLike.pick?.layout])
  // The question open: choosing, un-choosing or dropping a take with chosen patches asks first.
  const [asking, setAsking] = useState<SetAsideAsk | null>(null)
  // The take about to replace a file the studio did not save, asked for by Choose or by Move it.
  const [replacing, setReplacing] = useState<{ n: number; by: 'choose' | 'place' } | null>(null)
  const open = asking !== null || replacing !== null
  const place = usePlaceImage(id)
  const placeButton = useRef<HTMLButtonElement>(null)
  const saving = row.place?.problem ?? null
  // What the question said when it opened: it stays as it was while the save and the reload land.
  const [frozen, setFrozen] = useState<{ question: SetAsideQuestion | null; take: number }>({
    question: null,
    take: 0,
  })
  const [saved, setSaved] = useState(0)
  // The copy window, and what the last copy says (this page's, never saved): a failure under the
  // button in the Make takes card, the rest under the band.
  const [copyOpen, setCopyOpen] = useState(false)
  const [copyNote, setCopyNote] = useState<
    | { kind: 'copying'; title: string }
    | { kind: 'done'; title: string; n: number }
    | { kind: 'failed'; message: string }
    | null
  >(null)
  useClearedStoppedLine(copyNote?.kind === 'failed' ? copyNote.message : null, () =>
    setCopyNote(null),
  )
  const copyButton = useRef<HTMLButtonElement>(null)
  const focusOn = usePendingFocus<'choose' | 'right' | number>((want) =>
    want === 'choose'
      ? chooseButton.current
      : want === 'right'
        ? rightHeading.current
        : thumbs.current.get(want),
  )
  const { waiting: waitingForWords, afterSaved: afterWordsSaved } = useAfterSaved(saveWords)
  const [showing, setShowing] = useState<Showing>('game')
  const asked = useRef(new Set<number>())
  const chooseButton = useRef<HTMLButtonElement>(null)
  const unchooseButton = useRef<HTMLButtonElement>(null)
  const dropButton = useRef<HTMLButtonElement>(null)
  const leftHeading = useRef<HTMLSpanElement>(null)
  const rightHeading = useRef<HTMLSpanElement>(null)
  const thumbs = useRef(new Map<number, HTMLButtonElement>())
  // The page's keys (← → C D) are heard anywhere on the page, by the handler of the last render.
  const keys = useDocumentKeys(active)
  // A choice or drop asked for by a key and not yet settled: a second press waits for it, since the
  // handler it would reach still sees the take as it was.
  const changing = useRef(false)
  const refocusUnchoose = useFocusWhenClosed(open, unchooseButton)
  const refocusChoose = useFocusWhenClosed(open, chooseButton)
  const refocusPlace = useFocusWhenClosed(open, placeButton)
  const refocusDrop = useFocusWhenClosed(open, dropButton)
  const focusLeft = useFocusWhenClosed(open, leftHeading)

  const ready = view && 'takes' in view ? view : null
  // While the lock cannot be read no take is known to be in the game: every take is in the strip.
  const inGame = ready?.chosen.known ? ready.chosen.take : null
  const chains = takesOnMake(ready?.takes ?? [], inGame)
  // Every take the tab shows: a chain of fine-tunes gives one of its takes.
  const onMake = ready ? ready.takes.filter((t) => chains.shown.includes(t.n)) : []
  const others = onMake.filter((t) => t.n !== inGame)
  const strip = others.map((t) => t.n)
  const onRight = right !== null && strip.includes(right) ? right : (strip.at(-1) ?? null)

  // The right side starts on the newest take and stays where it is put; it moves only when its
  // take leaves the strip.
  useEffect(() => {
    if (strip.length && (right === null || !strip.includes(right))) setRight(strip.at(-1)!)
  })
  // A take shown on the right once is no longer "new".
  const shown = ready?.takes.find((t) => t.n === onRight)
  useEffect(() => {
    if (active && shown?.isNew && !asked.current.has(shown.n)) {
      asked.current.add(shown.n)
      seen.mutate(shown.n)
    }
  })
  // The strip scrolls on its own: the take on the right is kept in view as ← and → step.
  useFollowsLooked(thumbs, onRight)
  const news = useFailedTakeNews(ready?.failed.map((f) => f.n) ?? null)
  // While the takes load, no key does anything: the last render's handler must not outlive its takes.
  keys.current = () => {}
  if (!view || !ready) {
    // The same shape as the workbench below, so the prompt is not made again (losing words being
    // written) when the takes come and go.
    return (
      <>
        {null}
        {null}
        {null}
        <div className="image-workbench">
          <div className="image-band" data-area="band">
            {prompt}
          </div>
          {!view && takesUnread ? (
            <div data-area="stage">
              <ReadFailedBox what="The takes could not be read" error={takesUnread} shown={false} />
            </div>
          ) : (
            <section className="panel image-stage-panel" data-area="stage">
              {!view ? 'Loading takes…' : 'The takes could not be listed.'}
            </section>
          )}
        </div>
      </>
    )
  }

  const { generator, takes, making, failed, lookError } = ready
  const unread = !ready.chosen.known
  // A model this computer can't run is as good as not there when one is picked, and in no menu.
  const offered = ready.models.map((m) =>
    m.cannotRun ? { ...m, installed: false, download: 'absent' as const, failed: false } : m,
  )
  const states = Object.fromEntries(offered.map((m) => [m.id, m])) as Record<
    ImageModelId,
    ImageTakesView['models'][number]
  >
  const installed = Object.fromEntries(offered.map((m) => [m.id, m.installed])) as Record<
    ImageModelId,
    boolean
  >
  const fallback = defaultTakeModel(ready.projectModel, states)
  // A pick that has since gone missing falls back; the pick is this page's and is never saved.
  const model = picked && installed[picked] ? picked : fallback
  // A picture to look like is taken by one model alone: the menu moves there and keeps the pick.
  const used = makeLike.pick ? LIKE_MODEL : model
  // While an image is picked, klein's figure is that of the way picked, not that of words alone.
  const timed = makeLike.pick
    ? { ...figures, [LIKE_MODEL]: figures[timeKeyOfTake(LIKE_MODEL, makeLike.pick)] }
    : figures
  const likeModelMissing = makeLike.pick && !installed[LIKE_MODEL] ? LIKE_MODEL_MISSING : null
  // The model the pick moved the menu off: the person's choice, else the one new takes would start on
  // had klein not failed, so that a failed klein take claims no move (as-4ku2).
  const stood =
    picked && installed[picked]
      ? picked
      : defaultTakeModel(ready.projectModel, {
          ...states,
          [LIKE_MODEL]: { ...states[LIKE_MODEL], failed: false },
        })
  const movedLine = likeModelMissing ?? (makeLike.pick && stood !== LIKE_MODEL && movedFrom(stood))
  // The switched line names the fallback, so it is said only while the takes use it: not while the
  // menu is moved by hand, nor while a picture to look like holds it (as-ol9d).
  const cannotRun = ready.models.some((m) => m.id === ready.projectModel && m.cannotRun)
  const otherInUse =
    used === fallback && !makeLike.pick && fallback !== ready.projectModel && !cannotRun
  const chosen = takes.find((t) => t.n === inGame)
  const hiddenLine = hiddenTakesLine(chains, unread ? 'unknown' : inGame)
  const rightTake = takes.find((t) => t.n === onRight)
  const none = takes.length === 0 && making.length === 0
  const busy = making.length > 0
  const why = {
    generatorOk: generator.ok,
    why: generator.ok ? undefined : generator.why,
    making: busy || make.isPending,
    savingWords: waitingForWords,
  }
  const menuWhy = put ?? imageMenuWhy(why)
  const makeWhy = saving ?? put ?? imageMakeWhy(why) ?? likeModelMissing ?? makeLike.why
  const size = { width: row.width, height: row.height }
  const set = (update: (v: ImageTakesView) => ImageTakesView) =>
    client.setQueryData<ImageTakesView>(['image-takes', id], (v) =>
      v && 'takes' in v ? update(v) : v,
    )

  /** Why Try again is off; a take asked to look like an image needs that image's picture. */
  const retryOff = (like: ImageFailedView['like']) =>
    off(
      put,
      !generator.ok && imageMakeWhy({ ...why, making: false, savingWords: false }),
      like && !installed[LIKE_MODEL] && LIKE_MODEL_MISSING,
      like && (like.state === 'unknown' ? likeNotReadOff(like.title) : likeMakeOff(like)),
      make.isPending && WAIT_FOR_CHANGE,
      waitingForWords && imageMakeWhy({ ...why, making: false }),
    )
  /** Makes failed take `n` again, once the words are saved. */
  const onRetry = (n: number) => {
    news.retrying()
    afterWordsSaved(() =>
      make.mutate(
        { retry: n },
        {
          onSuccess: (answer) => {
            const read = client.getQueryData<ImageTakesView>(['image-takes', id])
            if (answer.ok) news.retried(n, read?.failed.map((f) => f.n) ?? [])
          },
        },
      ),
    )
  }

  /** Stops a poll on its way (it would bring back what is about to change), and clears older refusals. */
  const beforeChange = () => {
    void client.cancelQueries({ queryKey: ['image-takes', id] })
    for (const mutation of [make, choose, drop, unchoose]) mutation.reset()
    setCopyNote((note) => (note?.kind === 'copying' ? note : null))
  }

  /**
   * Shows a change to the takes before it is saved, and answers the way to put back everything it
   * may move: the takes, the "was chosen" label and the take on the right.
   */
  const showAtOnce = (show: () => void) => {
    const key = ['image-takes', id]
    const before = { view: client.getQueryData<ImageTakesView>(key), wasChosen, right: onRight }
    show()
    const shownAt = client.getQueryState(key)?.dataUpdateCount
    return () => {
      // A read that has arrived since is what the studio holds, newer than what was captured.
      if (client.getQueryState(key)?.dataUpdateCount === shownAt)
        client.setQueryData(key, before.view)
      setWasChosen(before.wasChosen)
      setRight(before.right)
    }
  }

  /** Copies another image's picture: the window closes, the copy is the take on the right, focus goes to it. */
  const onCopy = (source: CopySource, fit: CopyFit) => {
    setCopyOpen(false)
    if (put) return
    beforeChange()
    setCopyNote({ kind: 'copying', title: source.title })
    copy.mutate(copyFitBody(source.id, fit), {
      onSuccess: (answer) => {
        if (answer.ok) {
          setCopyNote({ kind: 'done', title: source.title, n: answer.n })
          setRight(answer.n)
          focusOn(answer.n, true)
        } else {
          setCopyNote({
            kind: 'failed',
            message:
              'message' in answer
                ? copyRefusal(source.title, answer.message)
                : copyFailure(source.title, `${answer.file} could not be read`),
          })
          copyButton.current?.focus({ preventScroll: true })
        }
      },
      onError: (error) => {
        setCopyNote({
          kind: 'failed',
          message: orStudioStopped(error, copyFailure(source.title, error.message)),
        })
        copyButton.current?.focus({ preventScroll: true })
      },
    })
  }
  const copyWhy = saving
    ? saving
    : put
      ? put
      : unread
        ? COPY_LOCK_WHY
        : lookError !== null
          ? COPY_STYLE_WHY
          : copy.isPending
            ? COPYING_WHY
            : copyGroups.length === 0
              ? NO_OTHER_PICTURE
              : null
  const canChoose = (t: ImageTakeView) =>
    !saving &&
    !put &&
    !unread &&
    !choose.isPending &&
    !drop.isPending &&
    lookError === null &&
    t.look !== 'bringing'
  const canDrop = !put && !unread && !drop.isPending && !choose.isPending
  const dropWhy = put ?? (unread ? IMAGES_LOCK_WHY : WAIT_FOR_CHANGE)
  const chooseWhy = (t: ImageTakeView) =>
    saving !== null
      ? saving
      : !canDrop
        ? dropWhy
        : lookError !== null
          ? STYLE_BROKEN_WHY
          : t.look === 'bringing'
            ? BRINGING_WHY
            : WAIT_FOR_CHANGE
  /** Chooses take `n`; `confirmed` is after the question, which waits for the save before it closes. */
  const onChoose = (n: number, confirmed = false, replace = false) => {
    const before = chosen?.n ?? null
    const next = changedOver(takes, before, n)
    const nextStrip = takesOnMake(next, n).shown.filter((m) => m !== n)
    beforeChange()
    // The page shows the choice at once; a refusal puts it back as it was.
    const show = () => {
      set((v) => ({
        ...v,
        chosen: v.chosen.known ? { known: true, take: n } : v.chosen,
        takes: changedOver(v.takes, before, n).map((t) => ({
          ...t,
          isNew: t.n === n ? false : t.isNew,
        })),
      }))
      setWasChosen(before)
      const after = before ?? rightAfterDrop(strip, n)
      setRight(after !== null && nextStrip.includes(after) ? after : (nextStrip.at(-1) ?? null))
    }
    const undo = confirmed ? null : showAtOnce(show)
    // Focus is asked for once the save has settled: asked earlier, it would be given to the button
    // just before the button is switched off, and the browser drops it from a disabled button.
    const focus = nextStrip.length > 0 ? 'choose' : 'right'
    changing.current = true
    place.reset()
    choose.mutate(replace ? { n, replace } : n, {
      onSuccess: (answer) => {
        setSaved((count) => count + 1)
        if (confirmed && answer.ok) {
          show()
          setAsking(null)
          setReplacing(null)
        }
      },
      onSettled: (answer) => {
        changing.current = false
        if (!answer?.ok) undo?.()
        // Quietly: the page scrolls now, and a key must not move it.
        if (!confirmed || answer?.ok) focusOn(focus, true)
      },
    })
  }
  const onDrop = (n: number, confirmed = false) => {
    // The step before takes a dropped take's place: that one is compared, else the next as usual.
    const rest = takesOnMake(dropFromChains(takes, n, inGame), inGame).shown
    const back = rest.filter((m) => !chains.shown.includes(m))
    const from = takes.find((t) => t.n === n)?.fineTunedFrom?.take
    const beside = rightAfterDrop(strip, n)
    const next =
      (from != null && back.includes(from) ? from : back[0]) ??
      (beside !== null && rest.includes(beside) ? beside : null)
    beforeChange()
    const show = () => {
      set((v) => ({ ...v, takes: dropFromChains(v.takes, n, inGame) }))
      setRight(next)
    }
    const undo = confirmed ? null : showAtOnce(show)
    changing.current = true
    drop.mutate(n, {
      onSuccess: (answer) => {
        if (confirmed && answer.ok) {
          show()
          setAsking(null)
        }
      },
      onSettled: (answer) => {
        changing.current = false
        if (!answer?.ok) undo?.()
        // A refused drop leaves take `n` on the right again.
        if (answer?.ok) focusOn(next ?? 'right', true)
        else if (!confirmed) focusOn(n, true)
      },
    })
  }
  /** Asks first when chosen patches would be set aside or lost, else does it at once. */
  const request = (ask: SetAsideAsk) => {
    if (ask.kind === 'choose' && row.place?.occupied && !row.place.problem) {
      beforeChange()
      setReplacing({ n: ask.n, by: 'choose' })
      return
    }
    if (!setAsideQuestion(row, ask)) {
      if (ask.kind === 'choose') onChoose(ask.n)
      else if (ask.kind === 'drop') onDrop(ask.n)
      return
    }
    beforeChange()
    setFrozen({ question: setAsideQuestion(row, ask), take: chosen?.n ?? 0 })
    setAsking(ask)
  }
  /** Closes the question without acting, and returns focus to the button that opened it. */
  const cancelAsking = () => {
    if (asking?.kind === 'choose') refocusChoose()
    else if (asking?.kind === 'drop') refocusDrop()
    else refocusUnchoose()
    for (const mutation of [choose, drop, unchoose]) mutation.reset()
    setAsking(null)
  }
  /** Move it or Save it again; a file in the way of Move it is asked about first. */
  const onPlace = () => {
    choose.reset()
    place.reset()
    if (row.place?.occupied && chosen) {
      beforeChange()
      setReplacing({ n: chosen.n, by: 'place' })
    } else {
      // The button goes with the note: focus moves to the chosen picture's heading.
      place.mutate({}, { onSuccess: (answer) => answer.ok && leftHeading.current?.focus() })
    }
  }
  const onReplace = () => {
    if (!replacing) return
    if (replacing.by === 'choose') {
      onChoose(replacing.n, true, true)
      return
    }
    place.reset()
    place.mutate(
      { replace: true },
      {
        onSuccess: (answer) => {
          if (!answer.ok) return
          setReplacing(null)
          focusLeft()
        },
      },
    )
  }
  const cancelReplacing = () => {
    if (replacing?.by === 'choose') refocusChoose()
    else refocusPlace()
    choose.reset()
    place.reset()
    setReplacing(null)
  }
  /**
   * Puts take `n` on the right at the person's own step or click. A Choose's error (a refusal or a
   * failed request) is about the take it was asked for, so it goes with the move. It stays under an
   * open question, which names that take, and a choice on its way is left to answer.
   */
  const compare = (n: number) => {
    setRight(n)
    if (n !== onRight && !open && !changing.current) choose.reset()
  }
  keys.current = (event: KeyboardEvent) => {
    const target = event.target
    if (event.defaultPrevented || open || copyOpen) return
    if (event.metaKey || event.ctrlKey || event.altKey) return
    if (target instanceof HTMLElement && target.isContentEditable) return
    // Keys typed into a field or menu are its own; a box or button leaves them to the page, but
    // a radio keeps its arrows.
    if (fieldOwnsKeys(target)) return
    const arrow = event.key === 'ArrowLeft' || event.key === 'ArrowRight'
    if (arrow && target instanceof HTMLInputElement && target.type === 'radio') return
    if (arrow) {
      const next = stepRight(strip, onRight, event.key === 'ArrowLeft' ? -1 : 1)
      event.preventDefault()
      if (next !== null) compare(next)
    }
    // Held down, C and D would choose back and forth, or drop take after take.
    if (!rightTake || event.repeat || changing.current) return
    const key = event.key.toLowerCase()
    if (key === 'c' && canChoose(rightTake)) {
      event.preventDefault()
      request({ kind: 'choose', n: rightTake.n })
    }
    if (key === 'd' && canDrop) {
      event.preventDefault()
      request({ kind: 'drop', n: rightTake.n })
    }
  }

  // Full screen shows the take compared, or the chosen one while it is the only one.
  const looked = rightTake ?? chosen
  const lookedGame =
    looked &&
    (showing === 'model'
      ? { src: modelSource(id, looked) }
      : edgesPresses(looked.n)?.pending
        ? { src: null, error: false, message: gameWaitText('bringing') }
        : gameShown(
            id,
            looked,
            row,
            lookError,
            !rightTake && gameHasIt(row),
            choose.isPending,
            saved,
          ))
  // A JPEG picture's name says so, with the size its caption shows (as-lnbi).
  const lookedJpeg = showing === 'game' && lookedGame?.src != null && isJpegPicture(row)
  const lookedSize = lookLoaded && lookLoaded.src === lookedGame?.src ? lookLoaded : row
  const look =
    looked && lookedGame
      ? {
          name: lookedJpeg
            ? `Take ${looked.n} · ${gameCaption(lookedSize.width, lookedSize.height, true)}`
            : `Take ${looked.n}`,
          // The card it was opened from may no longer be the one compared.
          focusBack: (before: HTMLElement) => lookedCard(thumbs.current, onRight, before) ?? before,
          view:
            lookedGame.src !== null ? (
              <img
                className="look-full-fit"
                src={lookedGame.src}
                alt={`Take ${looked.n}`}
                draggable={false}
                onLoad={(e) => {
                  const { naturalWidth: width, naturalHeight: height } = e.currentTarget
                  const { src } = lookedGame
                  if (width && height) setLookLoaded({ src, width, height })
                }}
              />
            ) : (
              <LookMessage error={lookedGame.error} text={lookedGame.message} />
            ),
        }
      : null
  const lookStep = (by: -1 | 1) => {
    const next = stepRight(strip, onRight, by)
    if (next !== null) compare(next)
  }

  const controls = (
    <>
      <MenuFace text={imageShortEntry(used, timed)}>
        <select
          className="takes-model"
          aria-label="Model for new takes"
          value={used}
          {...off(menuWhy)}
          onChange={(event) => setPicked(event.target.value as ImageModelId)}
        >
          {IMAGE_MODEL_IDS.filter((id) => !ready.models.find((m) => m.id === id)?.cannotRun).map(
            (id) => {
              const wordsOnly = !!makeLike.pick && id !== LIKE_MODEL
              return (
                <option key={id} value={id} disabled={wordsOnly || !installed[id]}>
                  {wordsOnly ? wordsOnlyEntry(id) : imageMenuEntry(id, states[id], timed)}
                </option>
              )
            },
          )}
        </select>
      </MenuFace>
      {movedLine && <span className="faint small takes-moved">{movedLine}</span>}
      <select
        className="takes-count"
        aria-label="Number of new takes"
        value={count}
        {...off(menuWhy)}
        onChange={(event) => setCount(Number(event.target.value))}
      >
        {Array.from({ length: MAX_IMAGE_TAKES_AT_ONCE }, (_, i) => i + 1).map((n) => (
          <option key={n} value={n}>
            {takeCountText(n)}
          </option>
        ))}
      </select>
      <button
        type="button"
        className="btn btn-primary"
        {...off(makeWhy)}
        onClick={() => {
          // The button is off while takes are made, and the browser drops focus from it; focus
          // goes to the take on the right in the strip, so ← and → keep stepping it.
          focusOn(onRight ?? 'right', true)
          afterWordsSaved(() =>
            make.mutate({
              count,
              model: used,
              ...(makeLike.pick && { like: makeLike.pick.image }),
              ...(makeLike.pick?.layout && { same: 'layout' as const }),
            }),
          )
        }}
      >
        {makeTakesText(count, false)}
      </button>
    </>
  )
  // What only waits is said on the button's tip, not on a line of its own.
  const reason = copyWhy !== null && copyWhy !== COPYING_WHY && !put ? copyWhy : null
  const copyControls = (
    <div className="takes-copy">
      <span className="faint small">or</span>
      <button
        type="button"
        className="btn"
        ref={copyButton}
        {...off(copyWhy)}
        onClick={() => setCopyOpen(true)}
      >
        {copy.isPending ? 'Copying…' : 'Copy another image…'}
      </button>
      <span
        className={reason === null ? 'faint small takes-copy-hint' : 'faint small takes-copy-why'}
      >
        {reason ?? 'No model, nothing spent'}
      </span>
    </div>
  )
  // A picture with a place of its own says above the pictures why it could not be saved there.
  const placeError = row.place
    ? (refusal(choose.data) ?? refusal(place.data) ?? place.error?.message ?? null)
    : null
  const problem =
    refusal(make.data) ??
    (row.place ? null : refusal(choose.data)) ??
    refusal(drop.data) ??
    refusal(unchoose.data)
  const error = make.error ?? choose.error ?? drop.error ?? unchoose.error ?? stop.error
  /** What un-choosing take `n` does: a saved file of its own is deleted. */
  const unchooseWords = (n: number) =>
    row.place?.saved ? unchooseDeletesNote(row.place.saved, n) : unchooseNote(row, n)
  // The red line under an open question's buttons: the studio's own message for the last try.
  const question = frozen.question
  const answering = asking?.kind === 'choose' ? choose : asking?.kind === 'drop' ? drop : unchoose
  const askError = refusal(answering.data) ?? answering.error?.message ?? null

  return (
    <>
      {!generator.ok && (
        <div className="errbox" role="alert">
          <div className="errbox-text">
            <strong>{NOT_YET_HEADING}</strong>
            <span className="muted small">
              {generator.why ??
                'No image model can run on this computer. Setup says what is missing.'}
            </span>
          </div>
          <a className="btn" href={routeHref({ view: 'setup' })}>
            Open Setup
          </a>
        </div>
      )}
      {copyOpen && (
        <CopyImageDialog
          title={row.title}
          size={row}
          groups={copyGroups}
          onCopy={onCopy}
          onClose={() => {
            setCopyOpen(false)
            copyButton.current?.focus()
          }}
        />
      )}
      {takesUnread && (
        <ReadFailedBox what="The takes could not be read" error={takesUnread} shown />
      )}
      <div className="image-workbench">
        <div className="image-band" data-area="band">
          {prompt}
          <section className="panel takes-panel image-make" aria-label="Make takes">
            <div className="takes-head">
              <h2>Make takes</h2>
              {busy && (
                <button
                  type="button"
                  className="btn btn-ghost"
                  {...off(stop.isPending && WAIT_FOR_CHANGE)}
                  onClick={() => stop.mutate()}
                >
                  Stop
                </button>
              )}
            </div>
            {otherInUse && generator.ok && (
              <span className="takes-missing small" role="status">
                {states[ready.projectModel].installed
                  ? imageSwitchedLine(ready.projectModel, fallback)
                  : states[ready.projectModel].download === 'partial'
                    ? `${imageModel(ready.projectModel).short}, the project's image model, is only partly downloaded, so these takes use ${imageModel(fallback).short}. Setup says how to finish it.`
                    : `${imageModel(ready.projectModel).short}, the project's image model, isn't on this computer, so these takes use ${imageModel(fallback).short}. Setup says how to download it.`}
              </span>
            )}
            {cannotRun && generator.ok && (
              <span className="takes-missing small" role="status">
                {cannotRunLine(ready.projectModel, fallback)}
              </span>
            )}
            {ready.unchecked && generator.ok && (
              <span className="takes-missing small" role="status">
                {UNCHECKED_LINE}
              </span>
            )}
            {ready.checker && (
              <span className="takes-missing small" role="status">
                {CHECKER_MISSING_LINE}
              </span>
            )}
            <div className="takes-make">{controls}</div>
            <span className="faint small">
              1 to {MAX_IMAGE_TAKES_AT_ONCE} at a time · {forTakesText(timed[used], count)}
            </span>
            {copyControls}
            {copyNote?.kind === 'failed' && (
              <span className="adopt-error copy-note" role="alert">
                {copyNote.message}
              </span>
            )}
            {!none && (
              <div className="image-tools-foot">
                <label className="check">
                  <input
                    type="checkbox"
                    checked={showing === 'game'}
                    onChange={(event) => setShowing(event.target.checked ? 'game' : 'model')}
                  />
                  {writtenLabel(row)}
                </label>
                <span className="faint small">
                  <kbd>←</kbd> <kbd>→</kbd> takes · <kbd>C</kbd> choose · <kbd>D</kbd> drop
                  {look && (
                    <>
                      {' '}
                      · <kbd>F</kbd> full screen
                    </>
                  )}
                </span>
              </div>
            )}
          </section>
        </div>
        {copyNote?.kind === 'copying' && (
          <span className="faint small copy-note" role="status">
            {copyingLine(copyNote.title)}
          </span>
        )}
        {copyNote?.kind === 'done' && (
          <span className="saved copy-note" role="status">
            {copiedLine(copyNote.title, copyNote.n)}
          </span>
        )}
        <section
          className="panel image-stage-panel"
          data-area="stage"
          aria-label="The chosen take and one to compare"
        >
          <LetteringWarning row={row} />
          {!open && placeError && (
            <p className="adopt-error images-place-error" role="alert">
              {placeError}
            </p>
          )}
          <div className="image-stage">
            <div className="image-side" data-side="left">
              {replacing && row.place ? (
                <Confirm
                  title="Replace the picture that is already there?"
                  lead={
                    <>
                      <span className="muted images-path">
                        {replaceLead(row.place.file, replacing.n)}
                      </span>
                      {row.place.occupied?.picture && (
                        <Picture
                          src={`/api/images/${encodeURIComponent(id)}/in-the-way?v=${row.place.occupied.version}`}
                          alt="The picture that would be replaced"
                          {...size}
                          limit
                        />
                      )}
                    </>
                  }
                  effects={[]}
                  error={
                    replacing.by === 'choose'
                      ? askError
                      : (refusal(place.data) ?? place.error?.message)
                  }
                  back="Cancel"
                  backDisabled={choose.isPending || place.isPending}
                  onBack={cancelReplacing}
                >
                  <button
                    className="btn btn-primary"
                    type="button"
                    autoFocus
                    {...off(put, (choose.isPending || place.isPending) && WAIT_FOR_CHANGE)}
                    onClick={onReplace}
                  >
                    Replace it with take {replacing.n}
                  </button>
                </Confirm>
              ) : asking && asking.kind !== 'drop' ? (
                <Confirm
                  title={setAsideTitle(asking, frozen.take)}
                  lead={
                    question && (
                      <>
                        {asking.kind === 'unchoose' && (
                          <span className="muted">{unchooseWords(question.from)}</span>
                        )}
                        <SetAsideLists ask={asking} question={question} />
                      </>
                    )
                  }
                  effects={[]}
                  note={
                    question
                      ? setAsideDim(question)
                      : asking.kind === 'unchoose'
                        ? unchooseWords(frozen.take)
                        : undefined
                  }
                  error={askError}
                  back="Cancel"
                  backDisabled={answering.isPending}
                  onBack={cancelAsking}
                >
                  <button
                    className="btn btn-primary"
                    type="button"
                    autoFocus
                    {...off(put, answering.isPending && WAIT_FOR_CHANGE)}
                    onClick={() => {
                      if (asking.kind === 'choose') {
                        onChoose(asking.n, true)
                        return
                      }
                      unchoose.reset()
                      unchoose.mutate(undefined, {
                        onSuccess: (answer) => {
                          if (!answer.ok) return
                          set((v) => ({ ...v, takes: changedOver(v.takes, inGame, null) }))
                          setAsking(null)
                          focusLeft()
                        },
                      })
                    }}
                  >
                    {asking.kind === 'choose'
                      ? choose.isPending
                        ? 'Choosing…'
                        : `Choose take ${asking.n}`
                      : unchoose.isPending
                        ? 'Un-choosing…'
                        : 'Un-choose'}
                  </button>
                </Confirm>
              ) : (
                <LeftSide
                  row={row}
                  chosen={chosenOf(!unread, chosen ?? null)}
                  lostTake={ready.chosenLost?.take}
                  placeLines={
                    row.place && (
                      <PlaceLines
                        place={row.place}
                        busy={put ?? (place.isPending && WAIT_FOR_CHANGE)}
                        onPlace={onPlace}
                        button={placeButton}
                      />
                    )
                  }
                  heading={leftHeading}
                  opener={unchooseButton}
                  unchoosing={unchoose.isPending || open}
                  busy={put}
                  saving={choose.isPending}
                  saved={saved}
                  onUnchoose={() => {
                    unchoose.reset()
                    setFrozen({
                      question: setAsideQuestion(row, { kind: 'unchoose' }),
                      take: chosen?.n ?? 0,
                    })
                    setAsking({ kind: 'unchoose' })
                  }}
                  size={size}
                  id={id}
                  lookError={lookError}
                  showing={showing}
                />
              )}
            </div>
            <div className="image-side" data-side="right">
              <div className="take-row">
                <span className="lbl" ref={rightHeading} tabIndex={-1}>
                  Comparing
                </span>
                {rightTake ? (
                  <>
                    <span aria-hidden="true">{' · '}</span>
                    <b>Take {rightTake.n}</b>
                    <TakeMarks take={rightTake} kind="heading" />
                    <div className="image-take-actions">
                      <button
                        type="button"
                        ref={dropButton}
                        className="btn btn-ghost btn-small"
                        {...off(!canDrop && dropWhy, open && QUESTION_OPEN_WHY)}
                        onClick={() => request({ kind: 'drop', n: rightTake.n })}
                      >
                        Drop <kbd>D</kbd>
                      </button>
                      <button
                        type="button"
                        ref={chooseButton}
                        className="btn btn-primary btn-small"
                        {...off(
                          !canChoose(rightTake) && chooseWhy(rightTake),
                          open && QUESTION_OPEN_WHY,
                        )}
                        onClick={() => request({ kind: 'choose', n: rightTake.n })}
                      >
                        Choose <kbd>C</kbd>
                      </button>
                    </div>
                  </>
                ) : (
                  chosen && <b>{busy ? 'Other takes on their way' : 'No other takes yet'}</b>
                )}
              </div>
              {rightTake ? (
                <>
                  {asking?.kind === 'drop' && question ? (
                    <Confirm
                      title={setAsideTitle(asking, asking.n)}
                      lead={<SetAsideLists ask={asking} question={question} />}
                      effects={[]}
                      error={askError}
                      back="Cancel"
                      backDisabled={drop.isPending}
                      onBack={cancelAsking}
                    >
                      <button
                        className="btn btn-primary"
                        type="button"
                        autoFocus
                        {...off(put, drop.isPending && WAIT_FOR_CHANGE)}
                        onClick={() => onDrop(asking.n, true)}
                      >
                        {drop.isPending ? 'Dropping…' : `Drop take ${asking.n}`}
                      </button>
                    </Confirm>
                  ) : (
                    <>
                      <TakePicture
                        id={id}
                        take={rightTake}
                        row={row}
                        lookError={lookError}
                        showing={showing}
                      />
                    </>
                  )}
                  <div className="image-notes">
                    {!(asking?.kind === 'drop' && question) && (
                      <TakeCheckNote id={id} take={rightTake} />
                    )}
                    {lookError !== null && (
                      <span className="faint small">Fix the style to choose this take.</span>
                    )}
                  </div>
                </>
              ) : (
                <EmptyFrame
                  title={
                    busy
                      ? `${chosen ? 'Other takes' : 'Takes'} are on their way — each shows here once it is made.`
                      : chosen
                        ? 'No other takes yet — make a few more to compare with the chosen one.'
                        : 'Make takes to compare them here.'
                  }
                  {...size}
                />
              )}
            </div>
          </div>
          {!open && problem && <span className="adopt-error">{problem}</span>}
          {!open && error && <span className="adopt-error">{error.message}</span>}
        </section>
        <section className="panel takes-panel image-takes" data-area="strip" aria-label="Takes">
          <div className="takes-head">
            <h2>{onMake.length === 0 ? 'Takes' : `Takes · ${onMake.length}`}</h2>
            {hiddenLine && (
              <p className="faint small takes-hidden">
                {hiddenLine.text}
                {hiddenLine.link && (
                  <>
                    {' '}
                    <button type="button" className="patch-back" onClick={onShowHistory}>
                      {SEE_HISTORY_LINK}
                    </button>
                  </>
                )}
              </p>
            )}
          </div>
          <span className="sr-only" role="status">
            {news.said}
          </span>
          {unread && !none && (
            <span className="takes-missing small">
              Choosing, dropping and un-choosing wait until the images lock can be read. You can
              still look and make more takes.
            </span>
          )}
          <div className="image-thumbs" data-strip>
            {rowOrder(onMake, making, failed).map((entry) => {
              if (entry.kind !== 'take') {
                return (
                  <PendingThumb
                    key={entry.n}
                    take={entry}
                    retryOff={retryOff(entry.kind === 'failed' ? entry.failed.like : undefined)}
                    onRetry={() => onRetry(entry.n)}
                    onGone={() => focusOn(entry.n, true)}
                    {...size}
                  />
                )
              }
              const t = entry.take
              const src =
                showing === 'game' ? gameSource(id, t, row, lookError) : modelSource(id, t)
              const picture = src ? (
                <Picture
                  src={src}
                  alt=""
                  {...(showing === 'game' ? size : { width: t.width, height: t.height })}
                />
              ) : (
                <div
                  className="image-take-empty"
                  style={{ aspectRatio: `${row.width} / ${row.height}` }}
                />
              )
              const label = (
                <span className="image-thumb-label">
                  <span className="grow">Take {t.n}</span>
                  <TakeMarks take={t} kind="thumb" wasChosen={t.n === wasChosen} />
                </span>
              )
              // The chosen take already stands on the left: it is marked here, not pressed.
              if (t === chosen) {
                return (
                  <div key={t.n} className="image-thumb image-thumb-chosen" data-chosen="true">
                    {picture}
                    {label}
                  </div>
                )
              }
              return (
                <button
                  type="button"
                  key={t.n}
                  className="image-thumb mark-card"
                  data-marked={t.n === onRight ? 'true' : undefined}
                  aria-pressed={t.n === onRight}
                  ref={(el) => {
                    if (el) thumbs.current.set(t.n, el)
                    else thumbs.current.delete(t.n)
                  }}
                  onClick={() => compare(t.n)}
                >
                  {picture}
                  {label}
                </button>
              )
            })}
          </div>
        </section>
      </div>
      {fullScreen(look, lookStep)}
    </>
  )
}

/**
 * Whether the game's file of the chosen take is what the game will get: not while it waits for its
 * lettering, is about to be written again or is not there, when the take itself is shown instead.
 */
function gameHasIt(row: ImageRow): boolean {
  return row.status !== 'waiting' && !row.laidOn?.needsLaying && !row.place?.gone
}

/** The left side: the chosen take, the game's own image, or nothing. */
function LeftSide({
  row,
  chosen: inGame,
  lostTake,
  heading,
  opener,
  unchoosing,
  busy,
  saving,
  saved,
  onUnchoose,
  size,
  id,
  lookError,
  showing,
  placeLines,
}: {
  /** What is said of where the chosen picture is saved. */
  placeLines?: ReactNode
  row: ImageRow
  chosen: Chosen<ImageTakeView>
  /** The take in the game whose picture the studio has lost, the game still having its copy. */
  lostTake: number | undefined
  heading: React.RefObject<HTMLSpanElement | null>
  opener: React.RefObject<HTMLButtonElement | null>
  unchoosing: boolean
  /** Why the image cannot be changed now, or null. */
  busy: string | null
  saving: boolean
  saved: number
  onUnchoose: () => void
  size: { width: number; height: number }
  id: string
  lookError: string | null
  showing: Showing
}) {
  const waiting = row.status === 'waiting'
  const label = (
    <span className="lbl" ref={heading} tabIndex={-1}>
      {waiting ? 'Chosen' : standingLabel(row)}
    </span>
  )
  // The lock cannot be read: nothing is claimed about which take the game shows.
  if (!inGame.known) {
    return (
      <div className="image-side-unknown" data-unknown="true">
        <div className="take-row">{label}</div>
        <b>The images lock could not be read</b>
        <EmptyFrame {...size} />
        <span className="faint small">{takeUnknownText(row)}</span>
      </div>
    )
  }
  const chosen = inGame.take
  if (chosen) {
    return (
      <>
        <div className="take-row">
          {label}
          <span aria-hidden="true">{' · '}</span>
          <b>Take {chosen.n}</b>
          {waiting && <span>{` · ${WAITING_CAPTION}`}</span>}
          <TakeMarks take={chosen} kind="heading" inGame />
          <div className="image-take-actions">
            <button
              type="button"
              ref={opener}
              className="btn btn-small"
              {...off(busy, unchoosing && WAIT_FOR_CHANGE)}
              onClick={onUnchoose}
            >
              Un-choose
            </button>
          </div>
        </div>
        <TakePicture
          id={id}
          take={chosen}
          row={row}
          lookError={lookError}
          showing={showing}
          current={gameHasIt(row)}
          saving={saving}
          saved={saved}
        />
        {/* One block: the side has one row for all that stands under its picture. */}
        <div className="image-notes">
          {placeLines}
          <TakeCheckNote id={id} take={chosen} />
        </div>
      </>
    )
  }
  if (lostTake !== undefined) {
    return (
      <>
        <div className="take-row">
          {label}
          <span aria-hidden="true">{' · '}</span>
          <b>Take {lostTake}</b>
        </div>
        {row.place?.gone ? (
          <EmptyFrame title="The file is not there." {...size} />
        ) : (
          <Picture
            // The take is in the address: a browser keeps what it loaded at an address.
            src={`/api/images/${encodeURIComponent(id)}/current?take=${lostTake}`}
            alt={lostTakeAlt(row, lostTake)}
            {...size}
            limit
          />
        )}
        <div className="image-notes">
          {!row.place?.gone && <span className="faint small">{lostCopyText(row, lostTake)}</span>}
          {placeLines}
        </div>
      </>
    )
  }
  // Where a chosen take will go, for a picture with a place of its own that can be saved.
  const goesTo =
    row.place && !row.place.problem ? (
      <>
        {CHOOSE_SAVES_TO} <Path file={row.place.file} />
      </>
    ) : null
  if (row.gameFile) {
    return (
      <>
        <div className="take-row">
          {label}
          <b>The game&apos;s own image</b>
        </div>
        {row.gameFile.exists ? (
          <Picture
            src={`/api/images/${encodeURIComponent(id)}/current`}
            alt="The game's own image"
            {...size}
            limit
          />
        ) : (
          <EmptyFrame title="The file is not there." {...size} />
        )}
        <div className="image-notes">
          <span className="mono muted small">{row.gameFile.file}</span>
          {!row.place?.problem && (
            <span className="faint small">{goesTo ?? chooseReplaceHint(row)}</span>
          )}
        </div>
      </>
    )
  }
  return (
    <>
      <div className="take-row">{label}</div>
      <EmptyFrame
        title="No picture yet"
        hint={row.place?.problem ? undefined : (goesTo ?? chooseFinishHint(row))}
        {...size}
      />
    </>
  )
}
