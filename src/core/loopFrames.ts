/** The samples in an MP3 frame. */
const MP3_FRAME = 1152

/**
 * The number of samples a loop of `frames` is made, at most half an MP3 frame fewer. LAME pads the
 * end of the file to a whole frame, and when that padding is a whole frame or more (the loop's
 * count modulo 1152 is 1 to 576) Safari drops audio from the end and leaves silence (§8.5, as-9k96).
 * A count that is a whole number of frames, or has more than 576 over, is kept; one shorter than a
 * frame is too.
 */
export function loopFrames(frames: number): number {
  const over = frames % MP3_FRAME
  return frames >= MP3_FRAME && over > 0 && over <= MP3_FRAME / 2 ? frames - over : frames
}

/**
 * The count nearest `frames` that `loopFrames` keeps: at most half as far from it as trimming, so a
 * loop cut on a beat stays nearer to it, and what is judged is what is cut.
 */
export function nearestUntrimmed(frames: number): number {
  const down = loopFrames(frames)
  if (down === frames) return frames
  const up = down + Math.floor(MP3_FRAME / 2) + 1
  return frames - down <= up - frames ? down : up
}
