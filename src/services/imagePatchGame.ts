import { join } from 'node:path'
import type { Look, LookSize } from '../core/imageLook'
import {
  choiceOn,
  gamePatch,
  layerPatch,
  PatchBoardSchema,
  stackOf,
  type PatchBoard,
} from '../core/imagePatches'
import type { Pixels } from '../core/imagePixels'
import type { ImageRow, ManifestPatch } from '../core/images'
import { resolveInRoot } from '../core/paths'
import { CACHE_DIR, type Problem } from '../core/project'
import { readResource, writeOrRefuse } from './files'
import { IMAGE_TAKES_DIR } from './imageLists'
import { boardQueue } from './musicTakes'
import { decodePng, encodeTransparentPng, pngSize, readablePng } from './png'
import { enlargeFor, type Upscaler } from './upscaler'
import type { ProjectFailure } from './workspace'

/** The folder of a patch's takes: the studio's cache, never committed and never read by the game. */
export const patchFolder = (image: string, patch: string) =>
  `${CACHE_DIR}/image-patches/${image}/${patch}`

/** A patch take's picture as the model made it, kept inside the marked area, relative to the project root. */
export const patchPictureOf = (image: string, patch: string, n: number) =>
  `${patchFolder(image, patch)}/${n}.png`

/** A patch take's game version: the transparent picture at the game's size, beside the take. */
export const patchGameOf = (image: string, patch: string, n: number) =>
  `${patchFolder(image, patch)}/${n}.game.png`

/** The patch picture the game reads, in the clips folder beside the image's own: `<image>.<patch>.png`. */
export const patchClipName = (image: string, patch: string) => `${image}.${patch}.png`

/**
 * The manifest's entry for a patch whose picture is `png`: the size is the picture's own, not the
 * listed one, which the game may have changed before Bring all makes the picture again.
 */
export const patchEntry = (file: string, png: Uint8Array): ManifestPatch => ({
  file,
  ...pngSize(png),
})

/** A patch's id in the take engine: its image and itself. */
export const patchEngineId = (image: string, patch: string) => `${image}\0${patch}`

/**
 * The queue key of a patch's board, so that every change to it goes one after another: the take
 * engine's own key for the patch's id, so the engine's turns and these share one queue.
 */
export const patchBoardKey = (projectFile: string, image: string, patch: string) =>
  `${projectFile}\0${patchEngineId(image, patch)}`

/** A patch's board as it is: empty when there is none; the failure when it cannot be read. */
export async function readPatchBoard(
  root: string,
  image: string,
  patch: string,
): Promise<PatchBoard | ProjectFailure> {
  const file = `${patchFolder(image, patch)}/board.json`
  const problems: Problem[] = []
  const board = await readResource(root, file, PatchBoardSchema, problems)
  if (board === 'missing') return PatchBoardSchema.parse({})
  if (board === 'invalid') return { ok: false, file, problems }
  return board
}

/** A patch board as it is written to its `board.json`. */
export const boardText = (board: PatchBoard) => `${JSON.stringify(board, null, 2)}\n`

/** Reads a patch's board in its turn, lets `change` alter it and writes it back if it differs. */
export function changePatchBoard<T>(
  where: { projectFile: string; root: string; image: string; patch: string },
  change: (board: PatchBoard) => T | Promise<T>,
): Promise<T | ProjectFailure> {
  const { projectFile, root, image, patch } = where
  return boardQueue().run(patchBoardKey(projectFile, image, patch), async () => {
    const board = await readPatchBoard(root, image, patch)
    if ('ok' in board) return board
    const before = JSON.stringify(board, null, 2)
    const answer = await change(board)
    const after = JSON.stringify(board, null, 2)
    if (after !== before) {
      await writeOrRefuse(root, `${patchFolder(image, patch)}/board.json`, boardText(board))
    }
    return answer
  })
}

/** A patch take, as much as making its game version needs. */
interface PatchTakeAt {
  root: string
  image: string
  patch: string
  base: number
  n: number
  /** What the take was painted over (the take's `under`). */
  under?: { patch: string; n: number } | undefined
}

/** What a patch's picture is made again with when the stored version has not the size asked for. */
export interface PatchMaker {
  look: Look
  upscaler: Upscaler
}

/**
 * Makes a patch take's game version at `size`: the image take it was painted on and the take's
 * picture, both upscaled when smaller than that and brought to the look, keeping the dots that
 * differ round the patch (`gamePatch`). Returns the PNG, or the sentence saying why not
 * ('missing' when a picture is gone). Nothing is written.
 */
