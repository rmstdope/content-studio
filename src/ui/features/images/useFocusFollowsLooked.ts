import { useEffect, type MutableRefObject } from 'react'

/** The take cards of a strip, by take number. */
type Cards = ReadonlyMap<number, HTMLElement>

/**
 * The card that should have focus in place of `focused`: the one looked at, when `focused` is
 * another of the strip's cards. Undefined to leave focus where it is.
 */
export function lookedCard(
  cards: Cards,
  lookingAt: number | null,
  focused: Element | null,
): HTMLElement | undefined {
  const looked = lookingAt === null ? undefined : cards.get(lookingAt)
  return looked !== focused && [...cards.values()].some((card) => card === focused)
    ? looked
    : undefined
}

/**
 * Takes keyboard focus along when the take looked at changes while a card of the strip has it. A
 * clicked card left focused would get the focus ring at the next key press, in the colour of the
 * ring round the take looked at, and two takes would look selected (as-solo).
 */
export function useFocusFollowsLooked(
  cards: MutableRefObject<Cards>,
  lookingAt: number | null,
): void {
  useEffect(() => {
    // The strip itself keeps the card in view, without scrolling the page.
    lookedCard(cards.current, lookingAt, document.activeElement)?.focus({ preventScroll: true })
  }, [cards, lookingAt])
}
