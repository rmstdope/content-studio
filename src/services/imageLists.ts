import { readLetterings } from './imageOverlay'
import { explainStyleProblem, lookOf, withCut, type Look } from '../core/imageLook'
import {
  carriesOf,
  choiceOn,
  PatchBoardSchema,
  type Choice,
  type PatchBoard,
  type PatchArea,
  type Stackable,
} from '../core/imagePatches'
import { ImageBoardSchema, ImageManifestSchema, type ImageBoard } from '../core/imageTakes'
import {
  ImageLockSchema,
  ImageListSchema,
  readImageEditsValue,
  summarizeImages,
  type ChosenEntry,
  type GameImage,
  type ImageEditsRead,
  type ImageListState,
  type TakeSize,
  type ImagesSummary,
} from '../core/images'
import { LOCK_UNREAD, type LockRead } from '../core/lockRead'
import {
  CACHE_DIR,
  IMAGES_EDITS_FILE,
  IMAGES_LOCK_FILE,
  partPathFor,
  type Problem,
  type Project,
} from '../core/project'
import { resolveInRoot } from '../core/paths'
import { defaultPlace, wantedPlace } from '../core/imagePlaces'
import { readPlaceDisk } from './placeDisk'
import { readJson, readResource } from './files'
import {
  chosenPicture,
  IMAGE_BOARD_DIR,
  IMAGE_TAKES_DIR,
  picturesUnreadable,
} from './chosenPicture'
import type { ChosenLost } from '../core/chosenPicture'
import { lookAhead, saveRims, trimOfTake } from './wornTrim'
import { isCutKey } from '../core/imageLook'
import type { CutTakeLook } from '../core/images'
import { gameFilePath } from './musicLists'
import { readThroughRecuts } from './recuts'
import type { LookSize } from '../core/imageLook'
import { upscaleFactor, type UpscaleFactor } from '../core/upscale'
import { missingUpscaler } from './upscaler'
import { lostFromGame, lostPicture, patchEngineId, shownNow } from './imagePatchGame'
import { readWithMarks } from './takeEngine'

export { IMAGE_BOARD_DIR, IMAGE_TAKES_DIR }

/** An image's board, with the takes of it being brought to the look. */
export function readImageBoard(root: string, id: string) {
  return readWithMarks('contentStudioImageTakes', root, id, () =>
    readResource(root, `${IMAGE_BOARD_DIR}/${id}.json`, ImageBoardSchema, []),
  )
}

/** A patch's board, with the takes of it being brought to the look. */
function readPatchTakes(root: string, id: string, patch: string) {
  const file = `${CACHE_DIR}/image-patches/${id}/${patch}/board.json`
  return readWithMarks('contentStudioPatchTakes', root, patchEngineId(id, patch), () =>
    readResource(root, file, PatchBoardSchema, []),
  )
}

/** The images edits as read from disk, with the style as written, to say why it cannot be used. */
export interface ImageEditsOnDisk extends ImageEditsRead {
  rawStyle: unknown
}

/** The look the style of `read` asks for; none when it cannot be used, with the sentence saying why. */
export function styleLookOf(
  read: ImageEditsOnDisk,
): { look: Look; error?: undefined } | { look: null; error: string } {
  if (read.styleBroken) {
    return { look: null, error: explainStyleProblem(read.rawStyle ?? null, IMAGES_EDITS_FILE) }
  }
  // A project with no style has no look to bring pictures to: full colour, only the size.
  return { look: lookOf(read.edits.style ?? { palette: [] }) }
}

/** The look the style asks for, read from disk; none when it cannot be used, with the sentence saying why. */
export async function readStyleLook(
  root: string,
): Promise<{ look: Look; error?: undefined } | { look: null; error: string }> {
  return styleLookOf(await readImageEdits(root))
}

/**
 * What each listed image's takes, and its patches' takes, were brought to (`looks`, null for
 * never), counting only takes whose model picture is there, and a patch take the game shows now
 * (on the image's `chosen` take) whatever its pictures. A take never brought that needs the upscaler for the listed size is in `waiting`
 * instead, as the weights it needs. One being brought now is in neither, unless the weights it
 * needs are `missing`. `gone` has, for each patch take the game shows whose patch picture is gone,
 * the patch whose picture it is and what the take's game version was brought to. `chosenLost` has
 * the images whose chosen take cannot be rendered again (`chosenPicture`). An image whose pictures
 * there is no permission to read is in `unreadable` and in none of the others.
 */
