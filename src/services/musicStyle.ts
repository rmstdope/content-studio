import { dirname } from 'node:path'
import {
  MusicStyleSchema,
  applyStyleWords,
  formatMusicStyle,
  type StyleWords,
} from '../core/musicStyle'
import { formatMusicLock, isStyleField } from '../core/musicChoose'
import { MUSIC_LOCK_FILE, MUSIC_STYLE_FILE, type Problem } from '../core/project'
import { readResource, writeOrRefuse, refusalProblems, unread } from './files'
import { choices, lockNow } from './musicClips'
import { readMusic } from './musicLists'
import { commitFailure } from './takeOut'
import { createSerial } from './serial'
import { openProject, type ProjectFailure } from './workspace'

/** What saving words of the music style answered; null for an act the project does not have. */
export type MusicStyleResult =
  { ok: true } | { ok: false; problems: Problem[] } | ProjectFailure | null

/**
 * What accepting the style answered: the tracks now counted as made in it, and those of them that
 * are still marked because something else changed too.
 */
export type AcceptStyleResult =
  | { ok: true; accepted: string[]; stillMarked: string[] }
  | { ok: false; message: string }
  | ProjectFailure
  | null

/** Saves one at a time: each reads the file the one before wrote. */
const serial = createSerial()

/**
 * Saves the style's words for the whole game (`part` null) or one act; empty words take them away.
 * A file that cannot be read is reported and left as it is.
 */
export function setMusicStyle(
  projectFile: string,
  part: string | null,
  text: string,
): Promise<MusicStyleResult> {
  return serial.run(projectFile, async (): Promise<MusicStyleResult> => {
    const opened = await openProject(projectFile)
    if (!opened.ok) return opened
    const { project } = opened
    if (!project.music || (part !== null && !project.parts.some((p) => p.id === part))) return null
    const root = dirname(projectFile)
    const problems: Problem[] = []
    const read = await readResource(root, MUSIC_STYLE_FILE, MusicStyleSchema, problems)
    if (read === 'invalid') return { ok: false, problems }
    const next = applyStyleWords(read === 'missing' ? { acts: {} } : read, part, text)
    return writeOrRefuse(root, MUSIC_STYLE_FILE, formatMusicStyle(next)).then(
      () => ({ ok: true as const }),
      refusalProblems('saving the music style failed'),
    )
  })
}

/**
 * Counts the chosen takes of these tracks as made in the style as it is now: only the style words
 * in the lock change. A track that is not older for the style any more is left alone.
 */
export async function acceptMusicStyle(
  projectFile: string,
  ids: string[],
): Promise<AcceptStyleResult> {
  const opened = await openProject(projectFile)
  if (!opened.ok) return opened
  if (!opened.project.music) return null
  const root = dirname(projectFile)
  try {
    return await choices().run(`music-choice\0${projectFile}`, async () => {
      // Read in the choice turn, so no take chosen meanwhile is stamped over.
      const found: Problem[] = []
      const music = await readMusic(root, opened.project, found)
      if (!music?.style?.readable) {
        return { ok: false as const, message: unread('The music style cannot be read.', found) }
      }
      const unreadable: Problem[] = []
      const lock = await lockNow(root, unreadable)
      if (!lock)
        return {
          ok: false as const,
          message: unread('The music lock could not be read.', unreadable),
        }
      const asked = new Set(ids)
      const older = music.lists
        .flatMap((list) => list.tracks)
        .filter((track) => asked.has(track.id) && track.changed.some(isStyleField))
      for (const track of older) {
        const entry = lock[track.id]!
        const { style: _was, ...inputs } = entry.inputs
        const { game, act } = track.style!
        const words: StyleWords | undefined = game || act ? { game, act } : undefined
        lock[track.id] = { ...entry, inputs: { ...inputs, ...(words && { style: words }) } }
      }
      if (older.length) await writeOrRefuse(root, MUSIC_LOCK_FILE, formatMusicLock(lock))
      return {
        ok: true as const,
        accepted: older.map((track) => track.id),
        stillMarked: older
          .filter((track) => !track.changed.every(isStyleField))
          .map((track) => track.id),
      }
    })
  } catch (error) {
    const failed = commitFailure(error)
    return { ok: false, message: failed.ok === false && 'message' in failed ? failed.message : '' }
  }
}
