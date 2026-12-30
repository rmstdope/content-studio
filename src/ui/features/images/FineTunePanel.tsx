import { NotBuiltBox } from './NotBuiltBox'
import { ReadFailedBox, ReadFailedLine, useReadError } from '../../components/ReadFailedNotice'
import { lookedCard, useFollowsLooked } from './useFollowsLooked'
import { lostTakeText } from '../../../core/chosenPicture'
import { fieldOwnsKeys, NOT_YET, useDocumentKeys, usePendingFocus } from './useWorkbenchKeys'
import { paintedEarlierOf } from '../../../core/imagePatches'
import { usedEarlierButton, usedEarlierSentence } from '../../remakeText'
import { WholeMarkLink } from './WholeMarkLink'
import { useDropAtOnce } from './useDropAtOnce'
import { DropFailedLine } from './DropFailedLine'
import { useWorkbenchMark } from './useWorkbenchMark'
import { useJobOpen } from './ImageJobTabs'
import { FitPicture } from './FitPicture'
import { useImageBusy } from './ImageBusy'
import { Confirm } from '../../components/Confirm'
import { LookBox, useFullScreenLook } from './useFullScreenLook'
import { ChangeBadge, ChangeNote } from './MarkTag'
import { HistoryMenu } from './HistoryMenu'
import { browserClock, type DelayClock } from '../../delayClock'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  chooseNowQuestion,
  fineTuneHistory,
  shortened,
  type FineTuneFailedView,
  type FineTuneMakingView,
  type FineTuneView,
  type UseFineTuneAnswer,
} from '../../../core/imageFineTunes'
import {
  EDIT_SETUP_LINE,
  editModel,
  startEditModel,
  type EditModelId,
} from '../../../core/imageModels'
import type { CopyGroup, CopySource } from '../../../core/imageCopy'
import {
  FINE_TUNE_LIKE_TITLE,
  fineTuneLikeFooter,
  likeCardText,
  likeGroups,
  MOVED_FROM_WORDS_ONLY,
  NAMED_IN_WORDS,
  type PatchLike,
} from '../../../core/imagePatchLike'
import { LikeLine, LookingLike } from './LikeLine'
import type { PatchArea } from '../../../core/imagePatches'
import type { ImageRow } from '../../../core/images'
import { rightAfterDrop, stepRight } from '../../../core/imageTakes'
import { timeText } from '../../../core/takeTimes'
import {
  useChooseImageTake,
  useDropFineTune,
  useImageTakes,
  useFineTunes,
  useFineTuneLike,
  useMakeFineTunes,
  useMarkFineTuneSeen,
  useStopFineTunes,
  useUnacceptImageChange,
  useUseFineTune,
} from '../../api'
import {
  acceptedLinePieces,
  acceptFailedText,
  FINE_TUNE_MARK_LEAD,
  FINE_TUNE_NO_MARK,
  FINE_TUNE_WHOLE,
  MARK_WHOLE_LINK,
  IMAGES_LOCK_WHY,
  leftOutOfDatePieces,
  sizeStillOutPieces,
  undoAcceptFailedText,
  JUST_FINISHED,
  modelMissingWhy,
  refusal,
  STYLE_BROKEN_WHY,
  WAIT_FOR_CHANGE,
} from '../../imagesText'
import { Pieces } from '../../components/Pieces'
import { progressOf } from '../../musicTakesText'
import { off } from '../../off'
import { Problems } from '../../components/Problems'
import { EditModelMenu } from './EditModelMenu'
import { unlessStopped } from '../../studioStopped'
import {
  cameAlongLine,
  likeMakeOff,
  pictureCaption,
  stageCaption,
  standingMark,
} from '../../../core/pictureStanding'

/** How many fine-tunes one press can make. */
const MAX_AT_ONCE = 10

/** How long a card that has just turned ready keeps Choose and Drop off, in milliseconds. */
const SETTLE_MS = 1000

/** The keys the open Fine-tune tab hears anywhere on the page. */
const KEYS = new Set(['ArrowLeft', 'ArrowRight', 'c', 'd', 's', 'z'])

/** The fine-tunes' board among an image's drops; no patch id has a colon. */
const FINE_TUNES = 'fine-tunes:'

/** Why the pick and the model cannot change while fine-tunes are being made. */
const BUSY_CHANGE =
  'Fine-tunes are being made for this picture. Change this when they are done, or Stop.'

/** What a fine-tune being made says: its wait, or about how long is left. */
function leftText(making: FineTuneMakingView): string {
  if (making.state === 'waiting') return 'waiting'
  const left = making.expected - making.elapsed
  return left <= 0 ? 'taking longer than expected' : `about ${timeText(left, 'up')} left`
}

/** The text of the Make button: the count is the one in the menu beside it. */
function makeLabel(count: number): string {
  return `Make ${count} fine-tune${count === 1 ? '' : 's'}`
}

/** A fine-tune laid over the picture it was made from, as a card's picture. */
function Thumb({ base, over, size }: { base: string; over: string | null; size: PatchArea }) {
  return (
    <span className="patch-closeup" style={{ aspectRatio: `${size.width} / ${size.height}` }}>
      {[base, over].map(
        (src) =>
          src && (
            <img
              key={src}
              src={src}
              alt=""
              draggable={false}
              style={{ left: 0, top: 0, width: '100%', height: '100%' }}
            />
          ),
      )}
    </span>
  )
}

