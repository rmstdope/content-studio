import { CACHE_DIR } from '../core/project'
import { ImageBoardSchema, type ImageBoardTake } from '../core/imageTakes'
import type { Window } from '../core/imagePixels'
import { resolveInRoot } from '../core/paths'
import { findWornEdges, trimOf, wornEdgesCut } from '../core/wornEdges'
import { cutKey } from '../core/imageLook'
import { decodePng } from './png'

/** Where the model's pictures and the boards are kept (as `imageLists` has them). */
const IMAGE_TAKES_DIR = `${CACHE_DIR}/image-takes`
const IMAGE_BOARD_DIR = `${CACHE_DIR}/images`

/**
 * Looks at a take's own picture for a worn rim and notes the answer on the board take (`trim`),
 * once: a take already looked at is left as it is. A take whose picture cannot be read stays
 * unlooked-at. Returns whether it changed the take.
 */
export async function lookForRim(
  root: string,
  id: string,
  take: Pick<ImageBoardTake, 'n' | 'trim'>,
): Promise<boolean> {
  if (!wornEdgesCut.on || take.trim !== undefined) return false
  try {
    const bytes = await Bun.file(
      resolveInRoot(root, `${IMAGE_TAKES_DIR}/${id}/${take.n}.png`),
    ).bytes()
    take.trim = findWornEdges(decodePng(bytes))
    return true
  } catch {
    return false
  }
}

/** The window take `n` of an image is cut to for the game, as the board says: null when it is not cut. */
export async function trimOfBoardTake(root: string, id: string, n: number): Promise<Window | null> {
  if (!wornEdgesCut.on) return null
  try {
    const text = await Bun.file(resolveInRoot(root, `${IMAGE_BOARD_DIR}/${id}.json`)).text()
    const board = ImageBoardSchema.parse(JSON.parse(text))
    const take = board.takes.find((t) => t.n === n)
    return take ? trimOf(take) : null
  } catch {
    return null
  }
}

/**
 * The look key a picture painted on take `base` is brought to: the image's key, with the worn
 * edges cut off when the take is cut (a patch's game version is cut as its take is).
 */
export async function keyOnBase(
  root: string,
  id: string,
  base: number | null,
  key: string,
): Promise<string> {
  return base !== null && (await trimOfBoardTake(root, id, base)) ? cutKey(key) : key
}
