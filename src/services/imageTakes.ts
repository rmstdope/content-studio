import { NOT_YET_HEADING } from '../core/pcImages'
import {
  LAYOUT_NEEDS_IMAGE,
  LIKE_COMMAND_MISSING,
  LIKE_MODEL,
  LIKE_MODEL_MISSING,
  likeNotReadOff,
  promptWithLikePicture,
  wordsOnlyRefusal,
  type LikeWay,
} from '../core/imageMakeLike'
import type { LikeSeen, LikeTake, PatchLike, PatchLikeRef } from '../core/imagePatchLike'
import { createImageLike } from './imageLike'
import { chosenOf } from '../core/lockRead'
import { rm } from 'node:fs/promises'
import { defaultPlace, samePlace } from '../core/imagePlaces'
import {
  forgetWrittenOver,
  movePictures,
  reasonAt,
  removeSaved,
  writeAt,
  type Move,
} from './imageRelocate'
import { mayTouch, shaAt, shaOf } from './placeDisk'
import { timeKeyOfTake } from '../core/takeTimes'
import { recordTakeTime, takeFigures } from './takeTimes'
import { basename, dirname, join } from 'node:path'
import {
  DEFAULT_IMAGE_MODEL,
  IMAGE_MODEL_IDS,
  defaultTakeModel,
  imageByMflux,
  imageModel,
  type ImageModelId,
  type ImageModelState,
} from '../core/imageModels'
import { planImagesMakeAll, TAKES_EACH } from '../core/imagesMakeAll'
import { bringToLook, cropPixels, isCropped } from '../core/imagePixels'
import {
  START_FIT,
  edgeColour,
  fitLayout,
  fittedPicture,
  leavesAsItIs,
  type CopyFit,
} from '../core/imageFit'
import { cutKey, isCutKey } from '../core/imageLook'
import { trimOf } from '../core/wornEdges'
import { keyOnBase, lookForRim, rimOfTake } from './wornTrim'
import {
  ImageBoardSchema,
  ImageManifestSchema,
  countedFrom,
  keepAccept,
  noteInGame,
  madeBeforeAccept,
  takeIsEarlier,
  takeSize,
  type ImageBoard,
  type ImageBoardTake,
  type ImageFailedView,
  type ImageMakingSummary,
  type ImageMakingView,
  type ImageManifest,
  type ImageNotices,
  type ImageTakesView,
  type LookRunView,
  type ImageTakeView,
  type MakeLikeTake,
} from '../core/imageTakes'
import {
  choiceUnreadText,
  noPictureText,
  notChosenText,
  takeIsChosenText,
} from '../core/pictureStanding'
import { dropFromChains } from '../core/takeChains'
import {
  ImageLockSchema,
  acceptableReasons,
  areaFractions,
  areaFractionsOn,
  withAreas,
  withEffects,
  effectsForGame,
  effectsNow,
  withZoom,
  zoomForGame,
  formatImageLock,
  gameClipName,
  isJpegPicture,
  listedClipName,
  outOfDateReasons,
  sizeOfPicture,
  type ChosenEntry,
  type ImageLock,
  type ImageReason,
  type ImageRow,
  type ImageManifestEntry,
  type ManifestPatch,
} from '../core/images'
import { resolveInRoot } from '../core/paths'
import { IMAGES_LOCK_FILE, type Problem } from '../core/project'
import { unshownPatches, type PatchBoard } from '../core/imagePatches'
import {
  assertFolderReadable,
  assertReadable,
  readResource,
  WriteRefused,
  refusalAnswer,
  writeOrRefuse,
  writeTogether,
  unread as unreadFile,
} from './files'
import { freeGpu, gpuQueue } from './gpu'
import {
  IMAGE_BOARD_DIR,
  IMAGE_TAKES_DIR,
  readImages,
  readStyleLook,
  readImageEdits,
  takeSizeOf,
} from './imageLists'
import { assertPictureReadable, chosenPicture } from './chosenPicture'
import { adoptImageAreas } from './imageEdits'
import { createImageHealth, type ImageHealthStore } from './imageHealth'
import { CardError, downloadOf, ImageToolError, makeImageTake, type ImageGenerator } from './images'
import {
  patchesInGame,
  changePatchBoard,
  clipOnDisk,
  patchEngineId,
  patchGameOf,
  removePatchClips,
  removeUnlistedClips,
  renderPatchGame,
  boardsOf,
  lostPicture,
  shownNow,
} from './imagePatchGame'
import { enlargeFor, gameStanding, type Upscaler } from './upscaler'
import { layOnPicture } from './imageOverlay'
import { decodePng, readablePng, encodePng, pngSize } from './png'
import { choices, sorted } from './musicClips'
import { takeOut } from './takeOut'
import { gameFilePath } from './musicLists'
import { asNamed, gameJpeg } from './jpeg'
import { isSafeId } from './musicTakes'
import { createSerial, type Serial } from './serial'
import { createTakeChecks } from './takeChecks'
import type { TakeChecker } from './takeChecker'
import { findsOf, type CheckView } from '../core/takeChecks'
import {
  createTakeEngine,
  describeFailure,
  whileRendering,
  type BoardAccess,
  type TakeEntry,
} from './takeEngine'
import { leaveLookQueue, queuedForLook, queueForLook } from './lookQueue'
import { startRecut } from './recuts'
import { openProject, type ProjectFailure } from './workspace'

export { IMAGE_BOARD_DIR, IMAGE_TAKES_DIR, describeFailure }

/** The refusal for boxes that could not be moved onto a take: the edits file's own message. */
function notAdopted(
  answer: { ok: false } & ({ problems: Problem[] } | { file: string; problems: Problem[] }),
) {
  return {
    ok: false as const,
    message: `The named areas could not be kept: ${answer.problems[0]?.message ?? 'the images edits cannot be used'}.`,
  }
}

/** What a change to takes answered: done, refused with a reason, or a file that cannot be used. */
export type ImageTakesAnswer = { ok: true } | { ok: false; message: string } | ProjectFailure | null

/** What laying on the chosen pictures answered: how many were written, or why not. */
export type LayOnAnswer =
  { ok: true; laid: number } | { ok: false; message: string } | ProjectFailure | null

/** An image's takes as the page shows them, a project failure, or null for an image the project does not list. */
export type ImageTakesResult = ImageTakesView | ProjectFailure | null

/** What to make: this many new takes, or the failed take with this number again. */
export type ImageMakeRequest =
  { count: number; model?: ImageModelId; like?: string; same?: LikeWay } | { retry: number }

/** A take waiting, being made, or failed, until it is made. */
interface Entry extends TakeEntry {
  /** The model it is made with. */
  model: ImageModelId
  /** The image and take it is made to look like, and that take's picture as it was when asked. */
  like?: MakeLikeTake | undefined
  likeBytes?: Uint8Array | undefined
}

/** A fine-tuned take to add to an image's board. */
export interface AddedTake {
  png: Uint8Array
  /** The `--model` name of the model that edited it. */
  model: string
  seed: number
  /** The words of the fine-tune. */
  words: string
  /** The take it was fine-tuned from; null for the game's own image. */
  from: number | null
  /** The image and take it was made to look like. */
  like?: LikeTake
}

/** What "Move N pictures" answered: how many moved, and those kept by a file in their new place. */
export type MoveAllAnswer =
  | { ok: true; moved: number; blocked: { title: string; file: string; holder?: string }[] }
  | { ok: false; message: string }
  | ProjectFailure
  | null

/** What the takes of an image are made of. */
export interface ImageTakes {
  /** The image's board and the takes being made. */
  view(projectFile: string, id: string): Promise<ImageTakesResult>
  /** Queues takes on the GPU queue and returns at once; they are made one at a time. */
  make(projectFile: string, id: string, request: ImageMakeRequest): Promise<ImageTakesAnswer>
  /**
   * How the image that takes of this one are to look like stands now; `title` is what it was called
   * when picked. A failure while the images lock cannot be read; null for an image not listed, or
   * asked to look like itself.
   */
  likeNow(
    projectFile: string,
    id: string,
    ref: PatchLikeRef,
  ): Promise<PatchLike | ProjectFailure | null>
  /** Stops the image's takes: the one being made ends and is discarded, the waiting ones never start. */
  stop(
    projectFile: string,
    id: string,
  ): Promise<{ ok: true; stopped: number } | ProjectFailure | null>
  /**
   * Adds a take that was not made from the prompt, a fine-tune: its picture as the next number
   * and the board entry, made from the same words and style as the take it was fine-tuned from
   * (the image's own now when that is the game's own image). Null for an image not listed.
   * The take is marked as being brought to the look; the caller ends that with `release` once it
   * has chosen it or given it up.
   */
  addTake(
    projectFile: string,
    id: string,
    made: AddedTake,
  ): Promise<{ ok: true; n: number } | ProjectFailure | null>
  /** Takes off the mark `addTake` put on take `n`. */
  release(projectFile: string, id: string, n: number): void
  /**
   * Adds the picture of another image's chosen take as this image's next take, not chosen: no
   * model runs, and the source, its patches and areas are untouched. The copy is then brought to
   * this image's look. Null for an image not listed; refused for the image itself, a source with
   * no chosen take, or a picture that is gone. `fit` is how the picture is fitted to this image's
   * shape, the middle cropped to fill without one; the new take's picture holds it as fitted.
   */
  copyFrom(
    projectFile: string,
    id: string,
    sourceId: string,
    fit?: CopyFit,
  ): Promise<{ ok: true; n: number } | { ok: false; message: string } | ProjectFailure | null>
  /**
   * Makes a take the image the game uses: its picture, the manifest entry, then the lock. A list of
   * no act's picture goes to its own place; `replace` is the user's yes to replacing a file there
   * that the studio did not save.
   */
  choose(projectFile: string, id: string, n: number, replace?: boolean): Promise<ImageTakesAnswer>
  /**
   * Puts a chosen picture of a list of no act where the game wants it: moves it from its old place,
   * or saves the same take again when the file is gone. `replace` as for `choose`.
   */
  place(projectFile: string, id: string, replace?: boolean): Promise<ImageTakesAnswer>
  /**
   * Moves every chosen picture of a list of no act that is in an old place; those whose new place
   * holds a file the studio did not save stay, and are named. Null for no such list.
   */
  moveAll(projectFile: string, listId: string): Promise<MoveAllAnswer>
  /**
   * Keeps (`kept`) or cuts off the worn edges of a take: the game's version is made again, the
   * board says which, and the game gets it when the take is the chosen one. The take stays as it
   * was when its picture is missing or the game cannot be changed.
   */
  setEdges(projectFile: string, id: string, n: number, kept: boolean): Promise<ImageTakesAnswer>
  /** Takes the chosen take back: the manifest entry, the picture, then the lock entry; the take stays. */
  unchoose(projectFile: string, id: string): Promise<ImageTakesAnswer>
  /**
   * Accepts changed words or style: the chosen take counts as made from the image's words and
   * style now, and the image is up to date with the same picture. A changed size is refused: bringing the image to the game's look settles it.
   */
  accept(projectFile: string, id: string): Promise<ImageTakesAnswer>
  /**
   * Undoes `accept`: the chosen take counts as made from the words and style it was made from
   * again, so the image is out of date as it was. Refused when it already is.
   */
  unaccept(projectFile: string, id: string): Promise<ImageTakesAnswer>
  /** What the image is out of date for now (empty when nothing is); null when it cannot be read. */
  behind(projectFile: string, id: string): Promise<ImageReason[] | null>
  /** Takes a take off the board and deletes its picture; the chosen take stays. */
  drop(projectFile: string, id: string, n: number): Promise<ImageTakesAnswer>
  /** Brings every image and take with an old look to the game's look now, from the model's stored pictures. */
  bringAll(projectFile: string): Promise<ImageTakesAnswer>
  /**
   * Writes the chosen take of every picture that can be written again with what is laid on it
   * (a lettering that has arrived, a changed ask) and, with `old`, of those carrying a lettering
   * that has since changed; `act` keeps it to one act's pictures. Says how many were written.
   */
  layOn(
    projectFile: string,
    options: { act?: string | undefined; old: boolean },
  ): Promise<LayOnAnswer>
  /** The run that brings pictures to a new look, as the page polls it; null when none is to be shown. */
  lookRun(projectFile: string): LookRunView | null
  /**
   * The notices above an act's images as the disk is now, with the run; null when the project
   * cannot be read or has no images.
   */
  notices(projectFile: string): Promise<ImageNotices | null>
  /** Records that a take has been shown on the right once. */
  markSeen(projectFile: string, id: string, n: number): Promise<ImageTakesAnswer>
  /** Says the marks of the check are not a problem for a take (`wave`), or takes that back (`waved: false`). */
  wave(projectFile: string, id: string, n: number, waved: boolean): Promise<ImageTakesAnswer>
  /** Checks a take whose check failed again, before the takes waiting. */
  checkAgain(projectFile: string, id: string, n: number): Promise<ImageTakesAnswer>
  /** What is being made in the project, by image, for the lists' status. */
  making(projectFile: string): Promise<Record<string, ImageMakingSummary>>
  /** Setup's image model, each model's state, and whether images can be made at all. */
  modelState(projectFile: string): Promise<ImageModelStateResult>
  /**
   * Makes four takes for every image of the act with no chosen take that is not making takes, on
   * Setup's model (the other when that is unusable). Nothing is made when any image is refused;
   * null for an act the project does not list.
   */
  makeAll(projectFile: string, actId: string): Promise<ImageMakeAllAnswer>
  /** The latest press on the act, kept until Close, a hand start or a new press; null when none. */
  batch(projectFile: string, actId: string): Promise<ImagesBatch | null>
  /** Forgets the act's finished press (Close); one that still runs is not forgotten. */
  closeBatch(projectFile: string, actId: string): Promise<{ ok: true }>
  /** Stops the takes waiting or being made of every image in the act (how many); null for an act not listed. */
  stopAll(
    projectFile: string,
    actId: string,
  ): Promise<{ ok: true; stopped: number } | ProjectFailure | null>
  /**
   * A take's game version: its path, or the bytes the game would get when something is laid on it
   * (as-325c) or the picture is a JPEG (as-lnbi). Null for an image not listed, a bad number or a
   * take not brought.
   */
  gameFile(
    projectFile: string,
    id: string,
    name: string,
  ): Promise<string | Uint8Array | Blob | null>
  /** The path of a take's picture, or null for an image not listed or a name that is not a take's number. */
  takeFile(projectFile: string, id: string, name: string): Promise<string | null>
  /** The size of a take's own picture and the colour of its edges; null when it cannot be read. */
  measureTake(
    projectFile: string,
    id: string,
    name: string,
  ): Promise<{ width: number; height: number; edge: string } | null>
  /** The picture the game shows now: the chosen one, else the game's own file, else null. */
  currentFile(projectFile: string, id: string): Promise<string | null>
  /** The file the studio did not save that is where a picture is to be saved; null when none is. */
  inTheWayFile(projectFile: string, id: string): Promise<string | null>
}