/** The second sentence of the green line: what was counted as up to date, or why not. */
function CameAccepted({
  answer,
  undone,
  undoError,
  actName,
  actNameOf,
}: {
  answer: Extract<UseFineTuneAnswer, { ok: true }>
  undone: boolean
  undoError: string | null
  actName: string
  actNameOf: (id: string | null) => string | null
}) {
  const change = answer.actStyleChange && {
    now: actNameOf(answer.actStyleChange.now),
    was: actNameOf(answer.actStyleChange.was),
  }
  const changes = answer.behindChanges
  if (answer.behind.includes('the size'))
    return (
      <span>
        <Pieces pieces={sizeStillOutPieces(changes)} />
      </span>
    )
  if (answer.acceptFailed !== undefined) {
    const failed = acceptFailedText(answer.acceptFailed, changes, actName, change)
    return (
      <span>
        <span className="adopt-error">{failed.why}</span> <Pieces pieces={failed.rest} />
      </span>
    )
  }
  if (!answer.accepted) return null
  if (undone)
    return (
      <span>
        <Pieces pieces={leftOutOfDatePieces(changes, actName, change)} />
      </span>
    )
  return (
    <>
      <span>
        <Pieces pieces={acceptedLinePieces(changes, answer.from, actName, change)} />
      </span>
      {undoError !== null && (
        <>
          {' '}
          <span className="adopt-error">
            {unlessStopped(undoError, undoAcceptFailedText(undoError))}
          </span>
        </>
      )}
    </>
  )
}

/**
 * The Fine-tune tab of an image: the picture in the game (the chosen take, or the game's own
 * image) as one large picture to mark and to lay fine-tunes over, with Before / after, Drop and
 * Choose under it; the History of the picture with its Undo, the words and the Make controls on
 * the right; and the fine-tunes as thumbs in a strip. Choosing one makes it the image's next
 * take, chosen. C, D, S, Z and the arrows act anywhere on the page while the tab is open.
 */