async function readTakeLooks(
  root: string,
  images: { id: string; width: number; height: number; patches: Stackable[] }[],
  chosen: LockRead<ChosenEntry>,
  missing: UpscaleFactor[],
  recuts: ReadonlyMap<string, number>,
): Promise<{
  looks: Record<string, (string | null | CutTakeLook)[]>
  chosenCut: Record<string, number>
  waiting: Record<string, UpscaleFactor[]>
  gone: Record<string, { patch: string; look: string | null }[]>
  chosenLost: Record<string, Pick<ChosenLost, 'why'>>
  unreadable: Record<string, true>
}> {
  const unreadable: Record<string, true> = {}
  const chosenLost: Record<string, Pick<ChosenLost, 'why'>> = {}
  const gone: Record<string, { patch: string; look: string | null }[]> = {}
  const looks: Record<string, (string | null | CutTakeLook)[]> = {}
  const chosenCut: Record<string, number> = {}
  const waiting: Record<string, UpscaleFactor[]> = {}
  for (const { id, width, height, patches } of images) {
    if (await picturesUnreadable(root, id, chosen.read ? chosen.entries[id]?.take : undefined)) {
      unreadable[id] = true
      continue
    }
    const { board: read, marked: bringing } = await readImageBoard(root, id)
    const takes = read === 'missing' || read === 'invalid' ? [] : read.takes
    /** Notes what one take was brought to; `size` is its own, or that of the take it is painted on. */
    const note = (
      look: string | null,
      size: LookSize | undefined,
      onItsWay: boolean,
      cut = false,
    ) => {
      const factor = look === null && size ? upscaleFactor(size, { width, height }) : null
      if (look === null && onItsWay && (factor === null || !missing.includes(factor))) return
      if (factor === null) (looks[id] ??= []).push(cut ? { look, cut: true } : look)
      else (waiting[id] ??= []).push(factor)
    }
    const reads = await Promise.all(
      patches.map(async (patch) => ({ patch, ...(await readPatchTakes(root, id, patch.id)) })),
    )
    const boards: Record<string, PatchBoard> = {}
    for (const { patch, board } of reads) {
      if (board !== 'missing' && board !== 'invalid') boards[patch.id] = board
    }
    const inTheGame = chosen.read ? chosen.entries[id]?.take : undefined
    for (const { patch, marked: onTheirWay } of reads) {
      const folder = `${CACHE_DIR}/image-patches/${id}/${patch.id}`
      for (const take of boards[patch.id]?.takes ?? []) {
        const lost = await lostPicture(root, id, boards, patch.id, take)
        if (lost && !shownNow(patches, boards, patch.id, take, inTheGame)) continue
        const game = resolveInRoot(root, `${folder}/${take.n}.game.png`)
        const brought = (await Bun.file(game).exists()) ? (take.look ?? null) : null
        const base = takes.find((t) => t.n === take.base)
        const cut = base !== undefined && (await trimOfTake(root, id, base)) !== null
        // A press that is cutting or keeping the take under it brings it along: not an old look.
        const look = brought && recuts.get(id) === take.base ? withCut(brought, cut) : brought
        if (lost && lost !== 'image') (gone[id] ??= []).push({ patch: lost.patch, look })
        note(look, base, onTheirWay.has(take.n), cut)
      }
    }
    const entry = chosen.read ? chosen.entries[id] : undefined
    // A board that cannot be read is Bring all's own failure, not a picture that is missing.
    if (entry && read !== 'invalid') {
      // A lock that names no take names none the board lists.
      const lost =
        entry.take === undefined
          ? { why: 'unlisted' as const }
          : (await chosenPicture(root, id, entry.take, takes)).lost
      if (lost) chosenLost[id] = lost
    }
    for (const take of takes) {
      const picture = resolveInRoot(root, `${IMAGE_TAKES_DIR}/${id}/${take.n}.png`)
      if (!(await Bun.file(picture).exists())) continue
      // A version that is gone counts as never brought, so Bring all makes it again.
      const game = resolveInRoot(root, `${IMAGE_TAKES_DIR}/${id}/${take.n}.game.png`)
      const cut = (await trimOfTake(root, id, take)) !== null
      if (cut && take.n === entry?.take) chosenCut[id] = take.n
      note(
        (await Bun.file(game).exists()) ? (take.look ?? null) : null,
        take,
        bringing.has(take.n),
        cut,
      )
    }
  }
  return { looks, chosenCut, waiting, gone, chosenLost, unreadable }
}

