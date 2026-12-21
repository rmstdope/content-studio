import { CACHE_DIR } from '../core/project'
import { ImageBoardSchema, type ImageBoardTake } from '../core/imageTakes'
import type { Window } from '../core/imagePixels'
import { resolveInRoot } from '../core/paths'
import { findWornEdges, trimOf } from '../core/wornEdges'
import { cutKey } from '../core/imageLook'
import { decodePng } from './png'

/** Where the model's pictures and the boards are kept (as `imageLists` has them). */
const IMAGE_TAKES_DIR = `${CACHE_DIR}/image-takes`
const IMAGE_BOARD_DIR = `${CACHE_DIR}/images`

/** What was found for a picture, by its file, size and time, so a poll never decodes one twice. */
const found = new Map<string, Window | null>()

/**
 * The rim of a take's own picture, found once per picture and remembered in memory; null when it
 * has none worth cutting or cannot be read (also remembered, so a broken picture is not decoded on
 * every poll).
 */
async function rimOf(
  root: string,
  id: string,
  n: number,
  there = false,
): Promise<Window | null | undefined> {
  const path = resolveInRoot(root, `${IMAGE_TAKES_DIR}/${id}/${n}.png`)
  const file = Bun.file(path)
  if (!there && !(await file.exists())) return undefined
  const key = `${path}\0${file.size}\0${file.lastModified}`
  if (found.has(key)) return found.get(key)
  let rim: Window | null = null
  try {
    rim = findWornEdges(decodePng(await file.bytes()))
  } catch {
    rim = null
  }
  found.set(key, rim)
  return rim
}

/**
 * Looks at a take's own picture for a worn rim and notes the answer on the board take (`trim`),
 * once: a take already looked at is left as it is, and a take whose picture is missing stays
 * unlooked-at. Returns whether it changed the take. The board is the caller's to write.
 */
export async function lookForRim(
  root: string,
  id: string,
  take: Pick<ImageBoardTake, 'n' | 'trim'>,
): Promise<boolean> {
  if (take.trim !== undefined) return false
  const rim = await rimOf(root, id, take.n)
  if (rim === undefined) return false
  take.trim = rim
  return true
}

/**
 * The window a take is cut to for the game, looking at its picture when the board has not (and
 * writing nothing): for reading the list, which must not write a board.
 */
export async function trimOfTake(
  root: string,
  id: string,
  take: Pick<ImageBoardTake, 'n' | 'trim' | 'edges'>,
): Promise<Window | null> {
  if (take.trim !== undefined || take.edges === 'kept') return trimOf(take)
  return (await rimOf(root, id, take.n)) ?? null
}

/**
 * The worn rim of a take's picture whether or not the person kept it: for the Make tab, which
 * shows the cut or the kept edges. Null when the take has no rim worth cutting.
 */
export async function rimOfTake(
  root: string,
  id: string,
  take: Pick<ImageBoardTake, 'n' | 'trim'>,
  /** The caller has already seen the picture is there. */
  there = false,
): Promise<Window | null> {
  if (take.trim !== undefined) return take.trim
  return (await rimOf(root, id, take.n, there)) ?? null
}

/** The window take `n` of an image is cut to for the game, as the board says: null when it is not cut. */
export async function trimOfBoardTake(root: string, id: string, n: number): Promise<Window | null> {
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
