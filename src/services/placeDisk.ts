import { createHash } from 'node:crypto'
import { lstat, readFile, realpath } from 'node:fs/promises'
import { dirname, isAbsolute, relative, sep } from 'node:path'
import { isJpegName, type PlaceDisk } from '../core/imagePlaces'
import { resolveInRoot } from '../core/paths'

/** The hash of a file's bytes, kept while its size and time stay the same. */
const known = new Map<string, { stamp: string; sha: string; picture: boolean }>()

/** The hash by which the lock knows a file the studio saved. */
export const shaOf = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')

/** Whether bytes begin as a PNG, JPEG, GIF or WebP picture does. */
function looksLikePicture(bytes: Uint8Array): boolean {
  const head = Buffer.from(bytes.subarray(0, 12)).toString('latin1')
  return (
    head.startsWith('\x89PNG') ||
    head.startsWith('\xff\xd8\xff') ||
    head.startsWith('GIF8') ||
    (head.startsWith('RIFF') && head.endsWith('WEBP'))
  )
}

/** What is at these paths of the project; a path with no file, or outside the root, is left out. */
export async function readPlaceDisk(root: string, paths: Iterable<string>): Promise<PlaceDisk> {
  const disk: Record<string, { sha: string; picture: boolean }> = {}
  for (const path of new Set(paths)) {
    const found = await fileAt(root, path)
    if (found) disk[path] = found
  }
  return disk
}

async function fileAt(root: string, path: string) {
  try {
    const full = resolveInRoot(root, path)
    const stats = await lstat(full)
    if (stats.isDirectory()) return null
    const stamp = `${stats.size}:${stats.mtimeMs}:${stats.ino}`
    const cached = known.get(full)
    if (cached?.stamp === stamp) return { sha: cached.sha, picture: cached.picture }
    // A link that leads nowhere is still in the way.
    const bytes = await readFile(full).catch(() => new Uint8Array())
    const found = { sha: shaOf(bytes), picture: looksLikePicture(bytes) }
    known.set(full, { stamp, ...found })
    return found
  } catch {
    return null
  }
}

/**
 * Whether writing `path` would stay inside the project once its folders' links are followed: the
 * nearest folder there is must be the root or in it.
 */
export async function staysInside(root: string, path: string): Promise<boolean> {
  let folder = dirname(resolveInRoot(root, path))
  for (;;) {
    try {
      const real = relative(await realpath(root), await realpath(folder))
      return real !== '..' && !real.startsWith(`..${sep}`) && !isAbsolute(real)
    } catch {
      if (folder === dirname(folder)) return false
      folder = dirname(folder)
    }
  }
}

/**
 * Whether the studio may read or delete `path` on the lock's word: a picture, inside the project
 * once links are followed, and not among the studio's or git's own files.
 */
export async function mayTouch(root: string, path: string): Promise<boolean> {
  if (!/\.png$/i.test(path) && !isJpegName(path)) return false
  try {
    const top = relative(root, resolveInRoot(root, path)).split(sep)[0]!.toLowerCase()
    return top !== 'content-studio' && top !== '.git' && (await staysInside(root, path))
  } catch {
    return false
  }
}

/** The hash of what is at `path` now; null when no file is there. */
export async function shaAt(root: string, path: string): Promise<string | null> {
  return (await readPlaceDisk(root, [path]))[path]?.sha ?? null
}
