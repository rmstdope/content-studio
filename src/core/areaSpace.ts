/**
 * The most the game's own pixels measure across and down: it places everything on a picture in
 * them, whatever size the picture's file is (RetroQuest's `PICTURE_SPACE`).
 */
const GAME_PIXELS = { width: 1920, height: 1080 }

/**
 * The size, in the game's pixels, that a picture's named areas are measured in: the listed size,
 * or for a larger one its shape fitted inside 1920 × 1080, so writing the picture larger moves
 * no box.
 */
export function areaSpace({ width, height }: { width: number; height: number }): {
  width: number
  height: number
} {
  const scale = Math.min(1, GAME_PIXELS.width / width, GAME_PIXELS.height / height)
  return { width: Math.round(width * scale), height: Math.round(height * scale) }
}
