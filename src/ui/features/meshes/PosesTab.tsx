import { useEffect, useRef, useState } from 'react'
import {
  MESH_PARTS,
  MESH_POSES,
  type ChosenMeshState,
  type MeshPageView,
  type PartState,
  type PosesState,
  type TurnMeshTake,
  type TurningTake,
} from '../../../core/meshTakes'
import { useMeshAction, type MeshStep } from '../../api'
import { ActionFailedLine } from '../../components/ActionFailedLine'
import { Confirm } from '../../components/Confirm'
import { Overlay } from '../../components/Overlay'
import {
  LONG_CLOTHES,
  meshNotice,
  movesOldLine,
  takeFacts,
  TURN_POSE_SECONDS,
  turnLeftLine,
} from '../../meshesText'
import { off } from '../../off'
import { routeHref } from '../../route'
import { FrontQuestion } from './FrontQuestion'
import { Choices } from './MeshSettingsFields'
import { MotionScreen } from './motion/MotionScreen'
import { MeshView, viewsUrl } from './MeshPieces'

const SIDES = ['Front', 'Side', 'Back'] as const
/** A sheet drawn before the side was shown holds these alone. */
const OLD_SIDES = ['Front', 'Back'] as const
type Side = (typeof SIDES)[number]

/** Where the sheet of a take's poses is read from; see `viewsUrl` for the number. */
const sheetUrl = (id: string, n: number, old?: boolean) =>
  `/api/meshes/${encodeURIComponent(id)}/poses/${n}${old ? '' : '?sides=3'}`

/** What one take's sheet of poses shows. */
interface Sheet {
  url: string
  /** Its rows, from the top. */
  sides: readonly Side[]
  /** Something is said of its long clothes. */
  longClothes: boolean
}

/** The side of a sheet that is shown when `side` is asked for: the front when it has no such row. */
const sideOf = ({ sides }: Sheet, side: Side): Side => (sides.includes(side) ? side : 'Front')

/** The key legend's word for B. */
const nextSide = ({ sides }: Sheet) => (sides.length > 2 ? 'B next side' : 'B front or back')

/** One pose of one side, cut from the sheet: the poses side by side, a row for each side. */
function Pose({ sheet, pose, side, n }: { sheet: Sheet; pose: number; side: Side; n: number }) {
  const row = sheet.sides.indexOf(side)
  return (
    <span
      className="mesh-pose"
      role="img"
      aria-label={`${MESH_POSES[pose]}, ${side}, take ${n}`}
      style={{
        backgroundImage: `url("${sheet.url}")`,
        backgroundSize: `${MESH_POSES.length}00% ${sheet.sides.length}00%`,
        backgroundPosition: `${(pose * 100) / (MESH_POSES.length - 1)}% ${(row * 100) / (sheet.sides.length - 1)}%`,
      }}
    />
  )
}

/** Where focus goes once what it goes to is drawn. */
type FocusOn =
  | 'in-game'
  | 'unchoose'
  | 'choose'
  | 'move'
  | { pose: number }
  /** The turn's bar, asked for while take `of` was the chosen one. */
  | { band: true; of: number }
  /** The side that was pressed, in the question about take `of`. */
  | { side: TurnMeshTake['facing']; of: number }

/**
 * What to say aloud when the poses of the chosen take are ready or could not be made, or it could
 * not be turned. `turnedFrom` is the take it was turned from, if any.
 */
function useNews(
  n: number,
  state: PosesState | undefined,
  turn: TurningTake | undefined,
  turnedFrom: number | undefined,
): string {
  const seen = useRef({ n, state: state?.state })
  const [news, setNews] = useState('')
  useEffect(() => {
    const was = seen.current
    seen.current = { n, state: state?.state }
    // The take a turn made takes over from the one it was turned from, and its news are told.
    const took = was.n !== n && was.n === turnedFrom
    if (!took && (was.n !== n || was.state === state?.state)) return
    if (state?.state === 'made') setNews(`The poses of take ${n} are ready.`)
    else if (state?.state === 'failed') {
      setNews(
        state.retry
          ? state.reason
          : `Mesh take ${n} could not be given a skeleton. ${state.reason}`,
      )
    } else setNews('')
  }, [n, state?.state])
  // Said for as long as it holds, so it goes when the turn is tried again and comes back anew.
  return turn?.state === 'failed'
    ? `Mesh take ${turn.of} could not be turned. ${turn.reason}`
    : news
}