async function makePatchGame(
  where: PatchTakeAt,
  { look, upscaler }: PatchMaker,
  size: LookSize,
): Promise<Uint8Array | { error: string }> {
  const { root, image, patch, base, n, under } = where
  let take: Pixels
  let picture: Uint8Array
  try {
    take = await laidPicture(root, image, base, under)
    picture = await Bun.file(resolveInRoot(root, patchPictureOf(image, patch, n))).bytes()
  } catch {
    return { error: 'missing' }
  }
  try {
    const patchPixels = decodePng(picture)
    const sources = {
      take: await enlargeFor(upscaler, take, size),
      painted: await enlargeFor(upscaler, layerPatch(take, patchPixels), size),
    }
    return encodeTransparentPng(gamePatch(take, patchPixels, look, size, sources))
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) }
  }
}

/**
 * Makes a patch take's game version at the listed `size` (`makePatchGame`) and writes it beside
 * the take. A write that is refused is a `WriteRefused`, which the caller answers.
 */
export async function renderPatchGame(
  where: PatchTakeAt,
  look: Look,
  size: LookSize,
  upscaler: Upscaler,
): Promise<Uint8Array | { error: string }> {
  const png = await makePatchGame(where, { look, upscaler }, size)
  if (!('error' in png)) {
    await writeOrRefuse(where.root, patchGameOf(where.image, where.patch, where.n), png)
  }
  return png
}

/** Whether two pictures are as wide and as high as each other. */
export const sameSize = (a: LookSize, b: LookSize) => a.width === b.width && a.height === b.height

/**
 * The size of the picture the game gets for an image, which its patches' pictures must have too
 * (as-k09m): that of `picture`, the one being written, else of the one in the clips folder, and
 * the listed size when the game has none. The listed size may be another until Bring all.
 */
export async function gamePictureSize(
  root: string,
  clips: string,
  row: Pick<ImageRow, 'id' | 'width' | 'height'>,
  picture?: Uint8Array,
): Promise<LookSize> {
  const png = picture ?? (await readablePng(resolveInRoot(root, join(clips, `${row.id}.png`))))
  const { width, height } = png ? pngSize(png) : row
  return { width, height }
}

/**
 * A patch take's picture at `size`: its stored game version when that has it, else made again
 * and not stored (the stored one stays at the listed size). Null when there is no stored version
 * of that size and no `maker`.
 */
export async function patchPictureAt(
  where: PatchTakeAt,
  size: LookSize,
  maker: PatchMaker | null,
): Promise<Uint8Array | null | { error: string }> {
  const { root, image, patch, n } = where
  // A stored picture that cannot be decoded counts as gone: the game never gets a broken one.
  const stored = await readablePng(resolveInRoot(root, patchGameOf(image, patch, n)))
  if (stored && sameSize(pngSize(stored), size)) return stored
  return maker && (await makePatchGame(where, maker, size))
}

/** `patchPictureAt` for a take in the game by its number on the patch's board; null when not. */
async function boardPicture(
  { root, image, patch, base, n }: PatchTakeAt,
  board: PatchBoard,
  size: LookSize,
  maker: PatchMaker | null,
): Promise<Uint8Array | null> {
  // A take with no readable game version is not in the game.
  if (!(await readablePng(resolveInRoot(root, patchGameOf(image, patch, n))))) return null
  const under = board.takes.find((t) => t.n === n)?.under
  const png = await patchPictureAt({ root, image, patch, base, n, under }, size, maker)
  return png && !('error' in png) ? png : null
}

/**
 * The picture a patch take is painted on (as-evwv): the image's take with, when the patch lies on
 * top of another, that patch's take laid over it, and whatever that one lies on beneath it in
 * turn. Throws when a picture is missing.
 */
export async function laidPicture(
  root: string,
  image: string,
  base: number,
  under: { patch: string; n: number } | undefined,
): Promise<Pixels> {
  const chain: { patch: string; n: number }[] = []
  for (let at = under; at;) {
    chain.unshift(at)
    const board = await readPatchBoard(root, image, at.patch)
    if ('ok' in board) throw new Error('board')
    at = board.takes.find((t) => t.n === at!.n)?.under
  }
  let pixels = decodePng(
    await Bun.file(resolveInRoot(root, `${IMAGE_TAKES_DIR}/${image}/${base}.png`)).bytes(),
  )
  for (const { patch, n } of chain) {
    const laid = decodePng(
      await Bun.file(resolveInRoot(root, patchPictureOf(image, patch, n))).bytes(),
    )
    pixels = layerPatch(pixels, laid)
  }
  return pixels
}

