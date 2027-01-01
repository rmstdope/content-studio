import { join } from 'node:path'
import { LOCAL_MODELS } from '../core/localModels'
import { METER_DOWNLOAD, METER_REPO } from '../core/musicMeasure'
import { hubDownload } from './hubCache'
import { keptWorker, type KeepWorker } from './keptWorkers'
import { createLineWorker } from './lineWorker'

/** What the measuring tools tell of a take: its tempo, its key ("D major") and whether a voice is heard. */
export interface Analysis {
  bpm: number | null
  key: string | null
  voice: boolean
}

/** Tells the tempo, key and voice of a take. Behind an interface, so tests use a fake. */
export interface MusicMeter {
  /** Whether the measuring tools are on this computer: `ok`, or the sentence saying they are not. */
  ready(): { ok: true } | { ok: false; message: string }
  /** What the tools tell of the WAV at `path`. Rejects with the sentence saying why they cannot. */
  analyse(path: string): Promise<Analysis>
}

/** The worker script, run with uv (which installs librosa and the classifier's libraries the first time). */
export const MEASURE_WORKER = join(import.meta.dir, '../../worker/measure_take.py')

/**
 * The measuring worker (worker/measure_take.py), started on first use and kept. It runs on the
 * processor, never holds the GPU. `command` replaces the worker, `hubDir` the folder of the
 * downloads, `hasUv` the check for uv (tests).
 */
export function createWorkerMeter({
  command = ['uv', 'run', '--quiet', '--script', MEASURE_WORKER],
  timeoutMs = 10 * 60_000,
  hubDir,
  hasUv = () => Bun.which('uv') !== null,
  keep = (make) => make(),
}: {
  command?: string[]
  timeoutMs?: number
  hubDir?: string
  hasUv?: () => boolean
  /** Hands in a worker made before. */
  keep?: KeepWorker
} = {}): MusicMeter & { close(): Promise<void> } {
  const worker = keep(() =>
    createLineWorker({
      name: 'The measuring tool',
      command,
      timeoutMs,
      couldNotStart: (why) => `The measuring tool could not start (${why}). It needs uv.`,
      killed:
        'The measuring tool was stopped by the computer, most likely because it ran out of memory.',
    }),
  )
  return {
    ready() {
      if (hubDownload(hubDir, METER_REPO, LOCAL_MODELS.meter.needs) !== 'whole') {
        return {
          ok: false,
          message: `The measuring tools are not on this computer. Download the voice classifier with ${METER_DOWNLOAD}.`,
        }
      }
      return hasUv()
        ? { ok: true }
        : { ok: false, message: 'uv is not on the PATH; it runs the measuring tools.' }
    },
    async analyse(path) {
      const ready = this.ready()
      if (!ready.ok) throw new Error(ready.message)
      const answer = await worker.request({ path })
      return {
        bpm: typeof answer.bpm === 'number' && answer.bpm > 0 ? answer.bpm : null,
        key: typeof answer.key === 'string' && answer.key ? answer.key : null,
        voice: answer.voice === true,
      }
    },
    close: () => worker.close(),
  }
}

/** The process's meter: its worker is kept across `--dev` reloads, the rest is built anew. */
export function sharedMeter(hubDir: string): MusicMeter {
  return createWorkerMeter({ hubDir, keep: keptWorker('meter') })
}
