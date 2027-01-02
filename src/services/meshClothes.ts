import { readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { parseGlb } from '../core/glb'
import { hasLongClothes } from '../core/longClothes'
import { STEP_FILES } from './meshJob'

/** What was last read of each mesh file, with the time and size it then had. */
const read = new Map<string, { mtime: number; size: number; long: boolean }>()

/**
 * Whether the clothes of the mesh take in `folder` hide its legs, by the shape of its mesh; false
 * when the mesh is not on this computer or cannot be read. The list asks it at each read, so the
 * answer is kept while the file stays as it is.
 */
export function takeHasLongClothes(folder: string): boolean {
  const file = join(folder, STEP_FILES.clean.clean!)
  try {
    const { mtimeMs: mtime, size } = statSync(file)
    const before = read.get(file)
    if (before?.mtime === mtime && before.size === size) return before.long
    let long = false
    try {
      long = hasLongClothes(parseGlb(new Uint8Array(readFileSync(file))))
    } catch {
      // A mesh that cannot be read is not known to hide anything.
    }
    read.set(file, { mtime, size, long })
    return long
  } catch {
    return false
  }
}
