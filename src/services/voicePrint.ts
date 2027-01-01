import { join } from 'node:path'
import type { KeepWorker } from './keptWorkers'
import { createLineWorker, type After } from './lineWorker'

/** Hears whose voice a clip is. Behind an interface, so tests use a fake. */
export interface VoicePrinter {
  /** The voice print (a speaker embedding) of the audio file at `path`. */
  print(path: string): Promise<number[]>
  /** Stops the worker, if one is running; a promise settles when its memory is free. */
  close(): void | Promise<void>
}

/** The worker script, run with uv (which installs SpeechBrain the first time). */
export const VOICE_WORKER = join(import.meta.dir, '../../worker/voice.py')

/**
 * A long-lived voice worker (worker/voice.py, SpeechBrain's ECAPA-TDNN on the CPU), started on
 * first use so the model loads once; it is stopped, failing what it had, when it takes longer
 * than `timeoutMs` on a request (see `createLineWorker`).
 */
export function createVoiceWorker({
  command = ['uv', 'run', '--quiet', '--script', VOICE_WORKER],
  timeoutMs = 5 * 60_000,
  after,
  keep = (make) => make(),
}: {
  command?: string[]
  timeoutMs?: number
  after?: After
  /** Hands in a worker made before. */
  keep?: KeepWorker
} = {}): VoicePrinter {
  const worker = keep(() =>
    createLineWorker({
      name: 'The voice check',
      command,
      timeoutMs,
      after,
      couldNotStart: (why) => `The voice check could not start (${why}). It needs uv.`,
    }),
  )
  return {
    async print(path) {
      const answer = await worker.request({ path })
      return (answer.print as number[] | undefined) ?? []
    },
    close: () => worker.close(),
  }
}
