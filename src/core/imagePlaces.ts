/**
 * Where a picture of a list of no act is saved (as-rr9a): the file the game names with `saveTo`,
 * else with the game's other pictures. Pure: what is on disk is told to it.
 */

/** Whether a file name is a JPEG's, `.jpg` or `.jpeg` in any case (as-lnbi). */
export const isJpegName = (file: string) => /\.jpe?g$/i.test(file)

/** A picture's file when the game names none: with the game's other pictures, PNG or JPEG. */
export const defaultPlace = (clips: string, id: string, jpeg = false) =>
  `${tidy(clips)}/${id}.${jpeg ? 'jpg' : 'png'}`

/** A path as written, with `/` and without `.`, empty and resolvable `..` segments. */
function tidy(path: string): string {
  const out: string[] = []
  for (const part of path.replaceAll('\\', '/').split('/')) {
    if (part === '' || part === '.') continue
    if (part === '..' && out.length && out.at(-1) !== '..') out.pop()
    else out.push(part)
  }
  return out.join('/')
}

/** Whether two paths name one file, also on a disk that ignores case. */
export const samePlace = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/**
 * The file a picture is to be saved as: `saveTo`, else its own among the game's pictures, a JPEG
 * when the game's `file` for it is one.
 */
export function wantedPlace(
  clips: string,
  image: { id: string; saveTo?: string; file?: string },
): string {
  return image.saveTo === undefined
    ? defaultPlace(clips, image.id, isJpegName(image.file ?? ''))
    : tidy(image.saveTo)
}

/** A picture whose place is looked at; `listId` is its list of no act, null for an act's. */
export interface PlacedPicture {
  id: string
  title: string
  listId: string | null
  saveTo?: string
  /** The game's own picture of it, whose kind it is saved as when it names no `saveTo`. */
  file?: string
}

const FIX = 'Fix it in the game, then Refresh from the game.'

/** What is wrong with a place of its own, apart from another picture having it; null when nothing. */
function placeFault(
  title: string,
  saveTo: string,
  manifest: string,
  letterings: readonly string[],
): string | null {
  const file = tidy(saveTo)
  if (/^([/\\]|[a-z]:)/i.test(saveTo) || file === '..' || file.startsWith('../') || !file) {
    return `${title} is to be saved outside the game's own folder (${saveTo}). ${FIX}`
  }
  const top = file.split('/')[0]!.toLowerCase()
  if (top === 'content-studio' || top === '.git' || samePlace(file, tidy(manifest))) {
    return `${title} is to be saved where the studio keeps its own files (${saveTo}). ${FIX}`
  }
  if (!/\.png$/i.test(file) && !isJpegName(file)) {
    return `${title} is to be saved in ${saveTo}, which is not a .png file. ${FIX}`
  }
  if (letterings.some((lettering) => samePlace(file, tidy(lettering)))) {
    return `${title} is to be saved over a lettering the game supplies (${saveTo}). ${FIX}`
  }
  return null
}

/** "A and B are both", "A, B and C are all". */
function together(titles: string[]): string {
  const last = titles.at(-1)!
  return `${titles.slice(0, -1).join(', ')} and ${last} are ${titles.length > 2 ? 'all' : 'both'}`
}

/**
 * The pictures of lists of no act that cannot be saved, by id, each with its sentence, and the
 * sentences of each list in turn. An act's pictures are never stopped, but hold their files.
 */
export function placeProblems(input: {
  pictures: readonly PlacedPicture[]
  clips: string
  manifest: string
  /** The lettering files the lists name: the studio writes none of them. */
  letterings?: readonly string[]
}): { byId: Map<string, string>; lines: Map<string, string[]> } {
  const byId = new Map<string, string>()
  const lines = new Map<string, string[]>()
  const say = (picture: PlacedPicture, sentence: string) => {
    if (picture.listId === null) return
    if (!byId.has(picture.id)) byId.set(picture.id, sentence)
    const list = lines.get(picture.listId) ?? []
    if (!list.includes(sentence)) lines.set(picture.listId, [...list, sentence])
  }
  const taken = new Map<string, PlacedPicture[]>()
  for (const picture of input.pictures) {
    const saveTo = picture.listId === null ? undefined : picture.saveTo
    const fault =
      saveTo === undefined
        ? null
        : placeFault(picture.title, saveTo, input.manifest, input.letterings ?? [])
    if (fault) {
      say(picture, fault)
      continue
    }
    const key = wantedPlace(input.clips, {
      id: picture.id,
      saveTo,
      file: picture.file,
    }).toLowerCase()
    taken.set(key, [...(taken.get(key) ?? []), picture])
  }
  for (const group of taken.values()) {
    const ids = new Set(group.map((picture) => picture.id))
    if (ids.size < 2) continue
    const mine = group.filter((picture) => picture.listId !== null)
    if (!mine.length) continue
    // The list's own pictures are named first: theirs is the place the game gave.
    const named = [...mine, ...group.filter((picture) => picture.listId === null)]
    const file = wantedPlace(input.clips, mine[0]!)
    const sentence = `${together(named.map((p) => p.title))} to be saved in ${file}. Each needs a file of its own. ${FIX}`
    for (const picture of mine) say(picture, sentence)
  }
  return { byId, lines }
}

/** The folder all of these files are in; null when they share only the game's folder. */
export function commonFolder(files: readonly string[]): string | null {
  const [first, ...rest] = files.map((file) => file.split('/').slice(0, -1))
  if (!first) return null
  let length = first.length
  for (const other of rest) {
    let same = 0
    while (same < length && other[same] === first[same]) same++
    length = same
  }
  return length ? first.slice(0, length).join('/') : null
}

/** What is at a path: its bytes' hash and whether they are a picture. A path with no file is left out. */
export type PlaceDisk = Readonly<Record<string, { sha: string; picture: boolean }>>

/** What the lock records of a file the studio saved. */
export interface SavedFile {
  file: string
  sha: string
}

/** Where one picture is and is to be, for its pages. */
export interface PlaceView {
  /** The file a chosen take is to be saved as. */
  file: string
  /** The file the chosen take is saved as now; null when none is saved. */
  saved: string | null
  /** `saved` is not there any more. */
  gone: boolean
  /** The game wants it in another file than `saved`. */
  old: boolean
  /** A file the studio did not save is at `file`: whether it is a picture, and its version. */
  occupied: { picture: boolean; version: string } | null
  /** Why this picture cannot be saved; null when it can. */
  problem: string | null
}

/** A picture's `PlaceView` from where it is (`current`), what the lock recorded and the disk. */
export function placeView({
  wanted,
  current,
  problem,
  saved,
  disk,
  defaultFile,
  held = false,
}: {
  wanted: string
  current: string | null
  problem: string | null
  saved: SavedFile | undefined
  disk: PlaceDisk
  /** The picture's file among the game's other pictures: the studio's folder, never asked about. */
  defaultFile?: string
  /** Another chosen picture's file is at `wanted`: that is said when it is chosen, not asked. */
  held?: boolean
}): PlaceView {
  const gone = current !== null && !disk[current]
  const old = current !== null && !gone && !problem && !samePlace(current, wanted)
  const at =
    problem || held || (defaultFile && samePlace(defaultFile, wanted)) ? undefined : disk[wanted]
  const own = at !== undefined && saved?.sha === at.sha
  return {
    file: wanted,
    saved: current,
    gone,
    old,
    occupied: at && !own ? { picture: at.picture, version: at.sha } : null,
    problem,
  }
}
