import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from 'react'
import type { SpotMark, SpotShape } from '../../../core/images'
import type { ZoomLook } from '../../../core/zoom'
import type { MotionModule, MotionScene } from '../../motionModule'
import { rendererSource } from '../../rendererSource'

/** How far a scene that gets no frames is moved on to finish a fade at once, in milliseconds. */
const FINISH_FADE_MS = 2000

/** What a picture is shown with: where it is, and the patches laid over it. */
export interface StageLayers {
  src: string
  /** The picture's own size, which the renderer fits its effects to. */
  size: { width: number; height: number }
  patches: { id: string; title: string; src: string }[]
}

/** One effect the stage plays: the renderer's kind and the settings it is asked for. */
export interface StageEffect {
  kind: string
  settings: Record<string, number>
  /** The shapes it plays inside, as fractions of the picture; none: the whole picture. */
  spot?: SpotShape[]
  /** Where its light comes from, with a spot; none: the middle of the shapes. */
  mark?: SpotMark
}

/**
 * The picture with the slow zoom (as `zoom` asks, or still), the laid patches and, when the renderer is loaded, a canvas the
 * renderer draws the switched-on effects on. Paused, the zoom and the renderer both hold their
 * frame. Without a loaded renderer it is the still picture, dimmed by its parent.
 */
export function MotionStage({
  layers,
  module,
  effects,
  paused,
  running,
  zoom,
  inside,
  onMissing,
  onPatchMissing,
}: {
  layers: StageLayers
  /** The loaded renderer; null leaves the picture still. */
  module: MotionModule | null
  /** The effects in the game, with the settings they play at; the picture follows them live. */
  effects: StageEffect[]
  paused: boolean
  /** Whether the stage is on show (its tab is open); a hidden stage runs no frames. */
  running: boolean
  /** How the slow zoom runs; null holds the picture at its size (the zoom is off, or a shape is being drawn and must stay under the mouse). */
  zoom: ZoomLook | null
  /** Shown over the picture and zooming with it (the outline of a spot pointed at). */
  inside?: ReactNode
  /** The picture could not be read. */
  onMissing: () => void
  /** A laid patch could not be read. */
  onPatchMissing?: (src: string) => void
}) {
  const picture = useRef<HTMLImageElement>(null)
  /** The laid patches' pictures on the page, by patch id. */
  const laid = useRef(new Map<string, HTMLImageElement>())
  /** How many times a laid patch's picture has loaded: the scene is handed the picture anew each time. */
  const [patchLoads, setPatchLoads] = useState(0)
  const order = useRef(layers.patches)
  order.current = layers.patches
  /** The laid patches' pictures, in the order they are laid. */
  const patchPictures = useRef(() =>
    order.current.flatMap((patch) => laid.current.get(patch.id) ?? []),
  )
  return (
    <div
      className="movement-zoom"
      data-paused={paused ? 'true' : undefined}
      data-still={zoom === null ? 'true' : undefined}
      style={
        zoom
          ? ({
              '--zoom-seconds': `${zoom.seconds}s`,
              '--zoom-scale': zoom.scale,
              '--zoom-x': `${zoom.x}%`,
              '--zoom-y': `${zoom.y}%`,
            } as CSSProperties)
          : undefined
      }
    >
      <img
        ref={picture}
        className="movement-pic"
        src={layers.src}
        alt="The image"
        draggable={false}
        onError={onMissing}
      />
      {layers.patches.map((patch) => (
        <img
          key={patch.id}
          ref={(image) => {
            if (image) laid.current.set(patch.id, image)
            else laid.current.delete(patch.id)
          }}
          className="movement-pic"
          src={patch.src}
          alt={patch.title}
          draggable={false}
          onLoad={() => setPatchLoads((loads) => loads + 1)}
          onError={() => onPatchMissing?.(patch.src)}
        />
      ))}
      {module && (
        <EffectCanvas
          layers={layers}
          module={module}
          picture={picture}
          patches={patchPictures.current}
          laid={`${layers.patches.map((patch) => patch.src).join('\n')}\n${patchLoads}`}
          effects={effects}
          paused={paused}
          running={running}
        />
      )}
      {inside}
    </div>
  )
}

/**
 * The one canvas with the one scene of the renderer on it, playing every effect, as the game does:
 * the renderer places a spotted effect from its spot and decides which effect lies over which.
 */
