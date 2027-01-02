import { useEffect, useRef, useState } from 'react'
import { hasTexture, startDetail } from '../../../core/meshSettings'
import {
  TAKE_COUNTS,
  meshHeight,
  type FailedMeshTake,
  type MeshPageView,
  type MeshStageView,
  type MeshTakeStage,
  type MeshTakeView,
} from '../../../core/meshTakes'
import { Problems } from '../../components/Problems'
import { useMeshAction, type MeshStep } from '../../api'
import { ActionFailedLine } from '../../components/ActionFailedLine'
import { Confirm } from '../../components/Confirm'
import {
  fromLine,
  fromShort,
  madeFromLine,
  makeEstimate,
  meshNotice,
  shapesEstimate,
  takeFacts,
  unpaintedMark,
  unpaintedRowMark,
  unpaintedSentence,
  waitingLine,
  DETAIL_LABEL,
} from '../../meshesText'
import { off } from '../../off'
import { routeHref } from '../../route'
import {
  MakeTakes,
  MakingBand,
  MeshFullScreen,
  MeshViews,
  RedrawLine,
  chosenPictureUrl,
  takeUrl,
  viewsUrl,
  type FullScreenAt,
} from './MeshPieces'
import { TurnScreen } from './turn/TurnScreen'
import {
  changeDraft,
  ChangePanel,
  FailedBox,
  forgetChangeDrafts,
  keepChangeDraft,
  MarkedPicture,
  type ChangeDraft,
} from './ChangePicture'
import { LikePanel, type LikeChoice } from './LikePanel'
import { AdjustPanel, adjustmentOf, type Adjustment } from './AdjustPanel'
import { ColourSetting, DetailSetting, HeightSetting, TextureSetting } from './MeshSettingsFields'
import { useSettingsDraft } from './useSettingsDraft'
import { GameWordsChanged, MeshWordsBox, useWordsDraft } from './MeshWordsBox'

const COMPARE = 'Press another take to compare it with this one.'

/** A take in the row: one that was made, or one that could not be. */
type Item = { n: number; take?: MeshTakeView; failed?: FailedMeshTake }

/** Where focus goes once what it goes to is drawn. */
type FocusOn =
  | { on: 'take' | 'like' | 'change' | 'adjust'; n: number }
  | { on: 'heading' | 'unchoose' | 'box' | 'band' | 'height' | 'detail' | 'texture' | 'colour' }

/** The big picture: the take being changed, the one looked at, and what is asked of it. */
interface Changing {
  source: number
  looked: number
  /** The take being changed is shown in place of the one looked at. */
  before: boolean
  draft: ChangeDraft
}

/** What to say aloud of the takes that have been finished, or not made, since the page was drawn. */
function useNews(stage: MeshTakeStage, made: MeshStageView): string {
  const takes = made.takes.map((take) => take.n)
  const failed = made.failed.map((take) => take.n)
  const key = `${stage}:${takes.join()}:${failed.join()}`
  const seen = useRef({ stage, takes, failed })
  const [news, setNews] = useState('')
  useEffect(() => {
    const was = seen.current
    seen.current = { stage, takes, failed }
    if (was.stage !== stage) return setNews('')
    const said = [
      ...takes.filter((n) => !was.takes.includes(n)).map((n) => `Take ${n} is ready.`),
      ...failed.filter((n) => !was.failed.includes(n)).map((n) => `Take ${n} could not be made.`),
    ]
    // Emptied when nothing is new, so that the same thing happening again is said again.
    setNews(said.join(' '))
  }, [key])
  return news
}

/** What of a redraw is said on Mesh: takes whose views are of before. Poses says its own. */
function viewsRedraw({ redraw, mesh }: MeshPageView): MeshPageView['redraw'] {
  if (!redraw) return undefined
  const old = mesh.takes.filter((take) => take.old).map((take) => take.n)
  const failed = redraw.failed.filter((n) => old.includes(n))
  return { drawing: redraw.drawing && old.some((n) => !failed.includes(n)), failed }
}

/** How close and how many of "More like this", and how many of a change. */
export interface SteerChoice {
  like: LikeChoice
  change: number
}

const ELSEWHERE = 'Its take is not on this computer, so nothing can be made from it.'

/** Whether a key press belongs to what is being typed or picked, not to the takes. */
const typing = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName))

/**
 * One step of making a mesh: the chosen take, the one being looked at, all the takes and Make.
 * The same for the picture and the mesh, which is shown as four views instead of one picture.
 */
