import { readFile, rm } from 'node:fs/promises'
import { formatImageLock, type ImageLock } from '../core/images'
import { defaultPlace, isJpegName, samePlace } from '../core/imagePlaces'
import type { ImageManifest } from '../core/imageTakes'
import { resolveInRoot } from '../core/paths'
import { refusalSentence, writeOrRefuse, writeTogether, WriteRefused } from './files'
import { asNamed } from './jpeg'
import { mayTouch, shaAt, shaOf, staysInside } from './placeDisk'
import { IMAGES_LOCK_FILE } from '../core/project'
import { errorText } from '../core/failure'

/** Why a file is not written into a folder that leads out of the project. */
export const OUTSIDE_REASON = "the folder leads outside the game's own folder"

/**
 * Writes files together, answering with the failed file and the system's reason when one is
 * refused: what was written is put back as it was.
 */
export async function writeAt(
  root: string,
  writes: readonly (readonly [string, string | Uint8Array])[],
  inside: readonly string[],
): Promise<{ ok: true } | { ok: false; file: string; reason: string }> {
  for (const file of inside) {
    if (!(await staysInside(root, file))) return { ok: false, file, reason: OUTSIDE_REASON }
  }
  let failed: { file: string; reason: string } | null = null
  const written = await writeTogether(root, writes, {
    write: (at, path, text) =>
      writeOrRefuse(at, path, text).catch((error: unknown) => {
        if (error instanceof WriteRefused) failed ??= { file: error.file, reason: error.reason }
        throw error
      }),
  })
  if (written.ok) return written
  return { ok: false, ...(failed ?? { file: '', reason: written.message }) }
}

/** What a refused write says after "could not be saved to <file>: ". */
export const reasonAt = (target: string, failed: { file: string; reason: string }) =>
  failed.file === target || failed.file === ''
    ? failed.reason
    : `${failed.file} could not be written: ${failed.reason}`

/**
 * Removes a file the studio saved, once nothing records it any more; a failure is only logged. One
 * that may not be touched, or whose bytes are no longer `sha`, is not the studio's and is left.
 */
export async function removeSaved(root: string, file: string, sha?: string): Promise<void> {
  if (!(await mayTouch(root, file))) return
  if (sha !== undefined && (await shaAt(root, file)) !== sha) return
  await rm(resolveInRoot(root, file), { force: true }).catch((error: unknown) => {
    console.error('removing the old picture failed', error)
  })
}

/**
 * Forgets any other picture whose file is one of `files`, about to be written over: its lock entry
 * (which records that file, or records none and so means its file among the game's pictures) and
 * its manifest entry. Its picture is nowhere any more, and it must never move or delete what is
 * there now, nor the game show it as that picture. Only a picture the game no longer lists, or one
 * the user was asked about, can lose a file this way.
 */
export function forgetWrittenOver(
  { lock, manifest, clips }: { lock: ImageLock; manifest: ImageManifest; clips: string },
  files: readonly string[],
  writers: ReadonlySet<string>,
): void {
  const written = (file: string) => files.some((other) => samePlace(other, file))
  for (const id of new Set([...Object.keys(lock), ...Object.keys(manifest)])) {
    if (writers.has(id)) continue
    // Its file among the game's pictures: the one the manifest names, else of either kind (as-lnbi).
    const listedAs = manifest[id] && written(`${clips}/${String(manifest[id].file)}`)
    const atHome = manifest[id]
      ? listedAs
      : written(defaultPlace(clips, id)) || written(defaultPlace(clips, id, true))
    const saved = lock[id]?.saved?.file
    if (lock[id]?.unwritten && !saved && !manifest[id]) continue
    if (saved ? written(saved) : atHome) delete lock[id]
    if (listedAs) delete manifest[id]
  }
}

/** One chosen picture to move from where it is to where the game wants it. */
export interface Move {
  id: string
  title: string
  width: number
  height: number
  from: string
  to: string
  /** Its file among the game's other pictures, where it is listed in the manifest. */
  home: string
}

/**
 * Moves these pictures at once, in a choice turn that has read the lock and the manifest: the new
 * files, the manifest (which lists a picture only among the game's others) and the lock go in
 * together, then the old files that are no picture's new one are removed.
 */
export async function movePictures(
  root: string,
  { manifest: manifestPath, clips }: { manifest: string; clips: string },
  manifest: ImageManifest,
  lock: ImageLock,
  moves: readonly Move[],
): Promise<{ ok: true } | { ok: false; message: string }> {
  const writes: [string, string | Uint8Array][] = []
  const listedBefore = JSON.stringify(manifest)
  const moved = new Map<string, string>()
  for (const move of moves) {
    if (!(await mayTouch(root, move.from))) {
      return {
        ok: false,
        message: `${move.title} could not be moved to ${move.to}: ${move.from} is not a picture inside the game's own folder. Nothing was changed.`,
      }
    }
  }
  try {
    for (const move of moves) {
      // Read before anything is written, so pictures that swap places keep their own bytes.
      const was = new Uint8Array(await readFile(resolveInRoot(root, move.from)))
      // A new name of the other kind gets the picture in that kind (as-lnbi).
      const picture = await asNamed(was, move.to)
      writes.push([move.to, picture])
      moved.set(move.from, shaOf(was))
      // The record of what the studio wrote goes along: a file edited since is still asked about.
      const recorded = lock[move.id]!.saved?.sha
      const sha = recorded === undefined || recorded === shaOf(was) ? shaOf(picture) : recorded
      lock[move.id] = { ...lock[move.id]!, saved: { file: move.to, sha } }
      if (samePlace(move.to, move.home)) {
        const { width, height } = move
        const kind = isJpegName(move.to) ? 'jpg' : 'png'
        manifest[move.id] = { file: `${move.id}.${kind}`, width, height }
      } else delete manifest[move.id]
    }
  } catch (error) {
    const sentence = refusalSentence(error) ?? errorText(error)
    return { ok: false, message: `${sentence}. Nothing was changed.` }
  }
  forgetWrittenOver(
    { lock, manifest, clips },
    moves.map((move) => move.to),
    new Set(moves.map((move) => move.id)),
  )
  const sorted = Object.fromEntries(Object.entries(manifest).sort(([a], [b]) => (a < b ? -1 : 1)))
  if (JSON.stringify(manifest) !== listedBefore) {
    writes.push([manifestPath, `${JSON.stringify(sorted, null, 2)}\n`])
  }
  writes.push([IMAGES_LOCK_FILE, formatImageLock(lock)])
  const written = await writeAt(
    root,
    writes,
    moves.map((move) => move.to),
  )
  if (!written.ok) {
    const move = moves.find((m) => m.to === written.file) ?? moves[0]!
    return {
      ok: false,
      message: `${move.title} could not be moved to ${move.to}: ${reasonAt(move.to, written)}. Nothing was changed.`,
    }
  }
  for (const move of moves) {
    if (!moves.some((m) => samePlace(m.to, move.from))) {
      await removeSaved(root, move.from, moved.get(move.from))
    }
  }
  return { ok: true }
}
