import { readFile } from 'node:fs/promises'
import { layOver, type Pixels } from '../core/imagePixels'
import { PATCH_SMALLEST, type PatchArea } from '../core/imagePatches'
import { changeOf } from '../core/imageSmallMark'
import type { MeshMark } from '../core/meshTakes'
import { resolveInRoot } from '../core/paths'
import { writeOrRefuse } from './files'
import { editStep } from './imageEditStep'
import type { ImageGenerator } from './images'
import { decodePng, encodePng } from './png'

/** A change of part of a picture, made by the edit model in place of the picture model's step. */
export interface MeshChange {
  root: string
  /** The take's folder, relative to the root; it holds `source.png`, the picture to change. */
  folder: string
  instruction: string
  /** The marked part; absent: the whole picture may change. */
  area?: MeshMark
  seed: number
}

/** The marked part in whole pixels of the picture, at least as big as the edit model takes. */
function pixelsOf(mark: MeshMark, size: { width: number; height: number }): PatchArea {
  const side = (at: number, length: number, whole: number) => {
    const long = Math.min(whole, Math.max(PATCH_SMALLEST, Math.round(length * whole)))
    return { at: Math.min(whole - long, Math.round(at * whole)), length: long }
  }
  const h = side(mark.x, mark.width, size.width)
  const v = side(mark.y, mark.height, size.height)
  return { x: h.at, y: v.at, width: h.length, height: v.length }
}

/** The patch with everything outside the mark transparent. */
function keepInside(patch: Pixels, { x, y, width, height }: PatchArea): Pixels {
  const data = new Uint8Array(patch.data.length)
  for (let row = y; row < y + height; row++) {
    const from = (row * patch.width + x) * 4
    data.set(patch.data.subarray(from, from + width * 4), from)
  }
  return { width: patch.width, height: patch.height, data }
}

/**
 * Writes the take's `work/concept.png`: the source picture with the change. With a mark only what
 * the edit changed there is laid over the source, blended as an image patch is; returns
 * whether the marked part was left as it was. The GPU is the caller's already.
 */
export async function drawMeshChange(
  generator: ImageGenerator,
  change: MeshChange,
  signal: AbortSignal = new AbortController().signal,
): Promise<{ nothing: boolean }> {
  const { root, folder, instruction, area, seed } = change
  const source = decodePng(
    new Uint8Array(await readFile(resolveInRoot(root, `${folder}/source.png`))),
  )
  const made = await editStep(
    {
      generator,
      // The mesh job holds the GPU for this step, and has freed it.
      queue: { run: (_key, job) => job() },
      free: () => {},
    },
    {
      root,
      cropFile: `${folder}/work/crop.png`,
      source,
      area: area ? pixelsOf(area, source) : null,
      words: instruction,
      model: 'klein',
      seed,
    },
    signal,
    () => {},
  )
  if (!made) return { nothing: false }
  const painted = decodePng(made.png)
  // Only the marked part changes, also where the edit grew something past it.
  const patch = area ? keepInside(painted, pixelsOf(area, source)) : painted
  const picture = area ? layOver(source, patch) : patch
  await writeOrRefuse(root, `${folder}/work/concept.png`, encodePng(picture))
  return { nothing: Boolean(area) && changeOf(patch) !== null }
}
