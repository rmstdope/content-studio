import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { Overlay } from '../../components/Overlay'
import { browserClock, type DelayClock } from '../../delayClock'
import { typingIn, useDocumentKeys } from './useWorkbenchKeys'

/** What a tab shows in full screen: the name at the foot, and the picture or the tab's message. */
export interface LookPicture {
  name: string
  view: ReactNode
  /**
   * A tab's own key in full screen (as-o7g9): called with the key of a press that is not held and
   * has no modifier, after the arrows and F are dealt with. True when it acted, and the name is
   * shown again.
   */
  onKey?: (key: string) => boolean
  /** Where focus goes when full screen is left, given where it was; there when not said. */
  focusBack?: (before: HTMLElement) => HTMLElement
}

/** How long the name stays at the foot of the screen, in milliseconds. */
const NAMED_FOR = 2000

/** A question or dialog that is on the page, not one kept in a closed tab. */
export function questionOpen(): boolean {
  return [
    ...document.querySelectorAll('[role="dialog"], [role="alertdialog"], [aria-modal="true"]'),
  ].some((element) => !element.closest('[hidden]'))
}

/** Whether a key press asks for full screen: F alone, pressed once, outside fields and questions. */
export function isFullScreenKey(event: KeyboardEvent): boolean {
  if (event.key !== 'f' && event.key !== 'F') return false
  if (event.metaKey || event.ctrlKey || event.altKey || event.repeat) return false
  if (event.defaultPrevented || typingIn(event.target) || questionOpen()) return false
  return !document.fullscreenElement
}

/** A box of a picture's shape, as large as fits the screen, for what is laid over one another. */
export function LookBox({
  shape,
  children,
}: {
  shape: { width: number; height: number }
  children: ReactNode
}) {
  const style = {
    aspectRatio: `${shape.width} / ${shape.height}`,
    '--look-ratio': shape.width / shape.height,
  } as CSSProperties
  return (
    <div className="look-full-picture" style={style}>
      {children}
    </div>
  )
}

/** The tab's own message in place of the picture; `error` in red. */
export function LookMessage({ text, error }: { text: ReactNode; error: boolean }) {
  return (
    <div
      className={error ? 'look-full-says look-full-says-err' : 'look-full-says'}
      role={error ? 'alert' : 'status'}
    >
      {text}
    </div>
  )
}

/**
 * The browser's full screen of a tab's picture, for looking only (as-zz1t). While `active`, F opens
 * it; there ← and → step as the tab does, F and Esc leave, and the page hears no key. Call the hook
 * with the others, then what it returns in the render body with what the tab shows now, or null for
 * no picture; what that answers is put on the page, at the same place in every render.
 */
export function useFullScreenLook(
  active: boolean,
  clock: DelayClock = browserClock,
): (picture: LookPicture | null, step: (by: -1 | 1) => void) => ReactNode {
  const [open, setOpen] = useState(false)
  // Counts the askings for the name: on opening and after each arrow.
  const [asked, setAsked] = useState(0)
  const [named, setNamed] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const latest = useRef<{ picture: LookPicture | null; step: (by: -1 | 1) => void }>({
    picture: null,
    step: () => {},
  })
  // A render that returns before drawing has no picture.
  latest.current = { picture: null, step: () => {} }

  const leave = () => {
    if (box.current && document.fullscreenElement === box.current)
      // Refused when the browser is leaving already; the page gets its keys back all the same.
      void document.exitFullscreen().catch(() => setOpen(false))
    else setOpen(false)
  }

  const keys = useDocumentKeys(active && !open)
  keys.current = (event) => {
    if (!isFullScreenKey(event) || !latest.current.picture) return
    event.preventDefault()
    // Drawn at once: full screen is only given to an element on the page, during the key press.
    flushSync(() => {
      setOpen(true)
      setAsked((n) => n + 1)
    })
    const request = box.current?.requestFullscreen?.()
    if (request) void request.catch(() => setOpen(false))
    else setOpen(false)
  }

  useEffect(() => {
    if (!open) return
    const before = document.activeElement
    box.current?.focus()
    // Heard before anything else on the page, which hears nothing while the picture is up.
    const listen = (event: KeyboardEvent) => {
      event.stopImmediatePropagation()
      // The browser's own shortcuts stay.
      if (event.metaKey || event.ctrlKey || event.altKey) return
      event.preventDefault()
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        latest.current.step(event.key === 'ArrowLeft' ? -1 : 1)
        setAsked((n) => n + 1)
      } else if (['Escape', 'f', 'F'].includes(event.key) && !event.repeat) leave()
      else if (!event.repeat && latest.current.picture?.onKey?.(event.key.toLowerCase()))
        setAsked((n) => n + 1)
    }
    const follow = () => {
      if (document.fullscreenElement !== box.current) setOpen(false)
    }
    window.addEventListener('keydown', listen, true)
    document.addEventListener('fullscreenchange', follow)
    return () => {
      window.removeEventListener('keydown', listen, true)
      document.removeEventListener('fullscreenchange', follow)
      if (!(before instanceof HTMLElement) || !before.isConnected) return
      const back = latest.current.picture?.focusBack?.(before) ?? before
      back.focus({ preventScroll: true })
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    setNamed(true)
    return clock.after(NAMED_FOR, () => setNamed(false))
  }, [open, asked, clock])

  // With the picture gone there is nothing to look at.
  useEffect(() => {
    if (open && !latest.current.picture) leave()
  })

  return (picture, step) => {
    latest.current = { picture, step }
    if (!open || !picture) return null
    return (
      <Overlay>
        <div
          ref={box}
          className="look-full"
          tabIndex={-1}
          role="group"
          aria-label="Full screen"
          // A press does nothing, and focus stays.
          onMouseDown={(event) => event.preventDefault()}
        >
          {picture.view}
          {named && <div className="look-full-name">{picture.name}</div>}
        </div>
      </Overlay>
    )
  }
}