/**
 * The lock with the look of a chosen take that is being cut or kept read as for the take as it is
 * cut now: the press has written its board and not yet the lock, which is no old look.
 */
function asRecut(
  chosen: LockRead<ChosenEntry>,
  chosenCut: Record<string, number>,
  recuts: ReadonlyMap<string, number>,
): LockRead<ChosenEntry> {
  if (!chosen.read || !recuts.size) return chosen
  const entries = { ...chosen.entries }
  for (const [id, take] of recuts) {
    const entry = entries[id]
    if (entry?.take !== take || !entry.look) continue
    entries[id] = { ...entry, look: withCut(entry.look, chosenCut[id] === take) }
  }
  return { read: true, entries }
}

/** What the lock says of the take in the game: which it is and the look it was brought to. */
type InGame = Pick<ChosenEntry, 'take' | 'look'>

/**
 * A take's own picture and the size it was made for, as spots and areas are read through. Its
 * worn edges count as cut off only when the game's version of it was made so: what the lock says
 * for the take in the game (`inGame`), else the take's own look. A rim merely found on the picture
 * cuts nothing until then (a picture from before the cut waits for Bring all).
 */
async function sizeOfTake(
  root: string,
  id: string,
  take: ImageBoard['takes'][number],
  inGame: InGame | undefined,
): Promise<TakeSize> {
  const { width, height, madeFrom } = take
  const look = inGame?.take === take.n ? inGame.look : take.look
  const trim = look !== undefined && isCutKey(look) ? await trimOfTake(root, id, take) : null
  return {
    width,
    height,
    madeFor: { width: madeFrom.width, height: madeFrom.height },
    trim,
  }
}

/**
 * The size of take `n` of an image, when its board is there to say. `inGame` is the entry of the
 * take in the game, for one about to be written; without it the lock is read.
 */
export async function takeSizeOf(
  root: string,
  id: string,
  n: number,
  inGame?: InGame,
): Promise<TakeSize | undefined> {
  const { board } = await readImageBoard(root, id)
  if (board === 'missing' || board === 'invalid') return undefined
  const take = board.takes.find((t) => t.n === n)
  if (!take) return undefined
  if (!inGame) {
    const lock = await readResource(root, IMAGES_LOCK_FILE, ImageLockSchema, [])
    if (lock !== 'missing' && lock !== 'invalid') inGame = lock[id]
  }
  return sizeOfTake(root, id, take, inGame)
}

/**
 * For each image whose patches have a board: the takes of the image each patch has a chosen take
 * on (`chosen`, whether or not the picture is still on the board), the area each of those chosen
 * takes was made with (only for a take of the image whose picture is there), and the takes on the
 * image's own board, also for an image in `withBoxes` (one with boxes kept per take, whose dropped
 * takes are found by it). Boards that cannot be read count as holding nothing.
 */
