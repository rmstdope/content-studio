import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readFile, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { lookKeySize, type LookSize } from '../core/imageLook'
import { sameShape, type Pixels } from '../core/imagePixels'
import {
  UPSCALER_HOME,
  UPSCALER_WEIGHTS,
  upscaledSize,
  upscaleFactor,
  weightsCommand,
  type UpscaleFactor,
} from '../core/upscale'
import { GPU, gpuQueue, holdGpu, onGpuFree } from './gpu'
import { createLineWorker } from './lineWorker'
import type { Serial } from './serial'

/** Makes a picture larger for the game. Behind an interface, so tests use a fake. */
export interface Upscaler {
  /**
   * `picture` upscaled with the factor's weights and brought to exactly `size`, opaque. The same
   * picture and size give the same bytes. Rejects with the sentence saying why it cannot.
   */
  upscale(picture: Pixels, factor: UpscaleFactor, size: LookSize): Promise<Pixels>
}

/** The folder of the upscaler's weights (`UPSCALER_HOME`); no setting moves it. */
export const UPSCALER_DIR = join(homedir(), '.cache', 'realesrgan')

/** The worker script, run with uv (which installs torch and spandrel the first time). */
export const UPSCALE_WORKER = join(import.meta.dir, '../../worker/upscale.py')

/** Why the factor's weights cannot be used from `dir`, or null when they are there. */
export function missingUpscaler(dir: string, factor: UpscaleFactor): string | null {
  const { file } = UPSCALER_WEIGHTS[factor]
  if (existsSync(join(dir, file))) return null
  // The command is here as well as on Setup: a take made at an earlier size may need other weights
  // than those the project's take size asks for, which are all Setup names.
  return `The upscaler is not on this computer: ${file} is missing from ${UPSCALER_HOME}; download it with ${weightsCommand(factor)}, then try again.`
}

/**
 * `picture` as large as `size` needs before it is cut and brought to the look: itself when it is
 * already that large, else upscaled.
 */
export async function enlargeFor(
  upscaler: Upscaler,
  picture: Pixels,
  size: LookSize,
): Promise<Pixels> {
  const factor = upscaleFactor(picture, size)
  return factor === null ? picture : upscaler.upscale(picture, factor, upscaledSize(picture, size))
}

/**
 * Where a take's game version stands, for a page: its look, and what the look alone does not say.
 * `there` is whether the file is on disk, `brought` the look the board says it was brought to,
 * `size` the picture it is brought from and `dir` the folder of the upscaler's weights.
 */
export function gameStanding({
  bringing,
  queued = false,
  there,
  brought,
  key,
  size,
  game,
  dir = UPSCALER_DIR,
}: {
  bringing: boolean
  /** A Bring all run has still to bring the take's image. */
  queued?: boolean
  there: boolean
  brought: string | undefined
  key: string | null
  size: LookSize | undefined
  game: LookSize
  dir?: string
}): {
  look: 'ready' | 'bringing' | 'old' | 'missing'
  held?: 'current' | 'old'
  why?: 'lost' | 'upscaler'
  reshaped?: true
} {
  // The size the game's picture was brought to, told by its look; another shape than the image's
  // now is cropped differently from what boxes and spots are saved against.
  const was = there && brought !== undefined ? lookKeySize(brought) : null
  const reshaped = was && !sameShape(was, game)
  const shape = reshaped ? { reshaped: true as const } : {}
  if (bringing) {
    return {
      look: 'bringing',
      ...(there && { held: brought === key ? 'current' : 'old' }),
      ...shape,
    }
  }
  const factor = size ? upscaleFactor(size, game) : null
  const waits = factor !== null && missingUpscaler(dir, factor) !== null
  if (there && brought !== undefined) {
    // No page shows a picture of another shape, so it says the run is bringing the new one.
    if (queued && reshaped && !waits) return { look: 'bringing', held: 'old', ...shape }
    return { look: brought === key ? 'ready' : 'old', ...shape }
  }
  // The run is about to give the game this picture, unless the upscaler it needs is not there.
  if (queued && (there || !waits)) return { look: 'bringing' }
  if (there) return { look: 'old' }
  if (brought !== undefined) return { look: 'missing', why: 'lost' }
  return { look: 'missing', ...(waits && { why: 'upscaler' }) }
}

/** How many answers are kept: a patch's take upscales the image's take and the painted one. */
const KEPT = 2

