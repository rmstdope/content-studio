/** How hard a JPEG picture is squeezed: high, so only the smallest details blur. Not a setting. */
const QUALITY = 92

/**
 * The JPEG of the PNG `png`, as the game gets a picture it names `.jpg` (as-lnbi). The same PNG
 * gives the same bytes, so what the page shows is what the game's file holds.
 */
export async function gameJpeg(png: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await new Bun.Image(png).jpeg({ quality: QUALITY }).bytes())
}
