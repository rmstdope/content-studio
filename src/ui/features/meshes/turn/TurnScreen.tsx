import { useQuery } from '@tanstack/react-query'
import { useContext, useEffect, useRef, useState } from 'react'
import { MESH_VIEWS } from '../../../../core/meshTakes'
import { atView, shownView, stepView, turnBy, zoomAt, type Turn } from '../../../../core/meshTurn'
import { Overlay } from '../../../components/Overlay'
import { MeshView, takeUrl, viewsUrl, type FullScreenAt } from '../MeshPieces'
import { TurnKitContext } from './kit'
import type { TurnRenderer } from './renderer'

/** The radians a drag turns the mesh by for each pixel. */
const DRAG = 0.011
/** The radians one press of Shift and an arrow turns it by. */
const STEP = Math.PI / 12
/** What one press of + or − zooms by. */
const CLOSER = 1.25

/** Where a point of the screen is in the square, in widths from its middle. */
function inSquare(square: Element, x: number, y: number): [number, number] {
  const box = square.getBoundingClientRect()
  return [(x - box.left) / (box.width || 1) - 0.5, (y - box.top) / (box.height || 1) - 0.5]
}

const onSquare = (target: EventTarget) =>
  target instanceof Element && target.closest('.mesh-turn-square') !== null

/**
 * A mesh take filling the screen, to be turned round and looked at closely, for looking only
 * (§8.15). The still view is shown until the mesh is ready, and stays when it cannot be turned.
 * The angle and closeness hold from take to take while this is open.
 */
