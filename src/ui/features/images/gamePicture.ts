/** The one place a game picture's address is built (as-gexo). */

import { isJpegPicture, type ImageRow } from '../../../core/images'
import type { ImageTakeView } from '../../../core/imageTakes'

/** A short stable tag of some text, to tell a picture's address from its address under another look. */
function tag(text: string): string {
  let hash = 0
  for (const char of text) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  return hash.toString(36)
}

/** Everything that changes the game's picture at an address. */
export interface GameFacts {
  /** What the game's pictures are brought to now; null while the style cannot be used. */
  lookKey: string | null
  /** The take's number. */
  n: number
  /**
   * What the view says of the take's game version; undefined while it says nothing. Never left
   * out, so that a caller cannot forget it.
   */
  take: Partial<Pick<ImageTakeView, 'look' | 'held' | 'edges'>> | undefined
  /**
   * The image, for a picture of its own take: what is laid on it, its format and the cut of the
   * chosen take's worn edges change the picture. Null for a patch's take, which is never lettered
   * nor a JPEG.
   */
  row: Pick<ImageRow, 'laidOn' | 'looksOld' | 'gameFile' | 'place' | 'cut'> | null
  /** A page's own count that asks for the picture afresh. */
  again?: string | number
}

/**
 * Whether the take's picture is an old one (also while it is brought again, so it stays up until
 * the new one lands), not there yet, or the one for the look now.
 */
function standing(take: GameFacts['take']): 'old' | 'none' | 'now' {
  if (take?.look === 'old' || take?.held === 'old') return 'old'
  if (take?.look === 'missing' || (take?.look === 'bringing' && !take.held)) return 'none'
  return 'now'
}

/**
 * The address of the game's picture at `url`. A browser keeps what it loaded at an address, so
 * whatever changes the picture there is in its `?v=`: add a new such thing here and nowhere else.
 */
export function gameAddress(url: string, { lookKey, n, take, row, again }: GameFacts): string {
  const facts = [
    lookKey,
    n,
    standing(take),
    take?.edges?.state,
    row?.laidOn,
    row && isJpegPicture(row),
    row?.looksOld,
    row?.cut,
    again,
  ]
  return `${url}?v=${tag(JSON.stringify(facts))}`
}
