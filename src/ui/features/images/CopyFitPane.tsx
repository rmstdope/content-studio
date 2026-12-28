import { useEffect, useRef, type KeyboardEvent, type PointerEvent } from 'react'
import {
  BACK_TO_EDGE_COLOUR,
  BACK_TO_MIDDLE,
  BORDERS,
  CLOSER_IN,
  EDGE_COLOUR_WORDS,
  HOW_IT_WILL_LOOK,
  OWN_COLOUR_WORDS,
  PICK_TO_SEE,
  PICTURE_GONE,
  WAY_NAMES,
  closerValue,
  cropLine,
  stretchLine,
  wholeLine,
  type CopySource,
} from '../../../core/imageCopy'
import {
  MAX_CLOSER,
  fitMoved,
  fitZoomed,
  isMoved,
  pictureBox,
  sameFitShape,
  type CopyFit,
  type FitWay,
} from '../../../core/imageFit'
import type { TakeMeasure } from '../../api/images'

/** How far an arrow key moves the picture, in frames, and with Shift. */
const STEP = 0.02
const BIG_STEP = 0.1
/** One press of + or −. */
const ZOOM_STEP = 0.1

const percent = (share: number) => `${Math.round(share * 10000) / 100}%`

const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
}

/**
 * The right side of the copy window: the picked picture in a frame of this image's shape, the three
 * ways to fit it and what the chosen way needs. It owns nothing but the drag under way.
 */
