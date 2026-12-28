import type { Problem } from '../core/project'
import { keyOnBase, trimOfBoardTake } from './wornTrim'
import { CHOSEN_UNPATCHABLE } from '../core/chosenPicture'
import { assertPictureReadable, chosenPicture } from './chosenPicture'
import { chosenOf } from '../core/lockRead'
import { rm } from 'node:fs/promises'
import { timeKeyOfEdit } from '../core/takeTimes'
import { recordTakeTime, takeFigures } from './takeTimes'
import { dirname, join } from 'node:path'
import {
  DEFAULT_EDIT_MODEL,
  EDIT_MODEL_IDS,
  editModel,
  type EditModelId,
  type ImageDownload,
} from '../core/imageModels'
import { isCropped, type Pixels, type Window } from '../core/imagePixels'
import {
  earlierLike,
  likeRemakeNone,
  WORDS_ONLY_REFUSAL,
  type LikeTake,
  type PatchLike,
  type PatchLikeRef,
} from '../core/imagePatchLike'
import { likeMakeOff } from '../core/pictureStanding'
import { createKeptReader } from './keptRead'
import { ImageBoardSchema, ImageManifestSchema, type ImageManifest } from '../core/imageTakes'
import {
  checkPatchArea,
  planRemake,
  remakeCovered,
  tieOf,
  type ImagePatchesView,
  type RemakePressView,
  type PatchArea,
  type PatchBoard,
  type PatchTake,
  type PatchWorkView,
  choiceOn,
  stackOf,
  scaleArea,
} from '../core/imagePatches'
import { ImageLockSchema, type PatchRow } from '../core/images'
import { CACHE_DIR, IMAGES_LOCK_FILE } from '../core/project'
import { resolveInRoot } from '../core/paths'
import { assertFolderReadable, readResource, refusalAnswer, writeOrRefuse, unread } from './files'
import { freeGpu, gpuQueue } from './gpu'
import { IMAGE_BOARD_DIR, IMAGE_TAKES_DIR, readImages, readStyleLook } from './imageLists'
import {
  boardText,
  changePatchBoard,
  patchBoardKey,
  patchEngineId,
  patchClipName,
  removeUnlistedClips,
  patchEntry,
  patchFolder,
  patchGameOf,
  gamePictureSize,
  makePatchGame,
  sameSize,
  readPatchBoard,
  laidPicture,
  renderPatchGame,
  restack,
} from './imagePatchGame'
import { gameStanding, type Upscaler } from './upscaler'
import { downloadOf, type ImageGenerator } from './images'
import { editStep, queuedAnswer } from './imageEditStep'
import { takeOut } from './takeOut'
import { choices, sorted } from './musicClips'
import { boardQueue, isSafeId } from './musicTakes'
import { pngSize, readablePng } from './png'
import type { Serial } from './serial'
import { createTakeEngine, type TakeRead, type BoardAccess, type TakeEntry } from './takeEngine'
import { isCutKey, withCut } from '../core/imageLook'
import { queuedForLook } from './lookQueue'
import { readThroughRecuts } from './recuts'
import { openProject, type ProjectFailure } from './workspace'

/** Said of a patch with an image to look like while the images lock cannot be read. */
const LIKE_NOT_KNOWN =
  'The images lock cannot be read, so what the patch should look like is not known.'

/** The model that made every take before there was a choice, so a board take without `model` reads as this. */
const BEFORE_CHOICE: EditModelId = 'klein'

/** The sentence saying a model's weights are not on this computer. */
const notHere = (model: EditModelId) =>
  `${editModel(model).name} is not on this computer, and patches are made with it.`

/** What a change to a patch's takes answered: done, refused with a reason, or a file that cannot be used. */
export type ImagePatchAnswer =
  { ok: true; warning?: string } | { ok: false; message: string } | ProjectFailure | null

/** What to make: this many new takes of an area, or the failed take with this number again. */
export type PatchMakeRequest =
  { count: number; area: PatchArea; model?: EditModelId } | { retry: number }

/** What a press of "Remake patches on this take" answered: the patches and takes queued, or why not. */
export type RemakeAnswer =
  | { ok: true; patches: string[]; takes: number }
  | { ok: false; message: string }
  | ProjectFailure
  | null

/** The takes of the patches the game asks for on an image. */
export interface ImagePatches {
  /** The image's patches with their takes on the chosen take, a project failure, or null for an image not listed. */
  view(
    projectFile: string,
    id: string,
    fresh?: boolean,
  ): Promise<ImagePatchesView | ProjectFailure | null>
  /** Queues takes of a patch on the GPU queue and returns at once; null for an image or patch not listed. */
  make(
    projectFile: string,
    id: string,
    patch: string,
    request: PatchMakeRequest,
  ): Promise<ImagePatchAnswer>
  /** Stops the patch's takes: the one being made ends and is discarded, the waiting ones never start. */
  stop(
    projectFile: string,
    id: string,
    patch: string,
  ): Promise<{ ok: true; stopped: number } | ProjectFailure | null>
  /**
   * Queues takes (1 to 4 each) for every patch that needs making again and has none on the take in
   * the game, each from the person's mark, its named area's place or the area it was chosen with.
   */
  remake(
    projectFile: string,
    id: string,
    request: { count: number; marks: Record<string, PatchArea>; model?: EditModelId },
  ): Promise<RemakeAnswer>
  /** Stops the takes of the latest press that are waiting or being made; those made stay. */
  stopRemake(
    projectFile: string,
    id: string,
  ): Promise<{ ok: true; stopped: number } | ProjectFailure | null>
  /** Forgets the latest press's summary once it has ended (Close). */
  closeRemake(projectFile: string, id: string): Promise<{ ok: true }>
  /** Chooses a take of the patch on the take it was made on, in place of another chosen one. */
  choose(projectFile: string, id: string, patch: string, n: number): Promise<ImagePatchAnswer>
  /** Takes back the patch's chosen take on the image's chosen take; the take stays. */
  unchoose(projectFile: string, id: string, patch: string): Promise<ImagePatchAnswer>
  /**
   * Keeps the named patches' takes in the game as they are though they were painted on an earlier
   * take (as-v0bh): all are saved, or none.
   */
  keep(projectFile: string, id: string, patches: string[]): Promise<ImagePatchAnswer>
  /** Takes a take that is not chosen off the board and deletes its picture. */
  drop(projectFile: string, id: string, patch: string, n: number): Promise<ImagePatchAnswer>
  /** Records that a take has been laid over the picture once. */
  markSeen(projectFile: string, id: string, patch: string, n: number): Promise<ImagePatchAnswer>
  /** The path of a take's picture, or null for a patch not listed or a name that is not a take's number. */
  takeFile(projectFile: string, id: string, patch: string, name: string): Promise<string | null>
  /** The path of a take's game version, or null for a patch not listed, a bad number or a take not brought. */
  gameFile(projectFile: string, id: string, patch: string, name: string): Promise<string | null>
}

