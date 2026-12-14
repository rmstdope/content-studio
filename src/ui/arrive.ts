/**
 * Takes the person to a part of a page a link named: scrolled to the top of the view, with the
 * focus on it. The element needs a `tabIndex` to take the focus.
 */
export function arriveAt(element: Element | null | undefined): void {
  element?.scrollIntoView({ block: 'start' })
  ;(element as HTMLElement | null)?.focus({ preventScroll: true })
}
