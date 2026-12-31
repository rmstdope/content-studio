import { unreadyMaker, type ChangeMaker } from '../core/pcImages'
import { actStyleName } from '../core/title'
import { lostTakeText, type ChosenLost } from '../core/chosenPicture'
import { keyOnBase } from './wornTrim'
import { randomUUID } from 'node:crypto'
import { rm } from 'node:fs/promises'
import { dirname } from 'node:path'
import {
  PICTURE_CHANGED,
  FineTuneBoardSchema,
  type FineTune,
  type FineTuneNotPut,
  type FineTunePutting,
  type FineTuneUsed,
  type FineTuneBoard,
  type FineTuneView,
  type FineTunesView,
  type UseFineTuneAnswer,
} from '../core/imageFineTunes'
import {
  DEFAULT_EDIT_MODEL,
  EDIT_MODEL_IDS,
  editModel,
  type EditModelId,
  type ImageDownload,
} from '../core/imageModels'
import {
  checkPatchArea,
  patchBoxesOverlap,
  stackOf,
  type PatchArea,
  type PatchTake,
} from '../core/imagePatches'
import {
  earlierLike,
  FINE_TUNE_LIKE_NOT_KNOWN,
  FINE_TUNE_WORDS_ONLY,
  type LikeTake,
  type PatchLike,
  type PatchLikeRef,
} from '../core/imagePatchLike'
import { fitToSize, layOver, type Pixels } from '../core/imagePixels'
import { acceptableReasons } from '../core/images'
import { takeSize } from '../core/imageTakes'
import { resolveInRoot } from '../core/paths'
import { CACHE_DIR, type Problem } from '../core/project'
import { timeKeyOfEdit } from '../core/takeTimes'
import { assertReadable, readResource, refusalAnswer, writeOrRefuse } from './files'
import { freeGpu, gpuQueue } from './gpu'
import { IMAGE_TAKES_DIR, readImages, readStyleLook } from './imageLists'
import { assertPictureReadable, chosenPicture } from './chosenPicture'
import { carryImageAreas } from './imageEdits'
import { editStep, queuedAnswer } from './imageEditStep'
import {
  boardsOf,
  changePatchBoard,
  patchEngineId,
  patchGameOf,
  patchPictureOf,
  renderPatchGame,
  setAsideOn,
} from './imagePatchGame'
import { CardError, downloadOf, type ImageGenerator } from './images'
import { describeFailure, type ImageTakes } from './imageTakes'
import { gameFilePath } from './musicLists'
import { isSafeId } from './musicTakes'
import { decodePng, encodePng } from './png'
import { createKeptReader } from './keptRead'
import { createImageLike } from './imageLike'
import { createSerial, type Serial } from './serial'
import { createTakeEngine, markTake, type BoardAccess, type TakeEntry } from './takeEngine'
import { recordTakeTime, takeFigures } from './takeTimes'
import type { Upscaler } from './upscaler'
import { openProject, type ProjectFailure } from './workspace'
import { beingPutText } from '../core/pictureStanding'

/** What a change to an image's fine-tunes answered: done, refused with a reason, or a file that cannot be used. */
export type FineTuneAnswer =
  { ok: true; warning?: string } | { ok: false; message: string } | ProjectFailure | null

/**
 * What to make: this many fine-tunes of the words and mark, painted to look like image `like` when
 * given, or the failed one with this number again.
 */
export type FineTuneRequest =
  | { count: number; words: string; area: PatchArea | null; model?: EditModelId; like?: string }
  | { retry: number }

/** The fine-tunes of an image: pictures edited from the picture in the game, until one is used or dropped. */
export interface ImageFineTunes {
  /** What the panel shows, a project failure, or null for an image not listed. */
  view(projectFile: string, id: string): Promise<FineTunesView | ProjectFailure | null>
  /**
   * Queues fine-tunes on the GPU queue and returns at once; null for an image not listed, or one
   * asked to look like itself.
   */
  make(projectFile: string, id: string, request: FineTuneRequest): Promise<FineTuneAnswer>
  /** Stops the fine-tunes of the picture in the game that are waiting or being made. */
  stop(
    projectFile: string,
    id: string,
  ): Promise<{ ok: true; stopped: number } | ProjectFailure | null>
  /** Takes a fine-tune off the board (a failed one too) and deletes its picture; one waiting or being made is stopped and removed. */
  drop(projectFile: string, id: string, n: number): Promise<FineTuneAnswer>
  /**
   * How an image that fine-tunes are to look like stands now; `title` is what it was called when
   * picked, said once the game lists it no more. Null for an image not listed, or the image itself.
   */
  likeNow(
    projectFile: string,
    id: string,
    ref: PatchLikeRef,
  ): Promise<PatchLike | ProjectFailure | null>
  /** Records that a fine-tune has been laid over the picture once. */
  markSeen(projectFile: string, id: string, n: number): Promise<FineTuneAnswer>
  /** The path of a fine-tune's picture, or null for an image not listed or a name that is not a number. */
  file(projectFile: string, id: string, name: string): Promise<string | null>
  /** The picture the fine-tunes are made from, as a PNG (the game's own image fitted to the take size); null when there is none. */
  base(projectFile: string, id: string): Promise<Uint8Array | null>
  /** The number of the fine-tune being put in the game on this image; null when none is. */
  putting(projectFile: string, id: string): number | null
  /** The same for any image of the project, with the image it is on. */
  puttingAny(projectFile: string): { id: string; n: number } | null
  /** Why a change to the image waits while fine-tune `n` is put in: in its list's words. */
  refusal(projectFile: string, id: string, n: number): Promise<string>
  /** Forgets why the last fine-tune could not be put in the game. */
  closeNotPut(projectFile: string, id: string): void
  /**
   * Makes a fine-tune a new take of the image, chosen, with the named areas and chosen patches of
   * the picture it came from, and drops every fine-tune of the image. When only its words or
   * styles are behind it is also counted as up to date, unless `accept` is false.
   */
  use(
    projectFile: string,
    id: string,
    n: number,
    options?: { accept?: boolean },
  ): Promise<UseFineTuneAnswer | ProjectFailure | null>
}

