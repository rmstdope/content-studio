import { Fragment, useEffect, useRef, useState, type CSSProperties, type RefObject } from 'react'
import {
  markFromArea,
  onTopQuestion,
  tieOf,
  type ImagePatchesView,
  type PatchArea,
  type PatchTakeView,
} from '../../../core/imagePatches'
import { isJpegPicture, type ImageRow, type PatchRow } from '../../../core/images'
import { useChoosePatchTakeOfAny, useImageTakes, useMarkPatchTakeSeenOfAny } from '../../api'
import { Confirm } from '../../components/Confirm'
import { Overlay } from '../../components/Overlay'
import { browserClock, type DelayClock } from '../../delayClock'
import { gameWords, otherShape } from '../../gameLook'
import {
  BRINGING_WHY,
  onTopQuestionDim,
  onTopQuestionLead,
  refusal,
  setAsideTitle,
  STYLE_BROKEN_WHY,
  WAIT_FOR_CHANGE,
} from '../../imagesText'
import { off } from '../../off'
import { gameSpace, modelSpace } from '../../patchGameSpace'
import { scrollWithin } from '../../scrollWithin'
import { PATCHES_FLOAT_KEY } from './floatPlace'
import { useImageBusy } from './ImageBusy'
import {
  drawOrder,
  enterFull,
  flipPatch,
  goToPatch,
  shownTake,
  stepTakes,
  takeCount,
  type FullPatch,
  type FullSpot,
} from './patchFull'
import { patchTakeSource, takeSource } from './patchPictures'
import { gameWaitText, tag } from './TakePicture'
import { useDragFloat } from './useDragFloat'
import { LookBox, LookMessage } from './useFullScreenLook'
import { placedMark } from './useWorkbenchMark'

/** One of the tab's lines about a patch: amber, or red for `error`. */
export interface FullWarning {
  text: string
  error: boolean
}

/** A patch as full screen holds it: the rules' patch with the game's row and its takes. */
type Listed = FullPatch & { row: PatchRow; views: PatchTakeView[] }

/** What a patch without takes says, when picked and on its tick. */
const NO_TAKES = 'No takes yet. Make them on the Patches tab.'

/** How long the picked patch's dashed mark shows, in milliseconds. */
const MARKED_FOR = 2000

/**
 * The Patches tab's full screen (as-mrxj): the image's take with every switched-on patch laid over
 * it, and a floating panel that switches them, picks one, steps its takes and chooses. Mounted
 * while full screen is up, on `boxRef`, which the caller has asked the browser to fill. Only
 * Choose changes anything in the game.
 */
