/** Where the pictures of an image's take and of its patches' takes are. */

import { gameAddress, type GameFacts } from './gamePicture'

const base = (image: string) => `/api/images/${encodeURIComponent(image)}`

/** The facts of a picture of the image's own take, which always has the image. */
type ImageFacts = Omit<GameFacts, 'n'> & { row: NonNullable<GameFacts['row']> }

/** The image's take `n` as the model made it, or as the game gets it with `facts`. */
export function takeSource(image: string, n: number, game: false): string
export function takeSource(image: string, n: number, game: boolean, facts: ImageFacts): string
export function takeSource(image: string, n: number, game: boolean, facts?: ImageFacts): string {
  const at = `${base(image)}/takes/${n}`
  return game && facts ? gameAddress(`${at}/game`, { ...facts, n }) : at
}

/** A patch's take `n`, laid over the picture, as the model made it or as the game gets it. */
export function patchTakeSource(
  image: string,
  patch: string,
  n: number,
  game: boolean,
  facts: Omit<GameFacts, 'n' | 'row'>,
): string {
  const at = `${base(image)}/patches/${encodeURIComponent(patch)}/takes/${n}`
  return game ? gameAddress(`${at}/game`, { ...facts, n, row: null }) : at
}