/**
 * What one press of Make takes on an act remembers: how many takes the server queued, for which
 * images, and for each of those how many of its takes had failed and been stopped before the
 * press; `running` while any of them still has a take waiting or being made.
 */
export interface ImagesBatch {
  total: number
  images: string[]
  failedBefore: Record<string, number>
  stoppedBefore: Record<string, number>
  running: boolean
}

/** A press as the studio keeps it: `members` are all the act's images, whose hand starts end it. */
interface StoredBatch extends Omit<ImagesBatch, 'running'> {
  members: string[]
}

/** What a press on an act answered: the images and takes it queued, or why nothing was made. */
export type ImageMakeAllAnswer =
  | { ok: true; images: string[]; takes: number }
  | { ok: false; message: string }
  | ProjectFailure
  | null

/** Setup's image model and the state of each, as the Images pages need them to plan a press. */
export type ImageModelStateResult =
  | {
      ok: true
      main: ImageModelId
      ready: boolean
      states: Record<ImageModelId, ImageModelState>
      /** Why takes can't be made, where the usual sentence does not say (a PC). */
      why?: string
    }
  | ProjectFailure

/** A take view's `check` entry, left out when there is none. */
const checkField = (check: CheckView | undefined) => (check ? { check } : {})

/** A take's picture, relative to the project root. */
const pictureOf = (id: string, n: number) => `${IMAGE_TAKES_DIR}/${id}/${n}.png`

/**
 * A take whose picture has borders of a copy, or comes from one that has: borders are part of it,
 * so it is noted as having nothing to cut and they are never taken for worn edges.
 */
const KEPT_BORDERS = { bordered: true, trim: null } as const

/** The answer to asking for a model whose weights are not on this computer. */
const notHere = (model: ImageModelId): { ok: false; message: string } => ({
  ok: false,
  message: `${imageModel(model).name} is not on this computer. Setup says how to download it.`,
})

/** A take's game version, relative to the project root: the model's picture brought to the look. */
const gameOf = (id: string, n: number) => `${IMAGE_TAKES_DIR}/${id}/${n}.game.png`

/** A picture's file among the game's others as the manifest lists it (as-lnbi). */
const listedPlace = (clips: string, id: string, entry: { file?: unknown } | undefined) =>
  defaultPlace(clips, id, entry?.file === `${id}.jpg`)

/**
 * The takes of the game's images: made by `generator` on the GPU `queue` (shared with music and
 * Whisper), and kept on a board per image in `content-studio/cache/images/<id>.json`, the pictures in
 * `content-studio/cache/image-takes/<id>/<n>.png`. Takes waiting, being made and failed are kept in memory
 * per image, for the page to poll; a take made is a file and a board entry. Choosing writes the
 * game's picture, manifest entry and lock entry.
 */