/** A fine-tune waiting, being made, or failed, until it is made. */
interface Entry extends TakeEntry {
  /** The picture it is made from: a take's number, 0 for the game's own image. */
  base: number
  model: EditModelId
  words: string
  area: PatchArea | null
  /** The image and take it is made to look like, as asked. */
  like?: LikeTake | undefined
}

/** A fine-tune being put in the game, and how far it has come. */
interface Job extends FineTunePutting {
  /** The picture it was made from, once read. */
  base?: number
  /** The new take is in the game: what goes wrong after that is no failure to put it there. */
  chosen?: boolean
  /** Take the marks off the takes this use added, which count as being brought to the game. */
  releases: (() => void)[]
}

/** What is remembered of each image's use of a fine-tune, by `<project file>\0<image>`. */
interface Uses {
  putting: Map<string, Job>
  notPut: Map<string, FineTuneNotPut>
  used: Map<string, FineTuneUsed>
  /** How many presses of Choose there have been, and the last one's fine-tune. */
  presses: Map<string, { count: number; n: number }>
}

/** A patch take copied onto a fine-tuned take: its number there and the one it was copied from. */
interface CarriedPatch {
  patch: string
  old: number
  n: number
  under: PatchTake['under']
  /** Whether the game had it on the picture it came from. */
  inGame: boolean
}

/** The folder of an image's fine-tunes: the studio's cache, never committed and never read by the game. */
const folderOf = (image: string) => `${CACHE_DIR}/image-fine-tunes/${image}`

/**
 * The fine-tunes of an image: the picture in the game (the chosen take, or the game's own image) is
 * edited from words, a marked area or the whole picture, with an edit model on the GPU queue, and
 * each result waits as `<folder>/<n>.png` on `<folder>/board.json` in the studio's cache until it is
 * used (it becomes a new chosen take) or dropped. What is waiting, being made or failed is kept in
 * memory.
 */