/**
 * A Real-ESRGAN worker (worker/upscale.py), started on first use and kept until an image take
 * needs the memory. Pictures wait their turn on the GPU queue. Its last answers are kept, since
 * every patch of an image upscales the image's take again. `command` replaces the worker, `dir`
 * the folder of the weights, `hasUv` the check for uv (tests).
 */
export function createRealEsrganUpscaler({
  command = ['uv', 'run', '--quiet', '--script', UPSCALE_WORKER],
  timeoutMs = 30 * 60_000,
  dir = UPSCALER_DIR,
  queue = gpuQueue(),
  hasUv = () => Bun.which('uv') !== null,
}: {
  command?: string[]
  timeoutMs?: number
  dir?: string
  queue?: Serial
  hasUv?: () => boolean
} = {}): Upscaler & { close(): Promise<void> } {
  const worker = createLineWorker({
    name: 'The upscaler',
    command,
    timeoutMs,
    couldNotStart: (why) => `The upscaler could not start (${why}). It needs uv.`,
    killed:
      'The upscaler was stopped by the computer, most likely because it ran out of memory. Close other programs, then try again.',
  })
  const kept = new Map<string, Pixels>()

  async function run(picture: Pixels, factor: UpscaleFactor, size: LookSize): Promise<Pixels> {
    const id = randomUUID()
    const input = join(tmpdir(), `content-studio-upscale-${id}.in`)
    const output = join(tmpdir(), `content-studio-upscale-${id}.out`)
    try {
      await writeFile(input, toRgb(picture))
      await worker.request({
        weights: join(dir, UPSCALER_WEIGHTS[factor].file),
        input,
        width: picture.width,
        height: picture.height,
        output,
        outWidth: size.width,
        outHeight: size.height,
      })
      return fromRgb(await readFile(output), size)
    } finally {
      await rm(input, { force: true })
      await rm(output, { force: true })
    }
  }

  return {
    async upscale(picture, factor, size) {
      if (!hasUv()) throw new Error('uv is not on the PATH; it runs the upscaler.')
      const missing = missingUpscaler(dir, factor)
      if (missing) throw new Error(missing)
      const key = `${factor} ${picture.width}x${picture.height} ${size.width}x${size.height} ${Bun.hash(picture.data)}`
      // Ahead of the takes still waiting: a made take, or one being chosen, waits for at most the
      // one being painted.
      return queue.run(
        GPU,
        async () => {
          const answer = kept.get(key) ?? (await holdGpu('image', () => run(picture, factor, size)))
          kept.delete(key)
          kept.set(key, answer)
          if (kept.size > KEPT) kept.delete(kept.keys().next().value!)
          return answer
        },
        { ahead: true },
      )
    },
    close: () => worker.close(),
  }
}

/** A picture's colours as raw bytes, three to a pixel, as the worker reads them. */
function toRgb({ width, height, data }: Pixels): Uint8Array {
  const out = new Uint8Array(width * height * 3)
  for (let i = 0, o = 0; o < out.length; i += 4, o += 3) {
    out[o] = data[i]!
    out[o + 1] = data[i + 1]!
    out[o + 2] = data[i + 2]!
  }
  return out
}

/** The worker's raw bytes as an opaque picture of the size asked; throws when they are not it. */
function fromRgb(bytes: Uint8Array, { width, height }: LookSize): Pixels {
  if (bytes.length !== width * height * 3) {
    throw new Error(`The upscaler gave back a picture that is not ${width} × ${height}.`)
  }
  const data = new Uint8Array(width * height * 4)
  for (let i = 0, o = 0; o < bytes.length; i += 4, o += 3) {
    data[i] = bytes[o]!
    data[i + 1] = bytes[o + 1]!
    data[i + 2] = bytes[o + 2]!
    data[i + 3] = 255
  }
  return { width, height, data }
}

/**
 * The process's one upscaler, kept across `--dev` reloads like the music generators; an image take
 * frees its memory, and it starts again on the next picture.
 */
export function sharedUpscaler(): Upscaler {
  const state = globalThis as { contentStudioUpscaler?: Upscaler }
  if (!state.contentStudioUpscaler) {
    const upscaler = createRealEsrganUpscaler()
    onGpuFree(() => upscaler.close())
    state.contentStudioUpscaler = upscaler
  }
  return state.contentStudioUpscaler
}
