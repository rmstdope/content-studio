import { join } from 'node:path'
import { MATCH_DOWNLOAD, MATCH_REPO } from '../core/effectMatch'
import { hubDownload, HUB_DIR } from './hubCache'
import { createLineWorker } from './lineWorker'

/** Tells how close a sound effect take is to its description. Behind an interface, so tests use a fake. */
export interface EffectMatcher {
  /** Whether the matching model is on this computer: `ok`, or the sentence saying it is not. */
  ready(): { ok: true } | { ok: false; message: string }
  /** Whether the model's files are on this computer, uv aside (what Setup says is missing). */
  downloaded(): boolean
  /** The score of the WAV at `path` against `text`: higher is closer. Rejects with the sentence saying why it cannot. */
  score(path: string, text: string): Promise<number>
}

/** The worker script, run with uv (which installs the model's libraries the first time). */
export const MATCH_WORKER = join(import.meta.dir, '../../worker/match_take.py')

/**
 * What the matching model needs of its repository: its weights, published only as
 * `pytorch_model.bin`, and what reads the sound and the words.
 */
const MATCH_NEEDS = {
  besideWeights: [],
  folders: [],
  weights: ['.safetensors', '.bin'],
  files: ['config.json', 'preprocessor_config.json', 'tokenizer.json'],
} as const

/**
 * The matching worker (worker/match_take.py), started on first use and kept. It runs on the
 * processor, never holds the GPU. `command` replaces the worker, `hubDir` the folder of the
 * downloads, `hasUv` the check for uv (tests).
 */
export function createWorkerMatcher({
  command = ['uv', 'run', '--quiet', '--script', MATCH_WORKER],
  timeoutMs = 10 * 60_000,
  hubDir = HUB_DIR,
  hasUv = () => Bun.which('uv') !== null,
}: {
  command?: string[]
  timeoutMs?: number
  hubDir?: string
  hasUv?: () => boolean
} = {}): EffectMatcher & { close(): Promise<void> } {
  const worker = createLineWorker({
    name: 'The matching model',
    command,
    timeoutMs,
    couldNotStart: (why) => `The matching model could not start (${why}). It needs uv.`,
    killed:
      'The matching model was stopped by the computer, most likely because it ran out of memory.',
  })
  const downloaded = () => hubDownload(hubDir, MATCH_REPO, MATCH_NEEDS) === 'whole'
  return {
    downloaded,
    ready() {
      if (!downloaded()) {
        return {
          ok: false,
          message: `The matching model is not on this computer. Download it with ${MATCH_DOWNLOAD}.`,
        }
      }
      return hasUv()
        ? { ok: true }
        : { ok: false, message: 'uv is not on the PATH; it runs the matching model.' }
    },
    async score(path, text) {
      const ready = this.ready()
      if (!ready.ok) throw new Error(ready.message)
      const answer = await worker.request({ path, text, model: MATCH_REPO })
      if (typeof answer.score !== 'number' || !Number.isFinite(answer.score)) {
        throw new Error('the matching model’s answer could not be read')
      }
      return answer.score
    },
    close: () => worker.close(),
  }
}

/** The process's one matcher, kept across `--dev` reloads. */
export function sharedMatcher(): EffectMatcher {
  const state = globalThis as { contentStudioMatcher?: EffectMatcher }
  return (state.contentStudioMatcher ??= createWorkerMatcher())
}
