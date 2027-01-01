import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { GIT_NOT_FOUND } from '../core/computer'
import { errorText } from '../core/failure'
import { musicModel, type MusicModelId } from '../core/musicModels'
import { pcFolders, pcMusicFailed, pcRuns, PC_MUSIC_TIMES, PC_NO_CARD } from '../core/pcMusic'
import { CARD_OUT_OF_MEMORY, NO_CARD_WHY } from '../core/pcImages'
import type { KeepWorker } from './keptWorkers'
import { CardError, ImageToolError } from './images'
import { createAceStepWorker, PC_MUSIC_WORKER, type MusicGenerator } from './music'
import { createCardWatch, readCards, type ReadCards } from './nvidia'

/**
 * The names ACE-Step's repositories give a folder's weights when they are one file. Nothing else
 * counts: an interrupted download leaves small files and lone shards behind.
 */
const WEIGHTS = ['model.safetensors', 'diffusion_pytorch_model.safetensors']

/** Whether a model's folder has all its weights: every shard its index names, or the one file. */
function whole(folder: string): boolean {
  if (!existsSync(folder)) return false
  try {
    const files = readdirSync(folder)
    const index = files.find((name) => name.endsWith('.safetensors.index.json'))
    if (!index) return files.some((name) => WEIGHTS.includes(name))
    const listed = JSON.parse(readFileSync(join(folder, index), 'utf8')) as {
      weight_map: Record<string, string>
    }
    return Object.values(listed.weight_map).every((shard) => existsSync(join(folder, shard)))
  } catch {
    return false
  }
}

/** The folders a PC lacks in `checkpoints` to make takes with a model; all, with no folder. */
export function missingPcFolders(checkpoints: string | undefined, model: MusicModelId): string[] {
  return pcFolders(model).filter(
    (folder) => checkpoints === undefined || !whole(join(checkpoints, folder)),
  )
}

/** What a PC says of a model it makes no takes with. */
const cannotRun = (model: MusicModelId) => `${musicModel(model).name} can't run on this computer.`

/** A family a PC makes nothing with: Stable Audio's music models. */
export function pcCannotRun(): MusicGenerator {
  return {
    ready: (model) => ({ ok: false, message: cannotRun(model), fix: '' }),
    installed: () => false,
    about: () => ({ cannotRun: true }),
    async generate({ model }) {
      throw new Error(cannotRun(model))
    },
    close() {},
  }
}

/** The worker a PC's ACE-Step takes are made on: music.py's requests, on the NVIDIA card. */
function cardWorker(checkpoints: string | undefined, keep?: KeepWorker): MusicGenerator {
  return createAceStepWorker({
    keep,
    command: ['uv', 'run', '--quiet', '--script', PC_MUSIC_WORKER],
    checkpoints,
    needs: 'uv',
    ready: () => ({ ok: true }),
    // The first take installs PyTorch and ACE-Step.
    timeoutMs: 60 * 60_000,
  })
}

/**
 * ACE-Step on a Linux PC with an NVIDIA card: Balanced and Careful. A card that is gone or out of
 * memory is a `CardError`, neither of which is the model's failure. `worker` replaces the worker
 * (tests).
 */
export function createPcAceStep({
  checkpoints,
  keep,
  worker = cardWorker(checkpoints, keep),
  cards = () => readCards(),
  hasUv = () => Bun.which('uv') !== null,
  hasGit = () => Bun.which('git') !== null,
  now = Date.now,
  log = (line: string) => console.error(line),
}: {
  checkpoints?: string
  /** Hands in a worker process made before. */
  keep?: KeepWorker
  worker?: MusicGenerator
  cards?: ReadCards
  hasUv?: () => boolean
  /** uv installs ACE-Step's library from a git address. */
  hasGit?: () => boolean
  now?: () => number
  /** Where the worker's own error goes when a take fails (tests). */
  log?: (line: string) => void
} = {}): MusicGenerator {
  const watch = createCardWatch(cards, now)
  const lost = () => new CardError(NO_CARD_WHY, 'lost')
  const installed = (model: MusicModelId) =>
    pcRuns(model) && missingPcFolders(checkpoints, model).length === 0
  return {
    installed,
    async ready(model) {
      const no = (message: string, why?: 'card' | 'uv' | 'git' | 'absent') => ({
        ok: false as const,
        message,
        fix: 'Setup says what is missing.',
        ...(why && { why }),
      })
      if (!pcRuns(model)) return no(cannotRun(model))
      if (await watch.gone()) return no(PC_NO_CARD, 'card')
      if (!hasUv()) return no('uv is not on the PATH.', 'uv')
      if (!hasGit()) return no(GIT_NOT_FOUND, 'git')
      if (!installed(model))
        return no(`${musicModel(model).name} is not on this computer.`, 'absent')
      return { ok: true }
    },
    async about(model) {
      if (!pcRuns(model)) return { cannotRun: true }
      const time = PC_MUSIC_TIMES[model]
      return {
        ...((await watch.gone()) && { noCard: true as const }),
        ...(!hasGit() && { noGit: true as const }),
        ...(time && { time }),
      }
    },
    async generate(request, signal, onLoading) {
      if (await watch.goneNow()) throw lost()
      try {
        return await worker.generate(request, signal, onLoading)
      } catch (error) {
        if (signal?.aborted) throw error
        // A card that no longer answers is the reason, however the worker worded its end.
        if (await watch.goneNow()) throw lost()
        const text = errorText(error)
        // PyTorch's own words. A worker the computer killed for want of the computer's memory
        // says "out of memory" too, and is not the card's.
        if (!/stopped by the computer/.test(text) && /out of memory|OutOfMemoryError/i.test(text)) {
          throw new CardError(CARD_OUT_OF_MEMORY, 'memory')
        }
        log(`Content Studio: the music worker failed:\n${text}`)
        throw new ImageToolError(pcMusicFailed(request.model), text.trim().split('\n').at(-1) ?? '')
      }
    },
    close: () => worker.close(),
  }
}