function EffectCanvas({
  layers,
  module,
  picture,
  patches,
  laid,
  effects,
  paused,
  running,
}: {
  layers: StageLayers
  module: MotionModule
  /** The picture the scene may redraw. */
  picture: RefObject<HTMLImageElement | null>
  /** The laid patches' pictures now, in order. */
  patches: () => HTMLImageElement[]
  /** Which patches are laid and how often one's picture has loaded: a change hands the scene the picture anew. */
  laid: string
  effects: StageEffect[]
  paused: boolean
  running: boolean
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const scene = useRef<MotionScene | null>(null)
  const wanted = useRef(effects)
  wanted.current = effects

  /** Gives the canvas one pixel per screen pixel (twice at most) and tells the scene its size in screen pixels. */
  const fit = useRef(() => {})
  /** Hands the scene the picture it may redraw, once the picture has loaded. */
  const feed = useRef(() => {})
  /** Draws the scene's current frame onto the canvas now. */
  const paintNow = useRef(() => {})
  /** Whether the frame loop runs now (the stage on show and not paused). */
  const goingRef = useRef(false)

  // One scene per loaded renderer and picture size.
  useEffect(() => {
    const element = canvas.current
    if (!element) return
    const made = module.createScene()
    scene.current = made
    const paint = () => {
      const context = element.getContext('2d')
      if (!context || element.clientWidth === 0) return
      const ratio = element.width / element.clientWidth
      context.setTransform(ratio, 0, 0, ratio, 0, 0)
      made.draw(context)
    }
    paintNow.current = paint
    fit.current = () => {
      if (element.clientWidth === 0 || element.clientHeight === 0) return
      const ratio = Math.min(2, globalThis.devicePixelRatio || 1)
      const width = Math.round(element.clientWidth * ratio)
      const height = Math.round(element.clientHeight * ratio)
      // Setting the size clears the canvas, so only when it changed.
      if (element.width !== width) element.width = width
      if (element.height !== height) element.height = height
      made.resize(element.clientWidth, element.clientHeight, layers.size)
      // The new size cleared the canvas: paint it again, or a paused picture loses its effects.
      paint()
    }
    feed.current = () => {
      const image = picture.current
      if (image?.complete && image.naturalWidth > 0) {
        made.setSource?.(rendererSource(image, layers.size, undefined, patches))
      }
    }
    fit.current()
    feed.current()
    made.setEffects(wanted.current, true)
    const img = picture.current
    const loaded = () => feed.current()
    img?.addEventListener('load', loaded)
    const watcher =
      typeof ResizeObserver === 'function' ? new ResizeObserver(() => fit.current()) : null
    watcher?.observe(element)
    return () => {
      watcher?.disconnect()
      img?.removeEventListener('load', loaded)
      scene.current = null
      fit.current = () => {}
      paintNow.current = () => {}
      feed.current = () => {}
    }
  }, [module, layers.size.width, layers.size.height])

  // What is switched on, or how it is tuned, changes while the scene runs: a change of the set
  // fades layers in and out; a change of values only is applied at once.
  const kinds = effects.map((effect) => effect.kind).join(',')
  const values = JSON.stringify(effects)
  const first = useRef(true)
  const lastKinds = useRef(kinds)
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    const sameSet = lastKinds.current === kinds
    lastKinds.current = kinds
    scene.current?.setEffects(wanted.current, sameSet)
    // A paused or hidden canvas gets no frames, so a fade it was just given would never finish:
    // run it to its end and paint, so nothing of a taken-out effect stays on screen.
    if (!sameSet && !goingRef.current) {
      scene.current?.step(FINISH_FADE_MS)
      paintNow.current()
    }
  }, [values, kinds])

  // The frame loop runs only while the stage is on show and not paused.
  const going = running && !paused
  goingRef.current = going

  // A patch is laid or lifted, or a laid one's picture has loaded: the scene is handed the picture
  // anew, so a copy it keeps of what it redraws is made again; a paused canvas is painted at once.
  const firstLaid = useRef(true)
  useEffect(() => {
    if (firstLaid.current) {
      firstLaid.current = false
      return
    }
    feed.current()
    if (!goingRef.current) paintNow.current()
  }, [laid])
  useEffect(() => {
    const element = canvas.current
    if (!element || !going) return
    const context = element.getContext('2d')
    let last = 0
    let frame = 0
    const tick = (now: number) => {
      const elapsed = last === 0 ? 0 : Math.min(now - last, 100)
      last = now
      const made = scene.current
      if (made) {
        made.step(elapsed)
        if (context) {
          const ratio = element.clientWidth > 0 ? element.width / element.clientWidth : 1
          context.setTransform(ratio, 0, 0, ratio, 0, 0)
          made.draw(context)
        }
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [module, going])

  return <canvas ref={canvas} className="movement-canvas" />
}