export function CopyFitPane({
  source,
  size,
  measure,
  fit,
  onFit,
}: {
  /** The picked image, if any. */
  source: CopySource | null
  /** This image's size. */
  size: { width: number; height: number }
  /** The picked picture's size and edge colour: undefined while read, null when it is gone. */
  measure: TakeMeasure | null | undefined
  fit: CopyFit
  onFit: (change: (fit: CopyFit) => CopyFit) => void
}) {
  const pane = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; y: number } | null>(null)
  const picked = source?.id
  // In a narrow window the pane sits above the pictures: bring it into view (side by side it is).
  useEffect(() => {
    if (picked) pane.current?.scrollIntoView?.({ block: 'nearest' })
  }, [picked])

  const picture = source && measure ? measure : null
  const same = picture !== null && sameFitShape(picture, size)
  const cropping = picture !== null && fit.way === 'crop'
  // A picture of this shape, not closer in, fills the frame as it is: nothing to drag.
  const still = same && fit.closer === 1
  const draggable = cropping && !still

  const move = (dx: number, dy: number) => {
    if (picture && draggable) onFit((f) => fitMoved(picture, size, f, dx, dy))
  }
  const zoom = (closer: number) => {
    if (picture) onFit((f) => fitZoomed(picture, size, f, Math.round(closer * 10) / 10))
  }

  function onKeyDown(event: KeyboardEvent) {
    // With a modifier the keys are the browser's own (its zoom above all).
    if (!cropping || event.metaKey || event.ctrlKey || event.altKey) return
    const arrow = ARROWS[event.key]
    const step = event.shiftKey ? BIG_STEP : STEP
    if (arrow) move(arrow[0] * step, arrow[1] * step)
    else if (event.key === '+' || event.key === '=') zoom(fit.closer + ZOOM_STEP)
    else if (event.key === '-' || event.key === '−') zoom(fit.closer - ZOOM_STEP)
    else return
    event.preventDefault()
  }

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (!draggable || event.button !== 0) return
    event.preventDefault()
    event.currentTarget.focus()
    event.currentTarget.setPointerCapture?.(event.pointerId)
    drag.current = { x: event.clientX, y: event.clientY }
  }
  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const from = drag.current
    const box = frame.current?.getBoundingClientRect()
    if (!from || !box?.width || !box.height) return
    drag.current = { x: event.clientX, y: event.clientY }
    move((event.clientX - from.x) / box.width, (event.clientY - from.y) / box.height)
  }
  const drop = () => {
    drag.current = null
  }

  const ratio = size.width / size.height
  const box = picture && pictureBox(picture, size, fit)
  const style = box
    ? { left: percent(box.x), top: percent(box.y), width: percent(box.w), height: percent(box.h) }
    : undefined
  const url = source
    ? `/api/images/${encodeURIComponent(source.id)}/takes/${source.take}`
    : undefined
  const gone = source !== null && measure === null

  return (
    <div className="copy-fit" ref={pane}>
      <h4>
        {HOW_IT_WILL_LOOK}
        <span className="faint">
          {size.width} × {size.height}
        </span>
      </h4>
      <div
        className={`copy-stage${draggable ? ' grab' : ''}`}
        {...(cropping && { tabIndex: 0, role: 'group', 'aria-label': 'The part that is kept' })}
        onKeyDown={onKeyDown}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={drop}
        onPointerCancel={drop}
      >
        <div
          className={`copy-frame${picture ? '' : ' empty'}`}
          ref={frame}
          style={{
            aspectRatio: `${size.width} / ${size.height}`,
            width: `min(92%, calc(var(--frame-height) * ${ratio}))`,
          }}
        >
          {source === null || gone ? (
            <div className="copy-none">{gone ? PICTURE_GONE : PICK_TO_SEE}</div>
          ) : picture ? (
            <>
              {cropping && (
                <img className="copy-ghost" src={url} alt="" draggable={false} style={style} />
              )}
              <div
                className="copy-in"
                style={{
                  background: fit.way === 'whole' && !same ? (fit.colour ?? picture.edge) : '',
                }}
              >
                <img src={url} alt="" draggable={false} style={style} />
              </div>
              <div className="copy-rim" />
            </>
          ) : null}
        </div>
      </div>
      {picture && (
        <>
          <div className="copy-ways" role="group" aria-label="How the picture is fitted">
            {(Object.keys(WAY_NAMES) as FitWay[]).map((way) => (
              <button
                key={way}
                type="button"
                aria-pressed={fit.way === way}
                onClick={() => onFit((f) => ({ ...f, way }))}
              >
                {WAY_NAMES[way]}
              </button>
            ))}
          </div>
          <div className="copy-ctl">
            {fit.way === 'crop' ? (
              <>
                <span className="copy-line">{cropLine(still)}</span>
                <label>
                  {CLOSER_IN}
                  <input
                    type="range"
                    min={1}
                    max={MAX_CLOSER}
                    step={ZOOM_STEP}
                    value={fit.closer}
                    aria-label={CLOSER_IN}
                    onChange={(event) => zoom(Number(event.target.value))}
                  />
                  <span>{closerValue(fit.closer)}</span>
                </label>
                {draggable && isMoved(picture, size, fit) && (
                  <button
                    type="button"
                    className="copy-link"
                    onClick={() => onFit((f) => ({ ...f, x: 0.5, y: 0.5 }))}
                  >
                    {BACK_TO_MIDDLE}
                  </button>
                )}
              </>
            ) : fit.way === 'whole' ? (
              <>
                <span className="copy-line">{wholeLine(same)}</span>
                {!same && (
                  <>
                    <label>
                      {BORDERS}
                      <input
                        type="color"
                        aria-label="Border colour"
                        value={fit.colour ?? picture.edge}
                        onChange={(event) => {
                          const colour = event.target.value
                          onFit((f) => ({ ...f, colour }))
                        }}
                      />
                    </label>
                    <span>{fit.colour ? OWN_COLOUR_WORDS : EDGE_COLOUR_WORDS}</span>
                    {fit.colour && (
                      <button
                        type="button"
                        className="copy-link"
                        onClick={() => onFit(({ colour: _, ...f }) => f)}
                      >
                        {BACK_TO_EDGE_COLOUR}
                      </button>
                    )}
                  </>
                )}
              </>
            ) : (
              <span className="copy-line">
                {stretchLine(
                  same ? null : ratio > picture.width / picture.height ? 'wider' : 'narrower',
                )}
              </span>
            )}
          </div>
        </>
      )}
    </div>
  )
}