/** A take waiting, being made, or failed, until it is made. */
interface Entry extends TakeEntry {
  /** The image's take it is painted on, and that take's picture. */
  base: number
  /** The edit model it is made with, kept for making it again. */
  model: EditModelId
  /** The take of the patch underneath it is painted over, when the game asks for it on top of another. */
  under?: { patch: string; n: number } | undefined
  /** The area and words it is made with, kept for making it again. */
  area: PatchArea
  words: string
  /** The image and take it is made to look like, as asked. */
  like?: LikeTake | undefined
}

/**
 * The takes of the patches the game asks for on an image: the chosen take of the image is edited
 * whole from the patch's words and only the marked area is kept, with a soft edge. A take is
 * `<folder>/<n>.png`, as big as the image's take and transparent outside its area, on a
 * `<folder>/board.json` per patch in the studio's cache, with the choice made on each take of the
 * image; the image list, the lock and the manifest are not touched. What is waiting, being made or
 * failed is kept in memory.
 */
export function createImagePatches({
  generator,
  upscaler,
  queue = gpuQueue(),
  free = freeGpu,
  now = Date.now,
  newSeed = () => Math.floor(Math.random() * 2 ** 31),
  upscalerDir,
}: {
  generator: ImageGenerator
  /** Makes a take smaller than the listed size larger on its way to the game. */
  upscaler: Upscaler
  queue?: Serial
  /** Frees the GPU of the other workers before an edit (tests). */
  free?: () => void | Promise<void>
  now?: () => number
  newSeed?: () => number
  /** The folder of the upscaler's weights (tests). */
  upscalerDir?: string
}): ImagePatches {
  // The entries are kept across `--dev` reloads, as the takes being made are. A patch's id is
  // `<image>\0<patch>`; its board is changed in the engine's turn, as `changePatchBoard` does.
  const engine = createTakeEngine<Entry, PatchBoard>({
    slot: 'contentStudioPatchTakes',
    boards: boardQueue(),
    now,
  })
  const readKept = createKeptReader()
  // The latest press of each image (`<project file>\0<image>`): the takes it queued, by patch.
  const presses = ((
    globalThis as {
      contentStudioPatchRemakes?: Map<
        string,
        {
          base: number
          model: EditModelId
          takes: Map<string, number[]>
          replaces?: RemakePressView['replaces']
          alsoKlein?: true | undefined
        }
      >
    }
  ).contentStudioPatchRemakes ??= new Map())
  // The edit models whose last take of a patch failed (`<patch key>`), until one of theirs works.
  const failedModels = ((
    globalThis as { contentStudioPatchFailedModels?: Map<string, Set<EditModelId>> }
  ).contentStudioPatchFailedModels ??= new Map())
  /** Patches whose new takes are being checked and queued, so a second press at once is refused. */
  const starting = new Set<string>()

  async function resolve(projectFile: string, id: string) {
    if (!isSafeId(id)) return null
    const opened = await openProject(projectFile)
    if (!opened.ok) return opened
    if (!opened.project.images) return null
    const root = dirname(projectFile)
    const summary = await readImages(root, opened.project, [])
    const rows = summary?.acts.flatMap((act) => act.rows) ?? []
    const row = rows.find((r) => r.id === id)
    if (!row) return null
    const style = await readStyleLook(root)
    return {
      projectFile,
      root,
      id,
      row,
      // The other images of the game, for those a patch is to look like.
      others: new Map(rows.map((r) => [r.id, r])),
      // The take of the image to work on: none when none is chosen, or while that is not known.
      base: row.chosen.known ? row.chosen.take : null,
      look: style.look,
      config: opened.project.images,
    }
  }
  type Image = Exclude<Awaited<ReturnType<typeof resolve>>, ProjectFailure | null>

  /** An image with one of the patches the game lists on it, and where the patch keeps its takes. */
  const patchOf = (image: Image, patch: PatchRow) => ({
    ...image,
    patch,
    key: patchBoardKey(image.projectFile, image.id, patch.id),
    engineId: patchEngineId(image.id, patch.id),
    folder: patchFolder(image.id, patch.id),
    board: `${patchFolder(image.id, patch.id)}/board.json`,
    patchId: patch.id,
  })

  /** The image and one of the patches the game lists on it, or null / a failure. */
  async function resolvePatch(projectFile: string, id: string, patch: string) {
    const image = await resolve(projectFile, id)
    if (!image || 'ok' in image) return image
    const row = image.row.patches.find((p) => p.id === patch)
    return row && isSafeId(patch) ? patchOf(image, row) : null
  }
  type Found = Exclude<Awaited<ReturnType<typeof resolvePatch>>, ProjectFailure | null>

  const readBoard = (found: Pick<Found, 'root' | 'id' | 'patchId'>) =>
    readPatchBoard(found.root, found.id, found.patchId)

  /** A patch's board: read with its problems, written through the refusal. */
  const accessOf = (found: Pick<Found, 'root' | 'id' | 'patchId'>): BoardAccess<PatchBoard> => ({
    read: () => readBoard(found),
    write: (text) =>
      writeOrRefuse(found.root, `${patchFolder(found.id, found.patchId)}/board.json`, text),
  })

  const changeBoard = <T>(
    found: Pick<Found, 'projectFile' | 'root' | 'id' | 'patchId' | 'engineId'>,
    change: (board: PatchBoard) => T | Promise<T>,
  ) => engine.changeBoard(found.projectFile, found.engineId, accessOf(found), change)

  /** Whether the take chosen for the image was never written into the game (as-325c). */
  async function unwritten(found: Pick<Found, 'root' | 'id'>): Promise<boolean> {
    const lock = await readResource(found.root, IMAGES_LOCK_FILE, ImageLockSchema, [])
    return lock !== 'missing' && lock !== 'invalid' && lock[found.id]?.unwritten === true
  }

  /** The images manifest as it is: empty if there is none; null if it cannot be read. */
  async function manifestNow(
    found: Pick<Found, 'root' | 'config'>,
    problems: Problem[] = [],
  ): Promise<ImageManifest | null> {
    const read = await readResource(
      found.root,
      found.config.manifest,
      ImageManifestSchema,
      problems,
    )
    return read === 'invalid' ? null : read === 'missing' ? {} : read
  }

  const writeManifest = (found: Pick<Found, 'root' | 'config'>, manifest: ImageManifest) =>
    writeOrRefuse(
      found.root,
      found.config.manifest,
      `${JSON.stringify(sorted(manifest), null, 2)}\n`,
    )

  /** The image a patch is to look like as it stands now: its take in the game, and whether it has a picture. */
  async function likeOf(image: Image, ref: PatchLikeRef): Promise<PatchLike> {
    const named = { image: ref.image, title: ref.title }
    const other = image.others.get(ref.image)
    if (!other) return { ...named, state: 'gone', take: null }
    const known = {
      image: ref.image,
      title: other.title,
      ...(other.ownList && { ownList: true as const }),
    }
    if (!other.chosen.known) return { ...known, state: 'unknown', take: null }
    const take = other.chosen.take
    if (take === null) return { ...known, state: 'none', take }
    // Asked before decoding, whose answer is kept by time and size: neither changes with permission.
    await assertPictureReadable(image.root, ref.image, take)
    const whole = await decodes(image.root, likePicture(ref.image, take))
    return { ...known, state: whole ? 'ready' : 'missing', take }
  }

  // Whether a picture decodes whole, by path, at the file's time and size: the page asks every second.
  const decoded = new Map<string, { key: string; whole: boolean }>()
  const decodes = async (root: string, path: string) => {
    const file = resolveInRoot(root, path)
    const { lastModified, size } = Bun.file(file)
    const key = `${lastModified}:${size}`
    const had = decoded.get(file)
    if (had?.key === key) return had.whole
    const whole = (await readablePng(file)) !== null
    decoded.set(file, { key, whole })
    return whole
  }

  /** The picture of an image's take, as the model made it. */
  const likePicture = (image: string, n: number) => `${IMAGE_TAKES_DIR}/${image}/${n}.png`

  /**
   * What takes made to look like `ref` are painted from: the take in the game and its picture's
   * bytes, read now so that a later choice there does not change them; or why there are none.
   */
  async function lookingAt(
    image: Image,
    ref: PatchLikeRef,
  ): Promise<{ like: LikeTake; bytes: Uint8Array } | { message: string }> {
    const now = await likeOf(image, ref)
    if (now.state === 'unknown') return { message: LIKE_NOT_KNOWN }
    const bytes =
      now.state === 'ready'
        ? await readablePng(resolveInRoot(image.root, likePicture(now.image, now.take!)))
        : null
    if (!bytes) {
      return { message: likeMakeOff(now.state === 'ready' ? { ...now, state: 'missing' } : now)! }
    }
    return { like: { image: now.image, title: now.title, take: now.take! }, bytes }
  }

  /** The size of a picture, read from its header; null when it is not there or is no picture. */
  async function pictureSize(root: string, file: string) {
    try {
      const head = Bun.file(resolveInRoot(root, file)).slice(0, 33)
      return pngSize(new Uint8Array(await head.arrayBuffer()))
    } catch {
      return null
    }
  }

  /** The chosen take's picture and size, or null when its file is gone or no picture. */
  async function takePicture(image: Image, n: number) {
    return (await chosenPicture(image.root, image.id, n)).picture
  }

  /** Why takes cannot be made on this computer, or null when they can. */
  async function makerProblem(model?: EditModelId): Promise<string | null> {
    const ready = await generator.ready()
    if (!ready.ok) return ready.message
    if (model && !(await generator.installed(model))) return notHere(model)
    if (generator.canEdit && !(await generator.canEdit(model))) {
      return 'This mflux cannot edit pictures. Update it with uv tool install --upgrade mflux, then start the studio again.'
    }
    return null
  }

  /** Brings a take just made to the look and notes it on the board; a take that cannot be stays as the model made it. */
  async function bringTake(
    found: Found,
    n: number,
    base: number,
    under: PatchTake['under'],
  ): Promise<void> {
    try {
      const key = found.row.look.key
      if (!key || !found.look) return
      const made = await renderPatchGame(
        { root: found.root, image: found.id, patch: found.patchId, base, n, under },
        found.look,
        found.row,
        upscaler,
      ).catch(refusalAnswer('bringing the patch take to the look failed', (sentence) => sentence))
      if ('ok' in made || 'error' in made) return
      const brought = await keyOnBase(found.root, found.id, base, key)
      await changeBoard(found, (board) => {
        const take = board.takes.find((t) => t.n === n)
        if (take) take.look = brought
      })
    } finally {
      engine.unmark(found.projectFile, found.engineId, n)
    }
  }

  /**
   * What the patch is painted over: nothing for a patch straight on the image, else the chosen take
   * of the patch underneath, or the sentence saying why takes cannot be made yet.
   */
  async function underneath(
    found: Found,
  ): Promise<{ under: { patch: string; n: number } | undefined } | { message: string }> {
    const over = found.patch.over
    if (over === undefined) return { under: undefined }
    const stack = stackOf(found.row.patches, found.patchId)
    if (!stack.ok) return { message: stack.text }
    const boards: Record<string, PatchBoard> = {}
    for (const p of found.row.patches) {
      const board = await readPatchBoard(found.root, found.id, p.id)
      if (!('ok' in board)) boards[p.id] = board
    }
    const below = choiceOn(found.row.patches, boards, over, found.base!)
    const title = found.patch.overTitle ?? over
    if (!below?.valid) {
      return {
        message: `The game asks for this on top of ${title}, which has no chosen take yet. Choose a take of ${title} first.`,
      }
    }
    return { under: { patch: over, n: below.n } }
  }

  /** Edits a window of the image take around the marked area and saves what the edit changed as take `entry.n`. */
  function run(
    found: Found,
    entry: Entry,
    around: Pixels,
    likeBytes: Uint8Array | undefined,
  ): Promise<void> {
    // Whether the take is on the board, to be brought to the look after its job.
    let saved = false
    const unmark = () => engine.unmark(found.projectFile, found.engineId, entry.n)
    return engine
      .run(found.projectFile, found.engineId, entry, {
        // A take waits for the GPU first, and says so until the model starts.
        queued: true,
        async job(stop, began) {
          const seed = newSeed() // before any await, so the takes of one press take their seeds in order
          const made = await editStep(
            { generator, queue, free },
            {
              root: found.root,
              cropFile: `${found.folder}/editing-${entry.n}.png`,
              source: around,
              area: entry.area,
              words: entry.words,
              like: likeBytes,
              model: entry.model,
              seed,
            },
            stop,
            began,
          )
          if (!made) return
          // Timed from when the take started making, so its wait for the GPU is not counted.
          const took = entry.state === 'making' ? (now() - entry.startedAt) / 1000 : null
          const saving: PatchTake = {
            n: entry.n,
            base: entry.base,
            seed: made.seed,
            words: entry.words,
            area: entry.area,
            seen: false,
            model: entry.model,
            ...(entry.under && { under: entry.under }),
            ...(entry.like && { like: entry.like }),
          }
          // Marked before it is on the board, so the page never sees it between made and brought.
          engine.mark(found.projectFile, found.engineId, saving.n)
          const onBoard = await engine.save(found.projectFile, found.engineId, accessOf(found), {
            entry,
            root: found.root,
            path: `${found.folder}/${entry.n}.png`,
            bytes: made.png,
            stop,
            change(board) {
              board.takes = [...board.takes.filter((t) => t.n !== saving.n), saving].sort(
                (a, b) => a.n - b.n,
              )
            },
            cleanup: unmark,
            // In the board's turn, so a view never shows the take made with its time not yet
            // recorded or its model still failed.
            async written() {
              failedModels.get(found.key)?.delete(entry.model)
              if (took !== null) {
                await recordTakeTime(found.projectFile, timeKeyOfEdit(entry.model), took).catch(
                  () => {},
                )
              }
            },
          })
          if (onBoard) saved = true
        },
        failed() {
          // Called right after the entry shows failed with no await between, so a view never shows the failed take without its model's warning.
          unmark()
          const failedHere = failedModels.get(found.key) ?? new Set<EditModelId>()
          failedHere.add(entry.model)
          failedModels.set(found.key, failedHere)
        },
      })
      .then(async () => {
        if (!saved) return
        // The take is made and marked until it is brought; what is left to do cannot undo it.
        try {
          await bringTake(found, entry.n, entry.base, entry.under)
        } catch {
          // The take stays as the model made it.
        }
      })
  }

  /** Checks the request and queues its takes. */
  async function start(found: Found, request: PatchMakeRequest): Promise<ImagePatchAnswer> {
    const failed =
      'retry' in request
        ? engine.entry(found.projectFile, found.engineId, request.retry)
        : undefined
    if ('retry' in request && failed?.state !== 'failed') {
      return {
        ok: false,
        message: `Take ${request.retry} did not fail, so it is not made again.`,
      }
    }
    if (found.base === null) {
      return {
        ok: false,
        message:
          'Choose a take of the image first. Patches are painted onto the take the game shows.',
      }
    }
    if (failed && failed.base !== found.base) {
      return {
        ok: false,
        message: `Take ${failed.n} was made on another take of the image, so it is not made again here.`,
      }
    }
    const picture = await takePicture(found, found.base)
    if (!picture) {
      return {
        ok: false,
        message: CHOSEN_UNPATCHABLE,
      }
    }
    if ('count' in request) {
      const problem = checkPatchArea(request.area, picture)
      if (problem) return { ok: false, message: problem }
    }
    const model = failed
      ? failed.model
      : 'model' in request && request.model
        ? request.model
        : DEFAULT_EDIT_MODEL
    // A take tried again goes by the image it was asked with, a new one by the patch's.
    const ref = failed ? failed.like : found.patch.like
    if (ref && model !== DEFAULT_EDIT_MODEL) return { ok: false, message: WORDS_ONLY_REFUSAL }
    const seen = ref && (await lookingAt(found, ref))
    if (seen && 'message' in seen) return { ok: false, message: seen.message }
    const problem = await makerProblem(model)
    if (problem) return { ok: false, message: problem }
    const under = await underneath(found)
    if ('message' in under) return { ok: false, message: under.message }
    // Read once for all the takes, before any is queued.
    let around: Pixels
    try {
      around = await laidPicture(found.root, found.id, found.base, under.under)
    } catch {
      return {
        ok: false,
        message: CHOSEN_UNPATCHABLE,
      }
    }
    const base = found.base
    let queued: Entry[] = []
    if ('retry' in request) {
      const again = engine.retry(found.projectFile, found.engineId, request.retry, '')
      // Another press of Try again got there first.
      if (!again) {
        return {
          ok: false,
          message: `Take ${request.retry} did not fail, so it is not made again.`,
        }
      }
      again.under = under.under
      again.like = seen?.like
      queued = [again]
    } else {
      // The entries are added before the first wait, so a second request at once is refused above.
      const reserved = await engine.reserve(
        found.projectFile,
        found.engineId,
        accessOf(found),
        request.count,
        (n) => ({
          n,
          state: 'waiting',
          startedAt: 0,
          message: '',
          hash: '',
          base,
          model,
          under: under.under,
          ...(seen && { like: seen.like }),
          area: request.area,
          words: found.patch.words,
        }),
      )
      if (!Array.isArray(reserved)) return reserved
      queued = reserved
    }
    // No await from here until every take is in line, so the takes of one press are made in number order.
    for (const entry of queued) void run(found, entry, around, seen?.bytes)
    return queuedAnswer(request, picture)
  }

  /** Each patch's takes on the chosen take, and the area of its earlier choice; a failure when a board cannot be read. */
  async function workOf(image: Image) {
    return readThroughRecuts(image.root, (recuts) => readWork(image, recuts))
  }

  /** `workOf`, told which takes are being cut or kept while it reads. */
  async function readWork(image: Image, recuts: ReadonlyMap<string, number>) {
    const figures = await takeFigures(image.projectFile)
    const patches: PatchWorkView[] = []
    const earlier: Record<string, PatchArea> = {}
    const reads = new Map<string, TakeRead<Entry, PatchBoard, ReadonlySet<EditModelId>>>()
    const boards: Record<string, PatchBoard> = {}
    // Asked before the boards are read: a run that ends meanwhile shows at the next read.
    const queued = queuedForLook(image.projectFile, image.id)
    for (const patch of image.row.patches) {
      const found = patchOf(image, patch)
      const read = await engine.read(
        found.projectFile,
        found.engineId,
        accessOf(found),
        () => new Set<EditModelId>(failedModels.get(found.key)),
      )
      if ('ok' in read) return read
      reads.set(patch.id, read)
      boards[patch.id] = read.board
    }
    const here = image.base === null ? null : await takePicture(image, image.base)
    // Each image looked like is looked at once, however many takes were made from it.
    const likes = new Map<string, Promise<PatchLike>>()
    const likeNow = (ref: PatchLikeRef) => {
      const known = likes.get(ref.image) ?? likeOf(image, ref)
      likes.set(ref.image, known)
      return known
    }
    const imageBoard = await readResource(
      image.root,
      `${IMAGE_BOARD_DIR}/${image.id}.json`,
      ImageBoardSchema,
      [],
    )
    const sizes = imageBoard === 'missing' || imageBoard === 'invalid' ? [] : imageBoard.takes
    for (const patch of image.row.patches) {
      const found = patchOf(image, patch)
      const { board, entries, marked, also: failedHere } = reads.get(patch.id)!
      const split = engine.split(
        entries.filter((e) => e.base === image.base),
        board.takes,
      )
      // The take chosen on the newest other take of the image that is still on the board.
      const was = Object.keys(board.chosen)
        .map(Number)
        .filter((base) => base !== image.base)
        .sort((a, b) => b - a)
        .map((base) => board.takes.find((t) => t.n === board.chosen[String(base)]))
        .find((t) => t !== undefined)
      if (was) {
        // Takes may differ in size (`images.takeSize`): the mark is brought into this take's pixels.
        // The image board knows its takes' sizes; a dropped one has left it, and there the patch
        // take's picture, as big as the take it was painted on, says.
        const then =
          sizes.find((t) => t.n === was.base) ??
          (await pictureSize(image.root, `${found.folder}/${was.n}.png`))
        earlier[patch.id] = then && here ? scaleArea(was.area, then, here) : was.area
      }
      const choice =
        image.base === null ? null : choiceOn(image.row.patches, boards, patch.id, image.base)
      const chosen = choice?.valid ? choice.n : undefined
      const stack = stackOf(image.row.patches, patch.id)
      const key = image.row.look.key
        ? await keyOnBase(image.root, image.id, image.base, image.row.look.key)
        : null
      const takes: PatchWorkView['takes'] = []
      /** A patch take's look, read as for the image take a press is cutting or keeping under it. */
      const broughtTo = (look: string | undefined) =>
        look && key && image.base !== null && recuts.get(image.id) === image.base
          ? withCut(look, isCutKey(key))
          : look
      for (const t of board.takes.filter((t) => t.base === image.base)) {
        takes.push({
          n: t.n,
          ...(t.carried && { carried: true }),
          area: t.area,
          earlier: t.words !== patch.words,
          ...(t.like && {
            like: {
              ...t.like,
              ...(earlierLike(t.like.take, await likeNow(t.like)) && { earlier: true as const }),
            },
          }),
          isNew: !t.seen,
          model: t.model ?? BEFORE_CHOICE,
          ...(t.under && { under: t.under }),
          ...(await readKept(image.root, `${found.folder}/${t.n}.png`)),
          ...gameStanding({
            bringing: marked.has(t.n),
            queued,
            there: await Bun.file(
              resolveInRoot(image.root, patchGameOf(image.id, patch.id, t.n)),
            ).exists(),
            brought: broughtTo(t.look),
            key,
            size: here ?? undefined,
            game: image.row,
            dir: upscalerDir,
          }),
        })
      }
      const inGame = image.base === null ? undefined : board.inGame[String(image.base)]
      const failed: PatchWorkView['failed'] = []
      for (const e of split.failed) {
        failed.push({
          n: e.n,
          message: e.message,
          area: e.area,
          model: e.model,
          ...(e.like && { like: await likeNow(e.like) }),
        })
      }
      patches.push({
        id: patch.id,
        ...(patch.like && { like: await likeNow(patch.like) }),
        takes,
        chosen: chosenOf(
          image.row.chosen.known,
          takes.some((t) => t.n === chosen) ? chosen! : null,
        ),
        oldLook:
          key !== null &&
          inGame !== undefined &&
          broughtTo(board.takes.find((t) => t.n === inGame)?.look) !== key,
        making: split.pending.map((e) => ({
          n: e.n,
          state: e.state as 'waiting' | 'making',
          elapsed: e.state === 'making' ? Math.max(0, (now() - e.startedAt) / 1000) : 0,
          expected: figures[timeKeyOfEdit(e.model)].seconds,
          area: e.area,
          model: e.model,
          ...(e.like && { like: { title: e.like.title } }),
        })),
        failed,
        failedModels: EDIT_MODEL_IDS.filter((m) => failedHere.has(m)),
        ...(stack.ok &&
          stack.under.length > 0 && {
            under: stack.under.map((u) => ({
              id: u.id,
              n:
                image.base === null
                  ? null
                  : ((c) => (c?.valid ? c.n : null))(
                      choiceOn(image.row.patches, boards, u.id, image.base),
                    ),
            })),
          }),
      })
    }
    return { work: patches, earlier }
  }

  /** The latest press of the image as the page shows it; null when there is none. */
  async function pressOf(
    image: Pick<Image, 'projectFile' | 'id' | 'root'>,
  ): Promise<RemakePressView | ProjectFailure | null> {
    const press = presses.get(`${image.projectFile}\0${image.id}`)
    if (!press) return null
    const figures = await takeFigures(image.projectFile)
    let total = 0
    let made = 0
    let running = 0
    let left = 0
    let failedTakes = 0
    const failed: string[] = []
    for (const [patch, ns] of press.takes) {
      const read = await engine.read(
        image.projectFile,
        patchEngineId(image.id, patch),
        accessOf({ root: image.root, id: image.id, patchId: patch }),
      )
      if ('ok' in read) return read
      const { board, entries } = read
      total += ns.length
      for (const n of ns) {
        const entry = entries.find((e) => e.n === n)
        if (entry?.state === 'failed') {
          failedTakes++
          if (!failed.includes(patch)) failed.push(patch)
        } else if (entry) {
          running++
          const { seconds } = figures[timeKeyOfEdit(entry.model)]
          left +=
            entry.state === 'making'
              ? Math.max(0, seconds - (now() - entry.startedAt) / 1000)
              : seconds
        } else if (board.takes.some((t) => t.n === n && t.base === press.base)) made++
      }
    }
    return {
      total,
      ids: [...press.takes.keys()],
      failedTakes,
      made,
      stopped: total - made - running - failedTakes,
      failed,
      running: running > 0,
      left: Math.round(left),
      model: press.model,
      ...(press.alsoKlein && { alsoKlein: true as const }),
      ...(press.replaces && { replaces: press.replaces }),
    }
  }

  return {
    async view(projectFile, id, fresh = false) {
      const image = await resolve(projectFile, id)
      if (!image || 'ok' in image) return image
      // A page that has just loaded does not get a finished summary back (only Close keeps it until then).
      if (fresh && !(await pressOf(image).then((p) => !!p && 'running' in p && p.running))) {
        presses.delete(`${projectFile}\0${id}`)
      }
      if (image.base !== null) await assertPictureReadable(image.root, id, image.base)
      const answer = image.base === null ? null : await chosenPicture(image.root, id, image.base)
      const picture = answer?.picture ?? null
      await assertFolderReadable(
        resolveInRoot(image.root, `${CACHE_DIR}/image-patches/${image.id}`),
      )
      const got = await workOf(image)
      if ('ok' in got) return got
      const press = await pressOf(image)
      if (press && 'ok' in press) return press
      const problem = await makerProblem()
      const downloads = Object.fromEntries(
        await Promise.all(
          EDIT_MODEL_IDS.map(async (id) => [id, await downloadOf(generator, id)] as const),
        ),
      ) as Record<EditModelId, ImageDownload>
      const trim: Window | null =
        image.base === null ? null : await trimOfBoardTake(image.root, id, image.base)
      return {
        ok: true,
        chosen: chosenOf(
          image.row.chosen.known,
          picture && {
            n: image.base!,
            width: picture.width,
            height: picture.height,
            cropped: isCropped(picture, image.row),
            trim,
          },
        ),
        game: { width: image.row.width, height: image.row.height },
        lookError: image.row.look.error,
        // What the pictures on this take are brought to, so their addresses change with the cut.
        lookKey:
          image.row.look.key && (await keyOnBase(image.root, id, image.base, image.row.look.key)),
        ...(answer && !picture && answer.lost && { chosenLost: answer.lost }),
        maker: problem === null ? { ok: true } : { ok: false, message: problem },
        models: downloads,
        patches: got.work,
        remake: {
          earlier: got.earlier,
          press,
          failedModels: EDIT_MODEL_IDS.filter((m) =>
            got.work.some((p) => p.failedModels.includes(m)),
          ),
        },
      }
    },

    async remake(projectFile, id, request) {
      const image = await resolve(projectFile, id)
      if (!image || 'ok' in image) return image
      const got = await workOf(image)
      if ('ok' in got) return got
      const covered = remakeCovered(image.row, got.work)
      if (covered.length === 0) {
        return { ok: false, message: 'No patch needs making again on this take.' }
      }
      const picture = image.base === null ? null : await takePicture(image, image.base)
      if (!picture) {
        return {
          ok: false,
          message: CHOSEN_UNPATCHABLE,
        }
      }
      // A patch goes by its own image: one whose image has no picture gets no takes.
      const lacking: PatchRow[] = []
      const usable: PatchRow[] = []
      for (const patch of covered) {
        const like = patch.like && (await likeOf(image, patch.like))
        if (like && like.state !== 'ready') lacking.push(patch)
        else usable.push(patch)
      }
      if (usable.length === 0) {
        return { ok: false, message: lacking.map((p) => likeRemakeNone(p.title)).join(' ') }
      }
      const plan = planRemake(
        usable.map((patch) => ({
          id: patch.id,
          title: patch.title,
          mark: request.marks[patch.id] ?? null,
          tie: tieOf(image.row, patch),
          // One painted on an earlier take is remade from the area it has on this take.
          earlier:
            (patch.paintedEarlier !== undefined && patch.chosenArea.known
              ? patch.chosenArea.take
              : null) ??
            got.earlier[patch.id] ??
            null,
        })),
        image.row,
        // A named area is measured on the game's picture, cut when the take's worn edges are.
        {
          ...picture,
          trim: image.base === null ? null : await trimOfBoardTake(image.root, id, image.base),
        },
      )
      if (plan.make.length === 0) {
        return { ok: false, message: 'None of the patches has an area to make it from.' }
      }
      const base = image.base!
      const picked = request.model ?? DEFAULT_EDIT_MODEL
      const modelOf = (patch: string) =>
        image.row.patches.find((p) => p.id === patch)!.like ? DEFAULT_EDIT_MODEL : picked
      // The press says klein when it is what every patch of it is made with.
      const model = plan.make.every((m) => modelOf(m.id) === DEFAULT_EDIT_MODEL)
        ? DEFAULT_EDIT_MODEL
        : picked
      const alsoKlein =
        model !== DEFAULT_EDIT_MODEL && plan.make.some((m) => modelOf(m.id) !== model)
          ? true
          : undefined
      const takes = new Map<string, number[]>()
      const undo = () => {
        for (const [patch, ns] of takes) {
          engine.discardTakes(projectFile, patchEngineId(id, patch), ns)
        }
      }
      for (const { id: patch, area } of plan.make) {
        const found = patchOf(
          image,
          image.row.patches.find((p) => p.id === patch)!,
        )
        if (starting.has(found.key)) {
          undo()
          return {
            ok: false,
            message: 'Takes of this patch are being made. Wait for them, or stop them.',
          }
        }
        starting.add(found.key)
        const before = new Set(engine.entriesOf(projectFile, found.engineId).map((e) => e.n))
        try {
          const answer = await start(found, {
            count: request.count,
            area,
            model: modelOf(patch),
          })
          if (!answer || !answer.ok) {
            undo()
            return answer
          }
        } catch (error) {
          // A board that cannot be written leaves nothing of this press queued.
          undo()
          throw error
        } finally {
          starting.delete(found.key)
        }
        takes.set(
          patch,
          engine
            .entriesOf(projectFile, found.engineId)
            .map((e) => e.n)
            .filter((n) => !before.has(n)),
        )
      }
      const froms = plan.make.map(
        ({ id: patch }) => image.row.patches.find((p) => p.id === patch)!.paintedEarlier,
      )
      const painted = froms.filter((from) => from !== undefined)
      const replaces = painted.length
        ? {
            from: [...new Set(painted)].sort((a, b) => a - b),
            all: painted.length === froms.length,
          }
        : undefined
      presses.set(`${projectFile}\0${id}`, { base, model, takes, replaces, alsoKlein })
      return {
        ok: true,
        patches: plan.make.map((m) => m.id),
        takes: plan.make.length * request.count,
      }
    },

    async stopRemake(projectFile, id) {
      const image = await resolve(projectFile, id)
      if (!image || 'ok' in image) return image
      const press = presses.get(`${projectFile}\0${id}`)
      let stopped = 0
      for (const [patch, ns] of press?.takes ?? []) {
        stopped += engine.stopTakes(projectFile, patchEngineId(id, patch), ns)
      }
      return { ok: true, stopped }
    },

    async closeRemake(projectFile, id) {
      const key = `${projectFile}\0${id}`
      const press = presses.get(key)
      const now = press ? await pressOf({ projectFile, id, root: dirname(projectFile) }) : null
      if (press && !(now && !('ok' in now) && now.running)) presses.delete(key)
      return { ok: true }
    },

    async make(projectFile, id, patch, request) {
      const found = await resolvePatch(projectFile, id, patch)
      if (!found || 'ok' in found) return found
      // Taken before the first wait, so that of two requests at once only one goes on.
      const guard = 'count' in request ? found.key : `${found.key}\0${request.retry}`
      const busy = engine
        .entriesOf(projectFile, found.engineId)
        .some((e) => e.state !== 'failed' && e.base === found.base)
      if (starting.has(guard) || ('count' in request && busy)) {
        return {
          ok: false,
          message: 'Takes of this patch are being made. Wait for them, or stop them.',
        }
      }
      starting.add(guard)
      try {
        return await start(found, request)
      } finally {
        starting.delete(guard)
      }
    },

    async stop(projectFile, id, patch) {
      const found = await resolvePatch(projectFile, id, patch)
      if (!found || 'ok' in found) return found
      return { ok: true, stopped: engine.stop(projectFile, found.engineId) }
    },

    async choose(projectFile, id, patch, n) {
      const found = await resolvePatch(projectFile, id, patch)
      if (!found || 'ok' in found) return found
      const answer = await changeBoard(found, async (board): Promise<ImagePatchAnswer> => {
        const take = board.takes.find((t) => t.n === n)
        if (!take) return { ok: false, message: 'That take is not on the board.' }
        if (take.base !== found.base) {
          return { ok: false, message: 'That take was made on another take of the image.' }
        }
        const under = await underneath(found)
        if ('message' in under) return { ok: false, message: under.message }
        if (take.under?.patch !== under.under?.patch || take.under?.n !== under.under?.n) {
          const titleOf = (id: string) => found.row.patches.find((p) => p.id === id)?.title ?? id
          return {
            ok: false,
            message: take.under
              ? `Take ${n} was painted on take ${take.under.n} of ${titleOf(take.under.patch)}, ${
                  under.under
                    ? `not on its chosen take (take ${under.under.n})`
                    : 'which the game no longer asks for it on top of'
                }. Make a new one here.`
              : `Take ${n} was painted on the image’s take, not on what lies underneath it. Make a new one here.`,
          }
        }
        const key = found.row.look.key
        const { look } = found
        if (!key || !look) {
          return { ok: false, message: found.row.look.error ?? "The game's look cannot be used." }
        }
        // The game gets the take brought to the look: the stored version, or made now when its look is old.
        const wanted = await keyOnBase(found.root, id, take.base, key)
        const stored =
          take.look === wanted
            ? await readablePng(resolveInRoot(found.root, patchGameOf(id, patch, n)))
            : null
        const where = { root: found.root, image: id, patch, base: take.base, n, under: take.under }
        const full =
          stored ??
          (await renderPatchGame(where, look, found.row, upscaler).catch(
            refusalAnswer(
              'bringing the patch take to the look failed',
              (sentence) => `Take ${n} could not be brought to the game's look: ${sentence}`,
            ),
          ))
        if ('ok' in full) return full
        if ('error' in full) {
          return {
            ok: false,
            message:
              full.error === 'missing'
                ? 'That take’s picture is gone, so it cannot be chosen.'
                : `Take ${n} could not be brought to the game's look: ${full.error}`,
          }
        }
        const answer = await choices().run(
          `image-choice\0${projectFile}`,
          async (): Promise<ImagePatchAnswer> => {
            // The game does not have this take: the choice stays on the patch's board, and is
            // written with the picture (as-325c).
            if (await unwritten(found)) return { ok: true }
            const problems: Problem[] = []
            const manifest = await manifestNow(found, problems)
            if (!manifest) {
              const why = `The game's picture for ${id} could not be changed: the images manifest could not be read. Nothing was changed.`
              return {
                ok: false,
                message: unread(why, problems),
              }
            }
            const entry = manifest[id]
            if (!entry) {
              return {
                ok: false,
                message: `The game has no picture for ${id} yet. Choose a take of the image first.`,
              }
            }
            // Before Bring all the picture the game has may not be of the listed size.
            const size = await gamePictureSize(
              found.root,
              found.config.clips,
              found.config.manifest,
              found.row,
            )
            const png = sameSize(size, found.row)
              ? full
              : await makePatchGame(where, { look, upscaler }, size)
            if ('error' in png) {
              return {
                ok: false,
                message: `Take ${n} could not be made at the size of the game's picture: ${png.error}`,
              }
            }
            const file = patchClipName(id, patch)
            await writeOrRefuse(found.root, join(found.config.clips, file), png)
            const listed = { ...(entry.patches as Record<string, unknown> | undefined) }
            listed[patch] = patchEntry(file, png)
            // What lies on top of it leaves, or comes back with the take it was painted on.
            const on = await restack(
              { ...found, clips: found.config.clips, manifest: found.config.manifest },
              take.base,
              patch,
              {
                ...board,
                chosen: { ...board.chosen, [String(take.base)]: n },
              },
              { look, upscaler },
            )
            for (const gone of on.gone) delete listed[gone]
            Object.assign(listed, on.add)
            manifest[id] = { ...entry, patches: sorted(listed) }
            await writeManifest(found, manifest)
            return { ok: true }
          },
        )
        if (!answer || !answer.ok) return answer
        board.chosen[String(take.base)] = n
        board.inGame[String(take.base)] = n
        take.seen = true
        take.look = wanted
        return { ok: true }
      })
      if (!answer || !answer.ok) return answer
      // Only now that the board is saved too: a choice that fails removes no picture. The
      // manifest is read again in the turn, so a choice made meanwhile keeps its own.
      await choices().run(`image-choice\0${projectFile}`, async () => {
        const manifest = await manifestNow(found)
        if (!manifest) return
        const listed = (manifest[id]?.patches ?? {}) as Record<string, unknown>
        await removeUnlistedClips({ ...found, clips: found.config.clips }, listed)
      })
      return answer
    },

    async keep(projectFile, id, ids) {
      const image = await resolve(projectFile, id)
      if (!image || 'ok' in image) return image
      if (image.base === null) return { ok: false, message: 'No take of the image is chosen.' }
      const unknown = ids.find((patch) => !image.row.patches.some((p) => p.id === patch))
      if (unknown !== undefined) {
        return { ok: false, message: `The game asks for no patch “${unknown}” on this image.` }
      }
      const base = String(image.base)
      const kept: { patch: string; n: number }[] = []
      const set = (patch: string, to: boolean, n?: number) =>
        changePatchBoard({ projectFile, root: image.root, image: id, patch }, (board) => {
          const take = board.takes.find((t) => t.n === (n ?? board.chosen[base]))
          if (!take?.carried || take.carried.unanswered === to) return null
          take.carried.unanswered = to
          return take.n
        })
      // All stay marked when one cannot be saved: those saved before it are put back.
      const putBack = async () => {
        for (const { patch, n } of kept) await set(patch, true, n).catch(() => {})
      }
      try {
        for (const patch of ids) {
          const n = await set(patch, false)
          if (n !== null && typeof n !== 'number') {
            await putBack()
            const why = n.problems[0]?.message ?? 'cannot be used'
            return { ok: false, message: `${n.file} cannot be read: ${why}` }
          }
          if (n !== null) kept.push({ patch, n })
        }
      } catch (error) {
        await putBack()
        return refusalAnswer('keeping the patches failed', (sentence) => sentence)(error)
      }
      return { ok: true }
    },

    async unchoose(projectFile, id, patch) {
      const found = await resolvePatch(projectFile, id, patch)
      if (!found || 'ok' in found) return found
      if (found.base === null) return { ok: false, message: 'No take of the image is chosen.' }
      const base = String(found.base)
      return changeBoard(found, async (board): Promise<ImagePatchAnswer> => {
        if (!(base in board.chosen))
          return { ok: false, message: 'No take of this patch is chosen.' }
        // The game first, the board last: pressing again finishes what stopped halfway.
        const answer = await choices().run(
          `image-choice\0${projectFile}`,
          async (): Promise<ImagePatchAnswer> => {
            // The game does not have the take under it, so there is nothing of this patch to take
            // out: only the board changes (as-325c).
            if (await unwritten(found)) return { ok: true }
            const problems: Problem[] = []
            const manifest = await manifestNow(found, problems)
            if (!manifest) {
              return {
                ok: false,
                message: unread('The images manifest could not be read.', problems),
              }
            }
            const entry = manifest[id]
            const listed = entry?.patches as Record<string, unknown> | undefined
            const { gone: above } = await restack(
              { ...found, clips: found.config.clips, manifest: found.config.manifest },
              found.base!,
              patch,
              {
                ...board,
                chosen: {},
              },
              found.look && { look: found.look, upscaler },
            )
            const had = !!entry && !!listed && [patch, ...above].some((p) => p in listed)
            if (entry && listed && had) {
              const rest = Object.fromEntries(
                Object.entries(listed).filter(([p]) => p !== patch && !above.includes(p)),
              )
              const { patches: _all, ...others } = entry
              manifest[id] = Object.keys(rest).length ? { ...others, patches: rest } : others
            }
            const { [base]: _chosen, ...chosen } = board.chosen
            const { [base]: _inGame, ...inGame } = board.inGame
            const taken = await takeOut({
              root: found.root,
              clips: found.config.clips,
              file: patchClipName(id, patch),
              manifest: had ? found.config.manifest : null,
              manifestNow: `${JSON.stringify(sorted(manifest), null, 2)}\n`,
              last: found.board,
              lastNow: boardText({ ...board, chosen, inGame }),
            })
            // Those that lay on top of it left the manifest with it.
            const left = (manifest[id]?.patches ?? {}) as Record<string, unknown>
            if (taken.ok) await removeUnlistedClips({ ...found, clips: found.config.clips }, left)
            return taken
          },
        )
        if (!answer || !answer.ok) return answer
        delete board.chosen[base]
        delete board.inGame[base]
        return { ok: true }
      })
    },

    async drop(projectFile, id, patch, n) {
      const found = await resolvePatch(projectFile, id, patch)
      if (!found || 'ok' in found) return found
      const outcome = await changeBoard(found, (board): ImagePatchAnswer | { dropped: true } => {
        const take = board.takes.find((t) => t.n === n)
        if (!take) return { ok: false, message: 'That take is not on the board.' }
        if (board.chosen[String(take.base)] === n) {
          return { ok: false, message: 'That take is chosen; un-choose it first.' }
        }
        board.takes = board.takes.filter((t) => t !== take)
        return { dropped: true }
      })
      if (!outcome || !('dropped' in outcome)) return outcome
      await rm(resolveInRoot(found.root, `${found.folder}/${n}.png`), { force: true })
      await rm(resolveInRoot(found.root, patchGameOf(id, patch, n)), { force: true })
      return { ok: true }
    },

    async markSeen(projectFile, id, patch, n) {
      const found = await resolvePatch(projectFile, id, patch)
      if (!found || 'ok' in found) return found
      return changeBoard(found, (board): ImagePatchAnswer => {
        const take = board.takes.find((t) => t.n === n)
        if (!take) return { ok: false, message: 'That take is not on the board.' }
        take.seen = true
        return { ok: true }
      })
    },

    async takeFile(projectFile, id, patch, name) {
      if (!/^[1-9]\d*$/.test(name)) return null
      const found = await resolvePatch(projectFile, id, patch)
      if (!found || 'ok' in found) return null
      const file = resolveInRoot(found.root, `${found.folder}/${name}.png`)
      return (await Bun.file(file).exists()) ? file : null
    },

    async gameFile(projectFile, id, patch, name) {
      if (!/^[1-9]\d*$/.test(name)) return null
      const found = await resolvePatch(projectFile, id, patch)
      if (!found || 'ok' in found) return null
      const file = resolveInRoot(found.root, patchGameOf(id, patch, Number(name)))
      return (await Bun.file(file).exists()) ? file : null
    },
  }
}