export function createImageFineTunes({
  generator,
  takes,
  upscaler,
  queue = gpuQueue(),
  free = freeGpu,
  now = Date.now,
  newSeed = () => Math.floor(Math.random() * 2 ** 31),
}: {
  generator: ImageGenerator
  /** The image's takes, where a used fine-tune is added and chosen. */
  takes: Pick<ImageTakes, 'addTake' | 'release' | 'choose' | 'drop' | 'accept'>
  /** Makes a carried patch's pictures larger on their way to the game. */
  upscaler: Upscaler
  queue?: Serial
  /** Frees the GPU of the other workers before an edit (tests). */
  free?: () => void | Promise<void>
  now?: () => number
  newSeed?: () => number
}): ImageFineTunes {
  const shared = globalThis as { contentStudioFineTuneBoards?: Serial }
  // The entries are kept across `--dev` reloads, as the takes being made are.
  const readKept = createKeptReader()
  const looks = createImageLike()
  const uses = ((globalThis as { contentStudioFineTuneUses?: Uses }).contentStudioFineTuneUses ??= {
    putting: new Map(),
    notPut: new Map(),
    used: new Map(),
    presses: new Map(),
  })
  const keyOf = (projectFile: string, id: string) => `${projectFile}\0${id}`
  const engine = createTakeEngine<Entry, FineTuneBoard>({
    slot: 'contentStudioFineTunes',
    boards: (shared.contentStudioFineTuneBoards ??= createSerial()),
    now,
    describe: describeFailure,
  })
  const failedModels = new Map<string, Set<EditModelId>>()
  /** Images whose new fine-tunes are being checked and queued, so a second press at once is refused. */
  const starting = new Set<string>()

  async function resolve(projectFile: string, id: string) {
    if (!isSafeId(id)) return null
    const opened = await openProject(projectFile)
    if (!opened.ok) return opened
    if (!opened.project.images) return null
    const root = dirname(projectFile)
    const summary = await readImages(root, opened.project, [])
    const act = summary?.acts.find((a) => a.rows.some((r) => r.id === id))
    const row = act?.rows.find((r) => r.id === id)
    if (!summary || !act || !row) return null
    // An act's name as the page says it: its title before the colon.
    const nameOf = (actId: string | null) => {
      const title = summary.acts.find((a) => a.id === actId)?.title
      return title === undefined ? null : title.split(':')[0]!
    }
    // The take in the game: none when none is chosen, or while that is not known.
    const inGame = row.chosen.known ? row.chosen.take : null
    return {
      projectFile,
      root,
      id,
      row,
      /** The other images of the game, for those fine-tunes are to look like. */
      others: new Map(summary.acts.flatMap((a) => a.rows).map((r) => [r.id, r])),
      /** The image's act and the acts its style changed between, by name, for naming `behind`. */
      actName: actStyleName(act),
      actStyleNames: row.actStyleChange && {
        now: nameOf(row.actStyleChange.now),
        was: nameOf(row.actStyleChange.was),
      },
      inGame,
      /** The longer side new takes are painted at, or undefined for the default. */
      longSide: opened.project.images.takeSize?.longSide,
      key: `${projectFile}\0${id}`,
      folder: folderOf(id),
      board: `${folderOf(id)}/board.json`,
      /** The picture in the game: a take's number, or 0 for the game's own image. */
      base: inGame ?? 0,
    }
  }
  /** See `ImageFineTunes.refusal`; an image that cannot be read gets an act's words. */
  async function refusalOf(projectFile: string, id: string, n: number): Promise<string> {
    const image = await resolve(projectFile, id)
    return beingPutText(image && !('ok' in image) ? image.row : {}, n)
  }
  type Image = Exclude<Awaited<ReturnType<typeof resolve>>, ProjectFailure | null>

  async function readBoard(
    image: Pick<Image, 'root' | 'board'>,
  ): Promise<FineTuneBoard | ProjectFailure> {
    const problems: Problem[] = []
    const board = await readResource(image.root, image.board, FineTuneBoardSchema, problems)
    if (board === 'missing') return FineTuneBoardSchema.parse({})
    if (board === 'invalid') return { ok: false, file: image.board, problems }
    return board
  }

  /** An image's board: read with its problems, written through the refusal. */
  const accessOf = (image: Pick<Image, 'root' | 'board'>): BoardAccess<FineTuneBoard> => ({
    read: () => readBoard(image),
    write: (text) => writeOrRefuse(image.root, image.board, text),
  })

  /** Changes an image's board in its turn and saves it if it differs. */
  const changeBoard = <T>(
    image: Pick<Image, 'projectFile' | 'root' | 'board' | 'id'>,
    change: (board: FineTuneBoard) => T | Promise<T>,
  ): Promise<T | ProjectFailure> =>
    engine.changeBoard(image.projectFile, image.id, accessOf(image), change)

  /** The picture in the game, in the pixels fine-tunes are made in; the game's own image scaled to the take size. */
  async function pictureOf(image: Image): Promise<Pixels | null> {
    try {
      if (image.inGame !== null) {
        const path = resolveInRoot(image.root, `${IMAGE_TAKES_DIR}/${image.id}/${image.inGame}.png`)
        return decodePng(new Uint8Array(await Bun.file(path).arrayBuffer()))
      }
      const own = image.row.gameFile
        ? await gameFilePath(image.root, image.row.gameFile.file)
        : null
      if (!own) return null
      return fitToSize(
        decodePng(new Uint8Array(await Bun.file(own).arrayBuffer())),
        takeSize(image.row, image.longSide),
      )
    } catch {
      return null
    }
  }

  /**
   * The size of the picture in the game as `pictureOf` gives it, without decoding it; `size` is
   * null when it cannot be read, with how the chosen take's picture is `lost` when it is that one.
   */
  async function pictureSize(
    image: Image,
  ): Promise<{ size: { width: number; height: number } | null; lost: ChosenLost | null }> {
    if (image.inGame !== null) {
      await assertPictureReadable(image.root, image.id, image.inGame)
      const { picture, lost } = await chosenPicture(image.root, image.id, image.inGame)
      return picture ? { size: picture, lost: null } : { size: null, lost }
    }
    try {
      const own = image.row.gameFile
        ? await gameFilePath(image.root, image.row.gameFile.file)
        : null
      return { size: own ? takeSize(image.row, image.longSide) : null, lost: null }
    } catch {
      return { size: null, lost: null }
    }
  }

  /** Whether fine-tunes can be made on this computer, and why not if they cannot. */
  async function makerOf(model?: EditModelId): Promise<ChangeMaker> {
    const ready = await generator.ready()
    if (!ready.ok) return unreadyMaker('fine-tunes', ready)
    const message = await modelProblem(model)
    return message === null ? { ok: true } : { ok: false, message }
  }

  /** What is wrong with the model, or with what runs it, or null. */
  async function modelProblem(model?: EditModelId): Promise<string | null> {
    if (model && !(await generator.installed(model))) {
      return `${editModel(model).name} is not on this computer, and fine-tunes are made with it.`
    }
    if (generator.canEdit && !(await generator.canEdit(model))) {
      return 'This mflux cannot edit pictures. Update it with uv tool install --upgrade mflux, then start the studio again.'
    }
    return null
  }

  /** Edits the picture and saves the result as fine-tune `entry.n`. */
  function run(
    image: Image,
    entry: Entry,
    source: Pixels,
    likeBytes: Uint8Array | undefined,
  ): Promise<void> {
    return engine.run(image.projectFile, image.id, entry, {
      // Waits on the GPU queue as waiting; being made from when the model starts.
      queued: true,
      async job(stop, began) {
        const seed = newSeed() // before any await, so the fine-tunes of one press take their seeds in order
        let started = false
        const made = await editStep(
          { generator, queue, free },
          {
            root: image.root,
            cropFile: `${image.folder}/editing-${entry.n}.png`,
            source,
            area: entry.area,
            words: entry.words,
            like: likeBytes,
            model: entry.model,
            seed,
          },
          stop,
          () => {
            began()
            started = true
          },
          (error) => {
            // A card that is gone: making stops. This take says why, and those waiting leave.
            // Marked decided first, so it is not among those stopped.
            if (error instanceof CardError && error.kind === 'lost' && !stop.aborted) {
              entry.decided = true
              engine.stopIn(image.projectFile)
            }
          },
        )
        if (!made) return
        // Timed from when it started making, so its wait for the GPU is not counted.
        const elapsed = started ? (now() - entry.startedAt) / 1000 : null
        const saved: FineTune = {
          n: entry.n,
          base: entry.base,
          seed: made.seed,
          words: entry.words,
          area: entry.area,
          seen: false,
          model: entry.model,
          ...(entry.like && { like: entry.like }),
        }
        await engine.save(image.projectFile, image.id, accessOf(image), {
          entry,
          root: image.root,
          path: `${image.folder}/${entry.n}.png`,
          bytes: made.png,
          stop,
          change(board) {
            board.tunes = [...board.tunes.filter((t) => t.n !== saved.n), saved].sort(
              (a, b) => a.n - b.n,
            )
          },
          // In the board's turn, so the fine-tune shows only once its time is kept.
          async written() {
            failedModels.get(image.key)?.delete(entry.model)
            // A whole-picture edit takes far longer than a patch's window, so only marked ones are
            // timed under the edit keys. The time is a nicety: losing it fails nothing.
            if (elapsed === null || !entry.area) return
            await recordTakeTime(image.projectFile, timeKeyOfEdit(entry.model), elapsed).catch(
              () => {},
            )
          },
        })
      },
      failed(error) {
        // A card that ran out of memory, or is gone, is not the model's failure.
        if (error instanceof CardError) return
        const failed = failedModels.get(image.key) ?? new Set<EditModelId>()
        failed.add(entry.model)
        failedModels.set(image.key, failed)
      },
    })
  }

  /** Checks the request and queues its fine-tunes, unless Choose is pressed while it is checked. */
  async function start(
    image: Image,
    request: FineTuneRequest,
    pressed: number,
  ): Promise<FineTuneAnswer> {
    const failed =
      'retry' in request ? engine.entry(image.projectFile, image.id, request.retry) : undefined
    if ('retry' in request && (failed?.state !== 'failed' || failed.base !== image.base)) {
      return {
        ok: false,
        message: `Fine-tune ${request.retry} did not fail, so it is not made again.`,
      }
    }
    const source = await pictureOf(image)
    if (!source) {
      if (image.inGame !== null) {
        await assertPictureReadable(image.root, image.id, image.inGame)
      }
      return {
        ok: false,
        message:
          image.inGame === null
            ? "There's no picture to fine-tune yet. Make takes and choose one, then change it here."
            : lostTakeText(image.inGame),
      }
    }
    if ('count' in request && request.area) {
      const problem = checkPatchArea(request.area, source)
      if (problem) return { ok: false, message: problem }
    }
    const model = failed
      ? failed.model
      : 'model' in request && request.model
        ? request.model
        : DEFAULT_EDIT_MODEL
    const asked = failed ? failed.like?.image : 'count' in request ? request.like : undefined
    if (asked !== undefined && model === 'qwen-edit') {
      return { ok: false, message: FINE_TUNE_WORDS_ONLY }
    }
    const maker = await makerOf(model)
    if (!maker.ok) return { ok: false, message: maker.message }
    // Read now, so that what waits keeps the picture it was asked with. A title is known only of
    // one that was listed: else the id stands for it.
    const ref = asked === undefined ? undefined : (failed?.like ?? { image: asked, title: asked })
    const seen = ref && (await looks.lookingAt(image, ref, FINE_TUNE_LIKE_NOT_KNOWN))
    if (seen && 'message' in seen) return { ok: false, message: seen.message }
    // A Choose pressed meanwhile would clear what this starts, so it starts nothing: the answer
    // says whether that fine-tune is still going in.
    const overtaken = (): FineTuneAnswer | null => {
      const press = uses.presses.get(image.key)
      if (!press || press.count === pressed) return null
      const going = uses.putting.get(image.key)
      return {
        ok: false,
        message: going ? beingPutText(image.row, going.n) : PICTURE_CHANGED,
      }
    }
    const queued: Entry[] = []
    // A failed one is left failed: nothing is awaited between this check and the retry.
    const tooLate = overtaken()
    if (tooLate) return tooLate
    if (failed) {
      const again = engine.retry(image.projectFile, image.id, failed.n, '')
      if (again) {
        again.like = seen?.like
        queued.push(again)
      }
    } else if ('count' in request) {
      const reserved = await engine.reserve(
        image.projectFile,
        image.id,
        accessOf(image),
        request.count,
        (n) => ({
          n,
          state: 'waiting',
          startedAt: 0,
          message: '',
          hash: '',
          base: image.base,
          model,
          words: request.words,
          area: request.area,
          ...(seen && { like: seen.like }),
        }),
        'fine-tunes',
      )
      if (!Array.isArray(reserved)) return reserved
      queued.push(...reserved)
    }
    // Pressed while the numbers were reserved.
    const late = overtaken()
    if (late) {
      for (const entry of queued) engine.discard(image.projectFile, image.id, entry.n)
      return late
    }
    for (const entry of queued) void run(image, entry, source, seen?.bytes)
    return queuedAnswer(request, source)
  }

  /** Forgets every fine-tune of the image: stops what is waiting or being made, empties the board and deletes the pictures. */
  async function clear(image: Image): Promise<void> {
    for (const entry of engine.entriesOf(image.projectFile, image.id)) {
      engine.discard(image.projectFile, image.id, entry.n)
    }
    const board = await changeBoard(image, (b) => {
      const gone = b.tunes.map((t) => t.n)
      b.tunes = []
      return gone
    })
    if (Array.isArray(board)) {
      for (const n of board)
        await rm(resolveInRoot(image.root, `${image.folder}/${n}.png`), { force: true })
    }
  }

  return {
    async view(projectFile, id) {
      // Read first, so that a use ending meanwhile is still said, and asked about again.
      const key = keyOf(projectFile, id)
      const job = uses.putting.get(key)
      const using = job && { id: job.id, n: job.n, step: job.step }
      const useFailed = uses.notPut.get(key)
      const used = uses.used.get(key)
      const image = await resolve(projectFile, id)
      if (!image || 'ok' in image) return image
      await assertReadable(resolveInRoot(image.root, image.board))
      const read = await engine.read(
        image.projectFile,
        image.id,
        accessOf(image),
        () => new Set(failedModels.get(image.key)),
      )
      if ('ok' in read) return read
      const { board, also: failedHere } = read
      const split = engine.split(
        read.entries.filter((e) => e.base === image.base),
        board.tunes,
      )
      const elsewhere = read.entries
        .filter((e) => e.base !== image.base && e.state !== 'failed')
        .map((e) => e.n)
      const { size: picture, lost } = await pictureSize(image)
      const figures = await takeFigures(projectFile, generator.startingSeconds)
      const maker = await makerOf()
      // Each image looked like is looked at once, however many fine-tunes were made from it.
      const likes = new Map<string, Promise<PatchLike>>()
      const looksNow = (ref: PatchLikeRef) => {
        const known = likes.get(ref.image) ?? looks.likeOf(image, ref)
        likes.set(ref.image, known)
        return known
      }
      const tunes: FineTuneView[] = []
      for (const t of board.tunes.filter((t) => t.base === image.base)) {
        // A whole-picture fine-tune is opaque everywhere: there is no kept area to judge.
        const { changed } = t.area
          ? await readKept(image.root, `${image.folder}/${t.n}.png`)
          : { changed: undefined }
        tunes.push({
          n: t.n,
          words: t.words,
          area: t.area,
          model: t.model,
          isNew: !t.seen,
          ...(changed && { changed }),
          ...(t.like && {
            like: {
              ...t.like,
              ...(earlierLike(t.like.take, await looksNow(t.like)) && { earlier: true as const }),
            },
          }),
        })
      }
      const downloads = Object.fromEntries(
        await Promise.all(
          EDIT_MODEL_IDS.map(async (m) => [m, await downloadOf(generator, m)] as const),
        ),
      ) as Record<EditModelId, ImageDownload>
      return {
        ok: true,
        picture: !picture
          ? { kind: 'none', ...(lost && { chosenLost: lost }) }
          : image.inGame !== null
            ? {
                kind: 'take',
                n: image.inGame,
                width: picture.width,
                height: picture.height,
              }
            : { kind: 'game', width: picture.width, height: picture.height },
        maker,
        ...(generator.runs && {
          hidden: EDIT_MODEL_IDS.filter((m) => !generator.runs!(m)),
        }),
        models: downloads,
        tunes,
        making: split.pending.map((e) => ({
          n: e.n,
          state: e.state as 'waiting' | 'making',
          elapsed: e.state === 'making' ? Math.max(0, (now() - e.startedAt) / 1000) : 0,
          expected: figures[timeKeyOfEdit(e.model)].seconds,
          model: e.model,
          ...(e.like && { like: { title: e.like.title } }),
        })),
        failed: await Promise.all(
          split.failed.map(async (e) => ({
            n: e.n,
            message: e.message,
            words: e.words,
            area: e.area,
            model: e.model,
            ...(e.like && { like: await looksNow(e.like) }),
          })),
        ),
        failedModels: EDIT_MODEL_IDS.filter((m) => failedHere.has(m)),
        ...(elsewhere.length && { elsewhere }),
        ...(using && { using }),
        ...(useFailed && { useFailed }),
        ...(used && { used }),
      } satisfies FineTunesView
    },

    async likeNow(projectFile, id, ref) {
      const image = await resolve(projectFile, id)
      if (!image || 'ok' in image) return image
      return ref.image === id ? null : looks.likeOf(image, ref)
    },

    async make(projectFile, id, request) {
      const key = keyOf(projectFile, id)
      const going = uses.putting.get(key)
      if (going) return { ok: false, message: await refusalOf(projectFile, id, going.n) }
      const pressed = uses.presses.get(key)?.count ?? 0
      const image = await resolve(projectFile, id)
      if (!image || 'ok' in image) return image
      if ('count' in request && request.like === id) return null
      if (image.row.place?.problem) return { ok: false, message: image.row.place.problem }
      // Taken before the first wait, so that of two requests at once only one goes on.
      const guard = 'count' in request ? image.key : `${image.key}\0${request.retry}`
      const busy = engine
        .entriesOf(projectFile, id)
        .some((e) => e.state !== 'failed' && e.base === image.base)
      if (starting.has(guard) || ('count' in request && busy)) {
        return { ok: false, message: 'Fine-tunes are being made. Wait for them, or stop them.' }
      }
      starting.add(guard)
      try {
        return await start(image, request, pressed)
      } finally {
        starting.delete(guard)
      }
    },

    async stop(projectFile, id) {
      const image = await resolve(projectFile, id)
      if (!image || 'ok' in image) return image
      let stopped = 0
      for (const entry of engine.entriesOf(projectFile, id)) {
        if (entry.state === 'failed' || entry.base !== image.base) continue
        engine.discard(projectFile, id, entry.n)
        stopped++
      }
      return { ok: true, stopped }
    },

    async drop(projectFile, id, n) {
      const image = await resolve(projectFile, id)
      if (!image || 'ok' in image) return image
      const entry = engine.entry(projectFile, id, n)
      // A failed one is only forgotten; one waiting or being made is stopped first, and the next waiting one starts.
      if (entry && (entry.state === 'failed' || entry.base === image.base)) {
        engine.discard(projectFile, id, n)
        return { ok: true }
      }
      const outcome = await changeBoard(image, (board): FineTuneAnswer | { dropped: true } => {
        const tune = board.tunes.find((t) => t.n === n)
        if (!tune) return { ok: false, message: 'That fine-tune is not on the board.' }
        board.tunes = board.tunes.filter((t) => t !== tune)
        return { dropped: true }
      })
      if (!outcome || !('dropped' in outcome)) return outcome
      await rm(resolveInRoot(image.root, `${image.folder}/${n}.png`), { force: true })
      return { ok: true }
    },

    async markSeen(projectFile, id, n) {
      const image = await resolve(projectFile, id)
      if (!image || 'ok' in image) return image
      return changeBoard(image, (board): FineTuneAnswer => {
        const tune = board.tunes.find((t) => t.n === n)
        if (!tune) return { ok: false, message: 'That fine-tune is not on the board.' }
        tune.seen = true
        return { ok: true }
      })
    },

    async file(projectFile, id, name) {
      if (!/^[1-9]\d*$/.test(name)) return null
      const image = await resolve(projectFile, id)
      if (!image || 'ok' in image) return null
      const file = resolveInRoot(image.root, `${image.folder}/${name}.png`)
      return (await Bun.file(file).exists()) ? file : null
    },

    async base(projectFile, id) {
      const image = await resolve(projectFile, id)
      if (!image || 'ok' in image) return null
      const pixels = await pictureOf(image)
      return pixels ? encodePng(pixels) : null
    },

    putting(projectFile, id) {
      return uses.putting.get(keyOf(projectFile, id))?.n ?? null
    },

    puttingAny(projectFile) {
      const found = [...uses.putting].find(([key]) => key.startsWith(`${projectFile}\0`))
      if (!found) return null
      return { id: found[0].slice(projectFile.length + 1), n: found[1].n }
    },

    refusal: refusalOf,

    closeNotPut(projectFile, id) {
      uses.notPut.delete(keyOf(projectFile, id))
    },

    use(projectFile, id, n, options) {
      // One use at a time per image, marked before the first wait: nothing starts after this.
      const key = keyOf(projectFile, id)
      const going = uses.putting.get(key)
      if (going) {
        return refusalOf(projectFile, id, going.n).then((message) => ({ ok: false, message }))
      }
      const job: Job = { id: randomUUID(), n, step: { kind: 'saving' }, releases: [] }
      uses.putting.set(key, job)
      uses.presses.set(key, { count: (uses.presses.get(key)?.count ?? 0) + 1, n })
      uses.notPut.delete(key)
      return put(projectFile, id, job, options?.accept ?? true)
    },
  }

  /** The takes this use added have reached the game, or will not now. */
  function release(job: Job) {
    for (const done of job.releases.splice(0)) done()
  }

  /** Uses a fine-tune and keeps how it ended. */
  async function put(projectFile: string, id: string, job: Job, accept: boolean) {
    const key = keyOf(projectFile, id)
    const failed = (reason: string) => {
      if (job.base === undefined || job.chosen) return
      uses.notPut.set(key, { n: job.n, reason, base: job.base })
    }
    try {
      const answer = await useOne(projectFile, id, job, accept)
      if (answer && !answer.ok) {
        failed(
          'message' in answer
            ? answer.message
            : `${answer.file}: ${answer.problems[0]?.message ?? 'cannot be used'}.`,
        )
      }
      return answer
    } catch (error) {
      failed(describeFailure(error))
      throw error
    } finally {
      release(job)
      uses.putting.delete(key)
    }
  }

  /**
   * Gives patch `patch` its chosen take on picture `from` also on the new take `to`: the patch
   * take is copied (the model's picture) as a take painted on `to`, so the patch's workbench shows
   * and can choose it there. Lying on a patch already carried (`copies`, from its take on `from`
   * to the copy), it lies on the copy. It has no game version yet (`makeCarried`). Null when the
   * patch has none chosen on `from`.
   */
  async function carryPatch(
    image: Image,
    patch: string,
    from: number,
    to: number,
    copies: ReadonlyMap<string, { old: number; n: number }>,
    mark: PatchArea | null,
    job: Job,
  ): Promise<CarriedPatch | null> {
    const where = { projectFile: image.projectFile, root: image.root, image: image.id, patch }
    const made = await changePatchBoard(where, async (b) => {
      const chosen = b.chosen[String(from)]
      const old = b.takes.find((t) => t.n === chosen)
      if (chosen === undefined || !old) return null
      const n = b.next
      const bytes = await Bun.file(
        resolveInRoot(image.root, patchPictureOf(image.id, patch, old.n)),
      )
        .bytes()
        .catch(() => null)
      if (bytes) await writeOrRefuse(image.root, patchPictureOf(image.id, patch, n), bytes)
      const below = old.under && copies.get(old.under.patch)
      const under = below && below.old === old.under!.n ? { ...old.under!, n: below.n } : old.under
      const { look: _, ...kept } = old
      // Marked before it is on the board, like the image's new take.
      const engineId = patchEngineId(image.id, patch)
      job.releases.push(markTake('contentStudioPatchTakes', image.projectFile, engineId, n))
      b.next = n + 1
      // A whole-picture fine-tune changed the picture everywhere; a marked one where its mark is.
      // One not answered stays so through a fine-tune that does not touch it (as-v0bh).
      const carried = {
        from: old.carried?.from ?? old.base,
        unanswered:
          (old.carried?.unanswered ?? false) || !mark || patchBoxesOverlap(mark, old.area),
      }
      b.takes = [...b.takes, { ...kept, n, base: to, ...(under && { under }), carried }]
      b.chosen[String(to)] = n
      const inGame = b.inGame[String(from)] !== undefined
      if (inGame) b.inGame[String(to)] = n
      return { patch, old: old.n, n, under, inGame }
    })
    return made && !('ok' in made) ? made : null
  }

  /**
   * Makes a carried patch take's game version from the new take `to`: the old one still holds the
   * old picture round the patch. Null when made, or when the style cannot be used (choosing the
   * take says so), else why not.
   */
  async function makeCarried(image: Image, copy: CarriedPatch, to: number): Promise<string | null> {
    const { look } = await readStyleLook(image.root)
    const key = image.row.look.key
    if (!key || !look) return null
    const { patch, n, under } = copy
    const made = await renderPatchGame(
      { root: image.root, image: image.id, patch, base: to, n, under },
      look,
      image.row,
      upscaler,
    ).catch(refusalAnswer('making a carried patch failed', (sentence) => sentence))
    if ('ok' in made) return made.message
    if ('error' in made) {
      return made.error === 'missing' ? 'the model’s picture of it is missing' : made.error
    }
    const where = { projectFile: image.projectFile, root: image.root, image: image.id, patch }
    const brought = await keyOnBase(image.root, image.id, to, key)
    await changePatchBoard(where, (b) => {
      const take = b.takes.find((t) => t.n === n)
      if (take) take.look = brought
    })
    return null
  }

  /** Undoes `carryPatch` for the take `to`: the copied patch take, its files and its choices. */
  async function uncarryPatch(image: Image, patch: string, n: number, to: number) {
    const where = { projectFile: image.projectFile, root: image.root, image: image.id, patch }
    await changePatchBoard(where, (b) => {
      b.takes = b.takes.filter((t) => t.n !== n)
      delete b.chosen[String(to)]
      delete b.inGame[String(to)]
    })
    for (const file of [patchPictureOf(image.id, patch, n), patchGameOf(image.id, patch, n)]) {
      await rm(resolveInRoot(image.root, file), { force: true })
    }
  }

  /** Takes back a take added for a fine-tune, with the patch takes copied for it. */
  async function takeBack(image: Image, copies: readonly CarriedPatch[], to: number) {
    for (const copy of copies) await uncarryPatch(image, copy.patch, copy.n, to)
    await takes.drop(image.projectFile, image.id, to)
  }

  async function useOne(
    projectFile: string,
    id: string,
    job: Job,
    accept: boolean,
  ): Promise<UseFineTuneAnswer | ProjectFailure | null> {
    const { n } = job
    const image = await resolve(projectFile, id)
    if (!image || 'ok' in image) return image
    job.base = image.base
    const board = await readBoard(image)
    if ('ok' in board) return board
    const tune = board.tunes.find((t) => t.n === n)
    if (!tune) return { ok: false, message: 'That fine-tune is not on the board.' }
    if (tune.base !== image.base) {
      return { ok: false, message: 'That fine-tune was made from another picture.' }
    }
    // Using it chooses it, which asks before replacing a file: that question is on Make.
    if (image.row.place?.occupied) {
      return {
        ok: false,
        message: `${image.row.place.file} was not saved by the studio. Choose a take on Make to replace it first. Nothing was changed.`,
      }
    }
    const source = await pictureOf(image)
    const part = await Bun.file(resolveInRoot(image.root, `${image.folder}/${n}.png`))
      .bytes()
      .catch(() => null)
    if (!source || !part) {
      return {
        ok: false,
        message: 'The picture of that fine-tune or the one it came from is gone.',
      }
    }
    // The person agreed to lose what is still waiting or being made: it stops now.
    for (const entry of engine.entriesOf(projectFile, id)) {
      if (entry.state !== 'failed') engine.discard(projectFile, id, entry.n)
    }
    const edited = decodePng(part)
    // A marked fine-tune keeps only what changed: the rest is the picture it was made from.
    const png = encodePng(tune.area ? layOver(source, edited) : edited)
    const from = image.inGame
    const added = await takes.addTake(projectFile, id, {
      png,
      model: editModel(tune.model).mflux,
      seed: tune.seed,
      words: tune.words,
      from,
      ...(tune.like && { like: tune.like }),
    })
    if (!added || !added.ok) return added
    job.releases.push(() => takes.release(projectFile, id, added.n))
    // What the picture had comes along to the new take before it is chosen, so the game gets it in the same save.
    let areas = 0
    let patches = 0
    const carriedPatches: CarriedPatch[] = []
    if (from !== null) {
      const carried = await carryImageAreas(projectFile, id, from, added.n)
      if (!carried.ok) {
        await takes.drop(projectFile, id, added.n)
        return {
          ok: false,
          message: `The named areas could not be carried over: ${carried.problems[0]?.message ?? ''}`,
        }
      }
      areas = carried.areas
      // What lies underneath is carried first, so that what is on top can be laid on its copy.
      const depth = (patch: string) => {
        const stack = stackOf(image.row.patches, patch)
        return stack.ok ? stack.under.length : 0
      }
      const copies = new Map<string, CarriedPatch>()
      /** By patch: the patch at the bottom of what failed, and why. */
      const failed = new Map<string, { title: string; problem: string }>()
      const boards = await boardsOf(image.root, image.row)
      const chosenHere = image.row.patches.filter(
        (p) => boards[p.id]?.chosen[String(from)] !== undefined,
      )
      let brought = 0
      for (const { id: patch, title, over } of [...image.row.patches].sort(
        (a, b) => depth(a.id) - depth(b.id),
      )) {
        if (chosenHere.some((p) => p.id === patch)) {
          job.step = { kind: 'patch', patch: ++brought, of: chosenHere.length }
        }
        const copy = await carryPatch(image, patch, from, added.n, copies, tune.area, job)
        if (!copy) continue
        copies.set(patch, copy)
        patches++
        carriedPatches.push(copy)
        const problem = await makeCarried(image, copy, added.n)
        if (!problem) continue
        // One that lies on a failed one failed because of it, so that one is named.
        const cause = (over !== undefined && failed.get(over)) || { title, problem }
        failed.set(patch, cause)
        // Only one the game would show stops the use: one set aside can be made again later.
        if (copy.inGame && !(await setAsideOn(image, added.n)).includes(patch)) {
          await takeBack(image, carriedPatches, added.n)
          const why = cause.problem.replace(/\.$/, '')
          return {
            ok: false,
            message: `The patch "${cause.title}" could not be made on the fine-tuned picture: ${why}.`,
          }
        }
      }
    }
    job.step = { kind: 'size' }
    const chosen = await takes.choose(projectFile, id, added.n)
    if (!chosen || !chosen.ok) {
      // The take is not left behind: the fine-tunes stay, and pressing again makes it once more.
      // The patch takes copied for it go too; its named-area boxes stay on the dropped take, as those of any dropped take do.
      await takeBack(image, carriedPatches, added.n)
      return chosen
    }
    job.chosen = true
    release(job)
    await clear(image)
    // What the new take is behind by is read again: it carries the old take's words and styles, or those accepted for it.
    const now = await resolve(projectFile, id)
    const behind = now && !('ok' in now) ? now.row.reasons : []
    const behindChanges = now && !('ok' in now) ? now.row.changes : []
    const actStyleChange = now && !('ok' in now) ? now.row.actStyleChange : null
    const actName = now && !('ok' in now) ? now.actName : ''
    const actStyleNames = now && !('ok' in now) ? now.actStyleNames : null
    const done = { ok: true as const, take: added.n, from, carried: { areas, patches } }
    /** Keeps the answer for a page that did not ask, and gives it. */
    const answered = (answer: Extract<UseFineTuneAnswer, { ok: true }>) => {
      uses.used.set(keyOf(projectFile, id), {
        id: job.id,
        answer,
        from: from === null ? 'game' : `take-${from}`,
      })
      return answer
    }
    if (!accept || !acceptableReasons(behind)) {
      return answered({
        ...done,
        behind,
        behindChanges,
        actStyleChange,
        actName,
        actStyleNames,
        accepted: false,
      })
    }
    const counted = await takes.accept(projectFile, id)
    if (counted && counted.ok)
      return answered({
        ...done,
        behind,
        behindChanges,
        actStyleChange,
        actName,
        actStyleNames,
        accepted: true,
      })
    const acceptFailed =
      counted && 'message' in counted ? counted.message : 'It could not be saved.'
    return answered({
      ...done,
      behind,
      behindChanges,
      actStyleChange,
      actName,
      actStyleNames,
      accepted: false,
      acceptFailed,
    })
  }
}
