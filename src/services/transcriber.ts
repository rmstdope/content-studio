import { join } from 'node:path'
import type { HeardSegment } from '../core/align'
import { pcWhisperName } from '../core/whisperModels'
import type { KeepWorker } from './keptWorkers'
import { createLineWorker, type After } from './lineWorker'

/** Hears what a clip says. Behind an interface, so tests use a fake. */
export interface Transcriber {
  /**
   * What Whisper (`model`) heard in the audio file at `path` (WAV or MP3): segments, word timings.
   * `language` is the code of the language spoken; without it Whisper recognises it itself.
   */
  transcribe(model: string, path: string, language?: string): Promise<HeardSegment[]>
  /** Stops the worker, if one is running; a promise settles when its memory is free. */
  close(): void | Promise<void>
}

/** The worker script, run with uv (which installs mlx-whisper the first time). */
export const WORKER = join(import.meta.dir, '../../worker/transcribe.py')

/** The worker of a Linux PC with an NVIDIA card (openai-whisper, installed by uv the first time). */
export const PC_WORKER = join(import.meta.dir, '../../worker/transcribe_cuda.py')

/**
 * A long-lived Whisper worker (worker/transcribe.py, mlx-whisper on Apple silicon), started on
 * first use so the model loads once; the model is named with each request (mlx-whisper reloads
 * only when it changes). A worker that dies fails only its own waiting requests and is started
 * again next time; one that takes longer than `timeoutMs` on a request is stopped (see
 * `createLineWorker`). `command` replaces the worker and `after` what counts the limit (tests).
 */
export function createWhisperWorker({
  command = ['uv', 'run', '--quiet', '--script', WORKER],
  timeoutMs = 10 * 60_000,
  after,
  needs = 'uv and Apple silicon',
  keep = (make) => make(),
}: {
  command?: string[]
  timeoutMs?: number
  after?: After
  /** What to say the worker needs, when it cannot be started. */
  needs?: string
  /** Hands in a worker made before. */
  keep?: KeepWorker
} = {}): Transcriber {
  const worker = keep(() =>
    createLineWorker({
      name: 'Whisper',
      command,
      timeoutMs,
      after,
      couldNotStart: (why) =>
        `Whisper could not start (${why}). It needs ${needs}; set ` +
        'generate.transcriber to "none" in the project file to record without checking.',
    }),
  )
  return {
    async transcribe(model, path, language) {
      const answer = await worker.request({ path, model, ...(language ? { language } : {}) })
      return (answer.segments as HeardSegment[] | undefined) ?? []
    },
    close: () => worker.close(),
  }
}

/**
 * The Whisper worker of a Linux PC: the project's model, named for the Mac, is loaded as the same
 * weights by openai-whisper (`pcWhisperName`). A model with none is refused without a worker.
 */
export function createPcWhisper({
  command = ['uv', 'run', '--quiet', '--script', PC_WORKER],
  timeoutMs,
  after,
  keep,
}: {
  command?: string[]
  timeoutMs?: number
  after?: After
  keep?: KeepWorker
} = {}): Transcriber {
  const worker = createWhisperWorker({
    keep,
    command,
    timeoutMs,
    after,
    needs: 'uv and an NVIDIA card',
  })
  return {
    async transcribe(model, path, language) {
      const name = pcWhisperName(model)
      if (name === null) {
        throw new Error(`The project's Whisper model, ${model}, can't run on this computer.`)
      }
      return worker.transcribe(name, path, language)
    },
    close: () => worker.close(),
  }
}
