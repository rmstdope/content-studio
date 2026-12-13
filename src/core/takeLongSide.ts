/** The longer side of a take when the game asks for none (`images.takeSize.longSide`). */
export const DEFAULT_TAKE_LONG_SIDE = 1024

/**
 * How many times larger than a default take a picture is, for the margins given in pixels of a
 * take; never below 1, so a picture of 1024 or less keeps the margins as they are.
 */
export function marginScale(picture: { width: number; height: number }): number {
  return Math.max(1, Math.max(picture.width, picture.height) / DEFAULT_TAKE_LONG_SIDE)
}
