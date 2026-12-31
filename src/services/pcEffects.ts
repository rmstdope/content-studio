import { effectModel, PC_OPEN_SECONDS } from '../core/effectModels'
import { errorText } from '../core/failure'
import { CARD_OUT_OF_MEMORY, NO_CARD_WHY } from '../core/pcImages'
import { createOpenEffects, type ModelEffects } from './effects'
import { CardError, ImageToolError } from './images'
import type { MusicGenerator } from './music'
import { noCard, readCards, type ReadCards } from './nvidia'
import { createStableAudioWorker, PC_STABLE_AUDIO_WORKER } from './stableAudio'

const NAME = effectModel('open-1').name

/** How long one answer of `nvidia-smi` stands for what the pages show. */
const CARD_ASKED_FOR_MS = 2_000

/** A take's line when the model failed for any other reason than the card. */
export const PC_EFFECT_FAILED = `${NAME} could not make the sound; the details are in the studio's log.`

/** The worker a PC's effects are made on: stable_audio.py's requests, on the NVIDIA card. */
function cardWorker(dir: string | undefined): MusicGenerator {
  return createStableAudioWorker({
    name: 'The effects generator',
    needs: 'uv',
    killedAdvice: 'Close other programs, then Try again.',
    command: ['uv', 'run', '--quiet', '--script', PC_STABLE_AUDIO_WORKER],
    // The first take installs PyTorch, unless another model of the card already did.
    timeoutMs: 30 * 60_000,
    dir,
    ready: () => ({ ok: true }),
  })
}

/**
 * Stable Audio Open 1.0 for effects on a Linux PC with an NVIDIA card. A card that is gone or out
 * of memory is a `CardError`, neither of which is the model's failure. `music` replaces the worker
 * (tests), `dir` the folder of the models.
 */
export function createPcOpenEffects({
  dir,
  music = cardWorker(dir),
  cards = () => readCards(),
  hasUv = () => Bun.which('uv') !== null,
  now = Date.now,
  log = (line: string) => console.error(line),
}: {
  dir?: string
  music?: MusicGenerator
  cards?: ReadCards
  hasUv?: () => boolean
  now?: () => number
  /** Where the worker's own error goes when a take fails (tests). */
  log?: (line: string) => void
} = {}): ModelEffects {
  const open = createOpenEffects(music)
  const lost = () => new CardError(NO_CARD_WHY, 'lost')
  // Whether the card is gone, as last asked: a page's read and its poll ask `nvidia-smi` once
  // between them. A take asks afresh.
  let asked: { at: number; gone: Promise<boolean> } | null = null
  const gone = () => {
    if (!asked || now() - asked.at >= CARD_ASKED_FOR_MS) {
      asked = { at: now(), gone: noCard(cards) }
    }
    return asked.gone
  }
  const goneNow = () => {
    asked = null
    return gone()
  }
  return {
    download: () => open.download(),
    async ready() {
      if (await gone()) return { ok: false, message: NO_CARD_WHY }
      if (!hasUv()) return { ok: false, message: `uv, which runs ${NAME}, is not on the PATH.` }
      if ((await open.download()) !== 'whole') {
        return {
          ok: false,
          message: `${NAME} is not on this computer. Setup says how to download it.`,
        }
      }
      return { ok: true }
    },
    about: async () => ({
      onCard: true,
      seconds: PC_OPEN_SECONDS,
      ...((await gone()) && { noCard: true as const }),
    }),
    async generate(request, signal) {
      if (await goneNow()) throw lost()
      try {
        return await open.generate(request, signal)
      } catch (error) {
        if (signal?.aborted) throw error
        // A card that no longer answers is the reason, however the worker worded its end.
        if (await goneNow()) throw lost()
        const text = errorText(error)
        // PyTorch's own words. A worker the computer killed for want of the computer's memory
        // says "out of memory" too, and is not the card's.
        if (!/stopped by the computer/.test(text) && /out of memory|OutOfMemoryError/i.test(text)) {
          throw new CardError(CARD_OUT_OF_MEMORY, 'memory')
        }
        log(`Content Studio: the effects worker failed:\n${text}`)
        throw new ImageToolError(PC_EFFECT_FAILED, text.trim().split('\n').at(-1) ?? '')
      }
    },
    close: () => music.close(),
  }
}
