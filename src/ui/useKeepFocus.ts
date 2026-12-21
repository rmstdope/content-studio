import { useLayoutEffect, useRef, type FocusEvent, type RefObject } from 'react'

/**
 * Keeps the focus on the control it was on when the page re-orders its cards: moving a focused
 * element in the DOM can drop its focus, so after the render that moved it the control the person
 * was on is focused again if it is still in `container`. A focus the person moved or took away
 * themselves (any blur outside a render) is left as it is. Put the returned handlers on the
 * container's `onFocus` and `onBlur`.
 */
export function useKeepFocus(container: RefObject<HTMLElement | null>): {
  onFocus: (event: FocusEvent) => void
  onBlur: () => void
} {
  const was = useRef<HTMLElement | null>(null)
  // Between a render and its layout effect, when React moves the cards.
  const rendering = useRef(false)
  rendering.current = true
  useLayoutEffect(() => {
    rendering.current = false
    const root = container.current
    const control = was.current
    if (!root || !control || !control.isConnected || !root.contains(control)) return
    const active = document.activeElement
    if (!active || active === document.body) control.focus()
  })
  return {
    onFocus: (event) => {
      was.current = event.target instanceof HTMLElement ? event.target : null
    },
    onBlur: () => {
      if (!rendering.current) was.current = null
    },
  }
}