/**
 * The patches the game gets with take `base` of the image: those with a take in the game on it
 * (`inGame`) whose game version is stored, each at the size of the image's picture (`picture`
 * when one is being written, else the one in the clips folder): made again with `maker` when the
 * stored version has another, and left out when it cannot be. Returns the manifest's entries in patch id order (empty
 * when there are none) and the pictures to write for them, each its path in the clips folder (one
 * name per patch is shared by every take of the image) and its stored game version; nothing is
 * written, so the caller writes them together with the manifest.
 */
export async function patchesInGame(
  image: {
    root: string
    clips: string
    row: Pick<ImageRow, 'id' | 'patches' | 'width' | 'height'>
  },
  base: number,
  { picture, maker = null }: { picture?: Uint8Array | null; maker?: PatchMaker | null } = {},
): Promise<{ entries: Record<string, ManifestPatch>; pictures: [string, Uint8Array][] }> {
  const { root, clips, row } = image
  const entries: Record<string, ManifestPatch> = {}
  const pictures: [string, Uint8Array][] = []
  const boards = await boardsOf(root, row)
  const size = await gamePictureSize(root, clips, row, picture ?? undefined)
  for (const patch of [...row.patches].sort((a, b) => a.id.localeCompare(b.id))) {
    const board = boards[patch.id]
    if (!board) continue
    const n = board.inGame[String(base)]
    // A patch on top of another is in the game only while it lies on what is underneath.
    if (n === undefined || !choiceOn(row.patches, boards, patch.id, base)?.valid) continue
    const at = { root, image: row.id, patch: patch.id, base, n }
    const png = await boardPicture(at, board, size, maker)
    if (!png) continue
    const file = patchClipName(row.id, patch.id)
    pictures.push([join(clips, file), png])
    entries[patch.id] = patchEntry(file, png)
  }
  return { entries, pictures }
}

/**
 * The patches whose chosen take on take `base` of the image is set aside: the board is there and
 * the take no longer lies on what is underneath it. A patch whose board cannot be read (the cache
 * is not on this computer) is not named: nothing says it is set aside.
 */
export async function setAsideOn(
  image: { root: string; row: Pick<ImageRow, 'id' | 'patches'> },
  base: number,
): Promise<string[]> {
  const boards = await boardsOf(image.root, image.row)
  return image.row.patches
    .filter((patch) => choiceOn(image.row.patches, boards, patch.id, base)?.valid === false)
    .map((patch) => patch.id)
}

/** The boards of an image's patches that can be read, by patch id. */
async function boardsOf(
  root: string,
  row: Pick<ImageRow, 'id' | 'patches'>,
): Promise<Record<string, PatchBoard>> {
  const boards: Record<string, PatchBoard> = {}
  for (const patch of row.patches) {
    const board = await readPatchBoard(root, row.id, patch.id)
    if (!('ok' in board)) boards[patch.id] = board
  }
  return boards
}

/**
 * What a change of a patch's chosen take does to the patches lying on top of it (as-evwv): given
 * its board as it will be, those that still lie on what is underneath, with their pictures
 * written to the clips folder at the size of the image's picture there (from their stored game
 * versions, or made again with `maker`), and those that no longer do and must leave the
 * manifest.
 */
export async function restack(
  image: {
    root: string
    clips: string
    row: Pick<ImageRow, 'id' | 'patches' | 'width' | 'height'>
  },
  base: number,
  patch: string,
  board: PatchBoard,
  maker: PatchMaker | null,
): Promise<{ add: Record<string, ManifestPatch>; gone: string[] }> {
  const { root, clips, row } = image
  const boards = { ...(await boardsOf(root, row)), [patch]: board }
  const add: Record<string, ManifestPatch> = {}
  const gone: string[] = []
  const size = await gamePictureSize(root, clips, row)
  for (const on of row.patches) {
    const stack = stackOf(row.patches, on.id)
    if (!stack.ok || !stack.under.some((u) => u.id === patch)) continue
    const above = boards[on.id]
    const n = above?.inGame[String(base)]
    const png =
      above && n !== undefined && choiceOn(row.patches, boards, on.id, base)?.valid
        ? await boardPicture({ root, image: row.id, patch: on.id, base, n }, above, size, maker)
        : null
    if (!png) {
      gone.push(on.id)
      continue
    }
    const file = patchClipName(row.id, on.id)
    await writeOrRefuse(root, join(clips, file), png)
    add[on.id] = patchEntry(file, png)
  }
  return { add, gone }
}