export async function readPatchChoices(
  root: string,
  images: { id: string; patches: Stackable[] }[],
  withBoxes: ReadonlySet<string> = new Set(),
  chosen: Readonly<Record<string, InGame | undefined>> = {},
): Promise<{
  patchChoices: Record<string, Record<string, number[]>>
  patchChoice: Record<string, Record<string, Record<number, Choice>>>
  patchCarries: Record<string, Record<string, Record<number, string[]>>>
  patchAreas: Record<string, Record<string, Record<number, PatchArea>>>
  patchPainted: Record<string, Record<string, Record<number, number>>>
  imageTakes: Record<string, number[]>
  takeSizes: Record<string, Record<number, TakeSize>>
}> {
  const patchChoices: Record<string, Record<string, number[]>> = {}
  const patchAreas: Record<string, Record<string, Record<number, PatchArea>>> = {}
  const patchChoice: Record<string, Record<string, Record<number, Choice>>> = {}
  const patchCarries: Record<string, Record<string, Record<number, string[]>>> = {}
  const patchPainted: Record<string, Record<string, Record<number, number>>> = {}
  const imageTakes: Record<string, number[]> = {}
  const takeSizes: Record<string, Record<number, TakeSize>> = {}
  for (const { id, patches } of images) {
    if (patches.length === 0 && !withBoxes.has(id)) {
      // Nothing is kept per take, but a box or spot saved now is marked on the chosen take's cut.
      const take = chosen[id]?.take
      const { board } =
        take === undefined ? { board: 'missing' as const } : await readImageBoard(root, id)
      const own =
        board === 'missing' || board === 'invalid'
          ? undefined
          : board.takes.find((t) => t.n === take)
      if (own && take !== undefined)
        takeSizes[id] = { [take]: await sizeOfTake(root, id, own, chosen[id]) }
      continue
    }
    const boards: Record<string, PatchBoard> = {}
    for (const patch of patches) {
      const { board } = await readPatchTakes(root, id, patch.id)
      if (board === 'missing' || board === 'invalid') continue
      boards[patch.id] = board
    }
    const choices: Record<string, { n: number; on: { patch: string; n: number } | null }[]> = {}
    for (const patch of patches) {
      const board = boards[patch.id]
      if (!board) continue
      // Only a take that lies on what is underneath now counts as chosen: the game shows no other.
      const valid: number[] = []
      for (const [base, n] of Object.entries(board.chosen)) {
        const choice = choiceOn(patches, boards, patch.id, Number(base))!
        ;((patchChoice[id] ??= {})[patch.id] ??= {})[Number(base)] = choice
        ;(choices[patch.id] ??= []).push({ n, on: choice.on })
        if (!choice.valid) continue
        valid.push(Number(base))
        const take = board.takes.find((t) => t.n === n)
        if (take?.carried?.unanswered) {
          ;((patchPainted[id] ??= {})[patch.id] ??= {})[Number(base)] = take.carried.from
        }
        const picture = resolveInRoot(root, `${IMAGE_TAKES_DIR}/${id}/${base}.png`)
        if (take && (await Bun.file(picture).exists())) {
          ;((patchAreas[id] ??= {})[patch.id] ??= {})[Number(base)] = take.area
        }
      }
      if (valid.length) (patchChoices[id] ??= {})[patch.id] = valid
    }
    const carried = carriesOf(patches, choices)
    if (Object.keys(carried).length) patchCarries[id] = carried
    const { board } = await readImageBoard(root, id)
    if (board !== 'missing' && board !== 'invalid') {
      imageTakes[id] = board.takes.map((t) => t.n)
      takeSizes[id] = Object.fromEntries(
        await Promise.all(
          board.takes.map(
            async (take) => [take.n, await sizeOfTake(root, id, take, chosen[id])] as const,
          ),
        ),
      )
    }
  }
  return {
    patchChoices,
    patchChoice,
    patchCarries,
    patchAreas,
    patchPainted,
    imageTakes,
    takeSizes,
  }
}

/**
 * The images edits (the style and the studio's changes), empty when there are none. A file that
 * cannot be read holds nothing usable; otherwise the style and each image are read apart
 * (`readImageEditsValue`), and the problems say what was left out.
 */
export async function readImageEdits(root: string): Promise<ImageEditsOnDisk> {
  const json = await readJson(resolveInRoot(root, IMAGES_EDITS_FILE))
  if (json.status === 'missing') {
    return { edits: { images: {} }, styleBroken: false, problems: [], rawStyle: undefined }
  }
  if (json.status === 'invalid') {
    const problems = [{ file: IMAGES_EDITS_FILE, path: '', message: json.message }]
    return { edits: { images: {} }, styleBroken: true, problems, rawStyle: null }
  }
  const raw: unknown = json.value
  const rawStyle =
    typeof raw === 'object' && raw !== null ? (raw as { style?: unknown }).style : null
  return { ...readImageEditsValue(raw, IMAGES_EDITS_FILE), rawStyle }
}

