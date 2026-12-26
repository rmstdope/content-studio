import { existsSync } from 'node:fs'
import type { z } from 'zod'
import { CACHE_DIR } from '../core/project'
import { ImageBoardSchema, type ImageBoardTake } from '../core/imageTakes'
import type { Window } from '../core/imagePixels'
import { resolveInRoot } from '../core/paths'
import { trimOf } from '../core/wornEdges'
import { cutKey } from '../core/imageLook'
import { WORN_RIMS_VERSION, WornRimsSchema } from '../core/wornRims'
import { readJson, writeOrRefuse } from './files'
import { createSerial } from './serial'
import { findRimInFile } from './wornRimPool'

/** Where the model's pictures and the boards are kept (as `imageLists` has them). */
const IMAGE_TAKES_DIR = `${CACHE_DIR}/image-takes`
const IMAGE_BOARD_DIR = `${CACHE_DIR}/images`

/** Where the rims found are kept, in the studio's cache. */
export const WORN_RIMS_FILE = `${CACHE_DIR}/worn-rims.json`

/**
 * After this many new answers the file is written, so a studio stopped during a long first look
 * starts again from there.
 */
export const SAVE_EVERY = 25

/** One picture's answer, and the size and time of the picture it is for. */
type Kept = z.infer<typeof WornRimsSchema>['rims'][string]

/** A project's rims: those kept, those found since, and the pictures that could not be read. */
interface Rims {
  rims: Map<string, Kept>
  /** Kept only while the studio runs: what stopped the reading may be gone by the next start. */
  unread: Set<string>
  /** Whether there is something the file does not have yet. */
  changed: boolean
  /** How many answers have been found since the last write was asked for. */
  found: number
}

/** The rims of each project, by its root, read from its cache once. */
const projects = new Map<string, Promise<Rims>>()

/** The looks under way, so two reads at once never decode a picture twice. */
const looking = new Map<string, Promise<Window | null>>()

/** One write of a project's file at a time. */
const writes = createSerial()

/** The rims of the project at `root`: a file that is missing, broken or of another version is none. */
function rimsOf(root: string): Promise<Rims> {
  let rims = projects.get(root)
  if (!rims) {
    rims = readJson(resolveInRoot(root, WORN_RIMS_FILE)).then((json) => {
      const file = json.status === 'ok' ? WornRimsSchema.safeParse(json.value) : undefined
      return {
        rims: new Map(Object.entries(file?.success ? file.data.rims : {})),
        unread: new Set<string>(),
        changed: false,
        found: 0,
      }
    })
    projects.set(root, rims)
  }
  return rims
}

/** Forgets what is in memory for the project at `root`, as a new start of the studio does (tests). */
export function forgetRims(root: string): void {
  projects.delete(root)
}

/**
 * Writes the rims found since the last write to the cache. A write that is refused is tried again
 * with the next one: without the file a later start only looks again.
 */
export function saveRims(root: string): Promise<void> {
  return writes.run(root, async () => {
    const store = await projects.get(root)
    if (!store?.changed) return
    store.changed = false
    const rims = Object.fromEntries([...store.rims].sort(([a], [b]) => (a < b ? -1 : 1)))
    const text = `${JSON.stringify({ version: WORN_RIMS_VERSION, rims })}\n`
    await writeOrRefuse(root, WORN_RIMS_FILE, text).catch(() => {
      store.changed = true
    })
  })
}

/**
 * The rim of a take's own picture, found once per picture and kept (`saveRims`) while its size and
 * time stay the same; null when it has none worth cutting or cannot be read (also remembered, so a
 * broken picture is not decoded on every poll). Undefined when there is no picture.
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
  const store = await rimsOf(root)
  const name = `${id}/${n}`
  const { size, lastModified: modified } = file
  const known = store.rims.get(name)
  if (known?.size === size && known.modified === modified) return known.rim
  const key = `${path}\0${size}\0${modified}`
  if (store.unread.has(key)) return null
  let look = looking.get(key)
  if (!look) {
    look = findRimInFile(path)
      .then(
        async (rim) => {
          store.rims.set(name, { size, modified, rim })
          store.changed = true
          if (++store.found >= SAVE_EVERY) {
            store.found = 0
            await saveRims(root)
          }
          return rim
        },
        () => {
          store.unread.add(key)
          return null
        },
      )
      .finally(() => looking.delete(key))
    looking.set(key, look)
  }
  return look
}

/**
 * Looks at the pictures of every take of these images that has no answer yet, side by side: the
 * one-by-one reads that follow then find theirs. A board that cannot be read has none to look at.
 */
export async function lookAhead(root: string, ids: readonly string[]): Promise<void> {
  const { rims } = await rimsOf(root)
  await Promise.all(
    ids.map(async (id) => {
      // One with an answer kept is left to the read that follows, which checks its picture.
      const takes = (await boardTakes(root, id)).filter((take) => !rims.has(`${id}/${take.n}`))
      await Promise.all(
        takes.map(async (take) => {
          if (take.trim !== undefined || take.edges === 'kept') return
          const picture = resolveInRoot(root, `${IMAGE_TAKES_DIR}/${id}/${take.n}.png`)
          if (existsSync(picture)) await rimOf(root, id, take.n, true)
        }),
      )
    }),
  )
}

/** The takes on an image's board; none when there is no board that can be read. */
async function boardTakes(root: string, id: string): Promise<ImageBoardTake[]> {
  try {
    const text = await Bun.file(resolveInRoot(root, `${IMAGE_BOARD_DIR}/${id}.json`)).text()
    return ImageBoardSchema.parse(JSON.parse(text)).takes
  } catch {
    return []
  }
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
  const take = (await boardTakes(root, id)).find((t) => t.n === n)
  return take ? trimOf(take) : null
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
