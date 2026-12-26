import { isJpegName } from '../core/imagePlaces'

/** How hard a JPEG picture is squeezed: high, so only the smallest details blur. Not a setting. */
const QUALITY = 92

/**
 * The JPEG of the PNG `png`, as the game gets a picture it names `.jpg` (as-lnbi). The same PNG
 * gives the same bytes, so what the page shows is what the game's file holds.
 */
export async function gameJpeg(png: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await new Bun.Image(png).jpeg({ quality: QUALITY }).bytes())
}

/** A picture's bytes in the kind the name `file` says, encoded again only when they are the other. */
export async function asNamed(bytes: Uint8Array, file: string): Promise<Uint8Array> {
  const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8
  if (isJpegName(file)) return jpeg ? bytes : gameJpeg(bytes)
  return jpeg ? new Bun.Image(bytes).png().bytes() : bytes
}
