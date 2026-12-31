import { useEffect, useRef, useState } from 'react'
import {
  TAKE_COUNTS,
  meshHeight,
  type FailedMeshTake,
  type MeshPageView,
  type MeshTakeStage,
  type MeshTakeView,
} from '../../../core/meshTakes'
import { useMeshAction, type MeshStep } from '../../api'
import { ActionFailedLine } from '../../components/ActionFailedLine'
import { Confirm } from '../../components/Confirm'
import { makeEstimate, meshNotice } from '../../meshesText'
import { off } from '../../off'
import { routeHref } from '../../route'
import {
  MakeTakes,
  MakingBand,
  MeshFullScreen,
  MeshViews,
  chosenPictureUrl,
  takeUrl,
  type FullScreenAt,
} from './MeshPieces'

/** A take in the row: one that was made, or one that could not be. */
type Item = { n: number; take?: MeshTakeView; failed?: FailedMeshTake }

/** Where focus goes once what it goes to is drawn. */
type FocusOn = { on: 'take'; n: number } | { on: 'heading' } | { on: 'unchoose' }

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
  onPictureChosen,
}: {
  view: MeshPageView
  stage: MeshTakeStage
  /** A picture has just been chosen, so the Mesh tab is next. */
  onPictureChosen: () => void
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
  const root = useRef<HTMLDivElement>(null)
  const action = useMeshAction(id)
  const marking = useMeshAction(id)

  const current = items.find((item) => item.n === looked && item.n !== rowN) ?? null
  useEffect(() => {
    if (current === null && chosenN === null && numbers.length) setLooked(numbers[0]!)
  }, [current, chosenN, numbers.length])

  const unseen = current?.take && !current.take.seen ? current.n : null
  useEffect(() => {
    if (unseen !== null) marking.mutate({ do: 'seen', stage, n: unseen })
  }, [unseen, stage])

  useEffect(() => {
    if (!focus) return
    const at =
      focus.on === 'take'
        ? `[data-take="${focus.n}"]`
        : focus.on === 'heading'
          ? '[data-in-game]'
          : '[data-unchoose]'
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
  const ask = (step: MeshStep) => {
    clear()
    action.mutate(step, {
      onSuccess: (result) => {
        if (result.ok) return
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
    action.mutate(
      { do: 'choose', stage, n },
      {
        onSuccess: (result) => {
          if (!result.ok) {
            const message = 'message' in result ? result.message : 'The take could not be read.'
            setFailure({ n, message })
          } else if (stage === 'picture') onPictureChosen()
          else {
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
    setLooked(next)
    if (next !== null) setFocus({ on: 'take', n: next })
  }

  const shown = items.filter((item) => item.take).map((item) => item.n)
  const look = (n: number) => setLooked(n === rowN ? null : n)

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (full || asking || event.defaultPrevented || typing(event.target)) return
      if (event.ctrlKey || event.metaKey || event.altKey) return
      const at = current?.n ?? rowN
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
        if (at === null || !shown.includes(at)) return
        setFull({ n: at, view: 0 })
      } else if (key === 'c' && !event.repeat) {
        if (records && current?.take && current.take.refused === undefined) choose(current.n)
      } else if (key === 'd' && !event.repeat) {
        if (current) drop(current.n)
      } else return
      event.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  /** The buttons of the take being looked at. */
  const buttons = (item: Item) => (
    <span className="mesh-buttons">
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

  const takeBody = (item: Item) => {
    if (item.failed) {
      const failed = item.failed
      return (
        <div className="panel mesh-failed" role="status">
          <strong>Could not be made</strong>
          <ul className="mesh-parts">
            {failed.parts.map((part) => (
              <li key={part.name} className={`mesh-part-${part.state}`}>
                {part.state === 'done' ? '✓ ' : ''}
                {part.name}
              </li>
            ))}
          </ul>
          <span>{failed.reason}</span>
          <span className="muted">Starts again at {failed.part}.</span>
          <button
            className="btn"
            type="button"
            {...off(!view.ready && 'Something needed to make meshes is missing.')}
            onClick={() => ask({ do: 'retry', stage, n: failed.n })}
          >
            Try again
          </button>
        </div>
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
        <MeshViews id={id} n={item.n} onFull={(at) => setFull({ n: item.n, view: at })} />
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
          {chosenPicture?.here === false && (
            <span className="muted">Its take is not on this computer.</span>
          )}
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
            {unchooseButton}
          </span>,
        )}
        {mesh.here ? (
          <MeshViews id={id} n={chosenN} onFull={(at) => setFull({ n: chosenN, view: at })} />
        ) : (
          <p className="panel muted">
            Take {chosenN} is in the game, but its take is not on this computer, so there are no
            views to show.
          </p>
        )}
      </div>
    )
  }

  const lookedBox = () => {
    if (current) {
      const marks = current.take && !current.take.seen && <span className="chip chip-new">new</span>
      return (
        <div className="mesh-box">
          {heading('Looking at', current.n, buttons(current), marks)}
          {takeBody(current)}
        </div>
      )
    }
    if (stage === 'picture' && chosenN !== null) {
      return (
        <div className="mesh-box mesh-hint muted">
          {items.some((item) => item.n !== rowN)
            ? 'Press another take to compare it with this one.'
            : 'Make takes to compare them here.'}
        </div>
      )
    }
    return null
  }

  const empty = !items.length && chosenN === null && !made.making
  const noPictureHint = stage === 'picture' && chosenN === null && items.length > 0

  const making = made.making !== null
  const why = !view.ready ? (
    <>
      Something needed to make meshes is missing.{' '}
      <a href={routeHref({ view: 'setup' })}>See Setup.</a>
    </>
  ) : making ? (
    'Takes are being made for this mesh.'
  ) : stage === 'mesh' && !records ? (
    'What is chosen could not be read.'
  ) : stage === 'mesh' && !chosenPicture ? (
    'Choose a picture first'
  ) : null

  const notice = stage === 'mesh' ? meshNotice(chosenMesh) : null
  return (
    <div ref={root}>
      {notice && <p className="mesh-notice mesh-notice-warn">{notice}</p>}
      <p className="sr-only" role="status">
        {said !== null && !humanoid ? `Take ${said} is in the game.` : ''}
      </p>
      {said !== null && !notice && !humanoid && (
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
          {made.making && (
            <MakingBand making={made.making} onCancel={(ns) => ask({ do: 'cancel', stage, ns })} />
          )}
          {empty ? (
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
          {items.length > 0 && (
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
                        item.n === current?.n ? 'mesh-thumb-looked' : '',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                      aria-current={item.n === current?.n ? 'true' : undefined}
                      onClick={() => look(item.n)}
                    >
                      {item.failed ? (
                        <span className="mesh-thumb-failed">Could not be made</span>
                      ) : stage === 'picture' ? (
                        <img src={takeUrl(id, 'picture', item.n)} alt="" />
                      ) : (
                        <span
                          className="mesh-view"
                          style={{ backgroundImage: `url("${takeUrl(id, 'mesh', item.n)}")` }}
                        />
                      )}
                      <span>Take {item.n}</span>
                      {item.n === behindN && <span className="chip chip-ok">In the game</span>}
                      {item.n === rowN && (
                        <span className="chip chip-ok">
                          {chosenMesh?.inGame && stage === 'mesh' ? 'In the game' : 'Chosen'}
                        </span>
                      )}
                      {item.take && !item.take.seen && <span className="chip chip-new">new</span>}
                      {item.take?.refused !== undefined && (
                        <span className="chip chip-danger">Does not match its picture</span>
                      )}
                    </button>
                  </div>
                ))}
              </div>
              <span className="muted mesh-keys">← → takes · C choose · D drop · F full screen</span>
            </>
          )}
        </div>
        <aside className="panel mesh-side">
          {stage === 'picture' ? (
            <>
              <h2 className="section-title">What the mesh is</h2>
              <p>{view.words}</p>
              <span className="muted">{meshHeight(view.height)} tall. From the game.</span>
              <h2 className="section-title">Make pictures</h2>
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
                <span className="muted">{records ? 'Choose a picture first' : 'Not known'}</span>
              )}
              <h2 className="section-title">Make a mesh</h2>
              <span className="muted">{meshHeight(view.height)} tall, from the game</span>
            </>
          )}
          <MakeTakes
            stage={stage}
            most={TAKE_COUNTS[stage].most}
            start={TAKE_COUNTS[stage].start}
            more={items.length > 0}
            why={why}
            estimate={(count) => makeEstimate(stage, made.secondsPerTake, count)}
            onMake={(count) => ask({ do: 'make', stage, count })}
          />
        </aside>
      </div>
      {full && (
        <MeshFullScreen
          id={id}
          stage={stage}
          takes={shown}
          from={full}
          onClose={(last) => {
            setFull(null)
            look(last)
            setFocus({ on: 'take', n: last })
          }}
        />
      )}
    </div>
  )
}