export function TurnScreen({
  id,
  takes,
  from,
  inGame,
  refused,
  old = [],
  unpainted = {},
  onLook,
  onClose,
}: {
  id: string
  /** The takes that have views, in order. */
  takes: number[]
  from: FullScreenAt
  /** The take that is in the game, if one of them is. */
  inGame: number | null
  /** The takes that do not match their pictures. */
  refused: number[]
  /** The takes whose sheets are still the ones of the light of before. */
  old?: number[]
  /** For the takes whose picture was not painted onto them, the words that say so. */
  unpainted?: Record<number, string>
  /** Called for each take the screen shows. */
  onLook: (n: number) => void
  onClose: (last: number) => void
}) {
  const kit = useContext(TurnKitContext)
  const [n, setN] = useState(from.n)
  const [turn, setTurn] = useState<Turn>(() => atView(from.view))
  const [supported, setSupported] = useState(() => kit.supported())
  // A canvas that has lost its drawing stays lost, for every take, so trying again takes a new one.
  const [attempt, setAttempt] = useState(0)
  const [dropped, setDropped] = useState(false)
  // The take that was got ready but could not be drawn.
  const [undrawn, setUndrawn] = useState<number | null>(null)
  const [, setResized] = useState(0)
  const model = useQuery({
    // A take's number is never used again, so what is read once holds while the page is open.
    queryKey: ['mesh-model', id, n],
    // A failure is kept as null, so that only Try again reads the take anew.
    queryFn: () => kit.load(`${takeUrl(id, 'mesh', n)}/model`).catch(() => null),
    enabled: supported,
    staleTime: Infinity,
    gcTime: Infinity,
  })
  const unread = model.data === null && !model.isFetching
  const cannot = !supported || dropped ? 'browser' : unread || undrawn === n ? 'file' : null
  const loaded = cannot ? null : (model.data ?? null)
  const ready = loaded !== null

  const box = useRef<HTMLDivElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const renderer = useRef<TurnRenderer | null>(null)
  const fingers = useRef(new Map<number, [number, number]>())
  const pressedSquare = useRef(false)
  const canTurn = useRef(ready)
  canTurn.current = ready

  useEffect(() => box.current?.focus(), [])
  useEffect(() => onLook(n), [n])
  // A button that has gone (Try again) must not leave the keys with no one to hear them.
  useEffect(() => {
    if (!box.current?.contains(document.activeElement)) box.current?.focus()
  })
  useEffect(() => {
    if (!loaded) return
    try {
      renderer.current ??= kit.renderer(canvas.current!)
      renderer.current.show(loaded)
      renderer.current.draw(turn)
    } catch {
      setUndrawn(n)
    }
  })
  useEffect(() => {
    const drawn = canvas.current
    const lost = () => setDropped(true)
    drawn?.addEventListener('webglcontextlost', lost)
    return () => drawn?.removeEventListener('webglcontextlost', lost)
  }, [attempt])
  useEffect(() => {
    const onResize = () => setResized((times) => times + 1)
    window.addEventListener('resize', onResize)
    return () => {
      window.removeEventListener('resize', onResize)
      renderer.current?.dispose()
      renderer.current = null
    }
  }, [])
  // Not through React: the page behind must not scroll, so the listener may not be passive.
  useEffect(() => {
    const square = stage.current
    if (!square) return
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      if (!canTurn.current) return
      // A pinch on a trackpad comes as small turns of the wheel with Ctrl held.
      const rate = event.ctrlKey ? 0.01 : 0.0025
      const by = Math.exp(-event.deltaY * (event.deltaMode === 1 ? 16 : 1) * rate)
      const [x, y] = inSquare(square, event.clientX, event.clientY)
      setTurn((was) => zoomAt(was, by, x, y))
    }
    square.addEventListener('wheel', onWheel, { passive: false })
    return () => square.removeEventListener('wheel', onWheel)
  }, [])

  const drag = (event: React.PointerEvent) => {
    const was = fingers.current.get(event.pointerId)
    if (!was) return
    // A release that never came (a context menu took it): no button is held any more.
    if (!(event.buttons & 1)) return lift(event)
    const spread = () => {
      const [a, b] = [...fingers.current.values()]
      return Math.hypot(a![0] - b![0], a![1] - b![1])
    }
    const pinching = fingers.current.size === 2
    const before = pinching ? spread() : 0
    const now: [number, number] = [event.clientX, event.clientY]
    fingers.current.set(event.pointerId, now)
    if (!canTurn.current) return
    if (pinching) {
      const [a, b] = [...fingers.current.values()]
      const [x, y] = inSquare(stage.current!, (a![0] + b![0]) / 2, (a![1] + b![1]) / 2)
      const by = before ? spread() / before : 1
      setTurn((turn) => zoomAt(turn, by, x, y))
    } else if (now[0] !== was[0] || now[1] !== was[1]) {
      setTurn((turn) => turnBy(turn, (now[0] - was[0]) * DRAG, (now[1] - was[1]) * DRAG))
    }
  }
  const lift = (event: React.PointerEvent) => void fingers.current.delete(event.pointerId)

  const stepTake = (by: number) =>
    setN((was) => takes[(takes.indexOf(was) + by + takes.length) % takes.length]!)
  const turnIf = (change: (turn: Turn) => Turn) => {
    if (ready) setTurn(change)
  }

  const onKey = (event: React.KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return
    const closer = () => turnIf((t) => zoomAt(t, CLOSER, 0, 0))
    const both: Record<string, () => void> = {
      '+': closer,
      '=': closer,
      '-': () => turnIf((t) => zoomAt(t, 1 / CLOSER, 0, 0)),
      Escape: () => onClose(n),
      f: () => onClose(n),
      F: () => onClose(n),
      Tab: () => {
        const stops = [...box.current!.querySelectorAll('button')]
        const at = stops.indexOf(document.activeElement as HTMLButtonElement)
        const next = event.shiftKey ? (at <= 0 ? stops.length - 1 : at - 1) : at + 1
        stops[next % stops.length]?.focus()
      },
    }
    const arrows: Record<string, () => void> = event.shiftKey
      ? {
          ArrowLeft: () => turnIf((t) => turnBy(t, -STEP, 0)),
          ArrowRight: () => turnIf((t) => turnBy(t, STEP, 0)),
          ArrowUp: () => turnIf((t) => turnBy(t, 0, -STEP)),
          ArrowDown: () => turnIf((t) => turnBy(t, 0, STEP)),
        }
      : {
          ArrowLeft: () => stepTake(-1),
          ArrowRight: () => stepTake(1),
          ArrowUp: () => setTurn((t) => stepView(t, -1)),
          ArrowDown: () => setTurn((t) => stepView(t, 1)),
        }
    const act = both[event.key] ?? arrows[event.key]
    if (!act) return
    event.preventDefault()
    event.stopPropagation()
    act()
  }

  const tryAgain = () => {
    if (!supported) return setSupported(kit.supported())
    renderer.current?.dispose()
    renderer.current = null
    setUndrawn(null)
    setDropped(false)
    setAttempt((times) => times + 1)
    if (!model.data) void model.refetch()
  }

  // While the mesh is not shown, the whole still view nearest the angle is, so it is that one.
  const view = ready ? turn.view : shownView(turn)
  const title = [`Take ${n}`, n === inGame && 'In the game', view !== null && MESH_VIEWS[view]]
    .filter(Boolean)
    .join(' · ')
  const coarse = window.matchMedia?.('(pointer: coarse)').matches

  return (
    <Overlay>
      <div
        ref={box}
        className="mesh-turn"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        onKeyDown={onKey}
        onPointerDown={(event) => {
          pressedSquare.current = onSquare(event.target)
        }}
        onClick={(event) => {
          // A drag that started on the square and ended outside it is not a press outside.
          const started = pressedSquare.current
          pressedSquare.current = false
          const target = event.target as Element
          if (!started && !onSquare(target) && !target.closest('button')) onClose(n)
        }}
      >
        <button
          className="btn mesh-turn-close"
          type="button"
          aria-label="Close"
          onClick={() => onClose(n)}
        >
          ✕
        </button>
        <div className="mesh-turn-square">
          <div
            ref={stage}
            className={ready ? 'mesh-turn-stage mesh-turn-live' : 'mesh-turn-stage'}
            onPointerDown={(event) => {
              if (event.button !== 0) return
              event.currentTarget.setPointerCapture?.(event.pointerId)
              fingers.current.set(event.pointerId, [event.clientX, event.clientY])
            }}
            onPointerMove={drag}
            onPointerUp={lift}
            onPointerCancel={lift}
            onLostPointerCapture={lift}
          >
            <div aria-hidden={ready || undefined}>
              <MeshView
                sheet={viewsUrl(id, n, old.includes(n))}
                view={shownView(turn)}
                label={title}
              />
            </div>
            <canvas key={attempt} ref={canvas} role="img" aria-label={title} hidden={!ready} />
          </div>
          <div className="mesh-turn-cant" role="status">
            {cannot && (
              <>
                <span>
                  <b>Take {n} could not be turned.</b>{' '}
                  {cannot === 'browser'
                    ? 'This browser cannot show 3D.'
                    : 'The mesh file could not be read.'}{' '}
                  You can still look at its four views.
                </span>
                <button className="btn" type="button" onClick={tryAgain}>
                  Try again
                </button>
              </>
            )}
          </div>
        </div>
        <div className="mesh-turn-views" role="group" aria-label="Views">
          {MESH_VIEWS.map((name, at) => (
            <button
              key={name}
              type="button"
              aria-pressed={at === view}
              onClick={() => setTurn(atView(at))}
            >
              {name}
            </button>
          ))}
        </div>
        <div className="mesh-turn-title" aria-live="polite">
          <strong>{title}</strong>
          {refused.includes(n) && <span className="adopt-error">Does not match its picture</span>}
          {unpainted[n] && <span className="mesh-unpainted">{unpainted[n]}</span>}
        </div>
        <span className="muted mesh-turn-keys">
          {ready && (
            <span>
              {coarse
                ? 'Drag to turn · Pinch to zoom'
                : 'Drag to turn, or Shift and the arrows · Scroll to zoom, or + −'}
            </span>
          )}
          {!ready && !cannot && <span>Getting it ready to turn…</span>}
          <span>{takes.length > 1 && '← → takes · '}↑ ↓ views · Esc back</span>
        </span>
      </div>
    </Overlay>
  )
}
