import { randomUUID } from 'node:crypto'
import { rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** The sound a take starts from, for "More like this…". */
export interface StartingSound {
  /** The source take's WAV, at the length the new take is asked at. */
  wav: Uint8Array
  /** The model's number for how close to stay (`likeStrength`). */
  strength: number
}

/**
 * Runs `ask` with what a worker is told of a starting sound: the path of a temporary file holding
 * it (`init_audio`), removed once the worker has answered, and its number (`init_strength`);
 * nothing when the take starts from the words alone.
 */
export async function withStartingSound<T>(
  like: StartingSound | undefined,
  ask: (told: { init_audio?: string; init_strength?: number }) => Promise<T>,
): Promise<T> {
  if (!like) return ask({})
  const path = join(tmpdir(), `content-studio-like-${randomUUID()}.wav`)
  try {
    await writeFile(path, like.wav)
    return await ask({ init_audio: path, init_strength: like.strength })
  } finally {
    await rm(path, { force: true })
  }
}