export function PatchFullScreen({
  boxRef,
  row,
  view,
  start,
  game,
  marks,
  warningsOf,
  onClose,
  clock = browserClock,
}: {
  boxRef: RefObject<HTMLDivElement | null>
  row: ImageRow
  view: ImagePatchesView
  /** The patch open on the tab when F was pressed. */
  start: FullSpot
  /** Whether the tab shows the game's version. */
  game: boolean
  /** The marks the person made their own, by patch id. */
  marks: Readonly<Record<string, PatchArea>>
  warningsOf: (patch: PatchRow) => FullWarning[]
  /** Says full screen is over, and what the tab should show. */
  onClose: (end: FullSpot) => void
  clock?: DelayClock
}) {
  const take = view.chosen.known && !view.pictureGone ? view.chosen.take : null
  const patches: Listed[] = row.patches.map((patch) => {
    const work = view.patches.find((p) => p.id === patch.id)
    const views = work?.takes ?? []
    return {
      id: patch.id,
      over: patch.over,
      takes: views.map((t) => t.n),
      chosen: work?.chosen.known ? work.chosen.take : null,
      row: patch,
      views,
    }
  })
  const [state, setState] = useState(() => enterFull(patches, start))
  const [folded, setFolded] = useState(false)
  // The question on a take others lie on, and why the last choice was not saved.
  const [asking, setAsking] = useState<{ patch: string; n: number } | null>(null)
  const [failed, setFailed] = useState<{ patch: string; text: string } | null>(null)
  const [marked, setMarked] = useState(true)
  const choose = useChoosePatchTakeOfAny(row.id)
  const seen = useMarkPatchTakeSeenOfAny(row.id)
  const takesView = useImageTakes(row.id)
  const busy = useImageBusy()
  const float = useDragFloat(true, PATCHES_FLOAT_KEY)
  const list = useRef<HTMLUListElement>(null)
  const asked = useRef(new Set<string>())

  const picked = patches.find((p) => p.id === state.pick) ?? patches[0]!
  const at = shownTake(picked, state)
  const shown = picked.views.find((t) => t.n === at)

  const end = useRef<FullSpot>(start)
  end.current = { patch: picked.id, n: at, on: picked.takes.length ? !!state.on[picked.id] : true }
  const leave = () => {
    if (boxRef.current && document.fullscreenElement === boxRef.current)
      // Refused when the browser is leaving already; the page gets its keys back all the same.
      void document.exitFullscreen().catch(() => onClose(end.current))
    else onClose(end.current)
  }
  const close = useRef(onClose)
  close.current = onClose

  const move = (next: (now: typeof state) => typeof state) => {
    setFailed(null)
    setState(next)
  }
  const go = (id: string) => move((now) => goToPatch(patches, now, id))
  const step = (by: -1 | 1) => move((now) => stepTakes(patches, now, by))
  const flip = (id: string) => setState((now) => flipPatch(patches, now, id))

  const notBringing = view.lookError === null && shown?.look !== 'bringing'
  const canChoose = !busy && !choose.isPending && notBringing
  const send = (patch: string, n: number) => {
    setFailed(null)
    const fail = (text: string) => {
      setFailed({ patch, text })
      setFolded(false)
    }
    choose.mutate(
      { patch, n },
      {
        onSuccess: (answer) => {
          const why = refusal(answer)
          if (why) fail(why)
        },
        onError: (error) => fail(error.message),
      },
    )
  }
  const onChoose = () => {
    if (!shown || shown.n === picked.chosen || !canChoose) return
    if (onTopQuestion(row, picked.id, { kind: 'choose', n: shown.n }, picked.chosen)) {
      setFailed(null)
      setFolded(false)
      setAsking({ patch: picked.id, n: shown.n })
    } else send(picked.id, shown.n)
  }

  const keys = useRef<(event: KeyboardEvent) => void>(() => {})
  keys.current = (event) => {
    // Heard before anything else on the page, which hears nothing while the picture is up.
    event.stopImmediatePropagation()
    // The browser's own shortcuts stay.
    if (event.metaKey || event.ctrlKey || event.altKey) return
    const key = event.key.toLowerCase()
    // A question keeps the keys that press its buttons.
    if (asking && ['tab', 'enter', ' '].includes(key)) return
    event.preventDefault()
    if (key === 'escape' || (key === 'f' && !event.repeat)) return leave()
    if (asking) return
    if (key === 'arrowup' || key === 'arrowdown') {
      const next = patches[patches.indexOf(picked) + (key === 'arrowup' ? -1 : 1)]
      if (next) go(next.id)
    } else if (key === 'arrowleft') step(-1)
    else if (key === 'arrowright') step(1)
    else if (event.repeat) return
    else if (key === ' ') flip(picked.id)
    else if (key === 'c') onChoose()
    else if (key === 'h') setFolded((was) => !was)
  }

  useEffect(() => {
    const listen = (event: KeyboardEvent) => keys.current(event)
    // A button that has focus is not pressed by Space, which switches the patch.
    const release = (event: KeyboardEvent) => {
      if (event.key === ' ' && !boxRef.current?.querySelector('[role="alertdialog"]'))
        event.preventDefault()
    }
    const follow = () => {
      if (document.fullscreenElement !== boxRef.current) close.current(end.current)
    }
    boxRef.current?.focus()
    window.addEventListener('keydown', listen, true)
    window.addEventListener('keyup', release, true)
    document.addEventListener('fullscreenchange', follow)
    return () => {
      window.removeEventListener('keydown', listen, true)
      window.removeEventListener('keyup', release, true)
      document.removeEventListener('fullscreenchange', follow)
    }
  }, [boxRef])

  // With the picture gone there is nothing to look at.
  useEffect(() => {
    if (!take) leave()
  })
  useEffect(() => {
    setMarked(true)
    return clock.after(MARKED_FOR, () => setMarked(false))
  }, [state.pick, clock])
  // The buttons of a question go with it, and the focus with them.
  useEffect(() => {
    if (!asking) boxRef.current?.focus()
  }, [asking, boxRef])
  // A list taller than the screen keeps the picked patch in view.
  useEffect(() => {
    scrollWithin(list.current?.querySelector<HTMLElement>('[data-picked]'), list.current)
  }, [state.pick, folded])

  const space = take && (game ? gameSpace(take, view.game, take.trim) : modelSpace(take))
  const imageTake =
    takesView.data && 'takes' in takesView.data
      ? takesView.data.takes.find((t) => t.n === take?.n)
      : undefined
  // Why the game's picture of a patch's take is not laid over the image's; null when it is.
  const leftOut = (t: PatchTakeView | undefined): string | null => {
    if (!game || !t || view.lookError !== null) return null
    if (t.look === 'bringing' || t.look === 'missing') return gameWaitText(t.look)
    const other = otherShape(t)
    if (!other) return null
    const words = gameWords(other)
    return [words.title, words.detail].filter(Boolean).join(' ')
  }
  const layers = !take
    ? []
    : drawOrder(patches).flatMap((p) => {
        const t = p.views.find((v) => v.n === shownTake(p, state))
        if (!state.on[p.id] || !t || leftOut(t)) return []
        const version = tag(`${view.lookKey ?? ''}${t.look}${t.n}`)
        return [{ patch: p.id, take: t, src: patchTakeSource(row.id, p.id, t.n, game, version) }]
      })

  // A take laid over the picture once is no longer "new".
  useEffect(() => {
    for (const { patch, take: t } of layers) {
      const key = `${patch}\0${t.n}`
      if (!t.isNew || asked.current.has(key)) continue
      asked.current.add(key)
      seen.mutate({ patch, n: t.n })
    }
  })

  if (!take || !space) return null

  // What stands on black in place of the picture, as the tab says it.
  const other = game ? otherShape(imageTake) : null
  const otherWords = other && gameWords(other)
  const says =
    game && view.lookError !== null
      ? { text: view.lookError, error: true }
      : otherWords
        ? { text: [otherWords.title, otherWords.detail].filter(Boolean).join(' '), error: false }
        : null
  // Until the takes have answered, it is not known whether the picture is of the shape listed now.
  const unknown = game && takesView.isPending
  const oldBase = imageTake?.look === 'old' || imageTake?.held === 'old'
  const tie = tieOf(row, picked.row)
  const area =
    shown?.area ?? marks[picked.id] ?? (tie?.box ? markFromArea(tie.box, row, take) : null) ?? null
  const placed = marked && area ? space.place(area) : null

  const takeLine = (p: Listed) => {
    const n = shownTake(p, state)
    return n === null ? null : `Take ${n} of ${takeCount(p)}`
  }
  const hiddenLine =
    at === null
      ? `${picked.row.title} · no takes yet`
      : `${picked.row.title} · ${takeLine(picked)} · ${state.on[picked.id] ? 'on' : 'off'}${at === picked.chosen ? ' · chosen' : ''}`

  const question = asking
    ? onTopQuestion(row, asking.patch, { kind: 'choose', n: asking.n }, picked.chosen)
    : null

  const body = (p: Listed) => {
    if (p.takes.length === 0) {
      return <p className="patch-full-note muted">{NO_TAKES}</p>
    }
    if (asking && question) {
      const ask = { kind: 'choose' as const, n: asking.n }
      return (
        <Confirm
          title={setAsideTitle(ask, question.from)}
          effects={[onTopQuestionLead(ask, question)]}
          note={onTopQuestionDim(question)}
          back="Cancel"
          onBack={() => setAsking(null)}
        >
          <button
            className="btn btn-primary"
            type="button"
            autoFocus
            {...off(busy)}
            onClick={() => {
              setAsking(null)
              send(asking.patch, asking.n)
            }}
          >
            {`Choose take ${asking.n}`}
          </button>
        </Confirm>
      )
    }
    const saving = choose.isPending && choose.variables?.patch === p.id && choose.variables.n === at
    return (
      <div className="patch-full-take">
        <button type="button" className="btn" aria-label="Previous take" onClick={() => step(-1)}>
          ‹
        </button>
        <span>{takeLine(p)}</span>
        <button type="button" className="btn" aria-label="Next take" onClick={() => step(1)}>
          ›
        </button>
        <span className="grow" />
        {at === p.chosen ? (
          <span className="chip chip-ok">Chosen</span>
        ) : (
          <button
            type="button"
            className="btn btn-primary"
            {...off(
              busy,
              !notBringing && (view.lookError !== null ? STYLE_BROKEN_WHY : BRINGING_WHY),
              choose.isPending && WAIT_FOR_CHANGE,
            )}
            onClick={onChoose}
          >
            {saving ? 'Choosing…' : 'Choose'}
          </button>
        )}
      </div>
    )
  }

  const notes = (p: Listed) => {
    const out = leftOut(p.views.find((t) => t.n === at))
    return (
      <>
        {out && <p className="patch-full-note muted">{out}</p>}
        {view.lookError !== null && at !== null && at !== p.chosen && (
          <p className="patch-full-note muted">Fix the style to choose this take.</p>
        )}
        {warningsOf(p.row).map((w) => (
          <p key={w.text} className={`patch-full-note ${w.error ? 'adopt-error' : 'line-warn'}`}>
            {w.text}
          </p>
        ))}
      </>
    )
  }

  return (
    <Overlay>
      <div
        ref={boxRef}
        className="look-full"
        tabIndex={-1}
        role="group"
        aria-label="Full screen"
        // A press keeps focus here; the list's scrollbar still drags.
        onMouseDown={(event) => {
          if (event.target !== list.current) event.preventDefault()
        }}
      >
        {says ? (
          <LookMessage text={says.text} error={says.error} />
        ) : unknown ? null : (
          <LookBox shape={space}>
            <div
              className="patch-stage"
              style={game ? ({ imageRendering: 'pixelated' } as CSSProperties) : undefined}
            >
              <img
                className="patch-take"
                src={takeSource(row.id, take.n, game, view.lookKey, oldBase, isJpegPicture(row))}
                alt="The chosen take of the image"
                draggable={false}
              />
              {layers.map((layer) => (
                <img
                  key={layer.patch}
                  className="patch-over"
                  src={layer.src}
                  alt={`Take ${layer.take.n}`}
                  draggable={false}
                />
              ))}
              {placed && <div className="patch-mark" style={placedMark(placed, space)} />}
            </div>
          </LookBox>
        )}
        <aside
          ref={float.box}
          className="patch-full-panel"
          aria-label={row.title}
          style={float.style}
        >
          <div className="movement-float-head patch-full-head">
            <span className="movement-float-grip" aria-hidden="true" onPointerDown={float.grab}>
              ⋮⋮
            </span>
            <strong>{folded ? hiddenLine : row.title}</strong>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setAsking(null)
                setFolded((was) => !was)
              }}
            >
              {folded ? 'Show' : 'Hide'}
            </button>
            <button type="button" className="btn" onClick={leave}>
              Close
            </button>
          </div>
          {!folded && (
            <>
              <ul ref={list} className="patch-full-list">
                {patches.map((p) => {
                  const isPicked = p.id === picked.id
                  const n = shownTake(p, state)
                  return (
                    <li key={p.id} className="patch-full-row" data-picked={isPicked || undefined}>
                      <div className="patch-full-top">
                        <input
                          type="checkbox"
                          aria-label={p.row.title}
                          checked={p.takes.length > 0 && !!state.on[p.id]}
                          {...off(p.takes.length === 0 && NO_TAKES)}
                          onChange={() => !asking && flip(p.id)}
                        />
                        <button
                          type="button"
                          className="patch-full-title"
                          aria-current={isPicked ? 'true' : undefined}
                          onClick={() => !asking && go(p.id)}
                        >
                          {p.row.title}
                        </button>
                        {!isPicked && (
                          <span className="muted small">
                            {n === null
                              ? 'no takes yet'
                              : `take ${n} · ${n === p.chosen ? 'chosen' : 'not chosen'}`}
                          </span>
                        )}
                        {isPicked && asking && (
                          <span className="muted small">
                            take {n} of {takeCount(p)}
                          </span>
                        )}
                      </div>
                      {isPicked && (
                        <>
                          {body(p)}
                          {notes(p)}
                        </>
                      )}
                      {failed?.patch === p.id && (
                        <p className="patch-full-note adopt-error" role="alert">
                          {failed.text}
                        </p>
                      )}
                    </li>
                  )
                })}
              </ul>
              {!asking && (
                <p className="patch-full-keys">
                  {KEYS.map(([caps, what], i) => (
                    <Fragment key={what}>
                      {i > 0 && ' · '}
                      <span>
                        {caps.map((cap) => (
                          <Fragment key={cap}>
                            <kbd>{cap}</kbd>{' '}
                          </Fragment>
                        ))}
                        {what}
                      </span>
                    </Fragment>
                  ))}
                </p>
              )}
            </>
          )}
        </aside>
      </div>
    </Overlay>
  )
}

/** The keys the panel lists at its foot. */
const KEYS: [string[], string][] = [
  [['↑', '↓'], 'patch'],
  [['←', '→'], 'take'],
  [['Space'], 'on/off'],
  [['C'], 'choose'],
  [['H'], 'hide'],
  [['F'], 'close'],
]