/** By image id: the chosen patches the game's manifest leaves out, a picture of theirs being gone. */
async function readPatchLost(
  root: string,
  manifestFile: string,
  images: readonly GameImage[],
  chosen: Readonly<Record<string, ChosenEntry>>,
): Promise<Record<string, string[]>> {
  if (!images.some((image) => image.patches.length)) return {}
  const manifest = await readResource(root, manifestFile, ImageManifestSchema, [])
  if (manifest === 'missing' || manifest === 'invalid') return {}
  const lost: Record<string, string[]> = {}
  for (const row of images) {
    const take = chosen[row.id]?.take
    const entry = manifest[row.id]
    if (take === undefined || !entry || !row.patches.length) continue
    const inManifest = (entry.patches ?? {}) as Record<string, unknown>
    // The boards are read only when the manifest leaves a patch out.
    if (row.patches.every((patch) => patch.id in inManifest)) continue
    const ids = await lostFromGame({ root, row }, take, inManifest)
    if (ids.length) lost[row.id] = ids
  }
  return lost
}

/**
 * The Images pages of a project, read fresh from disk. Null without an `images` section. Broken
 * files are added to `problems` and left out; a missing list is not a problem, the game has not
 * written it yet, nor are missing edits or a missing style. `upscalerDir` is the folder of the
 * upscaler's weights: left out, there are none, so a take that needs upscaling reads as waiting
 * (`awaitsUpscaler`, `upscaleNotice`). A caller that reads either passes the studio's folder.
 */
export async function readImages(
  root: string,
  project: Project,
  problems: Problem[],
  upscalerDir?: string,
  /** An entry about to be written to the lock: the images read as they will once it is there. */
  publishing?: { id: string; entry: ChosenEntry },
  /** Told before each act's images are read, with the acts read so far. */
  onAct: (done: number) => void = () => {},
): Promise<ImagesSummary | null> {
  const summary = await readThroughRecuts(root, (recuts) =>
    summaryNow(root, project, problems, upscalerDir, recuts, publishing, onAct),
  )
  // Reading may have looked at pictures for a worn rim: kept, so the next start need not.
  await saveRims(root)
  return summary
}

/** Where the pictures of lists of no act are to be saved and what is there; none without such a list. */
async function readPlaces(
  root: string,
  images: NonNullable<Project['images']>,
  lists: { ownList?: boolean; state: ImageListState }[],
  chosen: LockRead<ChosenEntry>,
) {
  const own = lists.flatMap((list) =>
    list.ownList && list.state.status === 'ok' ? list.state.images : [],
  )
  if (!own.length) return undefined
  const manifest = await readResource(root, images.manifest, ImageManifestSchema, [])
  const disk = await readPlaceDisk(
    root,
    own.flatMap((image) => {
      const saved = chosen.read ? chosen.entries[image.id]?.saved?.file : undefined
      return [
        wantedPlace(images.clips, image),
        defaultPlace(images.clips, image.id),
        defaultPlace(images.clips, image.id, true),
        ...(saved === undefined ? [] : [saved]),
      ]
    }),
  )
  const listed = typeof manifest === 'string' ? [] : Object.keys(manifest)
  const listedFiles =
    typeof manifest === 'string'
      ? {}
      : Object.fromEntries(Object.entries(manifest).map(([id, entry]) => [id, String(entry.file)]))
  return { clips: images.clips, manifest: images.manifest, listed, listedFiles, disk }
}

/** Adds what was read of one list to what was read of those before it, record by record. */
function addTo<T extends { [K in keyof T]: object }>(all: T, one: T): void {
  for (const key in all) Object.assign(all[key], one[key])
}

