import { useQuery } from '@tanstack/react-query'
import { useContext, useEffect, useRef, useState } from 'react'
import { frameAt } from '../../../../core/meshMotion'
import { atSide, turnBy, zoomAt, type Turn } from '../../../../core/meshTurn'
import { Overlay } from '../../../components/Overlay'
import { STOCK_MOVEMENTS } from '../../../meshesText'
import type { TurnRenderer } from '../turn/renderer'
import { MOTIONS, MotionKitContext } from './kit'

/** The radians a drag turns the mesh by for each pixel. */
const DRAG = 0.011
/** The radians one press of Shift and an arrow turns it by. */
const STEP = Math.PI / 12
/** What one press of + or − zooms by. */
const CLOSER = 1.25

/** Where the mesh with its skeleton, as a take's poses were drawn from, is read from. */
export const posedModelUrl = (id: string, n: number) =>
  `/api/meshes/${encodeURIComponent(id)}/poses/${n}/model`

/**
 * A humanoid's mesh take filling the screen, moving by the studio's stock movements, for looking
 * only (§8.15). It can be turned and looked at closely while it moves.
 */
export function MotionScreen({ id, n, onClose }: { id: string; n: number; onClose: () => void }) {
  const kit = useContext(MotionKitContext)
  const [supported] = useState(() => kit.supported())
  const [at, setAt] = useState(0)
  const [playing, setPlaying] = useState(true)
  const [undrawn, setUndrawn] = useState(false)
  // A canvas that has lost its drawing stays lost, so trying again takes a new one.
  const [attempt, setAttempt] = useState(0)
  const model = useQuery({
    // Read each time the screen opens: a take's poses, and its skeleton, can be made again.
    queryKey: ['mesh-posed-model', id, n],
    queryFn: () => kit.load(posedModelUrl(id, n)),
    enabled: supported,
    retry: false,
    staleTime: 0,
    gcTime: 0,
  })
  const cannot = !supported
    ? 'This browser cannot show 3D.'
    : undrawn || (model.isError && !model.isFetching)
      ? 'The mesh file could not be read.'
      : null
  const ready = !cannot && model.data ? model.data : null

  const box = useRef<HTMLDivElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const renderer = useRef<TurnRenderer | null>(null)
  const pressedSquare = useRef(false)
  const held = useRef<[number, number] | null>(null)
  // What the picture is drawn from, read by each frame without drawing the page again.
  const turn = useRef<Turn>({ ...atSide(-30), zoom: CLOSER })
  const clock = useRef({ at, playing, seconds: 0 })
  clock.current.playing = playing
  if (clock.current.at !== at) clock.current = { at, playing, seconds: 0 }

  useEffect(() => box.current?.focus(), [])
  useEffect(() => {
    if (!ready) return
    try {
      renderer.current ??= kit.renderer(canvas.current!)
      renderer.current.show(ready.loaded)
    } catch {
      return setUndrawn(true)
    }
    const drawn = canvas.current
    const lost = () => setUndrawn(true)
    drawn?.addEventListener('webglcontextlost', lost)
    const stop = kit.everyFrame((gone) => {
      const now = clock.current
      if (now.playing) now.seconds += gone
      const clip = MOTIONS.clips[now.at]!
      try {
        const moved = ready.mover.at(clip, frameAt(clip, now.seconds))
        renderer.current?.move(moved.positions, moved.normals)
        renderer.current?.draw(turn.current)
      } catch {
        setUndrawn(true)
      }
    })
    return () => {
      drawn?.removeEventListener('webglcontextlost', lost)
      stop()
    }
  }, [ready, attempt])
  useEffect(
    () => () => {
      renderer.current?.dispose()
      renderer.current = null
    },
    [],
  )
  // Not through React: the page behind must not scroll, so the listener may not be passive.
  useEffect(() => {
    const square = stage.current
    if (!square) return
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      const rate = event.ctrlKey ? 0.01 : 0.0025
      const by = Math.exp(-event.deltaY * (event.deltaMode === 1 ? 16 : 1) * rate)
      const area = square.getBoundingClientRect()
      const x = (event.clientX - area.left) / (area.width || 1) - 0.5
      const y = (event.clientY - area.top) / (area.height || 1) - 0.5
      turn.current = zoomAt(turn.current, by, x, y)
    }
    square.addEventListener('wheel', onWheel, { passive: false })
    return () => square.removeEventListener('wheel', onWheel)
  }, [])

  const clips = MOTIONS.clips
  const step = (by: number) => setAt((was) => (was + by + clips.length) % clips.length)
  const change = (to: (turn: Turn) => Turn) => {
    turn.current = to(turn.current)
  }

  const onKey = (event: React.KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return
    const closer = () => change((t) => zoomAt(t, CLOSER, 0, 0))
    const both: Record<string, () => void> = {
      '+': closer,
      '=': closer,
      '-': () => change((t) => zoomAt(t, 1 / CLOSER, 0, 0)),
      Escape: onClose,
      // A key held down from opening it does not close it again.
      ...(!event.repeat && { m: onClose, M: onClose }),
      Tab: () => {
        const stops = [...box.current!.querySelectorAll('button')]
        const place = stops.indexOf(document.activeElement as HTMLButtonElement)
        const next = event.shiftKey ? (place <= 0 ? stops.length - 1 : place - 1) : place + 1
        stops[next % stops.length]?.focus()
      },
    }
    const arrows: Record<string, () => void> = event.shiftKey
      ? {
          ArrowLeft: () => change((t) => turnBy(t, -STEP, 0)),
          ArrowRight: () => change((t) => turnBy(t, STEP, 0)),
          ArrowUp: () => change((t) => turnBy(t, 0, -STEP)),
          ArrowDown: () => change((t) => turnBy(t, 0, STEP)),
        }
      : { ArrowLeft: () => step(-1), ArrowRight: () => step(1) }
    // Wherever the focus is, on a movement's button too: Space stops and starts the movement.
    const space = event.key === ' ' ? () => setPlaying((was) => !was) : undefined
    const act = both[event.key] ?? arrows[event.key] ?? space
    if (!act) return
    event.preventDefault()
    event.stopPropagation()
    act()
  }

  const onSquare = (target: EventTarget) =>
    target instanceof Element && target.closest('.mesh-turn-square') !== null
  const title = `Take ${n} · ${clips[at]!.name}`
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
          if (!started && !onSquare(target) && !target.closest('button')) onClose()
        }}
      >
        <button className="btn mesh-turn-close" type="button" aria-label="Close" onClick={onClose}>
          ✕
        </button>
        <div className="mesh-turn-square">
          <div
            ref={stage}
            className={ready ? 'mesh-turn-stage mesh-turn-live' : 'mesh-turn-stage'}
            onPointerDown={(event) => {
              if (event.button !== 0) return
              event.currentTarget.setPointerCapture?.(event.pointerId)
              held.current = [event.clientX, event.clientY]
            }}
            onPointerMove={(event) => {
              const was = held.current
              if (!was || !(event.buttons & 1)) return void (held.current = null)
              held.current = [event.clientX, event.clientY]
              change((t) =>
                turnBy(t, (event.clientX - was[0]) * DRAG, (event.clientY - was[1]) * DRAG),
              )
            }}
            onPointerUp={() => void (held.current = null)}
            onPointerCancel={() => void (held.current = null)}
          >
            <canvas key={attempt} ref={canvas} role="img" aria-label={title} hidden={!ready} />
          </div>
          <div className="mesh-turn-cant" role="status">
            {cannot && (
              <>
                <span>
                  <b>Take {n} cannot be shown moving.</b> {cannot}
                </span>
                {supported && (
                  <button
                    className="btn"
                    type="button"
                    onClick={() => {
                      renderer.current?.dispose()
                      renderer.current = null
                      setUndrawn(false)
                      setAttempt((times) => times + 1)
                      void model.refetch()
                    }}
                  >
                    Try again
                  </button>
                )}
              </>
            )}
          </div>
        </div>
        <div className="mesh-turn-views mesh-motion-clips" role="group" aria-label="Movements">
          {clips.map((clip, place) => (
            <button
              key={clip.name}
              type="button"
              aria-pressed={place === at}
              onClick={() => setAt(place)}
            >
              {clip.name}
            </button>
          ))}
        </div>
        <button
          className="btn mesh-motion-play"
          type="button"
          onClick={() => setPlaying((was) => !was)}
        >
          {playing ? 'Pause' : 'Play'}
        </button>
        <div className="mesh-turn-title" aria-live="polite">
          <strong>{title}</strong>
          <span className="muted">{STOCK_MOVEMENTS}</span>
        </div>
        <span className="muted mesh-turn-keys">
          {ready && (
            <span>
              {coarse
                ? 'Drag to turn'
                : 'Drag to turn, or Shift and the arrows · Scroll to zoom, or + −'}
            </span>
          )}
          {!ready && !cannot && <span>Getting it ready to move…</span>}
          <span>← → movements · Space pause · Esc back</span>
        </span>
      </div>
    </Overlay>
  )
}