export function createImageTakes({
  generator,
  upscaler,
  queue = gpuQueue(),
  free = freeGpu,
  now = Date.now,
  newSeed = () => Math.floor(Math.random() * 2 ** 31),
  health = createImageHealth(),
  upscalerDir,
  checker,
}: {
  generator: ImageGenerator
  /** Makes a take smaller than the listed size larger on its way to the game. */
  upscaler: Upscaler
  queue?: Serial
  /** Frees the GPU of the other workers before a take (tests). */
  free?: () => void | Promise<void>
  now?: () => number
  newSeed?: () => number
  /** Where the models whose last take failed are remembered (tests). */
  health?: ImageHealthStore
  /** The folder of the upscaler's weights (tests). */
  upscalerDir?: string
  /** Looks at every take after it is made; none, and takes are not checked. */
  checker?: TakeChecker
}): ImageTakes {
  const shared = globalThis as {
    contentStudioImageBoards?: Serial
    contentStudioLookRuns?: Map<string, LookRunView>
    contentStudioImageStopped?: Map<string, number>
    contentStudioImageBatches?: Map<string, StoredBatch>
  }
  const lookRuns = (shared.contentStudioLookRuns ??= new Map())
  /** How many takes of each image were stopped since the studio started (`<image key>`). */
  const stoppedCount = (shared.contentStudioImageStopped ??= new Map())
  // The latest press of each act (`<project file>\0<act id>`), so every tab shows its summary.
  const batches = (shared.contentStudioImageBatches ??= new Map())
  // Set while Make all starts its own takes, which are not hand starts.
  let pressing = false
  // The entries are kept under the engine's slot on `globalThis`, so a `--dev` reload keeps them.
  const engine = createTakeEngine<Entry, ImageBoard>({
    slot: 'contentStudioImageTakes',
    boards: (shared.contentStudioImageBoards ??= createSerial()),
    now,
  })
  const { entriesOf } = engine
  /** The images takes are to look like, as they stand now. */
  const looks = createImageLike()

  /** The checks of the takes: what a take is checked against, and where the findings are kept. */
  const checks = createTakeChecks({
    checker,
    queue,
    look: (source: { png: Uint8Array; words: string }) => checker!.check(source.png, source.words),
    async load(projectFile, id, n) {
      const found = await resolve(projectFile, id)
      if (!found || !('row' in found)) return null
      const board = await readBoard(found)
      if ('ok' in board) return null
      const take = board.takes.find((t) => t.n === n)
      if (!take || take.check) return null
      const file = Bun.file(resolveInRoot(found.root, pictureOf(id, n)))
      if (!(await file.exists())) return null
      return { png: new Uint8Array(await file.arrayBuffer()), words: take.madeFrom.words }
    },
    async save(projectFile, id, n, finding, { words }) {
      const found = await resolve(projectFile, id)
      if (!found || !('row' in found)) return
      await changeBoard(found, (board) => {
        const take = board.takes.find((t) => t.n === n)
        if (take) take.check = { found: finding, words }
      })
    },
  })

  /** Whether the game's version of a take has its worn edges cut off, a frame with them. */
  const frameIsCut = (take: ImageBoardTake) => take.look !== undefined && isCutKey(take.look)

  /**
   * Where a take's check stands, for its view; none while takes can't be checked (`off`). A take
   * with no result and no place on the list yet (made before the check existed) is put on it,
   * unless it waits for the NVIDIA card (`cardGone`).
   */
  function checkOf(
    projectFile: string,
    id: string,
    take: ImageBoardTake,
    off: boolean,
    cardGone: boolean,
  ): CheckView | undefined {
    if (take.check) {
      const cut = frameIsCut(take)
      // A wave given while the frame was not on screen does not cover the frame once it is back.
      const unseen = take.wavedUnframed === true && take.check.found.frame === true && !cut
      return {
        state: 'found',
        finds: findsOf(take.check.found, cut),
        waved: take.waved === true && !unseen,
      }
    }
    if (off) return undefined
    let standing = checks.standing(projectFile, id, take.n)
    // A check that has failed stays failed; every other take without a result waits for the card.
    if (cardGone && (standing === null || typeof standing === 'string')) return { state: 'no-card' }
    if (standing === null) {
      checks.schedule(projectFile, id, take.n, false)
      standing = 'waiting'
    }
    return typeof standing === 'object'
      ? { state: 'failed', message: standing.failed }
      : { state: standing }
  }

  /** Whether any take of the press is still waiting or being made. */
  const pressRunning = (projectFile: string, press: StoredBatch) =>
    press.images.some((id) => entriesOf(projectFile, id).some((entry) => entry.state !== 'failed'))

  async function resolve(projectFile: string, id: string, entry?: ChosenEntry) {
    if (!isSafeId(id)) return null
    const opened = await openProject(projectFile)
    if (!opened.ok) return opened
    const { project } = opened
    const root = dirname(projectFile)
    if (!project.images) return null
    const summary = await readImages(root, project, [], undefined, entry && { id, entry })
    const act = summary?.acts.find((a) => a.rows.some((r) => r.id === id))
    const row = act?.rows.find((r) => r.id === id)
    if (!act || !row) return null
    const style = await readStyleLook(root)
    return {
      projectFile,
      look: style.look,
      root,
      id,
      config: project.images,
      row,
      /** The images of the game, for those takes are to look like. */
      others: new Map(summary!.acts.flatMap((act) => act.rows).map((r) => [r.id, r])),
      /** The ids the game's lists hold now. */
      listed: new Set(summary!.acts.flatMap((act) => act.rows.map((r) => r.id))),
      /** What the game calls an image, by its id. */
      titleOf: (other: string) =>
        summary!.acts.flatMap((act) => act.rows).find((r) => r.id === other)?.title ?? other,
      key: `${projectFile}\0${id}`,
      board: `${IMAGE_BOARD_DIR}/${id}.json`,
    }
  }
  type Found = Exclude<Awaited<ReturnType<typeof resolve>>, ProjectFailure | null>

  /** Where the game’s own copy of an image’s chosen take is, or null when it is gone. */
  const clipOf = (found: Found) =>
    clipOnDisk(found.root, found.config.clips, found.config.manifest, found.row)

  /**
   * The picture that takes asked to look like `ref` are painted from, read now; or why there is
   * none, so that nothing is made from the words alone instead.
   */
  async function lookingAt(found: Found, ref: PatchLikeRef, layout: boolean) {
    // Starting from a picture is the model's own command; only giving it one needs the edit command.
    if (!layout && generator.canEdit && !(await generator.canEdit('klein'))) {
      return { message: LIKE_COMMAND_MISSING }
    }
    const title = found.others.get(ref.image)?.title ?? ref.title
    const seen = await looks.lookingAt(found, ref, likeNotReadOff(title))
    if ('message' in seen || !layout) return seen
    return { ...seen, like: { ...seen.like, layout: true as const } }
  }

  /** Notes `n` takes of an image as stopped, for the summary of a press. */
  function countStopped(projectFile: string, id: string, n: number): void {
    const key = `${projectFile}\0${id}`
    stoppedCount.set(key, (stoppedCount.get(key) ?? 0) + n)
  }

  /** Whether this computer makes takes with the model at all. */
  const runs = (model: ImageModelId) => generator.runs?.(model) ?? true

  /** Every image model, and whether this computer has its weights. */
  async function installedModels() {
    return Promise.all(
      IMAGE_MODEL_IDS.map(async (id) => {
        const download = await downloadOf(generator, id)
        return { id, installed: download === 'whole', download }
      }),
    )
  }

  /** What a take was made to look like, marked when that image has another take in the game now. */
  function seenNow(found: Found, like: MakeLikeTake): LikeSeen {
    const chosen = found.others.get(like.image)?.chosen
    const now = chosen?.known ? chosen.take : null
    return now !== null && now !== like.take ? { ...like, earlier: true } : like
  }

  /** How an image a failed take was to look like stands now; one that cannot be read is unknown. */
  async function standingOf(found: Found, like: MakeLikeTake) {
    const ref = { image: like.image, title: like.title }
    const now: PatchLike = await looks
      .likeOf(found, ref)
      .catch(() => ({ ...ref, state: 'unknown', take: null }))
    return like.layout ? { ...now, layout: like.layout } : now
  }

  /** Every image model's download and whether its last take failed. */
  async function modelStates(projectFile: string) {
    const failures = await health.read(projectFile)
    const states = {} as Record<ImageModelId, ImageModelState>
    for (const m of await installedModels())
      // A model this computer can't run is as good as not there when one is picked.
      states[m.id] = runs(m.id)
        ? { download: m.download, failed: Boolean(failures[m.id]) }
        : { download: 'absent', failed: false, cannotRun: true }
    return states
  }

  async function readBoard(found: Found): Promise<ImageBoard | ProjectFailure> {
    const problems: Problem[] = []
    const board = await readResource(found.root, found.board, ImageBoardSchema, problems)
    if (board === 'missing') return { next: 1, takes: [] }
    if (board === 'invalid') return { ok: false, file: found.board, problems }
    return board
  }

  /** An image's board: read with its problems, written through the refusal. */
  const accessOf = (found: Found): BoardAccess<ImageBoard> => ({
    read: () => readBoard(found),
    write: (text) => writeOrRefuse(found.root, found.board, text),
  })

  /**
   * Keeps on the take the lock's entry names, before the entry is replaced or removed, what the
   * entry counts it as made from (so an accept comes back with its take) and that it was in the
   * game (so Make goes on showing it). The refusal when an accept cannot be kept, so the entry
   * stays; null when there is nothing in the way (a note alone never is: `saveNote`).
   */
  async function saveAccept(
    found: Found,
    board: ImageBoard,
    chosen: ChosenEntry | undefined,
  ): Promise<{ ok: false; message: string } | null> {
    const kept = keepAccept(board, chosen)
    const noted = noteInGame(board.takes, chosen?.take)
    if (!kept) {
      if (noted) await saveNote(found, board)
      return null
    }
    return writeOrRefuse(found.root, found.board, `${JSON.stringify(board, null, 2)}\n`).then(
      () => null,
      refusalAnswer('keeping the accept on its take failed', (sentence) => `${sentence}.`),
    )
  }

  /**
   * Saves a board whose only news is which take was last in the game. That is the cache's own
   * memory, never a reason to refuse or fail a change to the game, so a failure is only logged.
   */
  async function saveNote(found: Found, board: ImageBoard): Promise<void> {
    await writeOrRefuse(found.root, found.board, `${JSON.stringify(board, null, 2)}\n`).catch(
      (error: unknown) => console.error('noting the take last in the game failed', error),
    )
  }

  function changeBoard<T>(
    found: Found,
    change: (board: ImageBoard) => T | Promise<T>,
  ): Promise<T | ProjectFailure> {
    return engine.changeBoard(found.projectFile, found.id, accessOf(found), change)
  }

  /** The lock as it is: empty if there is none; null (with the problems added) if broken. */
  async function lockNow(
    found: Pick<Found, 'root'>,
    problems: Problem[],
  ): Promise<ImageLock | null> {
    const read = await readResource(found.root, IMAGES_LOCK_FILE, ImageLockSchema, problems)
    return read === 'invalid' ? null : read === 'missing' ? {} : read
  }

  async function manifestNow(
    found: Pick<Found, 'root' | 'config'>,
    problems: Problem[],
  ): Promise<ImageManifest | null> {
    const read = await readResource(
      found.root,
      found.config.manifest,
      ImageManifestSchema,
      problems,
    )
    return read === 'invalid' ? null : read === 'missing' ? {} : read
  }

  /** What a take is expected to take (seconds), as timed on this computer. */
  const secondsFor = async (projectFile: string) => {
    const figures = await takeFigures(projectFile, generator.startingSeconds)
    return (take: Pick<Entry, 'model' | 'like'>) =>
      figures[timeKeyOfTake(take.model, take.like)].seconds
  }

  /** An image's effects as they read through `take`, the one the game is about to show. */
  async function effectsThrough(
    root: string,
    row: Found['row'],
    take: number | undefined,
    inGame: ChosenEntry | undefined,
  ) {
    const size = take === undefined ? undefined : await takeSizeOf(root, row.id, take, inGame)
    if (!size) return row.effects
    const { edits } = await readImageEdits(root)
    return effectsNow(edits.images[row.id]?.effects ?? {}, row, size, size.madeFor)
  }

  /** The image whose chosen picture is saved as `file`, when it is not `id`'s own. */
  const holderOf = (lock: ImageLock, id: string, file: string, listed: ReadonlySet<string>) =>
    Object.entries(lock).find(
      ([other, entry]) =>
        other !== id && listed.has(other) && entry.saved && samePlace(entry.saved.file, file),
    )?.[0]

  const moveOf = (clips: string, row: ImageRow, from: string, to: string): Move => ({
    id: row.id,
    title: row.title,
    width: row.width,
    height: row.height,
    from,
    to,
    home: defaultPlace(clips, row.id, isJpegPicture(row)),
  })

  /**
   * Why a list of no act's picture cannot be written to its place now: the game's list is wrong,
   * another chosen picture is still there (`failing` words it), or a file the studio did not save
   * is there and the user has not said to replace it. Null when it can.
   */
  async function placeRefusal(found: Found, replace: boolean, failing: string) {
    const { file, problem, occupied } = found.row.place!
    if (problem) return { ok: false as const, message: problem }
    const lock = await lockNow(found, [])
    const holder = lock && holderOf(lock, found.id, file, found.listed)
    if (holder) {
      return {
        ok: false as const,
        message: `${failing} ${file}: ${found.titleOf(holder)}’s picture is still there. Move it first. Nothing was changed.`,
      }
    }
    if (occupied && !replace) {
      return {
        ok: false as const,
        message: `${file} was not saved by the studio. Nothing was changed.`,
      }
    }
    return null
  }

  /** A take's picture on its way to the game, with the take it is of and the board that is on. */
  interface Picture {
    png: Uint8Array
    board: ImageBoard
    take: ImageBoardTake
  }

  /**
   * Makes the game show `picture` for the image: its patches first, then the picture in the clips
   * folder, the manifest entry (the listed size) and last the lock entry. This is the one way a
   * take's picture gets there, so the patches are brought here and no caller can leave them off
   * their things (as-6qbm): those painted on the take, when its picture is in the look of now (an
   * old-look one keeps the patches it has: a new look is Bring all's). One the game would get that
   * cannot be made refuses the picture. `null` writes the listing again with no picture.
   *
   * The caller holds the image's board's turn.
   *
   * `entry` makes the lock's chosen entry from the previous one, or returns null when there is
   * nothing to change. Nothing but the patches and the take's note on the board is written when the
   * manifest or the lock cannot be read; a caller that refuses then puts those back (`takeAsItIs`).
   */
  async function publish(
    found: Found,
    picture: Picture | null,
    entry: (previous: ChosenEntry | undefined) => ChosenEntry | null,
    /**
     * For a list of no act's picture: `moving` writes it where the game wants it, not where it is
     * now; `said` words a refused write.
     */
    place: {
      moving?: boolean
      /** The user has agreed that the file there is replaced. */
      replacing?: boolean
      said?: (target: string, reason: string) => string
      /** Words the refusal of a picture whose patch cannot be made. */
      patchesSaid?: (why: string) => string
      /**
       * Bring all's: every take's patches are brought, not only those going to the game, and one
       * that cannot be made is answered beside the picture going in, not instead of it.
       */
      everyPatch?: boolean
    } = {},
  ): Promise<{ ok: true; patchFailure: string | null } | { ok: false; message: string }> {
    const { id } = found
    // Read in the board's turn: a take chosen while this one waited for it is the one in the game.
    const inTheGame = (await lockNow(found, []))?.[id]?.take
    const key = found.row.look.key
    let patchFailure: string | null = null
    if (picture) await noteOnBoard(found, picture)
    if (key && place.everyPatch) {
      patchFailure = await bringPatches(found, key, inTheGame)
    } else if (key && picture && picture.take.look === takeKey(key, picture.take)) {
      const { n } = picture.take
      const failure = await bringPatches(found, key, inTheGame, n, n).catch(
        // A patch's board that cannot be written.
        refusalAnswer('bringing the patches to the look failed', (sentence) => sentence),
      )
      if (failure !== null) {
        const raw = typeof failure === 'string' ? failure : failure.message
        const why = raw === 'missing' ? "the take's picture is missing" : raw
        const said = place.patchesSaid ?? ((reason) => `${reason}.`)
        return { ok: false, message: said(why.replace(/\.$/, '')) }
      }
    }
    const png = picture?.png ?? null
    const answer = await choices().run(`image-choice\0${found.projectFile}`, async () => {
      const problems: Problem[] = []
      const manifest = await manifestNow(found, problems)
      const lock = await lockNow(found, problems)
      if (!manifest || !lock) {
        const which = !manifest ? 'manifest' : 'lock'
        return {
          ok: false as const,
          message: unreadFile(choiceUnreadText(found.row, id, which), problems),
        }
      }
      const entered = entry(lock[id])
      if (!entered && !manifest[id]) return { ok: true as const }
      // Where the picture is now, from the files read in this turn, and where it goes.
      const saved =
        lock[id]?.saved?.file ??
        (manifest[id] ? listedPlace(found.config.clips, id, manifest[id]) : null)
      const own = found.row.place
      const target = !own
        ? defaultPlace(found.config.clips, id, isJpegPicture(found.row))
        : place.moving || saved === null
          ? own.file
          : saved
      const atHome =
        samePlace(target, defaultPlace(found.config.clips, id)) ||
        samePlace(target, defaultPlace(found.config.clips, id, true))
      const recorded = lock[id]?.saved
      // What the game asks to be laid on the take is laid on the picture as it is written
      // (as-325c). Without a usable lettering the choice is kept and nothing is written into the
      // game: a picture waiting for it keeps whatever it has there.
      const ask = found.row.laidOn?.ask ?? null
      // The take already in the game is written again when the game has renamed its file since.
      // One with a place of its own is moved there instead, on the person's press.
      const renamed =
        !own &&
        !entered &&
        png !== null &&
        listedClipName(manifest[id], found.row) !== gameClipName(found.row)
      const laying = (entered || renamed) && png ? await layOnPicture(found.root, ask, png) : null
      // Nothing new to choose and nothing to lay it with: the picture in the game stays.
      const laid = laying === 'waiting' && !entered ? null : laying
      if (laid === 'waiting') {
        // The game has this take already (Bring all, with the lettering gone): it keeps the
        // picture it has, and the lock goes on saying what that is.
        const has = lock[id]
        if (has && has.take === entered!.take && !has.unwritten && !place.replacing) {
          return { ok: true as const }
        }
        const there = own && place.replacing ? await shaAt(found.root, target) : null
        const { laid: _, ...waits } = entered!
        // What the studio saved before is still its file, and still recorded.
        lock[id] = {
          ...waits,
          unwritten: true,
          ...(has?.saved && { saved: has.saved }),
          ...(there !== null && { replaces: { file: target, sha: there } }),
        }
        return writeTogether(found.root, [[IMAGES_LOCK_FILE, formatImageLock(lock)]])
      }
      // A write nobody asked for (the look, the edges, the lettering) replaces only a file the
      // studio saved: anything else there is asked about, and that is a choice's.
      if (own && !place.moving && png) {
        if (own.problem && samePlace(target, own.file)) {
          return { ok: false as const, message: own.problem }
        }
        const holder = holderOf(lock, id, target, found.listed)
        if (holder) {
          return {
            ok: false as const,
            message: `${target} holds ${found.titleOf(holder)}’s picture, so it is not written over. Move it first. Nothing was changed.`,
          }
        }
      }
      // In the pictures folder a file edited by hand is written over, as an act's is.
      if (own && !place.moving && png && !atHome) {
        const sha = await shaAt(found.root, target)
        const ours = recorded && samePlace(recorded.file, target) ? recorded.sha : null
        // The yes given while the take waited holds for the file that was there then.
        const yes = lock[id]?.replaces
        const agreed = yes && samePlace(yes.file, target) ? yes.sha : null
        if (sha !== null && sha !== ours && sha !== agreed) {
          const why =
            ours === null ? 'was not saved by the studio' : 'was changed outside the studio'
          return {
            ok: false as const,
            message: `${target} ${why}, so it is not written over. Choose a take to replace it. Nothing was changed.`,
          }
        }
      }
      const kept = lock[id]
      if (!entered && kept?.unwritten) {
        return { ok: true as const }
      }
      let next = entered
      if (entered && laid) {
        const { laid: _, unwritten: _never, replaces: _agreed, ...rest } = entered
        next = { ...rest, ...(laid.laid && { laid: laid.laid }) }
      }
      // The patches the game gets are those chosen on the take the game shows: choosing another
      // take takes the others out of the list in this same save, and then out of the folder.
      const take = (next ?? lock[id])?.take
      const inGame =
        take === undefined
          ? { entries: {}, pictures: [] }
          : await patchesInGame(
              {
                root: found.root,
                clips: found.config.clips,
                manifest: found.config.manifest,
                row: found.row,
              },
              take,
              {
                // The picture written with this change, if one is: the patches take its size.
                picture: laid ? png : null,
                maker: found.look && { look: found.look, upscaler },
              },
            )
      const patches: Record<string, ManifestPatch> = inGame.entries
      // A patch the game stopped asking for stays in the list, as the image's own entry would.
      const declared = new Set(found.row.patches.map((patch) => patch.id))
      for (const [patch, listedPatch] of Object.entries(
        (manifest[id]?.patches ?? {}) as Record<string, ManifestPatch>,
      )) {
        if (!declared.has(patch)) patches[patch] = listedPatch
      }
      // A listing written again with no picture keeps naming the one that is there.
      const file = laid ? basename(target) : listedClipName(manifest[id], found.row)
      // The boxes read again in the turn: one placed since `found` was read is what the game gets.
      // Read as they will be with `next` in the lock: it says how the picture going in was cut.
      const fresh = await resolve(found.projectFile, id, next ?? undefined)
      const row = fresh && 'row' in fresh ? fresh.row : found.row
      const listed = withZoom(
        withEffects(
          withAreas(
            {
              file,
              width: found.row.width,
              height: found.row.height,
              ...(Object.keys(patches).length ? { patches } : {}),
            } satisfies ImageManifestEntry,
            take === undefined
              ? areaFractions(row.areas, row)
              : areaFractionsOn(row.areas, take, row),
          ),
          effectsForGame(await effectsThrough(found.root, row, take, next ?? lock[id])),
        ),
        zoomForGame(row.zoom),
      )
      // The patches' pictures are written again even when the entry stays (a look change).
      const writes: [string, string | Uint8Array][] = [...inGame.pictures]
      const chosen = laid ? { png: laid.png } : null
      // Only once everything is written: a failed change leaves every picture where it was.
      const write = async () => {
        const written = own
          ? await writeAt(found.root, writes, atHome ? [] : [target])
          : await writeTogether(found.root, writes)
        if (!written.ok) {
          if ('message' in written) return written
          const say = place.said ?? ((file, reason) => `${file} could not be written: ${reason}.`)
          return { ok: false as const, message: say(target, reasonAt(target, written)) }
        }
        await removeUnlistedClips(
          { root: found.root, clips: found.config.clips, row: found.row },
          patches,
        )
        // The old file goes only once the new one is written.
        if (own && chosen && saved !== null && !samePlace(saved, target)) {
          await removeSaved(found.root, saved, recorded?.sha)
        }
        return { ok: true as const }
      }
      if (!next && JSON.stringify(manifest[id]) === JSON.stringify(listed)) return write()
      const before = JSON.stringify(manifest[id])
      const allBefore = JSON.stringify(manifest)
      // The manifest lists what the game shows: a picture saved elsewhere is not among it.
      if (atHome) manifest[id] = listed
      else delete manifest[id]
      // Encoded as the file it goes to is named (as-lnbi).
      const bytes = chosen && (await asNamed(chosen.png, target))
      if (bytes) {
        writes.push([atHome ? join(found.config.clips, file) : target, bytes])
        forgetWrittenOver({ lock, manifest, clips: found.config.clips }, [target], new Set([id]))
      }
      if (atHome || before !== undefined || JSON.stringify(manifest) !== allBefore) {
        writes.push([found.config.manifest, `${JSON.stringify(sorted(manifest), null, 2)}\n`])
      }
      // A picture written again for its new name carries what was laid on it now: record that.
      const previous = renamed && bytes ? lock[id] : undefined
      let record = next
      if (previous && laid) {
        const { laid: _, unwritten: _never, ...rest } = previous
        record = { ...rest, ...(laid.laid && { laid: laid.laid }) }
      }
      if (record && bytes) {
        lock[id] = own ? { ...record, saved: { file: target, sha: shaOf(bytes) } } : record
        writes.push([IMAGES_LOCK_FILE, formatImageLock(lock)])
      }
      return write()
    })
    return answer.ok ? { ok: true, patchFailure } : answer
  }

  /**
   * Writes `board` when it says otherwise than the one on disk of how `take` is brought (its look
   * and cut): the patches and the listing read the cut from there. The caller holds the board's turn.
   */
  async function noteOnBoard(found: Found, { board, take }: Picture): Promise<void> {
    // Keyed, so a take never looked at (no `trim`) differs from one with nothing to cut (`null`).
    const how = (of: ImageBoardTake | undefined) =>
      JSON.stringify({ look: of?.look, trim: of?.trim, edges: of?.edges })
    const stored = await readBoard(found)
    if ('ok' in stored) return
    if (how(stored.takes.find((t) => t.n === take.n)) === how(take)) return
    await writeOrRefuse(found.root, found.board, `${JSON.stringify(board, null, 2)}\n`)
  }

  /**
   * The window take `n` is cut to, looking for a rim first when the take has not been looked at.
   * `own` is the take on a board the caller holds and writes itself; without it the board is
   * changed here.
   */
  async function trimFor(found: Found, n: number, own?: ImageBoardTake) {
    if (own) {
      await lookForRim(found.root, found.id, own)
      return trimOf(own)
    }
    const cut = await changeBoard(found, async (board) => {
      const take = board.takes.find((t) => t.n === n)
      if (!take) return null
      await lookForRim(found.root, found.id, take)
      return trimOf(take)
    })
    return cut && 'ok' in cut ? null : cut
  }

  /** What the game's version of `take` is brought to: the look, and with the worn edges cut off when they are. */
  const takeKey = (key: string, take: ImageBoardTake) => (trimOf(take) ? cutKey(key) : key)

  /**
   * The game's version of take `n`: the model's stored picture brought to the look, written beside
   * it. Returns the PNG, or the sentence saying why it could not be made ('missing' when the model's
   * picture is gone). It writes no board: the cut and the look are noted on `own`. A write that is
   * refused is a `WriteRefused`, which the caller answers.
   */
  async function renderGame(
    found: Found,
    n: number,
    own?: ImageBoardTake,
  ): Promise<Uint8Array | { error: string }> {
    if (!found.look) return { error: found.row.look.error ?? "The game's look cannot be used." }
    let source: Uint8Array
    try {
      source = new Uint8Array(
        await Bun.file(resolveInRoot(found.root, pictureOf(found.id, n))).arrayBuffer(),
      )
    } catch {
      return { error: 'missing' }
    }
    let png: Uint8Array
    try {
      // The worn rim is cut off first, so the game's picture is edge to edge (as-5cth).
      const cut = await trimFor(found, n, own)
      const whole = decodePng(source)
      const picture = await enlargeFor(upscaler, cut ? cropPixels(whole, cut) : whole, found.row)
      png = encodePng(bringToLook(picture, found.look, found.row))
    } catch (error) {
      return { error: describeFailure(error) }
    }
    await writeOrRefuse(found.root, gameOf(found.id, n), png)
    // Noted on the caller's take, so a picture brought anew is never taken for one in an old look.
    const key = found.row.look.key
    if (own && key) own.look = takeKey(key, own)
    return png
  }

  /** Brings a take just made to the look and notes it on the board; a take that cannot be stays as the model made it. */
  async function bringTake(found: Found, n: number): Promise<void> {
    const key = found.row.look.key
    try {
      if (!key) return
      const made = await renderGame(found, n).catch(
        refusalAnswer('bringing the take to the look failed', (sentence) => sentence),
      )
      if ('ok' in made || 'error' in made) return
      await changeBoard(found, (board) => {
        const take = board.takes.find((t) => t.n === n)
        if (take) take.look = takeKey(key, take)
      })
    } finally {
      engine.unmark(found.projectFile, found.id, n)
    }
  }

  async function run(
    found: Found,
    entry: Entry,
    request: { prompt: string; madeFrom: ImageRow['madeFrom'] },
  ): Promise<void> {
    // Set once the picture is on the board; it is brought to the look after the take's job.
    let made: number | null = null
    await engine.run(found.projectFile, found.id, entry, {
      // A take waits for the GPU as `waiting`: it is being made when the model starts.
      queued: true,
      async job(stop, began) {
        const size = takeSize(found.row, found.config.takeSize?.longSide)
        const model = imageModel(entry.model)
        // The picture to look like is a file for as long as the model has it.
        const picture = entry.likeBytes && `${IMAGE_TAKES_DIR}/${found.id}/${entry.n}-like.png`
        const generated = await makeImageTake(
          { generator, queue, free },
          {
            // For the layout the model starts from the picture, and is told the words alone.
            prompt:
              picture && !entry.like?.layout
                ? promptWithLikePicture(request.prompt)
                : request.prompt,
            ...size,
            seed: newSeed(),
            model: entry.model,
            ...(picture && {
              [entry.like?.layout ? 'startFrom' : 'editing']: resolveInRoot(found.root, picture),
            }),
          },
          stop,
          began,
          async () => {
            // What the computer installs before it can make anything is not part of a take's time.
            await generator.prepare?.(stop)
            if (picture) await writeOrRefuse(found.root, picture, entry.likeBytes!)
          },
        )
          .catch(async (error: unknown) => {
            // Only a take the model failed to make is the model's failure; saving it is not.
            if (error instanceof CardError) {
              // A card that is gone: making stops. This take says why, those waiting leave. Marked
              // decided first, so it is not among those stopped.
              if (error.kind === 'lost' && !stop.aborted) {
                entry.decided = true
                engine.stopIn(found.projectFile, (id) => countStopped(found.projectFile, id, 1))
              }
            } else if (!stop.aborted && !(error instanceof WriteRefused)) {
              const message = describeFailure(error)
              const line = error instanceof ImageToolError ? error.lastLine.trim() : ''
              await health
                .record(found.projectFile, entry.model, {
                  image: found.id,
                  take: entry.n,
                  error: line || message,
                })
                .catch(() => {})
            }
            throw error
          })
          .finally(async () => {
            if (picture) await rm(resolveInRoot(found.root, picture), { force: true })
          })
        if (stop.aborted) return
        // Timed from when the take started making, so its wait for the GPU is not counted.
        const took = entry.state === 'making' ? (now() - entry.startedAt) / 1000 : null
        const take: ImageBoardTake = {
          n: entry.n,
          seed: generated.seed,
          model: model.mflux,
          ...size,
          madeFrom: request.madeFrom,
          seen: false,
          ...(entry.like && { like: entry.like }),
        }
        // Marked before it is on the board, so the page never sees it between made and brought.
        engine.mark(found.projectFile, found.id, take.n)
        const saved = await engine.save(found.projectFile, found.id, accessOf(found), {
          entry,
          root: found.root,
          path: pictureOf(found.id, take.n),
          bytes: generated.png,
          stop,
          change(board) {
            board.takes = [...board.takes.filter((t) => t.n !== take.n), take].sort(
              (a, b) => a.n - b.n,
            )
          },
          cleanup: () => engine.unmark(found.projectFile, found.id, take.n),
          // In the board's turn, so the take shows only once these are written; neither may throw.
          async written() {
            if (took !== null) {
              const key = timeKeyOfTake(entry.model, entry.like)
              await recordTakeTime(found.projectFile, key, took).catch(() => {})
            }
            await health.clear(found.projectFile, entry.model).catch(() => {})
          },
        })
        if (saved) made = take.n
      },
    })
    // The take is made and marked until it is brought: what fails here must not fail the run.
    if (made !== null) checks.schedule(found.projectFile, found.id, made, true)
    if (made !== null) await bringTake(found, made).catch(() => {})
  }

  /**
   * Brings every take of the image's patches to the look now, from the model's stored pictures (a
   * take made from a picture that is gone is skipped unless the game shows it now, on the image's
   * chosen take). The reason the first one could not be brought, naming the patch whose picture
   * is missing; null when all were. With `base`, only the takes painted on that take of the image.
   * With `gets`, the take of the image about to go to the game, one the game would not get with it
   * is no failure: it keeps its old look, or loses a stored version the take's new cut does not fit.
   */
  async function bringPatches(
    found: Found,
    key: string,
    chosen: number | undefined,
    base?: number,
    gets?: number,
  ): Promise<string | null> {
    if (!found.look) return null
    const look = found.look
    let failure: string | null = null
    // Bring all lists the reason after the image's name; one take's press ends a sentence with it.
    const joint = base === undefined ? ' ' : ' could not be made: '
    // Each patch's own board is taken fresh in its turn below.
    const others = await boardsOf(found.root, found.row)
    for (const patch of found.row.patches) {
      const where = {
        projectFile: found.projectFile,
        root: found.root,
        image: found.id,
        patch: patch.id,
      }
      const bring = async (board: PatchBoard) => {
        const boards = { ...others, [patch.id]: board }
        let problem: string | null = null
        // With the take cut another way, what was stored of a patch take no longer fits it.
        const dropOtherCut = async (take: PatchBoard['takes'][number]) => {
          const wanted = await keyOnBase(found.root, found.id, take.base, key)
          if (base === undefined || !take.look || isCutKey(take.look) === isCutKey(wanted)) return
          const stored = patchGameOf(found.id, patch.id, take.n)
          await attempt(() => rm(resolveInRoot(found.root, stored), { force: true }))
        }
        for (const take of board.takes) {
          if (base !== undefined && take.base !== base) continue
          const lost = await lostPicture(found.root, found.id, boards, patch.id, take)
          // A choice made on another take of the image cannot be seen or dropped: not reported.
          if (lost && !shownNow(found.row.patches, boards, patch.id, take, chosen)) {
            await dropOtherCut(take)
            continue
          }
          const there = await Bun.file(
            resolveInRoot(found.root, patchGameOf(found.id, patch.id, take.n)),
          ).exists()
          const wanted = await keyOnBase(found.root, found.id, take.base, key)
          if (take.look === wanted && there) continue
          const made = await renderPatchGame(
            {
              root: found.root,
              image: found.id,
              patch: patch.id,
              base: take.base,
              n: take.n,
              under: take.under,
            },
            look,
            found.row,
            upscaler,
          ).catch(
            refusalAnswer(
              'bringing the patch take to the look failed',
              (sentence) => `its patch "${patch.title}"${joint}${sentence}`,
            ),
          )
          const unwanted =
            gets !== undefined && !shownNow(found.row.patches, boards, patch.id, take, gets)
          if (unwanted && ('ok' in made || 'error' in made)) {
            await dropOtherCut(take)
            continue
          }
          if ('ok' in made) {
            problem ??= made.message
            continue
          }
          if ('error' in made) {
            const gone =
              lost && lost !== 'image' ? found.row.patches.find((p) => p.id === lost.patch) : null
            problem ??=
              made.error === 'missing'
                ? lost === 'image'
                  ? 'missing'
                  : `the model's picture of its patch "${(gone ?? patch).title}" is missing`
                : `its patch "${patch.title}"${joint}${made.error}`
            continue
          }
          take.look = wanted
        }
        return problem
      }
      const problem = await changePatchBoard(where, (board) =>
        whileRendering(
          'contentStudioPatchTakes',
          found.projectFile,
          patchEngineId(found.id, patch.id),
          () => bring(board),
        ),
      )
      if (typeof problem === 'string') failure ??= problem
    }
    return failure
  }

  /**
   * The stored game versions of the patch takes painted on take `base`, and the looks their boards
   * note for them, as they are now: the returned step puts them back.
   */
  async function patchVersionsOn(found: Found, base: number): Promise<() => Promise<void>> {
    const boards = await boardsOf(found.root, found.row)
    const was: { patch: string; n: number; look: string | undefined; png: Uint8Array | null }[] = []
    for (const [patch, board] of Object.entries(boards)) {
      for (const { n, look } of board.takes.filter((t) => t.base === base)) {
        const path = resolveInRoot(found.root, patchGameOf(found.id, patch, n))
        was.push({ patch, n, look, png: await readablePng(path) })
      }
    }
    return async () => {
      for (const { patch, n, look, png } of was) {
        const path = patchGameOf(found.id, patch, n)
        const where = { projectFile: found.projectFile, root: found.root, image: found.id, patch }
        // What cannot be written now could not be changed either: the rest is still put back.
        await attempt(async () => {
          if (png) await writeOrRefuse(found.root, path, png)
          else await rm(resolveInRoot(found.root, path), { force: true })
        })
        await attempt(() =>
          changePatchBoard(where, (board) => {
            const take = board.takes.find((t) => t.n === n)
            if (!take) return
            if (look === undefined) delete take.look
            else take.look = look
          }),
        )
      }
    }
  }

  /**
   * Take `take` of `board` as the game could get it now: how it is brought (its look and cut), its
   * stored game version and those of the patches painted on it. The returned step puts them all
   * back, the take first: a patch that cannot be written must not keep it from being put back.
   */
  async function takeAsItIs(
    found: Found,
    board: ImageBoard,
    take: ImageBoardTake,
  ): Promise<() => Promise<void>> {
    const { look, trim, edges } = take
    const gamePath = resolveInRoot(found.root, gameOf(found.id, take.n))
    const png = await readablePng(gamePath)
    const restorePatches = await patchVersionsOn(found, take.n)
    return async () => {
      Object.assign(take, { look, trim, edges })
      // Not there before is not there after, rather than there and empty.
      if (look === undefined) delete take.look
      if (trim === undefined) delete take.trim
      if (edges === undefined) delete take.edges
      await attempt(() =>
        writeOrRefuse(found.root, found.board, `${JSON.stringify(board, null, 2)}\n`),
      )
      await attempt(async () => {
        if (png) await writeOrRefuse(found.root, gameOf(found.id, take.n), png)
        else await rm(gamePath, { force: true })
      })
      await restorePatches()
    }
  }

  /** Does one step of putting something back, going on when it cannot be done. */
  async function attempt(step: () => Promise<unknown>): Promise<void> {
    await step().catch((error: unknown) => console.error(describeFailure(error)))
  }

  /** Brings one image's takes and its chosen picture to the look now; null when done, else why not. */
  async function bringImage(projectFile: string, id: string): Promise<string | null> {
    const found = await resolve(projectFile, id)
    if (!found || !('row' in found)) return 'the image is not in the game any more'
    const key = found.row.look.key
    if (!key) return found.row.look.error ?? "the game's look cannot be used"
    const outcome = await engine.inTurn(found.projectFile, found.id, () =>
      whileRendering(
        'contentStudioImageTakes',
        found.projectFile,
        found.id,
        async (): Promise<string | null> => {
          const board = await readBoard(found)
          if ('ok' in board) return `${board.file} cannot be used`
          const problems: Problem[] = []
          const lock = await lockNow(found, problems)
          const chosen = lock?.[id]
          // A take that cannot be brought keeps the board's note of those before it, and the image
          // stays old (so is tried again) through its chosen picture or its unbrought take.
          let failure: string | null = null
          let chosenPng: Uint8Array | null = null
          let chosenFailed = false
          // The take in the game as it was, put back if its new version cannot be published.
          let restore: (() => Promise<void>) | null = null
          for (const take of board.takes) {
            const exists = await Bun.file(resolveInRoot(found.root, pictureOf(id, take.n))).exists()
            if (!exists && take.n !== chosen?.take) continue
            const there = await Bun.file(resolveInRoot(found.root, gameOf(id, take.n))).exists()
            if (take.n === chosen?.take) restore = await takeAsItIs(found, board, take)
            if (exists) await lookForRim(found.root, id, take)
            if (take.look === takeKey(key, take) && there && take.n !== chosen?.take) continue
            const made = await renderGame(found, take.n, take).catch(
              refusalAnswer('bringing the take to the look failed', (sentence) => `${sentence}.`),
            )
            if ('ok' in made || 'error' in made) {
              failure ??= 'ok' in made ? made.message : made.error
              chosenFailed ||= take.n === chosen?.take
              continue
            }
            if (take.n === chosen?.take) chosenPng = made
          }
          // Whatever stops it before it is published, the take in the game is put back.
          try {
            await writeOrRefuse(found.root, found.board, `${JSON.stringify(board, null, 2)}\n`)
            // Another take's failure does not hold back the one in the game: its stored version is
            // what the pages draw, so it is published as soon as it is made.
            if (chosenFailed || (failure && !chosenPng)) return failure
            const chosenTake = board.takes.find((t) => t.n === chosen?.take)
            const chosenKey = chosenTake ? takeKey(key, chosenTake) : key
            const stale = !!chosen && chosen.look !== chosenKey
            if (!chosen || (stale && !chosenPng)) {
              const patchFailure = await bringPatches(found, key, chosen?.take)
              return chosen ? 'missing' : (failure ?? patchFailure)
            }
            // The patches in the game are written again from their new versions, and the picture
            // too when its look is old or the game has renamed its file since (as-lnbi).
            const answer = await publish(
              found,
              chosenPng && chosenTake ? { png: chosenPng, board, take: chosenTake } : null,
              (previous) =>
                // The look holds the size the picture now has, so a changed size is settled with it.
                stale && previous && previous.look !== chosenKey
                  ? { ...previous, look: chosenKey }
                  : null,
              { everyPatch: true },
            )
            if (!answer.ok) {
              if (stale) await restore?.()
              return answer.message
            }
            return failure ?? answer.patchFailure
          } catch (error) {
            const published = (await lockNow(found, []))?.[id]?.look
            if (published === chosen?.look) await restore?.()
            throw error
          }
        },
      ),
    )
    return outcome
  }

  /**
   * Writes the chosen take of one image again, with what is laid on it; null when done, else why
   * not. The painting stays in the look it has: a new look is Bring all's, on a press.
   */
  async function layImage(projectFile: string, id: string): Promise<string | null> {
    const found = await resolve(projectFile, id)
    if (!found || !('row' in found)) return 'the image is not in the game any more'
    return engine.inTurn(found.projectFile, found.id, async (): Promise<string | null> => {
      const board = await readBoard(found)
      if ('ok' in board) return `${board.file} cannot be used`
      const lock = await lockNow(found, [])
      const take = board.takes.find((t) => t.n === lock?.[id]?.take)
      if (!take) return 'the chosen take is gone'
      const restore = await takeAsItIs(found, board, take)
      // Whatever stops it, a write that is refused too, the take is put back.
      try {
        let png = await readablePng(resolveInRoot(found.root, gameOf(id, take.n)))
        if (!png) {
          const key = found.row.look.key
          if (!key) return found.row.look.error ?? "the game's look cannot be used"
          await lookForRim(found.root, id, take)
          const made = await renderGame(found, take.n, take).catch(
            refusalAnswer('bringing the take to the look failed', (sentence) => `${sentence}.`),
          )
          if ('ok' in made) return made.message
          if ('error' in made) return made.error
          png = made
        }
        const look = take.look
        const answer = await publish(found, { png, board, take }, (previous) =>
          previous?.take === take.n ? { ...previous, ...(look !== undefined && { look }) } : null,
        )
        if (answer.ok) return null
        await restore()
        return answer.message
      } catch (error) {
        await restore()
        throw error
      }
    })
  }

  /** The patches of an image the game does not show now, a picture of theirs being gone. */
  async function unshownNow(projectFile: string, id: string): Promise<string[]> {
    const found = await resolve(projectFile, id)
    return found && 'row' in found ? unshownPatches(found.row.patches) : []
  }

  /** An act of the project's images with the project's main model, or null when it is not listed. */
  async function actOf(projectFile: string, actId: string) {
    const opened = await openProject(projectFile)
    if (!opened.ok) return opened
    const { project } = opened
    if (!project.images) return null
    const summary = await readImages(dirname(projectFile), project, [])
    const act = summary?.acts.find((a) => a.id === actId)
    return act ? { act, main: project.images.model ?? DEFAULT_IMAGE_MODEL } : null
  }

  async function modelState(projectFile: string): Promise<ImageModelStateResult> {
    const opened = await openProject(projectFile)
    if (!opened.ok) return opened
    const ready = await generator.ready()
    const states = await modelStates(projectFile)
    return {
      ok: true,
      main: opened.project.images?.model ?? DEFAULT_IMAGE_MODEL,
      ready: ready.ok,
      states,
      ...(!ready.ok && ready.why && { why: ready.why }),
    }
  }

  return {
    modelState,

    async makeAll(projectFile, actId) {
      const found = await actOf(projectFile, actId)
      if (!found || !('act' in found)) return found
      const state = await modelState(projectFile)
      if (!('states' in state)) return state
      const plan = planImagesMakeAll({
        rows: found.act.rows,
        conflicts: found.act.conflicts,
        making: await this.making(projectFile),
        main: state.main,
        states: state.states,
        ready: state.ready,
        figures: await takeFigures(projectFile, generator.startingSeconds),
      })
      if (plan.kind === 'not-ready') {
        return {
          ok: false,
          message: state.why
            ? `${NOT_YET_HEADING} ${state.why}`
            : "Images can't be made yet. Setup says what is missing.",
        }
      }
      if (plan.kind === 'lock-unread') {
        const problems: Problem[] = []
        await lockNow({ root: dirname(projectFile) }, problems)
        const message = 'The images lock could not be read. Nothing was started.'
        return { ok: false, message: unreadFile(message, problems) }
      }
      if (plan.kind === 'all-chosen') return { ok: true, images: [], takes: 0 }
      const started: string[] = []
      const before = await this.making(projectFile)
      for (const image of plan.images) {
        pressing = true
        const answer = await this.make(projectFile, image.id, {
          count: TAKES_EACH,
          model: plan.model,
        }).finally(() => (pressing = false))
        if (!answer || !answer.ok) {
          for (const id of started) await this.stop(projectFile, id)
          return answer ?? { ok: false, message: `${image.title} is not in the game any more.` }
        }
        started.push(image.id)
      }
      batches.set(`${projectFile}\0${actId}`, {
        total: started.length * TAKES_EACH,
        images: started,
        members: found.act.order,
        failedBefore: Object.fromEntries(started.map((id) => [id, before[id]?.failed ?? 0])),
        stoppedBefore: Object.fromEntries(started.map((id) => [id, before[id]?.stopped ?? 0])),
      })
      return { ok: true, images: started, takes: started.length * TAKES_EACH }
    },

    async batch(projectFile, actId) {
      const press = batches.get(`${projectFile}\0${actId}`)
      if (!press) return null
      const { members: _members, ...kept } = press
      return { ...kept, running: pressRunning(projectFile, press) }
    },

    async closeBatch(projectFile, actId) {
      const key = `${projectFile}\0${actId}`
      const press = batches.get(key)
      if (press && !pressRunning(projectFile, press)) batches.delete(key)
      return { ok: true }
    },

    async stopAll(projectFile, actId) {
      const found = await actOf(projectFile, actId)
      if (!found || !('act' in found)) return found
      let stopped = 0
      for (const id of found.act.order) {
        const answer = await this.stop(projectFile, id)
        if (answer && answer.ok && answer.stopped > 0) {
          stopped += answer.stopped
        }
      }
      return { ok: true, stopped }
    },

    async view(projectFile, id) {
      const found = await resolve(projectFile, id)
      if (!found || !('row' in found)) return found
      // Asked before the board is read: a run that ends meanwhile shows at the next read.
      const queued = queuedForLook(found.projectFile, id)
      await assertReadable(resolveInRoot(found.root, found.board))
      const read = await engine.read(found.projectFile, id, accessOf(found))
      if ('ok' in read) return read
      const { board, entries, marked } = read
      await assertFolderReadable(resolveInRoot(found.root, `${IMAGE_TAKES_DIR}/${id}`))
      const problems: Problem[] = []
      const lock = await lockNow(found, problems)
      const chosen = lock?.[id]?.take
      const takes: ImageTakeView[] = []
      const checking = checker?.ready()
      const checkerOff = !checking?.ok
      const mflux = await generator.ready()
      const cardGone = !mflux.ok && mflux.reason === 'card'
      let inGame: number | null = null
      if (chosen !== undefined) await assertPictureReadable(found.root, id, chosen)
      const answer =
        chosen === undefined ? null : await chosenPicture(found.root, id, chosen, board.takes)
      // A lost picture gives way to the game's copy, or to saying the written file is gone too.
      const lost =
        answer?.lost && (Boolean(found.row.place?.gone) || (await clipOf(found)) !== null)
          ? answer.lost
          : null
      for (const take of board.takes) {
        if (!(await Bun.file(resolveInRoot(found.root, pictureOf(id, take.n))).exists())) continue
        // A chosen picture that is no picture is lost like one that is gone, given a copy to show.
        if (take.n === chosen && !answer?.picture && lost) continue
        if (chosen === take.n) inGame = take.n
        const rim = await rimOfTake(found.root, id, take, true)
        // The look the take's game version is expected to have: cut when its rim is cut.
        const cutNow = rim !== null && take.edges !== 'kept'
        const expected =
          cutNow && found.row.look.key ? cutKey(found.row.look.key) : found.row.look.key
        takes.push({
          n: take.n,
          width: take.width,
          height: take.height,
          // A copy was made by no model of this image's: no model name.
          model: take.copiedFrom ? null : imageByMflux(take.model),
          earlier: takeIsEarlier(take, lock?.[id], found.row.words),
          isNew: !take.seen,
          ...(take.inGameAt ? { inGameAt: take.inGameAt } : {}),
          ...gameStanding({
            bringing: marked.has(take.n),
            queued,
            there: await Bun.file(resolveInRoot(found.root, gameOf(id, take.n))).exists(),
            brought: take.look,
            key: expected,
            size: take,
            game: found.row,
            dir: upscalerDir,
          }),
          cropped: isCropped(take, found.row),
          // Shown once the game's version is made so: a picture still in the game from before the cut waits for Bring all.
          ...(rim &&
            take.look === expected && {
              edges: {
                state: cutNow ? ('cut' as const) : ('kept' as const),
                window: rim,
              },
            }),
          ...checkField(checkOf(projectFile, id, take, checkerOff, cardGone)),
          ...(take.like && { like: seenNow(found, take.like) }),
          ...(take.fineTunedFrom ? { fineTunedFrom: take.fineTunedFrom } : {}),
          ...(take.copiedFrom
            ? { copiedFrom: { title: take.copiedFrom.title, take: take.copiedFrom.take } }
            : {}),
        })
      }
      const secondsOf = await secondsFor(projectFile)
      const split = engine.split(entries, takes)
      const making: ImageMakingView[] = split.pending.map((e) => ({
        n: e.n,
        state: e.state as 'waiting' | 'making',
        elapsed: e.state === 'making' ? Math.max(0, (now() - e.startedAt) / 1000) : 0,
        expected: secondsOf(e),
        ...(e.like && {
          like: { title: e.like.title, ...(e.like.layout && { layout: e.like.layout }) },
        }),
      }))
      const failed: ImageFailedView[] = await Promise.all(
        split.failed.map(async (e) => ({
          n: e.n,
          message: e.message,
          ...(e.like && { like: await standingOf(found, e.like) }),
        })),
      )
      const models = await installedModels()
      const failures = await health.read(projectFile)
      // A picture with a place of its own stays chosen when that file is gone too (as-8axp).
      return {
        ok: true,
        ...(lost && { chosenLost: lost }),
        generator: !mflux.ok
          ? mflux
          : models.some((m) => m.installed)
            ? mflux
            : {
                ok: false,
                message: 'No image model is on this computer.',
                fix: 'See Setup for how to download them.',
              },
        projectModel: found.config.model ?? DEFAULT_IMAGE_MODEL,
        models: models.map((m) => ({
          ...m,
          failed: Boolean(failures[m.id]),
          ...(!runs(m.id) && { cannotRun: true as const }),
        })),
        // With no card nothing downloaded would check: the box saying the card is missing is enough.
        ...(checking &&
          !checking.ok &&
          !checking.quiet &&
          !cardGone && { checker: { ok: false as const, message: checking.message } }),
        takes,
        making,
        failed,
        busy:
          making.length > 0 ||
          takes.some(
            (t) =>
              t.look === 'bringing' ||
              t.check?.state === 'waiting' ||
              t.check?.state === 'checking',
          ),
        chosen: chosenOf(lock !== null, inGame),
        lookError: found.row.look.error,
      }
    },

    async make(projectFile, id, request) {
      const found = await resolve(projectFile, id)
      if (!found || !('row' in found)) return found
      if (found.row.place?.problem) return { ok: false, message: found.row.place.problem }
      const ready = await generator.ready()
      if (!ready.ok) return { ok: false, message: ready.message }
      // Takes started by hand end the summary of a finished press (read before they are added);
      // one still running goes on.
      const ended = pressing
        ? []
        : [...batches]
            .filter(
              ([at, press]) =>
                at.startsWith(`${projectFile}\0`) &&
                press.members.includes(id) &&
                !pressRunning(projectFile, press),
            )
            .map(([at]) => at)
      const queued: Entry[] = []
      if ('retry' in request) {
        const failed = engine.entry(projectFile, id, request.retry)
        if (!failed || failed.state !== 'failed') {
          return {
            ok: false,
            message: `Take ${request.retry} did not fail, so it is not made again.`,
          }
        }
        if (!(await generator.installed(failed.model))) {
          return failed.like ? { ok: false, message: LIKE_MODEL_MISSING } : notHere(failed.model)
        }
        // The picture is read anew: the image's take in the game now.
        const seen = failed.like && (await lookingAt(found, failed.like, !!failed.like.layout))
        if (seen && 'message' in seen) return { ok: false, message: seen.message }
        // Another press may have taken it while the model was checked.
        if (!engine.retry(projectFile, id, request.retry, '')) {
          return {
            ok: false,
            message: `Take ${request.retry} did not fail, so it is not made again.`,
          }
        }
        if (seen) Object.assign(failed, { like: seen.like, likeBytes: seen.bytes })
        queued.push(failed)
      } else {
        const states = await modelStates(projectFile)
        const installed = Object.fromEntries(
          IMAGE_MODEL_IDS.map((id) => [id, states[id].download === 'whole']),
        ) as Record<ImageModelId, boolean>
        const { like } = request
        const layout = request.same === 'layout'
        if (layout && !like) return { ok: false, message: LAYOUT_NEEDS_IMAGE }
        if (like === id) return null
        if (like && request.model && request.model !== LIKE_MODEL) {
          return { ok: false, message: wordsOnlyRefusal(request.model) }
        }
        const model = like
          ? LIKE_MODEL
          : (request.model ?? defaultTakeModel(found.config.model ?? DEFAULT_IMAGE_MODEL, states))
        if (!runs(model)) {
          return { ok: false, message: `${imageModel(model).name} can't run on this computer.` }
        }
        if (!installed[model]) {
          return like ? { ok: false, message: LIKE_MODEL_MISSING } : notHere(model)
        }
        const seen = like ? await lookingAt(found, { image: like, title: like }, layout) : undefined
        if (seen && 'message' in seen) return { ok: false, message: seen.message }
        // The numbers are reserved at once, so none is used twice, even by a take that fails or is stopped.
        const reserved = await engine.reserve(
          projectFile,
          id,
          accessOf(found),
          request.count,
          (n) => ({
            n,
            state: 'waiting',
            startedAt: 0,
            message: '',
            hash: '',
            model,
            ...(seen && { like: seen.like, likeBytes: seen.bytes }),
          }),
        )
        if (!Array.isArray(reserved)) return reserved
        queued.push(...reserved)
      }
      for (const key of ended) batches.delete(key)
      const asked = { prompt: found.row.prompt, madeFrom: found.row.madeFrom }
      for (const entry of queued) void run(found, entry, asked)
      return { ok: true }
    },

    async likeNow(projectFile, id, ref) {
      const found = await resolve(projectFile, id)
      if (!found || !('row' in found)) return found
      if (ref.image === id) return null
      const like = await looks.likeOf(found, ref)
      if (like.state !== 'unknown') return like
      const problems: Problem[] = []
      await lockNow(found, problems)
      // Readable again since: there is no reason to give, so the image is read once more.
      if (!problems.length) return looks.likeOf(found, ref)
      return { ok: false, file: IMAGES_LOCK_FILE, problems }
    },

    async stop(projectFile, id) {
      const found = await resolve(projectFile, id)
      if (!found || !('row' in found)) return found
      const stopped = engine.stop(projectFile, id)
      if (stopped) countStopped(projectFile, id, stopped)
      return { ok: true, stopped }
    },

    async addTake(projectFile, id, made) {
      const found = await resolve(projectFile, id)
      if (!found || !('row' in found)) return found
      return changeBoard(found, async (board) => {
        const n = board.next
        const size = pngSize(made.png.subarray(0, 33))
        const from = board.takes.find((t) => t.n === made.from)
        // The lock is read in the board's turn, which an accept also holds.
        const source = from
          ? countedFrom(from, (await lockNow(found, []))?.[id])
          : found.row.madeFrom
        // The picture first: a take is on the board only once its file is there.
        await writeOrRefuse(found.root, pictureOf(id, n), made.png)
        // Marked before it is on the board, so no page counts it as waiting for the upscaler.
        engine.mark(found.projectFile, found.id, n)
        board.next = n + 1
        board.takes = [
          ...board.takes,
          {
            n,
            seed: made.seed,
            model: made.model,
            width: size.width,
            height: size.height,
            madeFrom: source,
            seen: false,
            ...(from?.bordered && KEPT_BORDERS),
            fineTunedFrom: {
              take: made.from,
              words: made.words,
              ...(made.like && { like: made.like }),
            },
          },
        ]
        return { ok: true as const, n }
      }).then((answer) => {
        // Once it is on the board, so the check finds it.
        if ('n' in answer) checks.schedule(found.projectFile, found.id, answer.n, true)
        return answer
      })
    },

    release(projectFile, id, n) {
      engine.unmark(projectFile, id, n)
    },

    async copyFrom(projectFile, id, sourceId, fit = START_FIT) {
      const found = await resolve(projectFile, id)
      if (!found || !('row' in found)) return found
      if (found.row.place?.problem) return { ok: false, message: found.row.place.problem }
      if (sourceId === id) return { ok: false, message: 'An image cannot be copied into itself.' }
      const source = await resolve(projectFile, sourceId)
      if (!source) return { ok: false, message: `${sourceId} is not an image of the game.` }
      if (!('row' in source)) return source
      const from = source.row.chosen.known ? source.row.chosen.take : null
      const title = source.row.title
      if (from === null) return { ok: false, message: noPictureText(source.row, title) }
      const picture = await Bun.file(resolveInRoot(source.root, pictureOf(sourceId, from)))
        .bytes()
        .catch(() => null)
      if (!picture) return { ok: false, message: `${title}’s picture is gone from this computer.` }
      const sourceBoard = await readBoard(source)
      if ('ok' in sourceBoard) return sourceBoard
      const origin = sourceBoard.takes.find((t) => t.n === from)
      let fitted: Uint8Array
      let bordered = false
      try {
        const size = pngSize(picture.subarray(0, 33))
        if (leavesAsItIs(size, found.row, fit)) fitted = picture
        else {
          const { canvas, placed } = fitLayout(size, found.row, fit)
          bordered = placed.width < canvas.width || placed.height < canvas.height
          fitted = encodePng(fittedPicture(decodePng(picture), found.row, fit))
        }
      } catch (error) {
        return {
          ok: false,
          message: `${title}’s picture cannot be read: ${describeFailure(error)}.`,
        }
      }
      const added = await changeBoard(found, async (board) => {
        const n = board.next
        const size = pngSize(fitted.subarray(0, 33))
        await writeOrRefuse(found.root, pictureOf(id, n), fitted)
        board.next = n + 1
        board.takes = [
          ...board.takes,
          {
            n,
            seed: origin?.seed ?? 0,
            model: origin?.model ?? '',
            width: size.width,
            height: size.height,
            madeFrom: found.row.madeFrom,
            seen: false,
            copiedFrom: { image: sourceId, title, take: from },
            ...((bordered || origin?.bordered) && KEPT_BORDERS),
          },
        ]
        return { ok: true as const, n }
      }).catch(
        // A file or board that cannot be written is refused with its name (as-90la), nothing is added.
        refusalAnswer('copying the picture failed', (sentence) => `${sentence}.`),
      )
      if ('n' in added) {
        engine.mark(found.projectFile, found.id, added.n)
        checks.schedule(found.projectFile, found.id, added.n, true)
        await bringTake(found, added.n)
      }
      return added
    },

    async choose(projectFile, id, n, replace = false) {
      const found = await resolve(projectFile, id)
      if (!found || !('row' in found)) return found
      const notChosen = (why: string) => notChosenText(found.row, n, why)
      return engine.inTurn(found.projectFile, found.id, async (): Promise<ImageTakesAnswer> => {
        const place = found.row.place
        if (place) {
          const cannot = await placeRefusal(found, replace, `Take ${n} could not be saved to`)
          if (cannot) return cannot
        }
        const board = await readBoard(found)
        if ('ok' in board) return board
        const take = board.takes.find((t) => t.n === n)
        if (!take) return { ok: false, message: 'That take is not on the board.' }
        const key = found.row.look.key
        if (!key)
          return { ok: false, message: found.row.look.error ?? "The game's look cannot be used." }
        const restore = await takeAsItIs(found, board, take)
        // The game gets the take brought to the look: the stored version, or made now when its look is old.
        const rimNoted = await lookForRim(found.root, id, take)
        const wanted = takeKey(key, take)
        const remade = take.look !== wanted || rimNoted
        const stored =
          take.look === wanted ? await readablePng(resolveInRoot(found.root, gameOf(id, n))) : null
        const png =
          stored ??
          (await renderGame(found, n, take).catch(
            refusalAnswer('bringing the take to the look failed', (sentence) =>
              notChosen(`${sentence}.`),
            ),
          ))
        if ('ok' in png) return png
        if ('error' in png) {
          return {
            ok: false,
            message:
              png.error === 'missing'
                ? 'That take’s picture is gone, so it cannot be chosen.'
                : notChosen(png.error),
          }
        }
        // Whatever stops the take before it is published, it and its patches are put back.
        const putBack = async <T>(answer: T) => {
          await restore()
          return answer
        }
        try {
          // The boxes of no take yet belong to the take in the game, else to the one chosen now.
          const was = found.row.chosen.known ? found.row.chosen.take : null
          const size = was === null || was === n ? undefined : found.row
          const adopted = await adoptImageAreas(projectFile, id, was ?? n, size)
          if (adopted && !adopted.ok) return await putBack(notAdopted(adopted))
          const unsaved = await saveAccept(found, board, (await lockNow(found, []))?.[id])
          if (unsaved) return await putBack(unsaved)
          const answer = await publish(
            found,
            { png, board, take },
            (previous) =>
              !found.row.place && previous?.take === n && previous.look === wanted
                ? null
                : {
                    // A copy was not made from this image's words: it is as current as the image now.
                    ...(take.copiedFrom ? found.row.madeFrom : countedFrom(take, previous)),
                    take: take.n,
                    seed: take.seed,
                    model: take.model,
                    look: wanted,
                    at: new Date(now()).toISOString(),
                  },
            {
              moving: true,
              replacing: replace,
              said: (target, reason) =>
                `Take ${n} could not be saved to ${target}: ${reason}. Nothing was changed.`,
              patchesSaid: (why) => notChosen(`${why}.`),
            },
          )
          if (!answer.ok) return await putBack(answer)
        } catch (error) {
          await restore()
          throw error
        }
        const arrived = noteInGame(board.takes, n)
        if (!take.seen || remade) {
          take.seen = true
          await writeOrRefuse(found.root, found.board, `${JSON.stringify(board, null, 2)}\n`)
        } else if (arrived) await saveNote(found, board)
        return { ok: true }
      })
    },

    async place(projectFile, id, replace = false) {
      const found = await resolve(projectFile, id)
      if (!found || !('row' in found)) return found
      const title = found.row.title
      return engine.inTurn(found.projectFile, found.id, async (): Promise<ImageTakesAnswer> => {
        const place = found.row.place
        const none = { ok: false, message: 'No take is chosen for this image.' } as const
        if (!place || place.saved === null) return none
        const { saved, file: target, gone, old } = place
        if (!gone && !old) return { ok: true }
        const verb = gone ? 'saved' : 'moved'
        const cannot = await placeRefusal(found, replace, `${title} could not be ${verb} to`)
        if (cannot) return cannot
        if (!gone) {
          return choices().run(`image-choice\0${projectFile}`, async () => {
            const problems: Problem[] = []
            const manifest = await manifestNow(found, problems)
            const lock = await lockNow(found, problems)
            if (!manifest)
              return {
                ok: false,
                message: unreadFile('The images manifest could not be read.', problems),
              }
            if (!lock?.[id])
              return {
                ok: false,
                message: unreadFile('The images lock could not be read.', problems),
              }
            return movePictures(found.root, found.config, manifest, lock, [
              moveOf(found.config.clips, found.row, saved, target),
            ])
          })
        }
        const board = await readBoard(found)
        if ('ok' in board) return board
        const n = found.row.chosen.known ? found.row.chosen.take : null
        const take = board.takes.find((t) => t.n === n)
        const key = found.row.look.key
        if (!take) return { ok: false, message: 'That take’s picture is gone.' }
        if (!key)
          return { ok: false, message: found.row.look.error ?? "The game's look cannot be used." }
        const png =
          (take.look === takeKey(key, take)
            ? await readablePng(resolveInRoot(found.root, gameOf(id, take.n)))
            : null) ?? (await renderGame(found, take.n, take))
        if ('error' in png) {
          return {
            ok: false,
            message: png.error === 'missing' ? 'That take’s picture is gone.' : `${png.error}`,
          }
        }
        // Asked after it is made: a take rendered now may have had its rim found just now.
        const wanted = takeKey(key, take)
        if ((await layOnPicture(found.root, found.row.laidOn?.ask ?? null, png)) === 'waiting') {
          return {
            ok: false,
            message: `${title} could not be saved to ${target}: it waits for its lettering. Nothing was changed.`,
          }
        }
        const answer = await publish(
          found,
          { png, board, take },
          (previous) => (previous ? { ...previous, look: wanted } : null),
          {
            moving: true,
            said: (to, reason) =>
              `${title} could not be saved to ${to}: ${reason}. Nothing was changed.`,
          },
        )
        return answer.ok ? { ok: true } : answer
      })
    },

    async moveAll(projectFile, listId) {
      const found = await actOf(projectFile, listId)
      if (!found || !('act' in found)) return found
      if (!found.act.ownList) return null
      const root = dirname(projectFile)
      return choices().run(`image-choice\0${projectFile}`, async (): Promise<MoveAllAnswer> => {
        const opened = await openProject(projectFile)
        if (!opened.ok) return opened
        const config = opened.project.images!
        // Read in the turn: what is moved is what is there now.
        const summary = await readImages(root, opened.project, [])
        const rows = summary!.acts.find((act) => act.id === listId)?.rows ?? []
        const problems: Problem[] = []
        const paths = { root, config }
        const manifest = await manifestNow(paths, problems)
        const lock = await lockNow(paths, problems)
        if (!manifest)
          return {
            ok: false,
            message: unreadFile('The images manifest could not be read.', problems),
          }
        if (!lock)
          return { ok: false, message: unreadFile('The images lock could not be read.', problems) }
        const all = summary!.acts.flatMap((act) => act.rows)
        const listed = new Set(all.map((row) => row.id))
        const old = rows.filter((row) => row.place?.old)
        let moving = old.filter((row) => !row.place!.occupied)
        // A place another chosen picture holds is free only if that one is moving away from it.
        for (;;) {
          const free = moving.filter((row) => {
            const holder = holderOf(lock, row.id, row.place!.file, listed)
            return !holder || moving.some((other) => other.id === holder)
          })
          if (free.length === moving.length) break
          moving = free
        }
        if (moving.length) {
          const written = await movePictures(
            root,
            config,
            manifest,
            lock,
            moving.map((row) => moveOf(config.clips, row, row.place!.saved!, row.place!.file)),
          )
          if (!written.ok) return written
        }
        return {
          ok: true,
          moved: moving.length,
          blocked: old
            .filter((row) => !moving.includes(row))
            .map((row) => {
              const file = row.place!.file
              const holder = holderOf(lock, row.id, file, listed)
              const title = holder && all.find((other) => other.id === holder)?.title
              return { title: row.title, file, ...(title && { holder: title }) }
            }),
        }
      })
    },

    async setEdges(projectFile, id, n, kept) {
      const found = await resolve(projectFile, id)
      if (!found || !('row' in found)) return found
      return engine.inTurn(found.projectFile, found.id, async (): Promise<ImageTakesAnswer> => {
        const board = await readBoard(found)
        if ('ok' in board) return board
        const take = board.takes.find((t) => t.n === n)
        if (!take) return { ok: false, message: 'That take is not on the board.' }
        const key = found.row.look.key
        if (!key)
          return { ok: false, message: found.row.look.error ?? "The game's look cannot be used." }
        const sentence = `The edges could not be ${kept ? 'put back' : 'cut off'}: the take's picture is missing.`
        const restore = await takeAsItIs(found, board, take)
        // Made on a copy: the take on the board changes only once its game version is made.
        const next: ImageBoardTake = { ...take }
        if (kept) next.edges = 'kept'
        else delete next.edges
        const png = await renderGame(found, n, next).catch(
          refusalAnswer(
            `${kept ? 'putting the edges back' : 'cutting the edges off'} failed`,
            (answer) => answer,
          ),
        )
        if ('ok' in png) return png
        if ('error' in png) {
          return { ok: false, message: png.error === 'missing' ? sentence : png.error }
        }
        const wanted = takeKey(key, next)
        // Said before anything of the take is written, so no page tells what is half done as old.
        const recutDone = startRecut(found.root, found.id, n)
        try {
          take.trim = next.trim
          if (kept) take.edges = 'kept'
          else delete take.edges
          take.look = wanted
          await writeOrRefuse(found.root, found.board, `${JSON.stringify(board, null, 2)}\n`)
          const chosen = found.row.chosen.known ? found.row.chosen.take : null
          // The patches painted on the take are cut as it is, so they stay on their things. Their
          // boards are read after the take's is written: it says how they are cut.
          const couldNot = `The edges could not be ${kept ? 'put back' : 'cut off'}`
          const failure = await bringPatches(found, key, chosen ?? undefined, n).catch(
            // A patch's board that cannot be written.
            refusalAnswer(
              `${kept ? 'putting the edges back' : 'cutting the edges off'} failed`,
              (sentence) => sentence,
            ),
          )
          if (failure !== null) {
            await restore()
            const why = typeof failure === 'string' ? failure : failure.message
            return { ok: false, message: `${couldNot}: ${why.replace(/\.$/, '')}.` }
          }
          if (chosen === n) {
            // The boxes, spots and patches are read again through the take as it is cut now.
            const answer = await publish(found, { png, board, take }, (previous) =>
              previous ? { ...previous, look: wanted } : null,
            )
            if (!answer.ok) {
              await restore()
              return answer
            }
          }
          return { ok: true }
        } finally {
          recutDone()
        }
      })
    },

    async accept(projectFile, id) {
      const found = await resolve(projectFile, id)
      if (!found || !('row' in found)) return found
      return engine.inTurn(found.projectFile, found.id, () =>
        choices().run(`image-choice\0${projectFile}`, async (): Promise<ImageTakesAnswer> => {
          const unreadable: Problem[] = []
          const lock = await lockNow(found, unreadable)
          if (!lock)
            return {
              ok: false,
              message: unreadFile('The images lock could not be read.', unreadable),
            }
          const chosen = lock[id]
          if (!chosen) return { ok: false, message: 'No take is chosen for this image.' }
          // The image's words and style read again in the turn: one saved since `found` was read
          // is what is accepted, never the one before it.
          const fresh = await resolve(projectFile, id)
          if (!fresh || !('row' in fresh))
            return { ok: false, message: 'The image could not be read again.' }
          const now = fresh.row.madeFrom
          const reasons = outOfDateReasons(now, chosen)
          if (!reasons.length)
            return { ok: false, message: 'Nothing has changed since the take was chosen.' }
          if (!acceptableReasons(reasons)) {
            const at = sizeOfPicture(chosen)
            return {
              ok: false,
              message: `A changed size cannot be accepted: the image was made at ${at.width}×${at.height} and is now ${now.width}×${now.height}. Bring the image to the game's look instead.`,
            }
          }
          lock[id] = { ...chosen, words: now.words, style: now.style }
          return writeOrRefuse(found.root, IMAGES_LOCK_FILE, formatImageLock(lock)).then(
            () => ({ ok: true as const }),
            refusalAnswer('accepting the take failed', (sentence) => `${sentence}.`),
          )
        }),
      )
    },

    async behind(projectFile, id) {
      const found = await resolve(projectFile, id)
      return found && 'row' in found ? found.row.reasons : null
    },

    async unaccept(projectFile, id) {
      const found = await resolve(projectFile, id)
      if (!found || !('row' in found)) return found
      return engine.inTurn(found.projectFile, found.id, () =>
        choices().run(`image-choice\0${projectFile}`, async (): Promise<ImageTakesAnswer> => {
          const unreadable: Problem[] = []
          const lock = await lockNow(found, unreadable)
          if (!lock)
            return {
              ok: false,
              message: unreadFile('The images lock could not be read.', unreadable),
            }
          const chosen = lock[id]
          if (!chosen) return { ok: false, message: 'No take is chosen for this image.' }
          const board = await readBoard(found)
          if ('ok' in board) return board
          const take = board.takes.find((t) => t.n === chosen.take)
          const nothing = { ok: false, message: 'Nothing was accepted for this take.' } as const
          // A copy was made from no words of this image's, so there is nothing to go back to.
          if (!take || take.copiedFrom) return nothing
          const made = madeBeforeAccept(take)
          if (made.words === chosen.words && made.style === chosen.style) return nothing
          lock[id] = { ...chosen, words: made.words, style: made.style }
          return writeOrRefuse(found.root, IMAGES_LOCK_FILE, formatImageLock(lock)).then(
            () => ({ ok: true as const }),
            refusalAnswer('putting the take back out of date failed', (sentence) => `${sentence}.`),
          )
        }),
      )
    },

    async unchoose(projectFile, id) {
      const found = await resolve(projectFile, id)
      if (!found || !('row' in found)) return found
      return engine.inTurn(found.projectFile, found.id, async () => {
        // Before the image-choice turn, as in choose: saving a box holds the edits and then waits for it.
        // A lock entry with no take number leaves the boxes of no take yet where they are.
        if (found.row.chosen.known && found.row.chosen.take !== null) {
          const { take } = found.row.chosen
          const adopted = await adoptImageAreas(projectFile, id, take, found.row)
          if (adopted && !adopted.ok) return notAdopted(adopted)
        }
        return choices().run(
          `image-choice\0${projectFile}`,
          async (): Promise<ImageTakesAnswer> => {
            const problems: Problem[] = []
            const manifest = await manifestNow(found, problems)
            const lock = await lockNow(found, problems)
            if (!manifest)
              return {
                ok: false,
                message: unreadFile('The images manifest could not be read.', problems),
              }
            if (!lock)
              return {
                ok: false,
                message: unreadFile('The images lock could not be read.', problems),
              }
            if (!lock[id]) return { ok: false, message: 'No take is chosen for this image.' }
            // As in choose. A board that cannot be read has no take to keep it on.
            const board = await readBoard(found)
            const unsaved = 'ok' in board ? null : await saveAccept(found, board, lock[id])
            if (unsaved) return unsaved
            const had = id in manifest
            const home = listedPlace(found.config.clips, id, manifest[id])
            const recorded = lock[id].saved?.file
            // The lock is a file of the game's repository: only a picture is ever deleted on its word.
            // A recorded file that may not be touched is left, and so is every other.
            const saved = !recorded
              ? found.row.place && !had
                ? null
                : home
              : (await mayTouch(found.root, recorded))
                ? recorded
                : null
            // Every patch's picture goes with the image, also of one the game stopped asking for.
            const patches = new Set([
              ...found.row.patches.map((patch) => patch.id),
              ...Object.keys((manifest[id]?.patches ?? {}) as Record<string, ManifestPatch>),
            ])
            delete manifest[id]
            delete lock[id]
            const taken = await takeOut({
              root: found.root,
              clips: dirname(saved ?? home),
              file: saved === null ? null : basename(saved),
              manifest: had ? found.config.manifest : null,
              manifestNow: `${JSON.stringify(sorted(manifest), null, 2)}\n`,
              last: IMAGES_LOCK_FILE,
              lastNow: formatImageLock(lock),
            })
            if (taken.ok) await removePatchClips(found.root, found.config.clips, id, patches)
            return taken
          },
        )
      })
    },

    async drop(projectFile, id, n) {
      const found = await resolve(projectFile, id)
      if (!found || !('row' in found)) return found
      const outcome = await changeBoard(
        found,
        async (board): Promise<ImageTakesAnswer | { dropped: ImageBoardTake }> => {
          const problems: Problem[] = []
          const lock = await lockNow(found, problems)
          if (!lock) return { ok: false, file: IMAGES_LOCK_FILE, problems }
          const take = board.takes.find((t) => t.n === n)
          if (!take) return { ok: false, message: 'That take is not on the board.' }
          if (lock[id]?.take === n) {
            return { ok: false, message: takeIsChosenText(found.row) }
          }
          board.takes = dropFromChains(board.takes, n, lock[id]?.take ?? null)
          return { dropped: take }
        },
      )
      if (!outcome || !('dropped' in outcome)) return outcome
      checks.forget(projectFile, id, n)
      await rm(resolveInRoot(found.root, pictureOf(id, n)), { force: true })
      await rm(resolveInRoot(found.root, gameOf(id, n)), { force: true })
      return { ok: true }
    },

    async markSeen(projectFile, id, n) {
      const found = await resolve(projectFile, id)
      if (!found || !('row' in found)) return found
      const outcome = await changeBoard(found, (board): ImageTakesAnswer => {
        const take = board.takes.find((t) => t.n === n)
        if (!take) return { ok: false, message: 'That take is not on the board.' }
        take.seen = true
        return { ok: true }
      })
      return outcome
    },

    async wave(projectFile, id, n, waved) {
      const found = await resolve(projectFile, id)
      if (!found || !('row' in found)) return found
      return changeBoard(found, (board): ImageTakesAnswer => {
        const take = board.takes.find((t) => t.n === n)
        if (!take) return { ok: false, message: 'That take is not on the board.' }
        if (!take.check) return { ok: false, message: 'That take has not been checked.' }
        // Waving again never takes back what an earlier wave covered.
        const covered = take.waved === true && !take.wavedUnframed
        if (waved) take.waved = true
        else delete take.waved
        if (waved && !covered && take.check.found.frame && frameIsCut(take))
          take.wavedUnframed = true
        else delete take.wavedUnframed
        return { ok: true }
      })
    },

    async checkAgain(projectFile, id, n) {
      const found = await resolve(projectFile, id)
      if (!found || !('row' in found)) return found
      const board = await readBoard(found)
      if ('ok' in board) return board
      if (!board.takes.some((t) => t.n === n)) {
        return { ok: false, message: 'That take is not on the board.' }
      }
      checks.again(projectFile, id, n)
      return { ok: true }
    },

    async making(projectFile) {
      const summary: Record<string, ImageMakingSummary> = {}
      const secondsOf = await secondsFor(projectFile)
      const prefix = `${projectFile}\0`
      const ofEntries = engine.making(projectFile, (entries) => {
        let takes = 0
        let left = 0
        let failed = 0
        for (const entry of entries) {
          if (entry.state === 'failed') {
            failed++
            continue
          }
          takes++
          const seconds = secondsOf(entry)
          left +=
            entry.state === 'waiting'
              ? seconds
              : Math.max(0, seconds - (now() - entry.startedAt) / 1000)
        }
        return { takes, left, failed }
      })
      const ids = new Set(Object.keys(ofEntries))
      for (const key of stoppedCount.keys())
        if (key.startsWith(prefix)) ids.add(key.slice(prefix.length))
      for (const id of ids) {
        const { takes, left, failed } = ofEntries[id] ?? { takes: 0, left: 0, failed: 0 }
        const stopped = stoppedCount.get(`${prefix}${id}`) ?? 0
        if (takes || failed || stopped) summary[id] = { takes, left, failed, stopped }
      }
      return summary
    },

    async gameFile(projectFile, id, name) {
      if (!/^[1-9]\d*$/.test(name)) return null
      const found = await resolve(projectFile, id)
      if (!found || !('row' in found)) return null
      const file = resolveInRoot(found.root, gameOf(id, Number(name)))
      if (!(await Bun.file(file).exists())) return null
      // What the game will get: with the name or the disc on it, when it can be laid (as-325c).
      const ask = found.row.laidOn?.ask ?? null
      const png = ask && (await readablePng(file))
      const laid = png ? await layOnPicture(found.root, ask, png) : null
      const made = laid && laid !== 'waiting' ? laid.png : null
      if (!isJpegPicture(found.row)) return made ?? file
      // As a JPEG as the game will get it, so the squeeze shows before the take is chosen.
      const jpeg = await gameJpeg(made ?? (await Bun.file(file).bytes()))
      return new Blob([jpeg], { type: 'image/jpeg' })
    },

    lookRun(projectFile) {
      return lookRuns.get(projectFile) ?? null
    },

    async notices(projectFile) {
      // The run is copied before the disk is read: it is changed in place, and one that ends while
      // the disk is read must not be answered as over beside the notices from before its end.
      const going: LookRunView | undefined = lookRuns.get(projectFile)
      const run: LookRunView | null = going ? { ...going, failed: [...going.failed] } : null
      const opened = await openProject(projectFile)
      if (!opened.ok || !opened.project.images) return null
      const summary = await readImages(dirname(projectFile), opened.project, [], upscalerDir)
      if (!summary) return null
      const { lookNotice, upscaleNotice } = summary
      // A failure is told as the image is now. One that left patches out of the game names those
      // still out, since a new take puts one back; any other goes once a new take, or anything
      // else, has left the image with nothing to bring (as-78j5).
      const rows = summary.acts.flatMap((act) => act.rows)
      /** A failure as it stands now: none once nothing of the image is left to put right. */
      const standing = (failure: LookRunView['failed'][number]) => {
        const row = rows.find((r) => r.id === failure.id)
        if (failure.unshown) {
          const unshown = unshownPatches(row?.patches ?? [])
          return unshown.length ? [{ ...failure, unshown }] : []
        }
        return row?.takesOld || row?.awaitsUpscaler ? [failure] : []
      }
      // One that is over is forgotten, so a later change of look does not bring its reason back.
      if (going && run && !run.running) {
        const over = new Set(run.failed.filter((failure) => !standing(failure).length))
        going.failed = going.failed.filter((failure) => !over.has(failure))
      }
      return {
        lookNotice,
        upscaleNotice,
        run: run && { ...run, failed: run.failed.flatMap(standing) },
      }
    },

    async layOn(projectFile, { act, old }) {
      const opened = await openProject(projectFile)
      if (!opened.ok) return opened
      const summary = await readImages(dirname(projectFile), opened.project, [])
      const acts = summary?.acts.filter((a) => act === undefined || a.id === act) ?? []
      const rows = new Map(acts.flatMap((a) => a.rows.map((row) => [row.id, row] as const)))
      const wanted = [...rows.values()].filter(
        (row) => row.laidOn?.needsLaying || (old && row.laidOn?.oldLettering),
      )
      const failures: string[] = []
      for (const row of wanted) {
        const failure = await layImage(projectFile, row.id).catch(
          refusalAnswer('laying on a picture failed', (sentence) => `${sentence}.`),
        )
        if (failure === null) continue
        const why = typeof failure === 'string' ? failure : failure.message
        failures.push(`${row.title}: ${why.replace(/\.$/, '')}.`)
      }
      if (failures.length) return { ok: false, message: failures.join(' ') }
      // With `old`, what is said is how many got the new lettering, not what else went along.
      const counted = old ? wanted.filter((row) => row.laidOn?.oldLettering) : wanted
      return { ok: true, laid: counted.length }
    },

    async bringAll(projectFile) {
      if (lookRuns.get(projectFile)?.running) {
        return { ok: false, message: 'Images are already being brought to the new look.' }
      }
      // The slot is taken before anything is awaited, so a second press cannot start a second run.
      const run: LookRunView = { running: true, total: 0, done: 0, failed: [] }
      lookRuns.set(projectFile, run)
      const release = () => {
        if (lookRuns.get(projectFile) === run) lookRuns.delete(projectFile)
      }
      const opened = await openProject(projectFile).catch((error) => {
        release()
        throw error
      })
      if (!opened.ok || !opened.project.images) {
        release()
        return opened.ok ? null : opened
      }
      const summary = await readImages(dirname(projectFile), opened.project, [], upscalerDir)
      // Takes waiting for the upscaler are brought too, unless any weights they wait for are still
      // to download: then the page says so with the command, and they all go once it has run.
      const waited = !summary?.upscaleNotice?.download.length
      // an image several acts list has a row in each, and is brought once
      const titles = new Map(
        (summary?.acts ?? [])
          .flatMap((act) => act.rows)
          .filter((r) => r.takesOld || (waited && r.awaitsUpscaler))
          .map((r) => [r.id, r.title]),
      )
      const ids = [...titles.keys()]
      if (!ids.length) {
        release()
        return { ok: true }
      }
      run.total = ids.length
      queueForLook(projectFile, ids)
      void (async () => {
        for (const [id, title] of titles) {
          try {
            const failure = await bringImage(projectFile, id).catch(
              refusalAnswer('bringing the image to the new look failed', (s) => `${s}.`),
            )
            if (failure) {
              const reason = typeof failure === 'string' ? failure : failure.message
              const unshown = await unshownNow(projectFile, id)
              run.failed.push({ id, title, reason, ...(unshown.length && { unshown }) })
            }
          } catch (error) {
            run.failed.push({ id, title, reason: describeFailure(error) })
          }
          leaveLookQueue(projectFile, id)
          run.done++
        }
        run.running = false
        if (!run.failed.length) release()
      })()
      return { ok: true }
    },

    async takeFile(projectFile, id, name) {
      if (!/^[1-9]\d*$/.test(name)) return null
      const found = await resolve(projectFile, id)
      if (!found || !('row' in found)) return null
      const file = resolveInRoot(found.root, pictureOf(id, Number(name)))
      return (await Bun.file(file).exists()) ? file : null
    },

    async measureTake(projectFile, id, name) {
      const file = await this.takeFile(projectFile, id, name)
      if (!file) return null
      try {
        const picture = decodePng(await Bun.file(file).bytes())
        return { width: picture.width, height: picture.height, edge: edgeColour(picture) }
      } catch {
        return null
      }
    },

    async inTheWayFile(projectFile, id) {
      const found = await resolve(projectFile, id)
      if (!found || !('row' in found) || !found.row.place?.occupied) return null
      return gameFilePath(found.root, found.row.place.file)
    },

    async currentFile(projectFile, id) {
      const found = await resolve(projectFile, id)
      if (!found || !('row' in found)) return null
      const problems: Problem[] = []
      const lock = await lockNow(found, problems)
      if (lock?.[id]) {
        return clipOf(found)
      }
      // While the lock cannot be read, what the game shows is not known.
      if (!lock) return null
      return found.row.gameFile ? gameFilePath(found.root, found.row.gameFile.file) : null
    },
  }
}