/** `readImages`, told which takes are being cut or kept while it reads. */
async function summaryNow(
  root: string,
  project: Project,
  problems: Problem[],
  upscalerDir: string | undefined,
  recuts: ReadonlyMap<string, number>,
  publishing: { id: string; entry: ChosenEntry } | undefined,
  onAct: (done: number) => void,
): Promise<ImagesSummary | null> {
  const { images } = project
  if (!images) return null
  const sources = [
    ...project.parts.map((part) => ({
      id: part.id,
      title: part.title,
      file: partPathFor(images.from.part, part.id),
      canRefresh: Boolean(project.refresh?.part),
    })),
    ...(images.from.lists ?? []).map((list) => ({
      ...list,
      canRefresh: Boolean(project.refresh?.shared),
      ownList: true,
    })),
  ]
  onAct(0)
  const edits = await readImageEdits(root)
  problems.push(...edits.problems)
  const lock = await readResource(root, IMAGES_LOCK_FILE, ImageLockSchema, problems)
  const chosen: LockRead<ChosenEntry> =
    lock === 'invalid' ? LOCK_UNREAD : { read: true, entries: lock === 'missing' ? {} : lock }
  if (publishing && chosen.read) {
    chosen.entries = { ...chosen.entries, [publishing.id]: publishing.entry }
  }
  const upscalerMissing = ([2, 4] as const).filter((f) => missingUpscaler(upscalerDir, f) !== null)
  const withBoxes = new Set(
    Object.entries(edits.edits.images).flatMap(([id, edit]) =>
      edit.takeAreas || edit.areas || Object.values(edit.effects ?? {}).some((e) => e.spot)
        ? [id]
        : [],
    ),
  )
  const lists = []
  const gameFiles: Record<string, boolean> = {}
  const letterings: Awaited<ReturnType<typeof readLetterings>> = {}
  const takes: Awaited<ReturnType<typeof readTakeLooks>> = {
    looks: {},
    chosenCut: {},
    waiting: {},
    gone: {},
    chosenLost: {},
    unreadable: {},
  }
  const choices: Awaited<ReturnType<typeof readPatchChoices>> = {
    patchChoices: {},
    patchChoice: {},
    patchCarries: {},
    patchAreas: {},
    patchPainted: {},
    imageTakes: {},
    takeSizes: {},
  }
  // One list at a time, all there is to read of its images, so an act counts once it is loaded.
  for (const [index, source] of sources.entries()) {
    if (index && index <= project.parts.length) onAct(index)
    const read = await readResource(root, source.file, ImageListSchema, problems)
    const state: ImageListState =
      read === 'missing' || read === 'invalid' ? { status: read } : { status: 'ok', images: read }
    lists.push({ ...source, state })
    if (state.status !== 'ok') continue
    const listed = state.images
    for (const image of listed) {
      if (image.file) gameFiles[image.id] = (await gameFilePath(root, image.file)) !== null
    }
    // The list's pictures with no answer yet, side by side, so it is not one thread's wait.
    await lookAhead(
      root,
      listed.map((image) => image.id),
    )
    const looked = await readTakeLooks(root, listed, chosen, upscalerMissing, recuts)
    addTo(takes, looked)
    const now = asRecut(chosen, looked.chosenCut, recuts)
    addTo(choices, await readPatchChoices(root, listed, withBoxes, now.read ? now.entries : {}))
    Object.assign(letterings, await readLetterings(root, listed))
  }
  onAct(project.parts.length)
  // Over all the lists at once, so the manifest is read once.
  const patchLost = chosen.read
    ? await readPatchLost(
        root,
        images.manifest,
        lists.flatMap((list) => (list.state.status === 'ok' ? list.state.images : [])),
        chosen.entries,
      )
    : {}
  const styleLook = styleLookOf(edits)
  const now = asRecut(chosen, takes.chosenCut, recuts)
  const places = await readPlaces(root, images, lists, now)
  const summary = summarizeImages({
    ...(places && { places }),
    ...choices,
    patchLost,
    gameFiles,
    letterings,
    look: styleLook.look,
    lookError: styleLook.error,
    takeLooks: takes.looks,
    chosenCut: takes.chosenCut,
    takeWaiting: takes.waiting,
    patchPicturesGone: takes.gone,
    chosenLost: takes.chosenLost,
    unreadable: takes.unreadable,
    upscalerMissing,
    editsInvalid: edits.styleBroken,
    parts: project.parts,
    lists,
    editsFile: IMAGES_EDITS_FILE,
    style: edits.edits.style ?? null,
    edits: edits.edits.images,
    chosen: now,
  })
  problems.push(...summary.problems)
  return summary.images
}
