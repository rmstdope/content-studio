import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { clampFloat, readFloat, writeFloat, type FloatPlace } from './floatPlace'

/**
 * A panel that floats over a full screen and is dragged by its grip: where it lies (null for the
 * stylesheet's own corner), always wholly on the screen while `shown`, its place kept in the
 * browser under `key`.
 */
export function useDragFloat(shown: boolean, key: string) {
  const box = useRef<HTMLElement>(null)
  const [place, setPlace] = useState<FloatPlace | null>(() => readFloat(undefined, key))

  // The panel stays fully inside the screen when the window or the panel changes size.
  useEffect(() => {
    const panel = box.current
    if (!shown || !place || !panel) return
    const fit = () =>
      setPlace((now) => {
        if (!now) return now
        const next = clampFloat(
          now,
          { width: panel.offsetWidth, height: panel.offsetHeight },
          { width: window.innerWidth, height: window.innerHeight },
        )
        return next.left === now.left && next.top === now.top ? now : next
      })
    fit()
    window.addEventListener('resize', fit)
    const watch = typeof ResizeObserver === 'function' ? new ResizeObserver(fit) : null
    watch?.observe(panel)
    return () => {
      window.removeEventListener('resize', fit)
      watch?.disconnect()
    }
  }, [shown, place !== null]) // eslint-disable-line react-hooks/exhaustive-deps

  /** The grip is pressed: the panel follows the pointer, held inside the screen, and its place is kept when let go. */
  const grab = (event: ReactPointerEvent) => {
    const panel = box.current
    if (!panel) return
    event.preventDefault()
    const from = panel.getBoundingClientRect()
    const dx = event.clientX - from.left
    const dy = event.clientY - from.top
    let last: FloatPlace | null = null
    const at = (e: PointerEvent | MouseEvent): FloatPlace =>
      clampFloat(
        { left: e.clientX - dx, top: e.clientY - dy },
        { width: panel.offsetWidth, height: panel.offsetHeight },
        { width: window.innerWidth, height: window.innerHeight },
      )
    const move = (e: Event) => {
      last = at(e as PointerEvent)
      setPlace(last)
    }
    const end = () => {
      document.removeEventListener('pointermove', move)
      document.removeEventListener('pointerup', end)
      document.removeEventListener('pointercancel', end)
      if (last) writeFloat(last, undefined, key)
    }
    // A cancelled pointer ends the drag where it is, like a release.
    document.addEventListener('pointermove', move)
    document.addEventListener('pointerup', end)
    document.addEventListener('pointercancel', end)
  }

  const style = place ? { left: place.left, top: place.top, right: 'auto' } : undefined
  return { box, style, grab }
}
