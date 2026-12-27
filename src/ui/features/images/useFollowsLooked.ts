import { useEffect, type MutableRefObject } from 'react'
import { keepCardInView } from '../../scrollWithin'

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
 * When the take looked at changes, keeps its card in view in its strip, and takes keyboard focus
 * along while another card of the strip has it. A clicked card left focused would get the focus
 * ring at the next key press, and two takes would look selected (as-solo).
 */
export function useFollowsLooked(cards: MutableRefObject<Cards>, lookingAt: number | null): void {
  useEffect(() => {
    keepCardInView(lookingAt === null ? undefined : cards.current.get(lookingAt))
    // The strip is scrolled above, so focus moves it no further, and never the page.
    lookedCard(cards.current, lookingAt, document.activeElement)?.focus({ preventScroll: true })
  }, [cards, lookingAt])
}
