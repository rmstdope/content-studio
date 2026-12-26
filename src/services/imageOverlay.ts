import { stat } from 'node:fs/promises'
import type { GameImage } from '../core/images'
import {
  isSolid,
  layDisc,
  layLettering,
  type LaidRecord,
  type LetteringState,
  type OverlayAsk,
} from '../core/imageOverlay'
import type { Pixels } from '../core/imagePixels'
import { resolveInRoot } from '../core/paths'
import { decodePng, encodePng } from './png'

/** The lettering as read: its state, and its pixels when it is usable. */
interface Lettering {
  state: LetteringState
  pixels?: Pixels
}

/**
 * What a lettering file last read gave, by path, kept while its time and size stay: every read of
 * the Images pages asks, and the file is a large picture.
 */
const read = new Map<string, { mtime: number; size: number; lettering: Lettering }>()

async function letteringAt(root: string, file: string): Promise<Lettering> {
  let path: string
  let found: { mtimeMs: number; size: number }
  try {
    path = resolveInRoot(root, file)
    found = await stat(path)
  } catch {
    return { state: { status: 'missing' } }
  }
  const known = read.get(path)
  if (known && known.mtime === found.mtimeMs && known.size === found.size) return known.lettering
  let lettering: Lettering
  try {
    const bytes = new Uint8Array(await Bun.file(path).arrayBuffer())
    const pixels = decodePng(bytes)
    const { width, height } = pixels
    lettering = isSolid(pixels)
      ? { state: { status: 'solid' } }
      : {
          state: { status: 'ok', width, height, version: Bun.hash(bytes).toString(16) },
          pixels,
        }
  } catch {
    lettering = { state: { status: 'unreadable' } }
  }
  read.set(path, { mtime: found.mtimeMs, size: found.size, lettering })
  return lettering
}

/** The supplied lettering at `file` (inside the project), as it is now. The studio only reads it. */
export async function readLettering(root: string, file: string): Promise<LetteringState> {
  return (await letteringAt(root, file)).state
}

/** The lettering files the images ask for, by path, as they are now. */
export async function readLetterings(
  root: string,
  images: readonly Pick<GameImage, 'lettering'>[],
): Promise<Record<string, LetteringState>> {
  const files = new Set(images.flatMap((image) => (image.lettering ? [image.lettering.file] : [])))
  const states: Record<string, LetteringState> = {}
  for (const file of files) states[file] = await readLettering(root, file)
  return states
}

/**
 * The game's version of a take (`png`, the painting) with what is asked laid on it, and what the
 * picture then carries; `waiting` while it asks for a lettering that is not usable.
 */
export async function layOnPicture(
  root: string,
  ask: OverlayAsk | null,
  png: Uint8Array,
): Promise<{ png: Uint8Array; laid?: LaidRecord } | 'waiting'> {
  if (!ask) return { png }
  if (ask.kind === 'disc') {
    return {
      png: encodePng(layDisc(decodePng(png), ask.colour)),
      laid: { disc: { colour: ask.colour } },
    }
  }
  const { state, pixels } = await letteringAt(root, ask.file)
  if (state.status !== 'ok' || !pixels) return 'waiting'
  const { file, x, y, width, height } = ask
  return {
    png: encodePng(layLettering(decodePng(png), pixels, ask)),
    laid: { lettering: { file, x, y, width, height, version: state.version } },
  }
}
