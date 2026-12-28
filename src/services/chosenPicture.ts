import type { ChosenLost } from '../core/chosenPicture'
import { ImageBoardSchema } from '../core/imageTakes'
import { resolveInRoot } from '../core/paths'
import { CACHE_DIR } from '../core/project'
import { assertFolderReadable, assertReadable, readResource } from './files'
import { pngSize } from './png'
import { isDenied } from '../core/failure'

/** Where an image's takes are cached, one folder per image, `<n>.png` the model's picture and `<n>.game.png` the game's version. */
export const IMAGE_TAKES_DIR = `${CACHE_DIR}/image-takes`

/** Where an image's board is saved: one file per image (an id is a slug, so a safe file name). */
export const IMAGE_BOARD_DIR = `${CACHE_DIR}/images`

/** The picture of an image's chosen take, and how it is lost if it is. */
export interface ChosenPicture {
  /** The model's picture of the take, when its file is there and is a picture. */
  picture: { path: string; width: number; height: number } | null
  /**
   * How the chosen take is lost. An `unlisted` take may still have its `picture`: what paints on
   * the file goes by `picture`, and what renders the take again from the board goes by this.
   */
  lost: ChosenLost | null
}

/**
 * Whether the chosen take `take` of image `id` still has its picture: the one answer the lists,
 * takes, patches and fine-tune views go by. `takes` is the image's board where the caller has
 * read it; a board that cannot be read leaves the file alone to decide.
 */
export async function chosenPicture(
  root: string,
  id: string,
  take: number,
  takes?: readonly { n: number }[],
): Promise<ChosenPicture> {
  const picture = await readPicture(root, `${IMAGE_TAKES_DIR}/${id}/${take}.png`)
  const listed = takes ?? (await readTakes(root, id))
  const unlisted = listed !== null && !listed.some((t) => t.n === take)
  const why = unlisted ? 'unlisted' : picture ? null : 'gone'
  return { picture, lost: why && { take, why } }
}

/**
 * Throws when the picture of take `take` of image `id`, or a folder over it, is there and may not
 * be read: a panel then says it could not be read, never that the picture is missing.
 */
export function assertPictureReadable(root: string, id: string, take: number): Promise<void> {
  return assertReadable(resolveInRoot(root, `${IMAGE_TAKES_DIR}/${id}/${take}.png`))
}

/**
 * Whether there is no permission to read the takes of image `id`, or the picture of its chosen take
 * `take`: what cannot be seen then is neither missing nor of an old look.
 */
export async function picturesUnreadable(root: string, id: string, take?: number) {
  try {
    await assertFolderReadable(resolveInRoot(root, `${IMAGE_TAKES_DIR}/${id}`))
    if (take !== undefined) await assertPictureReadable(root, id, take)
    return false
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException
    return isDenied(code)
  }
}

/** The takes on the image's board: none without a board, null when it cannot be read. */
async function readTakes(root: string, id: string) {
  const board = await readResource(root, `${IMAGE_BOARD_DIR}/${id}.json`, ImageBoardSchema, [])
  return board === 'missing' ? [] : board === 'invalid' ? null : board.takes
}

/** A picture's path and size, read from its header; null when it is not there or is no picture. */
async function readPicture(root: string, file: string) {
  try {
    const path = resolveInRoot(root, file)
    const head = Bun.file(path).slice(0, 33)
    return { path, ...pngSize(new Uint8Array(await head.arrayBuffer())) }
  } catch {
    return null
  }
}