export function StageTab({
  view,
  stage,
  steer,
  onSteer,
  onPictureChosen,
  onHumanoidChosen,
}: {
  view: MeshPageView
  stage: MeshTakeStage
  /** How close and how many, kept while the page is open. */
  steer: SteerChoice
  onSteer: (steer: SteerChoice) => void
  /** A picture has just been chosen, so the Mesh tab is next. */
  onPictureChosen: () => void
  /** A humanoid's mesh has just been chosen, so Poses is next. */
  onHumanoidChosen: () => void
}) {
  const { id, chosen } = view
  const made = view[stage]
  const records = chosen.ok
  const chosenPicture = chosen.ok ? chosen.picture : null
  const chosenMesh = chosen.ok ? chosen.mesh : null
  const chosenN = (stage === 'picture' ? chosenPicture : chosenMesh)?.n ?? null
  const humanoid = view.kind === 'humanoid'
  // The chosen take's place in the row. Another computer's take of the same number is not it.
  const chosenHere = (stage === 'picture' ? chosenPicture : chosenMesh)?.here ?? false
  const rowN = chosenHere ? chosenN : null
  // The take still in the game behind a humanoid's waiting choice.
  const behind = stage === 'mesh' ? chosenMesh?.behind : undefined
  const behindN = behind?.here ? behind.n : null
  // The game's file of this take was removed by something else, so the row does not call it that.
  const fileGone = (n: number) =>
    (stage === 'mesh' && n === rowN && Boolean(chosenMesh?.inGame) && !chosenMesh?.fileExists) ||
    (n === behindN && behind?.fileExists === false)

  const items: Item[] = [
    ...made.takes.map((take) => ({ n: take.n, take })),
    ...made.failed.map((failed) => ({ n: failed.n, failed })),
  ].sort((a, b) => a.n - b.n)
  const numbers = items.map((item) => item.n)

  // Which take is looked at, besides the chosen one. On opening with nothing chosen it is the
  // newest; later, with nothing in view, the first to be finished.
  const [looked, setLooked] = useState<number | null>(() =>
    chosenN === null ? (numbers.at(-1) ?? null) : null,
  )
  const [asking, setAsking] = useState(false)
  const [said, setSaid] = useState<number | null>(null)
  const [failure, setFailure] = useState<{ n: number; message: string } | null>(null)
  const [full, setFull] = useState<FullScreenAt | null>(null)
  const [focus, setFocus] = useState<FocusOn | null>(null)
  const news = useNews(stage, made)
  const root = useRef<HTMLDivElement>(null)
  const action = useMeshAction(id)
  const marking = useMeshAction(id)
  const words = useWordsDraft(id, view.words)
  // The take "More like this" is open for, and the big picture of a change.
  const [like, setLike] = useState<number | null>(null)
  const [changing, setChanging] = useState<Changing | null>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const settings = useSettingsDraft(id, view.settings, view.height)
  // The take Adjust is open for, with what is set in it.
  const [adjust, setAdjust] = useState<Adjustment | null>(null)
  const adjusted =
    stage === 'mesh' && adjust ? made.takes.find((take) => take.n === adjust.take)?.made : undefined

  const current = changing
    ? (items.find((item) => item.n === changing.looked) ?? null)
    : (items.find((item) => item.n === looked && item.n !== rowN) ?? null)
  const beingMade = (n: number) =>
    made.making?.current?.n === n || Boolean(made.making?.waiting.includes(n))
  // A take tried again and then cancelled is gone, so the one being changed is looked at again;
  // with that one gone too there is nothing to change.
  const lookedGone =
    changing !== null && !numbers.includes(changing.looked) && !beingMade(changing.looked)
  useEffect(() => {
    if (!changing || !lookedGone) return
    const { source } = changing
    setChanging(numbers.includes(source) ? { ...changing, looked: source, before: false } : null)
  }, [lookedGone])
  useEffect(() => {
    if (!changing && current === null && chosenN === null && numbers.length) setLooked(numbers[0]!)
  }, [current, chosenN, numbers.length, changing])

  /** Notes that a take has been looked at. */
  const markSeen = (n: number | null) => {
    if (made.takes.some((take) => take.n === n && !take.seen)) {
      marking.mutate({ do: 'seen', stage, n: n! })
    }
  }
  const unseen = current?.take && !current.take.seen ? current.n : null
  useEffect(() => markSeen(unseen), [unseen, stage])

  // While views are drawn again, the one looked at goes first.
  const sorting = useMeshAction(id)
  const drawNext = stage === 'mesh' && view.redraw?.drawing && current?.take?.old ? current.n : null
  useEffect(() => {
    if (drawNext !== null) sorting.mutate({ do: 'redraw', first: [drawNext], retry: false })
  }, [drawNext])

  useEffect(() => {
    if (!focus) return
    const at =
      'n' in focus
        ? `[data-${focus.on}="${focus.n}"]`
        : {
            heading: '[data-in-game]',
            unchoose: '[data-unchoose]',
            box: '#mesh-change',
            band: '[data-band]',
            height: '#mesh-height',
            detail: '[data-setting="detail"] [aria-checked="true"]',
            texture: '[data-setting="texture"] [aria-checked="true"]',
            colour: '[data-setting="colour"] [aria-checked="true"]',
          }[focus.on]
    const element = root.current?.querySelector<HTMLElement>(at)
    if (element) {
      element.focus()
      setFocus(null)
    }
  })

  const busy = action.isPending
  const choosing = busy && action.variables?.do === 'choose'
  const [refusal, setRefusal] = useState<string | null>(null)
  /** Takes down what an earlier action said. */
  const clear = () => {
    setRefusal(null)
    setFailure(null)
    setSaid(null)
  }
  /** A step whose refusal is said above the takes. */
  const ask = (step: MeshStep, done?: () => void) => {
    clear()
    action.mutate(step, {
      onSuccess: (result) => {
        if (result.ok) return done?.()
        setRefusal(
          'message' in result
            ? result.message
            : result.problems.map((p) => `${p.file}: ${p.message}`).join(' '),
        )
      },
    })
  }
  const choose = (n: number) => {
    if (busy) return
    clear()
    const fromBig = changing !== null
    action.mutate(
      { do: 'choose', stage, n },
      {
        onSuccess: (result) => {
          if (!result.ok) {
            const message = 'message' in result ? result.message : 'The take could not be read.'
            setFailure({ n, message })
          } else if (stage === 'picture') {
            if (fromBig) forgetChangeDrafts(id)
            setChanging(null)
            onPictureChosen()
          } else if (humanoid) {
            onHumanoidChosen()
          } else {
            setSaid(n)
            setFocus({ on: 'heading' })
          }
        },
      },
    )
  }
  const unchoose = () => {
    if (chosenN === null) return
    setAsking(false)
    clear()
    const was = chosenN
    action.mutate(
      { do: 'unchoose', stage },
      {
        onSuccess: (result) => {
          if (!result.ok) {
            setFailure({ n: was, message: 'message' in result ? result.message : '' })
            return
          }
          setLooked(was === rowN ? was : null)
          setFocus({ on: 'take', n: was })
        },
      },
    )
  }
  // A prop in the game, and a picture that is only in the game's folder, are asked about first.
  const askFirst = stage === 'picture' ? chosenPicture?.here === false : Boolean(chosenMesh?.inGame)
  const pressUnchoose = () => {
    if (askFirst) {
      setAsking(true)
      setFocus({ on: 'unchoose' })
    } else unchoose()
  }
  const cancelAsking = () => {
    setAsking(false)
    setFocus({ on: 'unchoose' })
  }

  const drop = (n: number) => {
    if (busy || !records || n === rowN || n === behindN) return
    const index = numbers.indexOf(n)
    const next = numbers[index - 1] ?? numbers[index + 1] ?? null
    ask({ do: 'drop', stage, n })
    if (like === n) setLike(null)
    if (adjust?.take === n) setAdjust(null)
    let to = next
    if (changing) {
      // With the picture being changed gone, the one looked at next is changed: the nearest
      // that was made, as there is nothing to change in one that could not be.
      let source: number | null = changing.source
      if (n === changing.source) {
        const made = (m: number) => m !== n && shown.includes(m)
        source = numbers.slice(0, index).findLast(made) ?? numbers.slice(index).find(made) ?? null
        to = source
      }
      if (to === null || source === null) {
        setChanging(null)
        to = next
      } else setChanging({ ...changing, source, looked: to, before: false })
    }
    setLooked(to)
    if (to !== null) setFocus({ on: 'take', n: to })
  }

  const shown = items.filter((item) => item.take).map((item) => item.n)
  // The take in the game, when its take is here: the chosen one, or the one behind a waiting choice.
  const inGameN = chosenMesh?.inGame ? rowN : behindN
  const closeFull = (last: number) => {
    setFull(null)
    // Closed on the picture being changed, shown before the one looked at: both stay.
    if (!(changing?.before && last === changing.source)) look(last)
    setFocus({ on: 'take', n: last })
  }
  const look = (n: number) => {
    if (changing) setChanging({ ...changing, looked: n, before: false })
    else setLooked(n === rowN ? null : n)
  }

  const openLike = (n: number) => {
    setLike(n)
    clear()
  }
  const closeLike = () => {
    if (like === null) return
    // Its button is on the page only under its own picture; else its place in the row.
    setFocus({ on: like === current?.n || like === rowN ? 'like' : 'take', n: like })
    setLike(null)
  }
  const openChange = (n: number) => {
    clear()
    setLike(null)
    setChanging({ source: n, looked: n, before: false, draft: changeDraft(id, n) })
    setFocus({ on: 'box' })
  }
  const keepDraft = (draft: ChangeDraft) => {
    if (!changing) return
    keepChangeDraft(id, changing.source, draft)
    setChanging({ ...changing, draft })
  }
  const closeChange = () => {
    if (!changing) return
    const last = changing.before ? changing.source : changing.looked
    setLooked(last === rowN ? null : last)
    // Its own button, or its place in the row where a take that failed has none.
    setFocus({ on: items.find((item) => item.n === last)?.take ? 'change' : 'take', n: last })
    setChanging(null)
  }
  const changeInstead = (n: number) => {
    if (!changing) return
    keepChangeDraft(id, n, changing.draft)
    setChanging({ ...changing, source: n, before: false })
    setFocus({ on: 'box' })
    requestAnimationFrame(() => box.current?.select())
  }
  const toggleBefore = () => {
    if (changing && changing.looked !== changing.source) {
      setChanging({ ...changing, before: !changing.before })
    }
  }

  const openAdjust = (n: number) => {
    const from = made.takes.find((take) => take.n === n)?.made
    if (!from) return
    clear()
    if (adjust?.take === n) {
      const height = root.current?.querySelector<HTMLInputElement>('#mesh-height')
      height?.focus()
      height?.select()
      return
    }
    setAdjust(adjustmentOf(n, from))
  }
  const closeAdjust = () => {
    if (!adjust) return
    const { take } = adjust
    // Its button is on the page only under its own views; else its place in the row.
    setFocus({ on: take === current?.n || take === rowN ? 'adjust' : 'take', n: take })
    setAdjust(null)
  }

  /**
   * Saves the words in the box, then asks for takes; nothing is made if the saving failed. A
   * change keeps the words of its picture, so it saves none.
   */
  const make = async (step: MeshStep) => {
    const boxed = stage === 'picture' && !(step.do === 'make' && step.change)
    if (boxed && !(await words.save())) return
    // New shapes are made with the saved settings.
    const shapes = step.do === 'make' && step.stage === 'mesh' && !step.adjust
    if (shapes && !(await settings.save())) return
    ask(step, () => setFocus({ on: 'band' }))
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (full || asking || event.defaultPrevented) return
      if (event.ctrlKey || event.metaKey || event.altKey) return
      if (event.key === 'Escape' && (changing || like !== null || adjusted)) {
        event.preventDefault()
        if (changing) closeChange()
        else if (adjusted) closeAdjust()
        else closeLike()
        return
      }
      if (typing(event.target)) return
      const before = Boolean(changing?.before)
      // The take the row has: what the arrows step from, also while the one changed shows.
      const at = current?.n ?? (changing ? null : rowN)
      const key = event.key.length === 1 ? event.key.toLowerCase() : event.key
      if (key === 'ArrowLeft' || key === 'ArrowRight') {
        if (!numbers.length) return
        const index = at === null ? -1 : numbers.indexOf(at)
        const by = key === 'ArrowLeft' ? -1 : 1
        // With none of the row looked at, → starts at the first and ← at the newest.
        const from = index < 0 && by < 0 ? numbers.length : index
        const next = numbers[(from + by + numbers.length) % numbers.length]!
        look(next)
      } else if (key === 'f') {
        const onScreen = before ? changing!.source : at
        if (onScreen === null || !shown.includes(onScreen)) return
        setFull({ n: onScreen, view: 0 })
      } else if (key === 's' && changing) {
        toggleBefore()
      } else if (key === 'c' && !event.repeat) {
        if (!before && records && current?.take && current.take.refused === undefined) {
          if (current.n !== rowN) choose(current.n)
        }
      } else if (key === 'd' && !event.repeat) {
        if (!before && current) drop(current.n)
      } else return
      event.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  /** "Adjust this…" of one mesh take; `here` is false for a chosen take that is elsewhere. */
  const adjustButton = (n: number, here = true) => {
    // Another computer's take of the same number is not it.
    const take = here ? made.takes.find((t) => t.n === n) : undefined
    const why =
      take?.refused !== undefined
        ? 'Does not match its picture.'
        : !take?.made?.here
          ? ELSEWHERE
          : false
    return (
      <button
        className="btn"
        type="button"
        data-adjust={here ? n : undefined}
        {...off(why)}
        onClick={() => !why && openAdjust(n)}
      >
        Adjust this…
      </button>
    )
  }

  /** The buttons of the take being looked at. */
  const buttons = (item: Item) => (
    <span className="mesh-buttons">
      {stage === 'mesh' && item.take && adjustButton(item.n)}
      <button
        className="btn btn-ghost"
        type="button"
        {...off(
          !records && 'What is chosen could not be read.',
          item.n === behindN && 'This take is in the game.',
        )}
        onClick={() => drop(item.n)}
      >
        Drop <kbd>D</kbd>
      </button>
      {item.take && (
        <button
          className="btn btn-primary"
          type="button"
          {...off(
            !records && 'What is chosen could not be read.',
            item.take.refused !== undefined && 'Does not match its picture.',
            busy && 'Wait for the current change to finish.',
          )}
          onClick={() => choose(item.n)}
        >
          {choosing ? 'Choosing…' : 'Choose'} <kbd>C</kbd>
        </button>
      )}
    </span>
  )

  const heading = (label: string, n: number, extra?: React.ReactNode, marks?: React.ReactNode) => (
    <div className="mesh-cap">
      <h2
        className="mesh-cap-title"
        {...(label !== 'Looking at' && { 'data-in-game': true, tabIndex: -1 })}
      >
        {label} · <strong>Take {n}</strong> {marks}
      </h2>
      {extra}
    </div>
  )

  /** "More like this…" and "Change part of it…" of one take. */
  const steering = (n: number, here: boolean) => (
    <span className="mesh-buttons mesh-steer">
      <button
        className="btn"
        type="button"
        data-like={n}
        {...off(!here && ELSEWHERE)}
        onClick={() => here && openLike(n)}
      >
        More like this…
      </button>
      <button
        className="btn"
        type="button"
        data-change={n}
        {...off(!here && ELSEWHERE)}
        onClick={() => here && openChange(n)}
      >
        Change part of it…
      </button>
    </span>
  )

  /** What is said under a picture: where it came from, and from which words. */
  const lines = (take: MeshTakeView | undefined, fromWords = take?.words) => (
    <>
      {take?.from && <span className="muted">{fromLine(take.from)}</span>}
      {fromWords !== undefined && <span className="muted">{madeFromLine(fromWords)}</span>}
      {take?.from?.how === 'change' && take.from.nothing && (
        <span className="muted">The marked part was left as it was. Try a bigger mark.</span>
      )}
    </>
  )

  const unchanged = (take: MeshTakeView | undefined) =>
    take?.from?.how === 'change' &&
    take.from.nothing && <span className="chip chip-warn">Changed nothing</span>

  /** Beside a take's name: what its picture was not painted on. */
  const unpainted = (take: MeshTakeView | undefined) =>
    take?.unpainted && <span className="chip chip-warn">{unpaintedMark(take.unpainted)}</span>

  /** The lines under a mesh take's views: why it was not painted, and how it was made. */
  const facts = (n: number) => {
    const take = made.takes.find((t) => t.n === n)
    const line = take && takeFacts(take, view.height)
    return (
      <>
        {take?.unpainted && (
          <span className="mesh-unpainted">{unpaintedSentence(take.unpainted)}</span>
        )}
        {line && <span className="muted mesh-facts">{line}</span>}
      </>
    )
  }

  /** A mesh take's sheet is still the one of the light of before. */
  const isOld = (n: number) => made.takes.find((take) => take.n === n)?.old

  const takeBody = (item: Item) => {
    if (item.failed) {
      return (
        <FailedBox
          failed={item.failed}
          ready={view.ready}
          onRetry={() => ask({ do: 'retry', stage, n: item.n })}
        />
      )
    }
    if (stage === 'picture') {
      return (
        <button className="mesh-shot" type="button" onClick={() => setFull({ n: item.n, view: 0 })}>
          <img
            className="mesh-picture"
            src={takeUrl(id, 'picture', item.n)}
            alt={`Picture take ${item.n}`}
          />
        </button>
      )
    }
    return (
      <>
        {item.take?.refused !== undefined && (
          <p className="adopt-error">
            Does not match its picture, so it cannot be chosen. Make another take, or choose another
            picture.
          </p>
        )}
        <MeshViews
          id={id}
          n={item.n}
          old={item.take?.old}
          onFull={(at) => setFull({ n: item.n, view: at })}
        />
        {facts(item.n)}
      </>
    )
  }

  const unchooseButton = (
    <button
      className="btn"
      type="button"
      data-unchoose
      {...off(!records && 'What is chosen could not be read.', busy && 'Wait for the change.')}
      onClick={pressUnchoose}
    >
      Un-choose
    </button>
  )

  const question = chosenN !== null && (
    <div
      onKeyDown={(event) => {
        if (event.key === 'Escape') cancelAsking()
      }}
    >
      <Confirm
        title={`Un-choose take ${chosenN}?`}
        lead={
          <p className="muted">
            {stage === 'picture'
              ? 'Its take is not on this computer, so the picture is deleted.'
              : chosenMesh?.here
                ? `The game has no mesh here until you choose another. Take ${chosenN} stays among the takes.`
                : 'The game has no mesh here until you choose another. Its take is not on this computer, so the mesh is deleted.'}
          </p>
        }
        effects={[]}
        back="Cancel"
        onBack={cancelAsking}
      >
        <button className="btn btn-primary" type="button" data-unchoose onClick={unchoose}>
          Un-choose
        </button>
      </Confirm>
    </div>
  )

  /** The chosen take: the picture, or the mesh in the game (or waiting for a skeleton). */
  const chosenBox = () => {
    if (chosenN === null) return null
    if (asking) return question
    if (stage === 'picture') {
      return (
        <div className="mesh-box">
          {heading('Chosen', chosenN, undefined)}
          <button
            className="mesh-shot"
            type="button"
            {...off(!chosenHere && 'Its take is not on this computer.')}
            onClick={() => setFull({ n: chosenN, view: 0 })}
          >
            <img
              className="mesh-picture"
              src={chosenPictureUrl(id, chosenN)}
              alt={`Chosen picture, take ${chosenN}`}
            />
          </button>
          {chosenPicture?.here === false && <span className="muted">{ELSEWHERE}</span>}
          {lines(
            made.takes.find((t) => t.n === rowN),
            chosenPicture?.words,
          )}
          {steering(chosenN, chosenHere)}
          <span className="mesh-buttons">{unchooseButton}</span>
        </div>
      )
    }
    const mesh = chosenMesh!
    const missing = mesh.inGame && !mesh.fileExists
    return (
      <div className="mesh-box">
        {heading(
          mesh.inGame && !missing ? 'In the game' : 'Chosen',
          chosenN,
          <span className="mesh-buttons">
            {missing && mesh.here && (
              <button className="btn btn-primary" type="button" onClick={() => choose(chosenN)}>
                Choose again
              </button>
            )}
            {adjustButton(chosenN, mesh.here)}
            {unchooseButton}
          </span>,
          unpainted(made.takes.find((t) => t.n === rowN)),
        )}
        {mesh.here ? (
          <>
            <MeshViews
              id={id}
              n={chosenN}
              old={isOld(chosenN)}
              onFull={(at) => setFull({ n: chosenN, view: at })}
            />
            {facts(chosenN)}
          </>
        ) : (
          <p className="panel muted">
            Take {chosenN} is in the game, but its take is not on this computer, so there are no
            views to show and it cannot be adjusted.
          </p>
        )}
      </div>
    )
  }

  const lookedBox = () => {
    if (current) {
      const marks = (
        <>
          {current.take && !current.take.seen && <span className="chip chip-new">new</span>}
          {unchanged(current.take)}
          {unpainted(current.take)}
        </>
      )
      return (
        <div className="mesh-box">
          {heading('Looking at', current.n, stage === 'mesh' && buttons(current), marks)}
          {takeBody(current)}
          {stage === 'picture' && (
            <>
              {lines(current.take)}
              {current.take && steering(current.n, true)}
              {buttons(current)}
            </>
          )}
        </div>
      )
    }
    // Under the take in the game, while there is another to hold up to it (as drawn).
    if (
      stage === 'mesh' &&
      chosenN !== null &&
      chosenMesh?.here &&
      !asking &&
      !fileGone(chosenN) &&
      items.some((item) => item.take && item.n !== rowN)
    ) {
      return <span className="muted">{COMPARE}</span>
    }
    if (stage === 'picture' && chosenN !== null) {
      return (
        <div className="mesh-box mesh-hint muted">
          {items.some((item) => item.n !== rowN) ? COMPARE : 'Make takes to compare them here.'}
        </div>
      )
    }
    return null
  }

  const row = items.length > 0 && (
    <>
      <div className="mesh-row" role="list" aria-label="All takes">
        {items.map((item) => (
          <div role="listitem" key={item.n}>
            <button
              type="button"
              data-take={item.n}
              className={[
                'mesh-thumb',
                item.n === rowN || item.n === behindN ? 'mesh-thumb-chosen' : '',
                item.failed || item.take?.refused !== undefined ? 'mesh-thumb-bad' : '',
                item.n === current?.n ? 'mesh-thumb-looked' : '',
              ]
                .filter(Boolean)
                .join(' ')}
              aria-current={item.n === current?.n ? 'true' : undefined}
              onClick={() => look(item.n)}
            >
              {item.failed ? (
                <span className="mesh-thumb-failed" aria-hidden="true">
                  !
                </span>
              ) : stage === 'picture' ? (
                <img src={takeUrl(id, 'picture', item.n)} alt="" />
              ) : (
                // The Three-quarter view, the last of the sheet.
                <span
                  className="mesh-view"
                  style={{
                    backgroundImage: `url("${viewsUrl(id, item.n, item.take?.old)}")`,
                    backgroundPosition: '100% 0',
                  }}
                />
              )}
              <span>Take {item.n}</span>
              {(item.take?.from ?? item.failed?.from) && (
                <span className="muted">{fromShort((item.take?.from ?? item.failed?.from)!)}</span>
              )}
              {item.failed && <span>Could not be made</span>}
              {item.n === behindN && !fileGone(item.n) && (
                <span className="chip chip-ok">In the game</span>
              )}
              {item.n === rowN && !fileGone(item.n) && (
                <span className="chip chip-ok">
                  {chosenMesh?.inGame && stage === 'mesh' ? 'In the game' : 'Chosen'}
                </span>
              )}
              {item.take && !item.take.seen && <span className="chip chip-new">new</span>}
              {item.take?.refused !== undefined && <span>Does not match its picture</span>}
              {item.take?.unpainted && (
                <span className="chip chip-warn">{unpaintedRowMark(item.take.unpainted)}</span>
              )}
            </button>
          </div>
        ))}
      </div>
      <span className="muted mesh-keys">
        ← → takes · C choose · D drop · F full screen{stage === 'mesh' && ', to turn it'}
      </span>
    </>
  )

  /** The take looked at large, with what is being changed: across the place of the two pictures. */
  const big = () => {
    if (!changing) return null
    const item = items.find((i) => i.n === changing.looked)
    const from = item?.take?.from ?? item?.failed?.from
    const n = changing.before ? changing.source : changing.looked
    const failed = !changing.before && item?.failed
    // A take tried again has no picture until it is made.
    const coming = !changing.before && beingMade(n)
    const label = changing.before ? 'Before' : 'Looking at'
    return (
      <div className="mesh-box mesh-big">
        <div className="mesh-cap">
          <h2 className="mesh-cap-title">
            {label} · <strong>Take {n}</strong>
            {!changing.before && from && (
              <span className="muted">
                {' '}
                · {fromLine(from).replace(/^./, (c) => c.toLowerCase())}
              </span>
            )}{' '}
            {!changing.before && unchanged(item?.take)}
          </h2>
        </div>
        {asking ? (
          question
        ) : failed ? (
          takeBody(item!)
        ) : coming ? (
          <div className="panel mesh-coming">
            {made.making?.current?.n === n ? `Take ${n} is being made` : waitingLine([n])}
          </div>
        ) : (
          <MarkedPicture
            id={id}
            n={n}
            area={changing.draft.area}
            onMark={(area) => keepDraft({ ...changing.draft, area })}
          />
        )}
        <span className="mesh-big-buttons">
          {changing.looked !== changing.source && (
            <button className="btn" type="button" onClick={toggleBefore}>
              Show take {changing.before ? changing.looked : changing.source} <kbd>S</kbd>
            </button>
          )}
          {n === rowN && !changing.before ? (
            unchooseButton
          ) : item ? (
            changing.before ? (
              <span className="mesh-buttons">
                <button
                  className="btn btn-ghost"
                  type="button"
                  {...off('Show the take looked at.')}
                >
                  Drop <kbd>D</kbd>
                </button>
                <button
                  className="btn btn-primary"
                  type="button"
                  {...off('Show the take looked at.')}
                >
                  Choose <kbd>C</kbd>
                </button>
              </span>
            ) : (
              buttons(item)
            )
          ) : null}
        </span>
        {!changing.before && item?.take?.from?.how === 'change' && item.take.from.nothing && (
          <span className="muted">The marked part was left as it was. Try a bigger mark.</span>
        )}
      </div>
    )
  }

  const empty = !items.length && chosenN === null && !made.making
  const noPictureHint = stage === 'picture' && chosenN === null && items.length > 0

  const making = made.making !== null
  // What stops Make in both panels of the Mesh tab, and in the others.
  const blocked = !view.ready ? (
    <>
      Something needed to make meshes is missing.{' '}
      <a href={routeHref({ view: 'setup' })}>See Setup.</a>
    </>
  ) : making ? (
    'Takes are being made for this mesh.'
  ) : view.wordsProblems ? (
    'The meshes edits could not be read.'
  ) : stage === 'mesh' && !records ? (
    'What is chosen could not be read.'
  ) : null
  const why =
    blocked ??
    (stage !== 'mesh'
      ? null
      : !chosenPicture
        ? 'Choose a picture first'
        : settings.height === null
          ? 'Give a height above 0.'
          : null)
  const changedHere = (
    on: 'height' | 'detail' | 'texture' | 'colour',
    back: string,
    act: () => void,
  ) => (
    <span className="mesh-was">
      changed here ·{' '}
      <button
        className="link-button"
        type="button"
        onClick={() => {
          act()
          setFocus({ on })
        }}
      >
        {back}
      </button>
    </span>
  )

  const notice = stage === 'mesh' ? meshNotice(chosenMesh) : null
  // A humanoid's choice that only Poses can put in the game.
  const waiting = chosenMesh && !chosenMesh.inGame && chosenMesh.behind?.fileExists !== false
  return (
    <div ref={root} className="mesh-stage">
      {notice && (
        <p className="mesh-notice mesh-notice-warn">
          <span>
            {notice}
            {waiting && (
              <>
                {' '}
                <a href={routeHref({ view: 'meshes', page: 'mesh', mesh: id, tab: 'poses' })}>
                  Check its poses
                </a>
              </>
            )}
          </span>
        </p>
      )}
      <p className="sr-only" role="status">
        {news}
      </p>
      <p className="sr-only" role="status">
        {said !== null ? `Take ${said} is in the game.` : ''}
      </p>
      {said !== null && !notice && (
        <p className="mesh-notice mesh-notice-ok" aria-hidden="true">
          ✓ Take {said} is in the game.
        </p>
      )}
      {refusal && (
        <p className="adopt-error" role="alert">
          {refusal}
        </p>
      )}
      <ActionFailedLine of={[action]} />
      {stage === 'mesh' && (
        <RedrawLine
          redraw={viewsRedraw(view)}
          onRetry={() => {
            ask({ do: 'redraw', first: [], retry: true })
            const looked = current?.n ?? rowN ?? behindN ?? numbers.at(-1)
            if (looked !== undefined) setFocus({ on: 'take', n: looked })
          }}
        />
      )}
      {stage === 'picture' && view.wordsProblems && (
        <Problems title="The words could not be read" problems={view.wordsProblems} />
      )}
      {failure && (
        <div className="mesh-notice mesh-notice-bad" role="alert">
          <strong>
            {stage === 'mesh'
              ? `Take ${failure.n} could not be put in the game.`
              : `Take ${failure.n} could not be chosen.`}
          </strong>
          <span>{failure.message}</span>
          {stage === 'mesh' && chosenMesh?.inGame && (
            <span>Take {chosenMesh.n} is still in the game.</span>
          )}
        </div>
      )}
      <div className="mesh-cols">
        <div className="mesh-main">
          {stage === 'picture' && view.words.before !== undefined && !changing && (
            <GameWordsChanged words={view.words} draft={words} />
          )}
          {changing && big()}
          {made.making && (
            <MakingBand making={made.making} onCancel={(ns) => ask({ do: 'cancel', stage, ns })} />
          )}
          {changing ? null : empty ? (
            <div className="panel mesh-empty">
              <strong>{stage === 'picture' ? 'No picture yet' : 'No mesh yet'}</strong>
              <span className="muted">
                {stage === 'picture'
                  ? 'Make a few from the game’s words, then choose the one the mesh is made from.'
                  : chosenPicture
                    ? `Make a take from picture ${chosenPicture.n}.`
                    : 'Choose a picture first'}
              </span>
            </div>
          ) : (
            <div className={stage === 'picture' ? 'mesh-pair' : 'mesh-stack'}>
              {noPictureHint && (
                <div className="mesh-box mesh-hint muted">No picture chosen yet</div>
              )}
              {chosenBox()}
              {lookedBox()}
            </div>
          )}
          {row}
        </div>
        <aside className="panel mesh-side">
          {changing ? (
            <ChangePanel
              source={changing.source}
              looked={shown.includes(changing.looked) ? changing.looked : null}
              draft={changing.draft}
              onDraft={keepDraft}
              count={steer.change}
              onCount={(change) => onSteer({ ...steer, change })}
              more={items.some((i) => (i.take?.from ?? i.failed?.from)?.take === changing.source)}
              why={why}
              estimate={(count) => makeEstimate('picture', made.secondsPerTake, count)}
              onBack={closeChange}
              onChangeInstead={changeInstead}
              box={box}
              onMake={() => {
                const { area } = changing.draft
                void make({
                  do: 'make',
                  stage: 'picture',
                  count: steer.change,
                  change: {
                    take: changing.source,
                    instruction: changing.draft.words,
                    ...(area && { area }),
                  },
                })
              }}
            />
          ) : adjust && adjusted ? (
            <AdjustPanel
              adjustment={adjust}
              made={adjusted}
              gameHeight={view.height}
              picture={chosenPicture?.n ?? null}
              why={blocked}
              busy={busy}
              seconds={view.secondsPerAdjust[adjust.colour]}
              onChange={setAdjust}
              onCancel={closeAdjust}
              onMake={(height) => {
                const { take, detail, texture, colour, facing } = adjust
                const asked = { take, height, detail, texture, colour, facing }
                ask({ do: 'make', stage: 'mesh', count: 1, adjust: asked }, () => {
                  setAdjust(null)
                  setFocus({ on: 'band' })
                })
              }}
            />
          ) : (
            <>
              {stage === 'picture' ? (
                <>
                  <MeshWordsBox words={view.words} height={view.height} draft={words} />
                  {like === null && <h2 className="section-title">Make pictures</h2>}
                </>
              ) : (
                <>
                  <h2 className="section-title">Made from</h2>
                  {chosenPicture ? (
                    <>
                      <img
                        className="mesh-picture mesh-from"
                        src={chosenPictureUrl(id, chosenPicture.n)}
                        alt=""
                      />
                      <span className="muted">Picture {chosenPicture.n}</span>
                    </>
                  ) : (
                    <span className="muted">
                      {records ? 'Choose a picture first' : 'Not known'}
                    </span>
                  )}
                  <h2 className="section-title">Make a mesh</h2>
                  <HeightSetting
                    text={settings.text}
                    usable={settings.height !== null}
                    game={
                      settings.height === view.height
                        ? null
                        : `The game says ${meshHeight(view.height)}.`
                    }
                    tag={
                      settings.height === view.height ? (
                        <span className="muted">from the game</span>
                      ) : (
                        changedHere('height', 'use the game’s', settings.useGames)
                      )
                    }
                    onType={settings.type}
                    onDone={() => void settings.save()}
                  />
                  <DetailSetting
                    kind={view.kind}
                    value={settings.detail}
                    tag={
                      settings.detail !== startDetail(view.kind) &&
                      changedHere('detail', `use ${DETAIL_LABEL[startDetail(view.kind)]}`, () =>
                        settings.pick({ detail: startDetail(view.kind) }),
                      )
                    }
                    onChange={(detail) => settings.pick({ detail })}
                  />
                  {hasTexture(view.kind) && (
                    <TextureSetting
                      value={settings.texture}
                      tag={
                        settings.texture !== 512 &&
                        changedHere('texture', 'use 512', () => settings.pick({ texture: 512 }))
                      }
                      onChange={(texture) => settings.pick({ texture })}
                    />
                  )}
                  <ColourSetting
                    kind={view.kind}
                    value={settings.colour}
                    tag={
                      settings.colour !== 'picture' &&
                      changedHere('colour', 'use the picture’s', () =>
                        settings.pick({ colour: 'picture' }),
                      )
                    }
                    onChange={(colour) => settings.pick({ colour })}
                  />
                </>
              )}
              {like !== null ? (
                <LikePanel
                  n={like}
                  choice={steer.like}
                  onChoice={(choice) => onSteer({ ...steer, like: choice })}
                  earlier={made.takes.some((t) => t.n === like && t.words !== undefined)}
                  why={why}
                  estimate={(count) => makeEstimate('picture', made.secondsPerTake, count)}
                  onCancel={closeLike}
                  onMake={() => {
                    const { closeness, count } = steer.like
                    setLike(null)
                    void make({
                      do: 'make',
                      stage: 'picture',
                      count,
                      like: { take: like, closeness },
                    })
                  }}
                />
              ) : (
                <MakeTakes
                  stage={stage}
                  most={TAKE_COUNTS[stage].most}
                  start={TAKE_COUNTS[stage].start}
                  more={items.length > 0}
                  why={why}
                  estimate={(count) =>
                    stage === 'mesh'
                      ? shapesEstimate(made.secondsPerTake, count, items.length > 0)
                      : makeEstimate(stage, made.secondsPerTake, count)
                  }
                  onMake={(count) => void make({ do: 'make', stage, count })}
                />
              )}
              {stage === 'mesh' && settings.refusal && (
                <span className="adopt-error" role="alert">
                  {settings.refusal}
                </span>
              )}
              {stage === 'mesh' && <ActionFailedLine of={[settings.action]} />}
            </>
          )}
        </aside>
      </div>
      {full && stage === 'mesh' && (
        <TurnScreen
          id={id}
          takes={shown}
          from={full}
          inGame={inGameN !== null && !fileGone(inGameN) ? inGameN : null}
          refused={made.takes.filter((t) => t.refused !== undefined).map((t) => t.n)}
          old={made.takes.filter((t) => t.old).map((t) => t.n)}
          unpainted={Object.fromEntries(
            made.takes.flatMap((t) => (t.unpainted ? [[t.n, unpaintedMark(t.unpainted)]] : [])),
          )}
          onLook={markSeen}
          onClose={closeFull}
        />
      )}
      {full && stage === 'picture' && (
        <MeshFullScreen id={id} takes={shown} from={full} onLook={markSeen} onClose={closeFull} />
      )}
    </div>
  )
}
