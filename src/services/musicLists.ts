import {
  BriefsSchema,
  LoopListSchema,
  StingerListSchema,
  summarizeMusic,
  type Briefs,
  type MusicListInput,
  type MusicListState,
  type MusicSummary,
} from '../core/music'
import { MusicStyleSchema, type MusicStyle } from '../core/musicStyle'
import { lstat, realpath } from 'node:fs/promises'
import { relative, isAbsolute } from 'node:path'
import { resolveInRoot } from '../core/paths'
import {
  MUSIC_EDITS_FILE,
  MUSIC_STYLE_FILE,
  partPathFor,
  type Problem,
  type Project,
} from '../core/project'
import { readResource } from './files'
import { readChosen } from './musicClips'

/** The path of an act's loops list. */
export function loopsPath(project: Project, partId: string): string | null {
  const template = project.music?.from.part
  return template ? partPathFor(template, partId) : null
}

/**
 * The Music pages of a project: each act's loops, the stingers and the studio's changes to the
 * briefs, read fresh from disk. Null without a `music` section. Broken files are added to
 * `problems` with their file and JSON path, and their list is left out; a missing list is not a
 * problem, the game has not written it yet.
 */
export async function readMusic(
  root: string,
  project: Project,
  problems: Problem[],
  /** Told before each act is read, with the acts read so far. */
  onAct: (done: number) => void = () => {},
): Promise<MusicSummary | null> {
  const { music } = project
  if (!music) return null
  // A step with no loops list has no acts to count.
  onAct(0)
  const lists: MusicListInput[] = []
  const gameFiles: Record<string, boolean> = {}
  const add = async (list: MusicListInput) => {
    lists.push(list)
    Object.assign(gameFiles, await presentGameFiles(root, [list]))
  }
  const loops = music.from.part
  if (loops) {
    for (const [done, part] of project.parts.entries()) {
      if (done) onAct(done)
      const file = partPathFor(loops, part.id)
      await add({
        id: part.id,
        kind: 'act',
        title: part.title,
        file,
        state: await readList(root, file, LoopListSchema, problems),
        canRefresh: Boolean(project.refresh?.part),
      })
    }
    onAct(project.parts.length)
  }
  if (music.from.shared) {
    await add({
      id: 'stingers',
      kind: 'stingers',
      title: 'Stingers',
      file: music.from.shared,
      state: await readList(root, music.from.shared, StingerListSchema, problems),
      canRefresh: Boolean(project.refresh?.shared),
    })
  }
  const briefs = await readResource(root, MUSIC_EDITS_FILE, BriefsSchema, problems)
  const shown: Briefs = briefs === 'missing' || briefs === 'invalid' ? {} : briefs
  const summary = summarizeMusic(
    lists,
    shown,
    await readChosen(root, music, problems),
    gameFiles,
    await readStyle(root, problems),
  )
  problems.push(...summary.problems)
  return summary.music
}

/** The music style: empty when there is none yet, null when its file cannot be read. */
export async function readStyle(root: string, problems: Problem[]): Promise<MusicStyle | null> {
  const read = await readResource(root, MUSIC_STYLE_FILE, MusicStyleSchema, problems)
  return read === 'invalid' ? null : read === 'missing' ? { acts: {} } : read
}

/** One track list as `MusicListState`. */
export async function readList(
  root: string,
  path: string,
  schema: typeof LoopListSchema | typeof StingerListSchema,
  problems: Problem[],
): Promise<MusicListState> {
  const read = await readResource(root, path, schema, problems)
  return read === 'missing' || read === 'invalid'
    ? { status: read }
    : { status: 'ok', tracks: read }
}

/**
 * The path of a music file the game names, when it is a plain file inside the project root (a
 * folder, a link or a path outside the root is not one); null otherwise. Only looked at, never
 * written.
 */
export async function gameFilePath(root: string, file: string): Promise<string | null> {
  try {
    const full = resolveInRoot(root, file)
    if (!(await lstat(full)).isFile()) return null
    // A linked folder on the way must not lead out of the root.
    const real = relative(await realpath(root), await realpath(full))
    return real.startsWith('..') || isAbsolute(real) ? null : full
  } catch {
    return null
  }
}

/** Whether the file each listed track names is there, by track id. */
async function presentGameFiles(
  root: string,
  lists: MusicListInput[],
): Promise<Record<string, boolean>> {
  const found: Record<string, boolean> = {}
  for (const list of lists) {
    if (list.state.status !== 'ok') continue
    for (const track of list.state.tracks) {
      if (track.file) found[track.id] = (await gameFilePath(root, track.file)) !== null
    }
  }
  return found
}