export function FineTunePanel({
  row,
  actName = 'the act',
  actNameOf = () => null,
  clock = browserClock,
  onRemake,
  historyAsked = false,
  onHistoryAsked,
  copyGroups = [],
}: {
  /** The images fine-tunes can be told to look like, by act (`copySources`). */
  copyGroups?: readonly CopyGroup[]
  /** Make's link asked for History to be open; `onHistoryAsked` says it is. */
  historyAsked?: boolean
  onHistoryAsked?: () => void
  row: ImageRow
  /** The act's short name, for its style among the reasons. */
  actName?: string
  /** The short name of the act with this id, for a shared image's change of act style. */
  actNameOf?: (id: string | null) => string | null
  /** What times the second a card that has just turned ready is off; a test gives its own. */
  clock?: DelayClock
  /** Opens the Patches tab to make again the patches that kept an earlier take's colours. */
  onRemake?: (() => void) | undefined
}) {
  const query = useFineTunes(row.id)
  const make = useMakeFineTunes(row.id)
  const stop = useStopFineTunes(row.id)
  const { mutateAsync: sendDrop } = useDropFineTune(row.id)
  const dropping = useDropAtOnce(row.id, FINE_TUNES, sendDrop)
  const use = useUseFineTune(row.id)
  const unaccept = useUnacceptImageChange(row.id)
  // Undo accept was pressed on the line and went through.
  const [undone, setUndone] = useState(false)
  const closeButton = useRef<HTMLButtonElement>(null)
  const choose = useChooseImageTake(row.id)
  const takesQuery = useImageTakes(row.id)
  const tunesUnread = useReadError(query)
  const takesUnread = useReadError(takesQuery)
  const unread = tunesUnread ?? takesUnread
  const seen = useMarkFineTuneSeen(row.id)
  const jobOpen = useJobOpen()
  // While a fine-tune is being put in the game, nothing that would be lost can be done.
  const put = useImageBusy()
  const [words, setWords] = useState('')
  // The mark belongs to the picture it was dragged on; another picture has none.
  const [marked, setMarked] = useState<{ picture: string; area: PatchArea } | null>(null)
  // The model picked in the menu: not remembered past the page, so it starts on `startEditModel`.
  const [pick, setPick] = useState<EditModelId | null>(null)
  const [count, setCount] = useState(4)
  // The image new fine-tunes are to look like: it goes with the words, and is saved nowhere.
  const [picked, setPicked] = useState<CopySource | null>(null)
  // Its window is open, and the tab's keys rest.
  const [picking, setPicking] = useState(false)
  const likeQuery = useFineTuneLike(row.id, picked && { image: picked.id, title: picked.title })
  const likeError = useReadError(likeQuery)
  const [looking, setLooking] = useState<number | null>(null)
  const [showing, setShowing] = useState(true)
  // What a use brought along, with the picture it was made from: the line is about the picture in
  // the game then or the new take, and goes quiet when another take is chosen.
  const [came, setCame] = useState<{
    answer: Extract<UseFineTuneAnswer, { ok: true }>
    from: string
  } | null>(null)
  // The question before a Choose stops fine-tunes being made: those being made since it was asked.
  const [ask, setAsk] = useState<{ n: number; pending: number[]; picture: string } | null>(null)
  // What was written and marked when Choose was pressed, and whether the words were touched since.
  const pressed = useRef<{ mark: object | null; like: object | null; typed: boolean } | null>(null)
  // The take the green line has been given for, so it is given once.
  const lined = useRef<string | null>(null)
  // The fine-tune this page has seen being put in the game.
  const watched = useRef<string | null>(null)
  const chooseButton = useRef<HTMLButtonElement>(null)
  const focusOn = usePendingFocus<number | 'words' | 'clear' | 'choose' | { stop: number }>(
    (want) => {
      const target =
        want === 'choose'
          ? chooseButton.current
          : want === 'words'
            ? wordsBox.current
            : want === 'clear'
              ? clearButton.current
              : typeof want === 'number'
                ? cards.current.get(want)
                : stops.current.get(want.stop)
      // A Stop that is not there yet waits for the page to show the next fine-tune being made.
      return !target && typeof want === 'object' ? NOT_YET : target
    },
    query.data,
  )
  const asked = useRef(new Set<number>())
  const changing = useRef(false)
  const lookedNow = useRef<number | null>(null)
  const cameShown = useRef(false)
  const wordsBox = useRef<HTMLTextAreaElement>(null)
  const clearButton = useRef<HTMLButtonElement>(null)
  const cards = useRef(new Map<number, HTMLButtonElement>())
  const stops = useRef(new Map<number, HTMLButtonElement>())
  const markOn = useWorkbenchMark()
  // The keys are heard anywhere on the page, but only while this tab is the open one.
  const keys = useDocumentKeys(jobOpen)
  const fullScreen = useFullScreenLook(jobOpen)

  const read = query.data && 'picture' in query.data ? query.data : null
  // A dropped one is off the page from the press, before the studio has answered.
  const stays = ({ n }: { n: number }) => !dropping.hidden(n)
  const view = read && {
    ...read,
    tunes: read.tunes.filter(stays),
    making: read.making.filter(stays),
    failed: read.failed.filter(stays),
  }
  const viewKey =
    view && (view.picture.kind === 'take' ? `take-${view.picture.n}` : view.picture.kind)
  const tunes = view?.tunes ?? []
  // A card that turns ready while the page is open keeps its buttons off for a second, so a click
  // meant for its Stop does not land on Choose. Cards there when the picture is first seen do not.
  const seenReady = useRef<{ picture: string; ns: Set<number> } | null>(null)
  const readyAt = useRef(new Map<number, number>())
  const [, tick] = useState(0)
  if (view) {
    const pic = view.picture.kind === 'take' ? `take-${view.picture.n}` : view.picture.kind
    if (seenReady.current?.picture !== pic) {
      seenReady.current = { picture: pic, ns: new Set(tunes.map((t) => t.n)) }
      readyAt.current.clear()
    }
    for (const t of tunes)
      if (!seenReady.current.ns.has(t.n)) {
        seenReady.current.ns.add(t.n)
        readyAt.current.set(t.n, clock.now())
      }
  }
  const justFinished = (n: number) => clock.now() < (readyAt.current.get(n) ?? 0) + SETTLE_MS
  useEffect(() => {
    // The soonest card still settling is the next to turn on; this effect runs again after it.
    const ends = [...readyAt.current.values()]
      .map((at) => at + SETTLE_MS - clock.now())
      .filter((left) => left > 0)
    if (ends.length === 0) return
    const next = Math.min(...ends)
    return clock.after(next, () => tick((n) => n + 1))
  })
  const strip = tunes.map((t) => t.n)
  const fallback = tunes.at(-1)?.n ?? null
  const lookingAt = looking !== null && strip.includes(looking) ? looking : fallback
  const shown = tunes.find((t) => t.n === lookingAt) ?? null

  useEffect(() => {
    if (lookingAt !== looking) setLooking(lookingAt)
  })
  /** The green line for a fine-tune now in the game; what was there at Choose, untouched, goes. */
  const inTheGame = (answer: Extract<UseFineTuneAnswer, { ok: true }>, from: string) => {
    const line = `${row.id}:${answer.take}`
    if (lined.current === line) return
    lined.current = line
    setCame({ answer, from })
    setUndone(false)
    unaccept.reset()
    setLooking(null)
    const was = pressed.current
    if (!was) return
    pressed.current = null
    if (!was.typed) setWords('')
    // A pick made since is kept too.
    setPicked((now) => (now === was.like ? null : now))
    // A mark made since is kept, now on the new picture.
    setMarked((now) =>
      now === was.mark || !now ? null : { picture: `take-${answer.take}`, area: now.area },
    )
  }
  // A page that watched it go in (also after a reload, or coming back) gets the green line too.
  useEffect(() => {
    if (view?.using) {
      watched.current = view.using.id
    } else if (view?.used && view.used.id === watched.current) {
      watched.current = null
      inTheGame(view.used.answer, view.used.from)
    }
  })
  // The question goes when there is nothing left of what it asks about.
  const pendingNow = [...(view?.making.map((m) => m.n) ?? []), ...(view?.elsewhere ?? [])].filter(
    (n) => n !== ask?.n,
  )
  const askedFinished = ask?.pending.filter((n) => tunes.some((t) => t.n === n)) ?? []
  useEffect(() => {
    if (!ask) return
    const moot =
      put !== null ||
      ask.picture !== viewKey ||
      !tunes.some((t) => t.n === ask.n) ||
      (pendingNow.length === 0 && askedFinished.length === 0)
    if (moot) {
      setAsk(null)
      focusOn('choose', true)
    } else if (pendingNow.some((n) => !ask.pending.includes(n))) {
      setAsk({ ...ask, pending: [...new Set([...ask.pending, ...pendingNow])] })
    }
  })
  const keepThem = () => {
    setAsk(null)
    focusOn('choose', true)
  }
  useEffect(() => {
    if (!ask || !jobOpen) return
    const listen = (event: KeyboardEvent) => {
      // In full screen Esc is the browser's, and leaves full screen.
      if (event.key !== 'Escape' || document.fullscreenElement) return
      event.preventDefault()
      keepThem()
    }
    document.addEventListener('keydown', listen)
    return () => document.removeEventListener('keydown', listen)
  })
  // A fine-tune laid over the picture once is no longer "new".
  useEffect(() => {
    if (jobOpen && shown?.isNew && !asked.current.has(shown.n)) {
      asked.current.add(shown.n)
      seen.mutate(shown.n)
    }
  })
  useFollowsLooked(cards, lookingAt)
  // The words box grows with its words, so none are out of view; a height dragged taller stays.
  useLayoutEffect(() => {
    const box = wordsBox.current
    if (!box) return
    if (words === '') {
      box.style.height = ''
      return
    }
    if (box.scrollHeight > box.clientHeight)
      box.style.height = `${box.scrollHeight + (box.offsetHeight - box.clientHeight)}px`
  }, [words, view?.picture.kind])

  // Another take chosen in Takes ends the line about the last use (not the new take it made).
  const shownKey = !view
    ? null
    : view.picture.kind === 'take'
      ? `take-${view.picture.n}`
      : view.picture.kind === 'game'
        ? 'game'
        : 'none'
  // The source take may keep the line only until the new take has been shown: after that, only the
  // new take does, so Undo, a History step or a choose in Make ends it.
  if (!came) cameShown.current = false
  else if (shownKey === `take-${came.answer.take}`) cameShown.current = true
  const cameHere =
    came &&
    (shownKey === `take-${came.answer.take}` ||
      (!cameShown.current && (shownKey === null || shownKey === came.from)))
      ? came.answer
      : null
  if (came && !cameHere) setCame(null)
  // Read from the row, so that answering a patch takes it off the line.
  const painted =
    cameHere && row.chosen.known && row.chosen.take === cameHere.take ? paintedEarlierOf(row) : []
  keys.current = () => {}
  if (query.data && !('picture' in query.data))
    return <Problems title="The takes could not be listed" problems={query.data.problems} />
  if (!query.data && tunesUnread)
    return <ReadFailedBox what="The takes could not be read" error={tunesUnread} shown={false} />
  if (!view)
    return (
      <section className="panel fine-tune" aria-label="Fine-tune the picture">
        <h2 className="sr-only">Fine-tune the picture</h2>
      </section>
    )
  if (view.picture.kind === 'none') {
    return (
      <section className="panel fine-tune" aria-label="Fine-tune the picture">
        <h2 className="sr-only">Fine-tune the picture</h2>
        <NotBuiltBox maker={view.maker} />
        <p className="muted">
          {view.picture.chosenLost === undefined
            ? "There's no picture to fine-tune yet. Make takes and choose one, then change it here."
            : lostTakeText(view.picture.chosenLost.take)}
        </p>
      </section>
    )
  }

  const { picture } = view
  const pictureKey = picture.kind === 'take' ? `take-${picture.n}` : 'game'
  // While one is put in, the picture changes under the mark: it stays with the person.
  const mark = marked && (marked.picture === pictureKey || put) ? marked.area : null
  const marking = markOn({
    take: picture,
    mark,
    onMark: (area) => setMarked({ picture: pictureKey, area }),
    // The link goes once the whole picture is marked: focus moves to Clear the mark.
    onLinkGone: () => focusOn('clear', true),
  })
  const model = pick ?? startEditModel(view.models)
  const id = encodeURIComponent(row.id)
  const baseSrc =
    picture.kind === 'take'
      ? `/api/images/${id}/takes/${picture.n}`
      : `/api/images/${id}/fine-tunes/base`
  const tuneSrc = (n: number) => `/api/images/${id}/fine-tunes/${n}`
  // Until the studio has stopped one, it is still being made: Make waits for that.
  const busy = (read?.making.length ?? 0) > 0
  // How the picked image stands; until that is read, as the window showed it.
  const likeRead = likeQuery.data ?? null
  const like: PatchLike | undefined = picked
    ? (likeRead ?? {
        image: picked.id,
        title: picked.title,
        // One that could not be read claims nothing of the image.
        state: likeError ? 'unknown' : 'ready',
        take: picked.take,
        ...(picked.ownList && { ownList: true as const }),
      })
    : undefined
  // A picture to look like is painted by klein alone: the menu moves there, the pick is kept.
  const used: EditModelId = like ? 'klein' : model
  const moved = !!like && model === 'qwen-edit'
  const likeWhy = !like
    ? null
    : likeRead
      ? likeMakeOff(like)
      : likeError
        ? `${like.title} could not be read.`
        : WAIT_FOR_CHANGE
  const modelHere = view.models[used] === 'whole'
  const words1 = words.trim()
  const makeWhy = row.place?.problem
    ? row.place.problem
    : put
      ? put
      : !view.maker.ok
        ? view.maker.message
        : !modelHere
          ? modelMissingWhy(editModel(used).name)
          : likeWhy
            ? likeWhy
            : words1 === ''
              ? 'Say what to change first.'
              : busy || make.isPending
                ? 'Fine-tunes are being made for this picture. Make more when they are done, or Stop.'
                : null
  const menuWhy = put
    ? put
    : !view.maker.ok
      ? view.maker.message
      : busy || make.isPending
        ? BUSY_CHANGE
        : null
  const takes = takesQuery.data && 'takes' in takesQuery.data ? takesQuery.data : null
  // The two queries refresh separately: until the takes know the chosen take, History says nothing.
  const chosenN = picture.kind === 'take' ? picture.n : null
  const history =
    takes && (chosenN === null || takes.takes.some((t) => t.n === chosenN))
      ? fineTuneHistory(takes.takes, chosenN)
      : null
  const changingPicture = use.isPending || dropping.going || choose.isPending
  // Choosing (a fine-tune, or an earlier or later step) is refused while the lock cannot be read or the style is broken.
  const chooseWhy = put
    ? put
    : takes && !takes.chosen.known
      ? IMAGES_LOCK_WHY
      : takes?.lookError
        ? STYLE_BROKEN_WHY
        : changingPicture
          ? WAIT_FOR_CHANGE
          : null
  // Why a use failed is on the line under the tabs; here only what that line does not say.
  // Why a drop failed stands under the strip the fine-tune comes back to (as-je02).
  const problem =
    refusal(make.data) ?? (view.useFailed ? null : refusal(use.data)) ?? refusal(choose.data)
  const error = make.error ?? (view.useFailed ? null : use.error) ?? stop.error ?? choose.error
  const items = [
    ...tunes.map((t) => ({
      n: t.n,
      tune: t as FineTuneView | null,
      making: null as FineTuneMakingView | null,
      failed: null as FineTuneFailedView | null,
    })),
    ...view.making.map((m) => ({ n: m.n, tune: null, making: m, failed: null })),
    ...view.failed.map((f) => ({ n: f.n, tune: null, making: null, failed: f })),
  ].sort((a, b) => a.n - b.n)

  // Where the page looks now, for a failed drop that is answered renderings later.
  lookedNow.current = lookingAt
  const onDrop = (n: number) => {
    if (put || changing.current || justFinished(n)) return
    const next = strip.includes(n) ? rightAfterDrop(strip, n) : lookingAt
    // After a card being made is stopped, the next one to be made is where focus goes.
    const nextMaking = view.making.find((m) => m.n > n && m.state === 'waiting')
    const wasMaking = view.making.some((m) => m.n === n)
    const before = lookingAt
    // An earlier action's answer must not stand where this drop's reason goes.
    // One still on its way is left alone: reset, its refusal would never be said.
    for (const mutation of [make, choose, stop]) if (!mutation.isPending) mutation.reset()
    setLooking(next)
    dropping.drop(n, () => {
      // A failed drop looks at the fine-tune it did, unless the page has moved on since.
      if (lookedNow.current !== next) return
      setLooking(before)
      if (!fieldOwnsKeys(document.activeElement)) focusOn(before ?? 'words', true)
    })
    focusOn(wasMaking && nextMaking ? { stop: nextMaking.n } : (next ?? 'words'), true)
  }
  const putIn = (n: number) => {
    setAsk(null)
    use.reset()
    dropping.clear()
    changing.current = true
    // A mark left on another picture is not this one's, and must not come back while this goes in.
    const kept = marked?.picture === pictureKey ? marked : null
    setMarked(kept)
    pressed.current = { mark: kept, like: picked, typed: false }
    use.mutate(n, {
      onSuccess: (answer) => {
        // Focus is not sent to the words box: Z right after a choose is Undo, not a letter.
        if (answer.ok) inTheGame(answer, pictureKey)
      },
      onSettled: () => {
        changing.current = false
      },
    })
  }
  /** Chooses fine-tune `n`, asking first when others being made would be lost. */
  const onUse = (n: number) => {
    if (put || changing.current || dropping.going || justFinished(n)) return
    const pending = [...view.making.map((m) => m.n), ...(view.elsewhere ?? [])]
    if (pending.length === 0) putIn(n)
    else setAsk({ n, pending, picture: pictureKey })
  }
  /** Chooses an earlier or later step of the history again: an ordinary choose of that take. */
  const onStep = (n: number) => {
    if (changing.current || chooseWhy !== null) return
    choose.reset()
    use.reset()
    dropping.clear()
    changing.current = true
    choose.mutate(n, {
      onSuccess: (answer) => {
        if (!answer.ok) return
        setLooking(null)
        setMarked(null)
      },
      onSettled: () => {
        changing.current = false
      },
    })
  }
  keys.current = (event) => {
    const target = event.target
    if (picking) return
    if (marking.wholeKey(event)) return
    if (event.metaKey || event.ctrlKey || event.altKey) return
    const key = event.key.toLowerCase()
    if (!KEYS.has(event.key) && !KEYS.has(key)) return
    // Keys typed into a field or menu are its own.
    if (fieldOwnsKeys(target)) return
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault()
      stepTune(event.key === 'ArrowLeft' ? -1 : 1)
      return
    }
    if (key === 's') {
      event.preventDefault()
      if (shown) setShowing((on) => !on)
      return
    }
    // Held down, C, D and Z would choose and drop back and forth; an open question keeps them.
    if (event.repeat || ask) return
    if (key === 'c' && shown && chooseWhy === null) {
      event.preventDefault()
      onUse(shown.n)
    }
    if (key === 'd' && shown) {
      event.preventDefault()
      onDrop(shown.n)
    }
    if (key === 'z' && history?.undoTo != null) {
      event.preventDefault()
      onStep(history.undoTo)
    }
  }

  const overlaid = showing ? shown : null
  const question =
    ask &&
    chooseNowQuestion(ask.n, {
      making: pendingNow,
      finished: askedFinished,
      others: strip.filter((n) => n !== ask.n && !ask.pending.includes(n)),
    })
  const stepTune = (by: -1 | 1) => {
    const next = stepRight(strip, lookingAt, by)
    if (next !== null) setLooking(next)
  }
  const look = {
    name: shown
      ? `Fine-tune ${shown.n}${showing ? '' : ' · before'}`
      : picture.kind === 'take'
        ? `Take ${picture.n}`
        : "The game's own image",
    // The card it was opened from may no longer be the one looked at.
    focusBack: (before: HTMLElement) => lookedCard(cards.current, lookingAt, before) ?? before,
    // S switches before and after as on the tab; the rest of the tab's keys stay out (as-o7g9).
    onKey: (key: string) => {
      if (key !== 's' || !shown) return false
      setShowing((on) => !on)
      return true
    },
    view: (
      <LookBox shape={picture}>
        <img className="patch-take" src={baseSrc} alt="" />
        {overlaid && <img className="patch-over" src={tuneSrc(overlaid.n)} alt="" />}
        {marking.seen}
      </LookBox>
    ),
  }
  const stepLabel = (step: Extract<(typeof steps)[number], { kind: 'take' }>) =>
    [
      `Take ${step.n}`,
      step.inGame && standingMark(row),
      step.from === 'game' && "from the game's own image",
      step.words === null ? 'made from the prompt' : `“${shortened(step.words)}”`,
      step.like !== undefined && likeCardText(step.like),
    ]
      .filter(Boolean)
      .join(' · ')
  const steps = history?.steps ?? []
  return (
    <section className="panel fine-tune" aria-label="Fine-tune the picture">
      <h2 className="sr-only">Fine-tune the picture</h2>
      <NotBuiltBox maker={view.maker} />
      {unread && <ReadFailedBox what="The takes could not be read" error={unread} shown />}
      {cameHere && (
        <section className="notice notice-ok came-notice" aria-label="Fine-tune used" role="status">
          <div className="notice-text">
            <strong>{cameAlongLine(row, cameHere.take, cameHere.carried, cameHere.from)}</strong>{' '}
            {cameHere.behind.length > 0 && (
              <CameAccepted
                answer={cameHere}
                undone={undone}
                actName={actName}
                actNameOf={actNameOf}
                undoError={
                  unaccept.error
                    ? unaccept.error.message
                    : unaccept.data && !unaccept.data.ok && 'message' in unaccept.data
                      ? unaccept.data.message
                      : null
                }
              />
            )}
            {painted.length > 0 && (
              <span className="line-warn">
                {usedEarlierSentence(
                  painted.map((p) => p.title),
                  cameHere.carried.patches,
                  painted.map((p) => p.paintedEarlier!),
                )}
              </span>
            )}
          </div>
          <div className="notice-actions">
            {cameHere.accepted && !undone && (
              <button
                type="button"
                className="btn"
                {...off(put, unaccept.isPending && WAIT_FOR_CHANGE)}
                onClick={() =>
                  unaccept.mutate(undefined, {
                    onSuccess: (answer) => {
                      if (answer && answer.ok) {
                        setUndone(true)
                        // The button that had focus is gone: Close is the line's next control.
                        setTimeout(() => closeButton.current?.focus())
                      }
                    },
                  })
                }
              >
                Undo accept
              </button>
            )}
            {painted.length > 0 && (
              <button type="button" className="btn" onClick={() => onRemake?.()}>
                {usedEarlierButton(painted.length)}
              </button>
            )}
            <button
              ref={closeButton}
              type="button"
              className="btn btn-ghost"
              onClick={() => setCame(null)}
            >
              Close
            </button>
          </div>
        </section>
      )}
      <div className="fine-job">
        <div className="fine-band">
          <div className="fine-words">
            <label className="field">
              <span className="lbl">What to change</span>
              <textarea
                ref={wordsBox}
                className="brief-input"
                rows={3}
                value={words}
                placeholder="Say what to add, remove or change"
                onChange={(event) => {
                  if (pressed.current) pressed.current.typed = true
                  setWords(event.target.value)
                }}
              />
            </label>
            <LikeLine
              like={like}
              groups={copyGroups}
              why={put ?? (busy || make.isPending ? BUSY_CHANGE : null)}
              windowTitle={FINE_TUNE_LIKE_TITLE}
              groupsOf={(query) => likeGroups(copyGroups, '', words, query, NAMED_IN_WORDS)}
              footer={fineTuneLikeFooter}
              onPick={setPicked}
              onWindow={setPicking}
            />
            {picked && likeError && (
              <ReadFailedLine what={`${picked.title} could not be read`} error={likeError} />
            )}
            <span className="muted small">
              {marking.whole ? (
                FINE_TUNE_WHOLE
              ) : (
                <>
                  {FINE_TUNE_MARK_LEAD}
                  <WholeMarkLink
                    label={MARK_WHOLE_LINK}
                    after="."
                    onPress={() => marking.markWhole(true)}
                  />
                  {!mark && ` ${FINE_TUNE_NO_MARK}`}
                </>
              )}{' '}
              {mark && (
                <button
                  ref={clearButton}
                  type="button"
                  className="patch-back"
                  onClick={() => setMarked(null)}
                >
                  Clear the mark
                </button>
              )}
            </span>
          </div>
          <div className="fine-side">
            <div className="fine-controls">
              <EditModelMenu
                value={used}
                wordsOnly={!!like}
                onChange={setPick}
                downloads={view.models}
                hidden={view.hidden}
                failed={view.failedModels}
                label="Model for new takes"
                visible
                why={menuWhy}
              />
              <div className="patch-make">
                <select
                  className="takes-count"
                  aria-label="Number of fine-tunes"
                  value={count}
                  {...off(menuWhy)}
                  onChange={(event) => setCount(Number(event.target.value))}
                >
                  {Array.from({ length: MAX_AT_ONCE }, (_, i) => i + 1).map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn btn-primary"
                  {...off(makeWhy)}
                  onClick={() => {
                    make.reset()
                    dropping.clear()
                    // The button goes off while they are made: focus goes to the fine-tune looked at, so ← and → keep stepping.
                    focusOn(lookingAt ?? 'words', true)
                    make.mutate({
                      count,
                      words: words1,
                      area: mark,
                      model: used,
                      ...(picked && { like: picked.id }),
                    })
                  }}
                >
                  {makeLabel(count)}
                </button>
                {busy && (
                  <button
                    type="button"
                    className="btn btn-ghost"
                    {...off(stop.isPending && WAIT_FOR_CHANGE)}
                    onClick={() => {
                      dropping.clear()
                      stop.mutate()
                    }}
                  >
                    Stop
                  </button>
                )}
              </div>
            </div>
            {moved && <span className="faint small patch-moved">{MOVED_FROM_WORDS_ONLY}</span>}
          </div>
          {!modelHere && !(!view.maker.ok && view.maker.notYet) && (
            <span className="faint small">{EDIT_SETUP_LINE}</span>
          )}
          {!view.maker.ok && !view.maker.notYet && (
            <span className="takes-missing small" role="status">
              {view.maker.message}
            </span>
          )}
          {problem && <span className="adopt-error">{problem}</span>}
          {error && <span className="adopt-error">{error.message}</span>}
          {history && (
            <span className="fine-history">
              <HistoryMenu
                count={steps.length}
                resetKey={pictureKey}
                active={jobOpen}
                asked={historyAsked}
                onAsked={onHistoryAsked}
              >
                {(close) => (
                  <div className="history">
                    {steps.map((step) =>
                      step.kind === 'game' ? (
                        <div key="game" className="history-step" data-now="true" tabIndex={-1}>
                          <span className="history-dot" />
                          <span>The game&apos;s own image</span>
                        </div>
                      ) : (
                        <div
                          key={step.n}
                          className="history-step"
                          data-now={step.inGame ? 'true' : undefined}
                          data-after={step.after ? 'true' : undefined}
                          tabIndex={step.inGame ? -1 : undefined}
                        >
                          <span className="history-dot" />
                          {step.inGame ? (
                            <span>{stepLabel(step)}</span>
                          ) : (
                            <button
                              type="button"
                              className="history-pick"
                              title={`Choose Take ${step.n} again`}
                              {...off(chooseWhy)}
                              onClick={() => {
                                close()
                                onStep(step.n)
                              }}
                            >
                              {stepLabel(step)}
                            </button>
                          )}
                        </div>
                      ),
                    )}
                  </div>
                )}
              </HistoryMenu>
              {history.undoTo !== null && (
                <button
                  type="button"
                  className="btn"
                  {...off(chooseWhy)}
                  onClick={() => history.undoTo !== null && onStep(history.undoTo)}
                >
                  Undo: back to Take {history.undoTo} <span className="faint small">Z</span>
                </button>
              )}
            </span>
          )}
        </div>
        {ask ? (
          <div className="fine-bar fine-ask">
            <Confirm
              title={question!.title}
              lead={<span>{question!.text}</span>}
              effects={[]}
              back={question!.back}
              focusBack
              onBack={keepThem}
            >
              <button type="button" className="btn btn-primary" onClick={() => putIn(ask.n)}>
                {question!.go}
              </button>
            </Confirm>
          </div>
        ) : (
          <div className="fine-bar">
            <span className="fine-caption">
              {stageCaption(row, picture, overlaid?.n ?? null)}
              {shown?.like && <LookingLike like={shown.like} />}
              {overlaid?.isNew && <span className="chip chip-new">new</span>}
              {overlaid?.changed && <ChangeNote change={overlaid.changed} />}
            </span>
            <span className="fine-buttons">
              <span className="faint small fine-full-key">
                <kbd>F</kbd> full screen
              </span>
              <button
                type="button"
                className="btn"
                aria-pressed={showing}
                {...off(!shown && 'Make a fine-tune first.')}
                onClick={() => setShowing((on) => !on)}
              >
                Before / after <span className="faint small">S</span>
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                {...off(
                  put,
                  !shown && 'Make a fine-tune first.',
                  shown && (use.isPending || choose.isPending) && WAIT_FOR_CHANGE,
                  shown && justFinished(shown.n) && JUST_FINISHED,
                )}
                onClick={() => shown && onDrop(shown.n)}
              >
                Drop <span className="faint small">D</span>
              </button>
              <button
                ref={chooseButton}
                type="button"
                className="btn btn-primary"
                {...off(
                  put,
                  !shown && 'Make a fine-tune first.',
                  chooseWhy,
                  shown && justFinished(shown.n) && JUST_FINISHED,
                )}
                onClick={() => shown && onUse(shown.n)}
              >
                Choose <span className="btn-key">C</span>
              </button>
            </span>
          </div>
        )}
        <FitPicture
          className="patch-stage fine-picture"
          shape={picture}
          take={picture}
          // The game's own image is no take to be cut to the image's shape.
          game={picture.kind === 'take' ? row : picture}
          {...marking.stage}
        >
          <img
            className="patch-take"
            src={baseSrc}
            alt={pictureCaption(row, picture)}
            draggable={false}
          />
          {overlaid && (
            <img
              className="patch-over"
              src={tuneSrc(overlaid.n)}
              alt={`Fine-tune ${overlaid.n}`}
              draggable={false}
            />
          )}
          {marking.drawn}
        </FitPicture>
        <div className="fine-strip">
          <span className="fine-strip-label">Fine-tunes</span>
          {items.length === 0 ? (
            <div className="takes-empty">No fine-tunes yet. Describe a change and make a few.</div>
          ) : (
            <div className="patch-thumbs fine-thumbs">
              {items.map(({ n, tune, making, failed }) =>
                tune ? (
                  <div
                    key={n}
                    className={`patch-thumb fine-card mark-card${tune.changed ? ' patch-thumb-flagged' : ''}`}
                    data-marked={n === lookingAt ? 'true' : undefined}
                  >
                    <button
                      type="button"
                      className="fine-card-pick"
                      aria-pressed={n === lookingAt}
                      ref={(el) => {
                        if (el) cards.current.set(n, el)
                        else cards.current.delete(n)
                      }}
                      onClick={() => setLooking(n)}
                    >
                      <Thumb
                        base={baseSrc}
                        over={tuneSrc(n)}
                        size={{ x: 0, y: 0, width: picture.width, height: picture.height }}
                      />
                      {tune.changed && <ChangeBadge change={tune.changed} />}
                      <span className="patch-thumb-label">
                        <span className="grow">Fine-tune {n}</span>
                        {tune.isNew && <span className="chip chip-new">new</span>}
                      </span>
                      {tune.like && (
                        <span className="faint small patch-thumb-model">
                          {likeCardText(tune.like.title, tune.like.earlier)}
                        </span>
                      )}
                    </button>
                  </div>
                ) : making ? (
                  <div key={n} className="patch-thumb patch-thumb-making">
                    <div
                      className="patch-making-pic"
                      style={{ aspectRatio: `${picture.width} / ${picture.height}` }}
                    >
                      {making.state === 'making' ? 'Being made…' : 'Waiting'}
                    </div>
                    <span className="patch-thumb-label">
                      <span>
                        <b>Fine-tune {n}</b> · {making.state === 'making' ? 'making, ' : ''}
                        {leftText(making)}
                      </span>
                    </span>
                    {making.like && (
                      <span className="faint small patch-thumb-model">
                        {likeCardText(making.like.title)}
                      </span>
                    )}
                    {making.state === 'making' && (
                      <>
                        <div className="bar" role="progressbar" aria-label={`Fine-tune ${n}`}>
                          <i style={{ width: `${Math.round(progressOf(making) * 100)}%` }} />
                        </div>
                        <div className="patch-controls">
                          <button
                            type="button"
                            className="btn btn-ghost"
                            ref={(el) => {
                              if (el) stops.current.set(n, el)
                              else stops.current.delete(n)
                            }}
                            {...off(use.isPending && WAIT_FOR_CHANGE)}
                            onClick={() => onDrop(n)}
                          >
                            Stop
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                ) : (
                  failed && (
                    <div key={n} className="patch-thumb errbox" role="alert">
                      <span className="patch-thumb-label">
                        <strong>Fine-tune {n}</strong>
                      </span>
                      {failed.like && (
                        <span className="faint small patch-thumb-model">
                          {likeCardText(failed.like.title)}
                        </span>
                      )}
                      <span className="muted small">{failed.message}</span>
                      <div className="patch-controls">
                        <button
                          type="button"
                          className="btn"
                          {...off(
                            put,
                            !view.maker.ok && view.maker.message,
                            failed.like && likeMakeOff(failed.like),
                            view.models[failed.model] !== 'whole' &&
                              modelMissingWhy(editModel(failed.model).name),
                            make.isPending && WAIT_FOR_CHANGE,
                          )}
                          onClick={() => {
                            dropping.clear()
                            make.mutate({ retry: n })
                          }}
                        >
                          Try again
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost"
                          {...off(put, use.isPending && WAIT_FOR_CHANGE)}
                          onClick={() => onDrop(n)}
                        >
                          Drop
                        </button>
                      </div>
                    </div>
                  )
                ),
              )}
            </div>
          )}
        </div>
        <DropFailedLine failure={dropping.failure} />
      </div>
      {fullScreen(look, stepTune)}
    </section>
  )
}
