/** Where the pictures of an image's take and of its patches' takes are. */

import { tag } from './TakePicture'

const base = (image: string) => `/api/images/${encodeURIComponent(image)}`

/**
 * The image's take `n` as the model made it, or as the game gets it under `lookKey`. An old game
 * picture has its own address, so that the new one is asked for when it lands, and so does a
 * JPEG one (as-lnbi).
 */
export function takeSource(
  image: string,
  n: number,
  game: boolean,
  lookKey: string | null,
  old: boolean,
  jpeg = false,
): string {
  if (!game) return `${base(image)}/takes/${n}`
  return `${base(image)}/takes/${n}/game?v=${tag(`${lookKey ?? ''}${n}${old ? 'old' : ''}${jpeg ? 'jpg' : ''}`)}`
}

/** A patch's take `n`, laid over the picture; `version` tells the game's pictures of it apart. */
export function patchTakeSource(
  image: string,
  patch: string,
  n: number,
  game: boolean,
  version: string,
): string {
  const at = `${base(image)}/patches/${encodeURIComponent(patch)}/takes/${n}`
  return game ? `${at}/game?v=${version}` : at
}
