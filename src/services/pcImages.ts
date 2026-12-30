import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { LAYOUT_STRENGTH } from '../core/imageMakeLike'
import { checkImageRequest, IMAGE_MODELS, type ImageDownload } from '../core/imageModels'
import {
  CARD_OUT_OF_MEMORY,
  NO_CARD_WHY,
  NO_UV_WHY,
  NOT_YET_HEADING,
  PC_IMAGE_MODELS,
  PC_NEEDS,
  PC_NOT_BUILT,
  PC_STARTING_SECONDS,
  PC_TAKE_FAILED,
} from '../core/pcImages'
import { hubDownload } from './hubCache'
import {
  CardError,
  ImageToolError,
  runImageProcess,
  type ImageGenerator,
  type ImageRequest,
} from './images'
import { readCards, type ReadCards } from './nvidia'
import type { Machine } from './setup'

/** The worker of a Linux PC with an NVIDIA card (FLUX.2 klein through diffusers, installed by uv). */
export const PC_IMAGE_WORKER = join(import.meta.dir, '../../worker/image_cuda.py')

/** The worker's exit code for a card that ran out of memory. */
const OUT_OF_MEMORY = 3

/** The one argument of the worker for a take written to `out`. */
export function pcCommand(request: ImageRequest, out: string): Record<string, unknown> {
  return {
    prompt: request.prompt,
    width: request.width,
    height: request.height,
    seed: request.seed,
    out,
    // On the Make tab klein is given a picture to look like as its reference, as a Mac's edit is.
    ...(request.editing ? { reference: request.editing } : {}),
    ...(request.startFrom ? { startFrom: request.startFrom, strength: LAYOUT_STRENGTH } : {}),
  }
}

/**
 * Image takes on a Linux PC with an NVIDIA card: FLUX.2 klein 4B, one process per take, so the
 * card's memory is free between takes. `cards` reads the cards, `command` builds the worker's
 * command from its argument (tests).
 */
export function createPcImageGenerator({
  hubDir,
  cards = () => readCards(),
  machine = { which: (c) => Bun.which(c) !== null, platform: process.platform, arch: process.arch },
  command = (json) => ['uv', 'run', '--quiet', '--script', PC_IMAGE_WORKER, json],
  timeoutMs = 30 * 60_000,
  log = (line: string) => console.error(line),
}: {
  /** The folder of the Hugging Face downloads; left out, no model is downloaded. */
  hubDir?: string
  cards?: ReadCards
  machine?: Machine
  command?: (json: string) => string[]
  timeoutMs?: number
  /** Where the worker's own error output goes when a take fails (tests). */
  log?: (line: string) => void
} = {}): ImageGenerator {
  const download = (model: Parameters<ImageGenerator['installed']>[0]): ImageDownload =>
    model === 'klein' ? hubDownload(hubDir, IMAGE_MODELS.klein.repo, PC_NEEDS) : 'absent'
  const lost = () => new CardError(NO_CARD_WHY, 'lost')
  return {
    notBuilt: PC_NOT_BUILT,
    startingSeconds: PC_STARTING_SECONDS,
    runs: (model) => (PC_IMAGE_MODELS as readonly string[]).includes(model),
    canEdit: (model = 'klein') => model === 'klein',
    download,
    installed: (model) => download(model) === 'whole',
    async ready() {
      const unready = (reason: 'card' | 'uv', why: string) => ({
        ok: false as const,
        reason,
        message: `${NOT_YET_HEADING} ${why}`,
        why,
        fix: 'Setup says what is missing.',
      })
      if (!(await cards()).length) return unready('card', NO_CARD_WHY)
      return machine.which('uv') ? { ok: true } : unready('uv', NO_UV_WHY)
    },
    async generate(request, signal) {
      const problem = checkImageRequest(request)
      if (problem) throw new Error(problem)
      if (signal?.aborted) throw new Error('The image generator was stopped.')
      if (!(await cards()).length) throw lost()
      const out = join(tmpdir(), `content-studio-image-${randomUUID()}.png`)
      const run = command(JSON.stringify(pcCommand(request, out)))
      return runImageProcess({
        command: run,
        out,
        seed: request.seed,
        signal,
        timeoutMs,
        missing: () => new ImageToolError(PC_TAKE_FAILED, `${run[0]} could not be started`),
        async failed(code, output) {
          log(`Content Studio: the image worker failed (exit code ${code}):\n${output}`)
          // A card that no longer answers is the reason, however the worker worded its end.
          if (!(await cards()).length) return lost()
          if (code === OUT_OF_MEMORY) return new CardError(CARD_OUT_OF_MEMORY, 'memory')
          return new ImageToolError(PC_TAKE_FAILED, output.split('\n').at(-1) ?? '')
        },
      })
    },
  }
}