/**
 * A humanoid's third step: the chosen take in eight poses, front or back, beside the one in the
 * game when there is another, and the choice that puts it in the game.
 */
export function PosesTab({
  view,
  mesh,
  onTryAnother,
}: {
  view: MeshPageView
  /** The chosen mesh, or the one in the game. */
  mesh: ChosenMeshState
  /** "Try another mesh": opens the Mesh tab. */
  onTryAnother: () => void
}) {
  const { id } = view
  const { n, behind } = mesh
  const [side, setSide] = useState<Side>('Front')
  const [which, setWhich] = useState<'new' | 'game'>('new')
  const [asking, setAsking] = useState(false)
  const [full, setFull] = useState<number | null>(null)
  const [moving, setMoving] = useState(false)
  const [focus, setFocus] = useState<FocusOn | null>(null)
  // Why the last action was refused, and the take it was to put in the game, if it was a Choose.
  const [failure, setFailure] = useState<{ why: string; chosen?: number } | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const action = useMeshAction(id)

  const oldOf = (of: number) => view.mesh.takes.find((t) => t.n === of)
  const stateOf = (take: number): PosesState => view.poses?.[take] ?? { state: 'none' }
  const newState = stateOf(n)
  const turn = view.turning?.of === n ? view.turning : undefined
  const from = oldOf(n)?.from
  const news = useNews(n, newState, turn, from?.how === 'adjust' ? from.take : undefined)
  // Being turned, or posed as the end of a turn: one piece of work.
  const turningNow =
    (turn !== undefined && turn.state !== 'failed') ||
    (newState.state === 'making' && newState.turnedFrom !== undefined)
  // Both takes to switch between: only once the new one's poses are there.
  const both = behind !== undefined && newState.state === 'made'
  const showsGame = both && which === 'game'
  // The take whose poses are shown; with the new one not made yet, the one in the game is below.
  const below = behind !== undefined && !both
  const take = showsGame || below ? behind!.n : n
  const inGame = showsGame || below || mesh.inGame
  const here = showsGame || below ? behind!.here : mesh.here
  const fileGone = inGame && !(showsGame || below ? behind!.fileExists : mesh.fileExists)
  // A mesh in the game without a skeleton is chosen again to get one.
  const unskinned = !showsGame && !below && mesh.inGame && !mesh.skeleton
  const made = here && stateOf(take).state === 'made'
  const canChoose = made && (!inGame || unskinned)
  const info = oldOf(take)
  const oldSheet = Boolean(info?.oldPoses)
  const sheet: Sheet = {
    url: sheetUrl(id, take, oldSheet),
    sides: oldSheet ? OLD_SIDES : SIDES,
    // Of poses drawn before this nothing is said: they show the clothes moving the old way.
    longClothes: Boolean(info?.longClothes) && !oldSheet,
  }
  const shownSide = sideOf(sheet, side)
  // A robe in the game that moves the old way, with its better poses there to be looked at.
  const again = made && !oldSheet && Boolean(showsGame || below ? behind!.movesOld : mesh.movesOld)
  // Poses of before that could not be drawn as now.
  const notDrawn = made && oldSheet && Boolean(view.redraw?.failed.includes(take))

  // A band that had the focus and is done leaves it on the page.
  const wasTurning = useRef(turningNow)
  useEffect(() => {
    if (wasTurning.current && !turningNow && document.activeElement === document.body) {
      root.current?.focus()
    }
    wasTurning.current = turningNow
  }, [turningNow])

  useEffect(() => {
    if (!focus) return
    // The question of a take that is not the chosen one any more is not waited for.
    if (typeof focus === 'object' && 'side' in focus && focus.of !== n) {
      root.current?.focus()
      setFocus(null)
      return
    }
    const at =
      typeof focus === 'string'
        ? {
            'in-game': '[data-in-game]',
            unchoose: '[data-unchoose]',
            choose: '[data-choose]',
            move: '[data-move]',
          }[focus]
        : 'pose' in focus
          ? `[data-pose="${focus.pose}"]`
          : 'band' in focus
            ? '[data-band]'
            : `[data-facing-side="${focus.side}"]`
    // A turn that is over has no bar left, and with no Choose to land on the page has the focus.
    const over =
      typeof focus === 'object' && 'band' in focus && (focus.of !== n || turn?.state === 'failed')
    const element =
      root.current?.querySelector<HTMLElement>(at) ??
      (over || (focus === 'choose' && !canChoose) ? root.current : null)
    if (element) {
      element.focus()
      setFocus(null)
    }
  })

  const ask = (step: MeshStep, done?: () => void) => {
    setFailure(null)
    action.mutate(step, {
      onSuccess: (result) => {
        if (result.ok) return done?.()
        setFailure({
          chosen: step.do === 'poses/choose' ? step.n : undefined,
          why:
            'message' in result
              ? result.message
              : result.problems.map((p) => `${p.file}: ${p.message}`).join(' '),
        })
      },
    })
  }
  const choose = () => {
    if (action.isPending) return
    // Chosen again behind a new take that waits: the one in the game stays shown, and there is no
    // line of its own to land on.
    const waitingOver = again && !mesh.inGame
    ask({ do: 'poses/choose', n: take }, () => {
      if (waitingOver) return void root.current?.focus()
      setWhich('new')
      setFocus('in-game')
    })
  }
  const cancelAsking = () => {
    setAsking(false)
    setFocus('unchoose')
  }
  const unchoose = () => {
    setAsking(false)
    ask({ do: 'poses/unchoose' }, () => {
      setWhich('new')
      setFocus('choose')
    })
  }
  const flip = () =>
    setSide(sheet.sides[(sheet.sides.indexOf(shownSide) + 1) % sheet.sides.length]!)
  const swap = () => {
    if (both) setWhich((was) => (was === 'new' ? 'game' : 'new'))
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (full !== null || moving || asking || event.defaultPrevented) return
      if (event.ctrlKey || event.metaKey || event.altKey) return
      const key = event.key.toLowerCase()
      if (key === 'b' && made) flip()
      else if (key === 'g' && both) swap()
      else if (key === 'c' && !event.repeat && (canChoose || again)) choose()
      else if (key === 'm' && !event.repeat && made) setMoving(true)
      else if (key === 'f' && made) {
        const focused = document.activeElement?.closest('[data-pose]')?.getAttribute('data-pose')
        setFull(focused ? Number(focused) : 0)
      } else return
      event.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const missing = 'Something needed to make meshes is missing. See Setup.'
  const pick = (of: number, facing: TurnMeshTake['facing']) => {
    if (action.isPending) return
    ask({ do: 'poses/turn', n: of, facing }, () => setFocus({ band: true, of }))
  }

  // The turn, its skeleton and its poses under one bar: `posed` once the turned take is made.
  const turnBand = (
    of: number,
    waiting: boolean,
    posed: PartState[] | null,
    cancel: () => void,
  ) => {
    const parts: PartState[] = [
      { name: 'Turning it', state: posed ? 'done' : waiting ? 'todo' : 'now' },
      ...(posed ?? MESH_PARTS.poses.map(({ name }) => ({ name, state: 'todo' as const }))),
    ]
    const seconds = (posed ? 0 : turn!.secondsLeft) + TURN_POSE_SECONDS
    return (
      <section className="panel mesh-band" aria-label="Turning the mesh" data-band tabIndex={-1}>
        <div className="mesh-band-head">
          <strong>Turning mesh take {of} to face you</strong>
          <button className="btn" type="button" onClick={cancel}>
            Cancel
          </button>
        </div>
        <Parts parts={parts} />
        <span className="muted">
          {waiting ? 'Waiting for another take to finish.' : turnLeftLine(seconds)}
        </span>
      </section>
    )
  }

  const turnStanding = (turn: TurningTake) =>
    turn.state === 'failed' ? (
      <div className="panel mesh-failed">
        <strong>Mesh take {turn.of} could not be turned.</strong>
        <span>{turn.reason}</span>
        <span className="mesh-buttons">
          <button
            className="btn"
            type="button"
            {...off(!view.ready && missing)}
            onClick={() =>
              view.ready &&
              ask({ do: 'retry', stage: 'mesh', n: turn.n }, () =>
                setFocus({ band: true, of: turn.of }),
              )
            }
          >
            Try again
          </button>
          <button className="btn" type="button" onClick={onTryAnother}>
            Try another mesh
          </button>
        </span>
      </div>
    ) : (
      turnBand(turn.of, turn.state === 'waiting', null, () =>
        ask({ do: 'cancel', stage: 'mesh', ns: [turn.n] }, () =>
          setFocus({ side: turn.facing, of: turn.of }),
        ),
      )
    )

  // What stands in the way of a take's poses, or how far they have come.
  const standing = (of: number) => {
    if (turn && of === n) return turnStanding(turn)
    const state = stateOf(of)
    if (state.state === 'making' && state.turnedFrom !== undefined) {
      return turnBand(state.turnedFrom, false, state.parts, () =>
        ask({ do: 'poses/cancel', n: of }),
      )
    }
    if (state.state === 'making') {
      return (
        <section className="panel mesh-band" aria-label="Poses being made">
          <div className="mesh-band-head">
            <strong>Trying mesh take {of} in its poses</strong>
            <button
              className="btn"
              type="button"
              onClick={() => ask({ do: 'poses/cancel', n: of })}
            >
              Cancel
            </button>
          </div>
          <Parts parts={state.parts} />
          <span className="muted">
            a few seconds left. You can leave this page; it keeps going.
          </span>
        </section>
      )
    }
    if (state.state === 'failed') {
      return (
        <div className="panel mesh-failed">
          <strong>
            {state.retry ? 'Could not be made' : `Mesh take ${of} could not be given a skeleton.`}
          </strong>
          <span>{state.reason}</span>
          {state.arms && of === n && (
            <FrontQuestion
              id={id}
              n={of}
              old={oldOf(of)?.old}
              turned={Boolean(oldOf(of)?.made?.turned)}
              ready={view.ready}
              onPick={(facing) => pick(of, facing)}
            />
          )}
          <span className="mesh-buttons">
            {state.retry ? (
              <button
                className="btn"
                type="button"
                {...off(!view.ready && missing)}
                onClick={() => view.ready && ask({ do: 'poses', n: of })}
              >
                Try again
              </button>
            ) : (
              <button className="btn" type="button" onClick={onTryAnother}>
                Try another mesh
              </button>
            )}
          </span>
        </div>
      )
    }
    return state.state === 'none' ? noPoses(of) : null
  }

  const noPoses = (of: number) => (
    <div className="panel mesh-empty">
      <strong>No poses yet</strong>
      <span className="muted">
        {view.ready ? (
          `See mesh take ${of} bend before it goes in the game.`
        ) : (
          <>
            Something needed to make meshes is missing.{' '}
            <a href={routeHref({ view: 'setup' })}>See Setup.</a>
          </>
        )}
      </span>
      <button
        className="btn btn-primary"
        type="button"
        {...off(!view.ready && 'Something needed to make meshes is missing. See Setup.')}
        onClick={() => view.ready && ask({ do: 'poses', n: of })}
      >
        Show the poses
      </button>
    </div>
  )

  const unchooseButton = (
    <button
      className="btn"
      type="button"
      data-unchoose
      {...off(action.isPending && 'Wait for the change.')}
      onClick={() => {
        setAsking(true)
        setFocus('unchoose')
      }}
    >
      Un-choose
    </button>
  )

  // The shown take's bar, over its poses or what stands in their way. The new take with nothing
  // to switch to has its box alone, above.
  const bar = made || both || below
  const poses = () => {
    const elsewhere = inGame && !here
    if (!bar && !elsewhere) return null
    return (
      <div className="mesh-box">
        {bar && (
          <div className="mesh-cap">
            <span className="mesh-buttons mesh-poses-bar">
              {both ? (
                <Choices
                  label="Which mesh"
                  options={['new', 'game'] as const}
                  value={which}
                  names={{ new: `New: take ${n}`, game: `In the game: take ${behind!.n}` }}
                  onChange={setWhich}
                />
              ) : (
                <strong>{below ? `In the game: take ${take}` : `Mesh take ${take}`}</strong>
              )}
              {made && (
                <Choices
                  label="Side"
                  options={sheet.sides}
                  value={shownSide}
                  names={{ Front: 'Front', Side: 'Side', Back: 'Back' }}
                  onChange={setSide}
                />
              )}
            </span>
            <span className="mesh-buttons">
              {made && (
                <button className="btn" type="button" data-move onClick={() => setMoving(true)}>
                  Watch it move <kbd>M</kbd>
                </button>
              )}
              {inGame && !unskinned && unchooseButton}
              {made && (fileGone || again) && !unskinned && (
                <button
                  className="btn btn-primary"
                  type="button"
                  data-choose
                  onClick={choose}
                  {...off(action.isPending && 'Wait for the change.')}
                >
                  Choose again
                </button>
              )}
              {canChoose && (
                <button
                  className="btn btn-primary"
                  type="button"
                  data-choose
                  {...off(action.isPending && 'Wait for the current change to finish.')}
                  onClick={choose}
                >
                  Choose <kbd>C</kbd>
                </button>
              )}
            </span>
          </div>
        )}
        {made && sheet.longClothes && (
          <p className="mesh-notice mesh-notice-warn">{LONG_CLOTHES}</p>
        )}
        {made ? (
          <div className="mesh-poses">
            {MESH_POSES.map((name, pose) => (
              <button
                key={name}
                type="button"
                className="mesh-shot"
                data-pose={pose}
                onClick={() => setFull(pose)}
              >
                <Pose sheet={sheet} pose={pose} side={shownSide} n={take} />
                <span className="muted">{name}</span>
              </button>
            ))}
          </div>
        ) : elsewhere ? (
          <div className="mesh-notice mesh-notice-warn">
            <span>
              Take {take} is in the game, but its take is not on this computer, so there are no
              poses to show.
            </span>
            {!bar && unchooseButton}
          </div>
        ) : (
          // The new take's own box is above.
          take !== n && standing(take)
        )}
      </div>
    )
  }

  const notice = meshNotice(mesh)
  // The line a waiting choice has on Mesh is not said here, where it is what the page is about.
  const amber = notice && (mesh.inGame || mesh.behind?.fileExists === false) ? notice : null
  // "No skeleton fits" offers another mesh in its own box, and the panel does not ask again.
  const noFit = take === n && newState.state === 'failed' && !newState.retry
  // So does a turn, which is the answer to it.
  const turning = take === n && (turn !== undefined || turningNow)
  const facts = info?.from && takeFacts(info, view.height)
  const keys = [
    made && nextSide(sheet),
    both && 'G new or in the game',
    (canChoose || again) && 'C choose',
    made && 'F full screen',
    made && 'M watch it move',
  ]
    .filter(Boolean)
    .join(' · ')
  // Which take "Un-choose" is about: the one in the game.
  const taken = mesh.inGame ? n : behind?.n
  const takenHere = mesh.inGame ? mesh.here : behind?.here

  return (
    <div ref={root} className="mesh-stage" tabIndex={-1}>
      <div role="status">
        {made && oldSheet && view.redraw?.drawing && !notDrawn && (
          <p className="mesh-notice mesh-redraw">Drawing the poses of this take again…</p>
        )}
        {notDrawn && (
          <div className="mesh-notice mesh-notice-warn mesh-redraw">
            <span>The poses of take {take} could not be drawn again. These are the old ones.</span>
            <button
              className="btn"
              type="button"
              onClick={() => {
                ask({ do: 'redraw', first: [take], retry: true })
                root.current?.focus()
              }}
            >
              Try again
            </button>
          </div>
        )}
      </div>
      {amber && (
        <p
          className="mesh-notice mesh-notice-warn"
          {...(mesh.inGame && { 'data-in-game': true, tabIndex: -1 })}
        >
          {amber}
        </p>
      )}
      {again && <p className="mesh-notice mesh-notice-warn">{movesOldLine(take)}</p>}
      {!amber && !again && mesh.inGame && mesh.skeleton && mesh.here && (
        <p className="mesh-notice mesh-notice-ok" data-in-game tabIndex={-1}>
          ✓ Take {n} is in the game.
        </p>
      )}
      <p className="sr-only" role="status">
        {news}
      </p>
      {failure && (
        <div className="mesh-notice mesh-notice-bad" role="alert">
          {failure.chosen !== undefined && (
            <strong>Take {failure.chosen} could not be put in the game.</strong>
          )}
          <span>{failure.why}</span>
          {failure.chosen !== undefined && taken !== undefined && (
            <span>Take {taken} is still in the game.</span>
          )}
        </div>
      )}
      <ActionFailedLine of={[action]} />
      <div className="mesh-cols">
        <div className="mesh-main">
          {asking && taken !== undefined && (
            <div
              onKeyDown={(event) => {
                if (event.key === 'Escape') cancelAsking()
              }}
            >
              <Confirm
                title={`Un-choose take ${taken}?`}
                lead={
                  <p className="muted">
                    The game has no mesh here until you choose another.{' '}
                    {!takenHere
                      ? 'Its take is not on this computer, so the mesh is deleted.'
                      : mesh.inGame
                        ? `Take ${taken} stays chosen on Mesh.`
                        : `Take ${taken} stays among the takes.`}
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
          )}
          {(!mesh.inGame || mesh.here) && standing(n)}
          {poses()}
          {keys && <span className="muted mesh-keys">{keys}</span>}
        </div>
        <aside className="panel mesh-side">
          <h2 className="section-title">Made from</h2>
          {here && <MeshView sheet={viewsUrl(id, take, oldOf(take)?.old)} view={0} label="" />}
          <span className="muted">Mesh take {take}</span>
          {facts && <span className="muted">{facts}</span>}
          {made && (
            <>
              <h2 className="section-title">What to look for</h2>
              <span className="muted">
                Clothes that tear or stretch, and joints that bend in the wrong place.
              </span>
            </>
          )}
          {!noFit && !turning && (
            <>
              <h2 className="section-title">Not right?</h2>
              <button className="btn" type="button" onClick={onTryAnother}>
                Try another mesh
              </button>
              <span className="muted">
                {inGame
                  ? `Goes back to Mesh. Take ${take} stays in the game until you choose another here.`
                  : `Goes back to Mesh. Take ${take} stays chosen until you choose another.`}
              </span>
            </>
          )}
        </aside>
      </div>
      {moving && (
        <MotionScreen
          id={id}
          n={take}
          onClose={() => {
            setMoving(false)
            setFocus('move')
          }}
        />
      )}
      {full !== null && (
        <PosesFullScreen
          sheet={sheet}
          n={take}
          from={full}
          side={shownSide}
          both={both}
          onFlip={flip}
          onSwap={swap}
          onClose={(last) => {
            setFull(null)
            setFocus({ pose: last })
          }}
        />
      )}
    </div>
  )
}

/** The bar and the parts of a piece of work on a take. */
function Parts({ parts }: { parts: PartState[] }) {
  return (
    <>
      <progress
        className="mesh-bar"
        value={parts.filter((part) => part.state === 'done').length}
        max={parts.length}
      />
      <ul className="mesh-parts">
        {parts.map((part) => (
          <li key={part.name} className={`mesh-part-${part.state}`}>
            {part.state === 'done' ? '✓ ' : part.state === 'now' ? '● ' : ''}
            {part.name}
          </li>
        ))}
      </ul>
    </>
  )
}

/** One pose filling the screen, for looking only: ← → the other poses, Esc, F or a press back. */
function PosesFullScreen({
  sheet,
  n,
  from,
  side,
  both,
  onFlip,
  onSwap,
  onClose,
}: {
  sheet: Sheet
  n: number
  from: number
  side: Side
  /** There is one in the game to switch to. */
  both: boolean
  onFlip: () => void
  onSwap: () => void
  onClose: (last: number) => void
}) {
  const [pose, setPose] = useState(from)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => box.current?.focus(), [])
  const step = (by: number) => setPose((was) => (was + by + MESH_POSES.length) % MESH_POSES.length)
  const title = `Take ${n} · ${MESH_POSES[pose]} · ${side}`
  return (
    <Overlay>
      <div
        ref={box}
        className="mesh-full"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        onClick={() => onClose(pose)}
        onKeyDown={(event) => {
          if (event.ctrlKey || event.metaKey || event.altKey) return
          const keys: Record<string, () => void> = {
            arrowleft: () => step(-1),
            arrowright: () => step(1),
            b: onFlip,
            escape: () => onClose(pose),
            f: () => onClose(pose),
            ...(both && { g: onSwap }),
          }
          const act = keys[event.key.toLowerCase()]
          if (!act) return
          event.preventDefault()
          event.stopPropagation()
          act()
        }}
      >
        <Pose sheet={sheet} pose={pose} side={side} n={n} />
        <strong>{title}</strong>
        {sheet.longClothes && MESH_POSES[pose] === 'Stepping' && (
          <p className="mesh-notice mesh-notice-warn">{LONG_CLOTHES}</p>
        )}
        <span className="muted">
          ← → poses · {nextSide(sheet)}
          {both ? ' · G new or in the game' : ''} · Esc back
        </span>
      </div>
    </Overlay>
  )
}
