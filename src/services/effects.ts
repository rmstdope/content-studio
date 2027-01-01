import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { GIT_NOT_FOUND } from '../core/computer'
import type { ImageDownload } from '../core/imageModels'
import { effectModel, type EffectModelId, type EffectModelState } from '../core/effectModels'
import { readWav, trimTrailingSilence, writeWav } from '../core/wav'
import { effectPrompt } from '../core/requestWording'
import type { KeepWorker } from './keptWorkers'
import { createLineWorker } from './lineWorker'
import { hubDownload } from './hubCache'
import type { ModelFolders } from './modelFolders'
import type { MusicGenerator } from './music'
import { withStartingSound, type StartingSound } from './startingSound'

/** The worker script, run with uv (which installs Stability's `stable-audio-3` library the first time). */
export const EFFECTS_WORKER = join(import.meta.dir, '../../worker/effects.py')

/** What one effect is made from. */
export interface EffectRequest {
  /** What the sound is, in words. */
  prompt: string
  /** The length asked for; the take is often shorter, since the model stops early. */
  seconds: number
  seed: number
  /**
   * The effect loops, so its sound should fill the length. Only the stand-ins read it: the model
   * is told nothing but the words, and ambience fills its length by itself.
   */
  loops?: boolean
  /** The take to start from; absent for a take made from the words alone. */
  like?: StartingSound
}

/** One finished effect: a 16-bit WAV with its trailing silence trimmed, and the seed it was made from. */
export interface EffectTake {
  wav: Uint8Array
  seed: number
}

/** Whether effects can be made with a model on this computer, and what is missing if not. */
export type EffectReady = { ok: true } | { ok: false; message: string }

/** What a computer says of a model beyond its download: the card or git it lacks, its time for a take. */
export type EffectAbout = Pick<EffectModelState, 'onCard' | 'noCard' | 'noGit' | 'seconds'>

/** Makes sound effects with one model. Behind an interface, so tests use a fake. */
export interface ModelEffects {
  /** How much of the model's weights are on this computer. */
  download(): ImageDownload | Promise<ImageDownload>
  /** What this computer says of the model, where it differs from a Mac (a Linux PC). */
  about?(): Promise<EffectAbout>
  /** Whether effects can be made with the model on this computer, and what is missing if not. */
  ready(): EffectReady | Promise<EffectReady>
  /**
   * One effect; the first one loads the model (about 4 s). Aborting `signal` ends it at once and
   * it rejects; the message differs by when it was aborted, so a caller tells a stopped effect
   * from a failed one by `signal.aborted`.
   */
  generate(request: EffectRequest, signal?: AbortSignal): Promise<EffectTake>
  /** Stops the worker, if one is running. */
  close(): void | Promise<void>
}

/** Makes sound effects with the model each request names. Behind an interface, so tests use a fake. */
export interface EffectGenerator {
  /** How much of a model's weights are on this computer. */
  download(model: EffectModelId): ImageDownload | Promise<ImageDownload>
  /** What this computer says of a model, where it differs from a Mac (a Linux PC). */
  about?(model: EffectModelId): Promise<EffectAbout>
  /** Whether effects can be made with a model on this computer, and what is missing if not. */
  ready(model: EffectModelId): EffectReady | Promise<EffectReady>
  /** One effect with `request.model`; see `ModelEffects.generate`. */
  generate(
    request: EffectRequest & { model: EffectModelId },
    signal?: AbortSignal,
  ): Promise<EffectTake>
  /** Stops the workers, if any is running. */
  close(): void | Promise<void>
}

/** The generator that sends each request to its model's own: `models` has one per model. */
export function createEffectGenerator(
  models: Record<EffectModelId, ModelEffects>,
): EffectGenerator {
  return {
    download: (model) => models[model].download(),
    about: async (model) => (await models[model].about?.()) ?? {},
    ready: (model) => models[model].ready(),
    generate: ({ model, ...request }, signal) => models[model].generate(request, signal),
    close: async () => {
      await Promise.all(Object.values(models).map((m) => m.close()))
    },
  }
}

/**
 * Stable Audio Open 1.0 for effects, on the Stable Audio worker the music uses (`music`, model
 * Short): the description is worded as a sound effect (`effectPrompt`), not as instrumental music,
 * and the take ends where its sound ends. The worker is the music's, so the GPU is shared in the music's way.
 */
export function createOpenEffects(music: MusicGenerator): ModelEffects {
  return {
    download: async () => ((await music.installed('short')) ? 'whole' : 'absent'),
    async ready() {
      const ready = await music.ready('short')
      if (ready.ok) return { ok: true }
      // Short's own words name the music model; an effect says Open 1.0.
      if (!(await music.installed('short'))) {
        return {
          ok: false,
          message: `${effectModel('open-1').name} is not on this computer. Setup says how to download it.`,
        }
      }
      return { ok: false, message: ready.message }
    },
    async generate(request, signal) {
      const take = await music.generate(
        {
          model: 'short',
          brief: effectPrompt('open-1', request.prompt),
          kind: 'stinger',
          seconds: request.seconds,
          bpm: null,
          key: null,
          seed: request.seed,
          plain: true,
          ...(request.like && { like: request.like }),
        },
        signal,
      )
      const wav = trimTrailingSilence(readWav(take.wav))
      return { wav: writeWav(wav), seed: take.seed ?? request.seed }
    },
    // The worker is the music's, closed with it (and by the image takes freeing the GPU).
    close() {},
  }
}

/**
 * The effects worker (worker/effects.py: Stable Audio 3 Small SFX on the CPU), started on the
 * first effect and stopped with the studio. It has its own libraries, apart from the Stable Audio
 * Open worker's. The worker runs offline (worker/local_models.py) and finds the weights in the Hugging Face cache through
 * the environment it inherits (`HF_HOME`); `hubDir` is the same folder, for `download()` only.
 * The studio gives it no token. `command` replaces the worker (tests).
 */
export function createEffectsWorker({
  command = ['uv', 'run', '--quiet', '--script', EFFECTS_WORKER],
  timeoutMs = 10 * 60_000,
  hubDir,
  hasUv = () => Bun.which('uv') !== null,
  hasGit,
  keep = (make) => make(),
}: {
  command?: string[]
  timeoutMs?: number
  hubDir?: string
  hasUv?: () => boolean
  /** Asked on a Linux PC, where uv installs the model's library from a git address. */
  hasGit?: () => boolean
  /** Hands in a worker made before. */
  keep?: KeepWorker
} = {}): ModelEffects {
  const noGit = () => hasGit?.() === false
  const worker = keep(() =>
    createLineWorker({
      name: 'The effects generator',
      command,
      timeoutMs,
      env: { HF_HUB_DISABLE_TELEMETRY: '1' },
      couldNotStart: (why) => `The effects generator could not start (${why}). It needs uv.`,
      killed:
        'The effects generator was stopped by the computer, most likely because it ran out of memory. Try again.',
    }),
  )
  return {
    download: () =>
      hubDownload(hubDir, effectModel('small-sfx').repo, effectModel('small-sfx').needs),
    about: async () => (noGit() ? { noGit: true as const } : {}),
    ready() {
      const { name } = effectModel('small-sfx')
      if (!hasUv()) {
        return { ok: false, message: `uv, which runs ${name}, is not on the PATH.` }
      }
      if (noGit()) return { ok: false, message: GIT_NOT_FOUND }
      const download = hubDownload(
        hubDir,
        effectModel('small-sfx').repo,
        effectModel('small-sfx').needs,
      )
      if (download === 'absent') return { ok: false, message: `${name} is not on this computer.` }
      if (download === 'partial') {
        return { ok: false, message: `${name}'s download is incomplete, so it can't run.` }
      }
      return { ok: true }
    },
    async generate(request, signal) {
      const out = join(tmpdir(), `content-studio-effect-${randomUUID()}.wav`)
      const stop = () => worker.close()
      signal?.addEventListener('abort', stop, { once: true })
      try {
        if (signal?.aborted) throw new Error('The effects generator was stopped.')
        const { loops: _loops, prompt, like, ...asked } = request
        const answer = await withStartingSound(like, (told) =>
          worker.request({ ...asked, prompt: effectPrompt('small-sfx', prompt), ...told, out }),
        )
        const wav = trimTrailingSilence(readWav(new Uint8Array(await readFile(out))))
        return { wav: writeWav(wav), seed: Number(answer.seed) }
      } finally {
        signal?.removeEventListener('abort', stop)
        await rm(out, { force: true })
      }
    },
    close: () => worker.close(),
  }
}

/**
 * How much of a model's weights are in `folders`: Small SFX's in the Hugging Face cache
 * (`hub`), Open 1.0's as a folder of the Stable Audio folder (`stableAudio`), which is whole
 * or absent, since a folder can't be told whole from half.
 */
export function effectDownload(
  model: EffectModelId,
  { hub, stableAudio }: ModelFolders = {},
): ImageDownload {
  const { source, repo, needs } = effectModel(model)
  if (source.kind === 'hub') return hubDownload(hub, repo, needs)
  return stableAudio !== undefined && existsSync(join(stableAudio, source.folder))
    ? 'whole'
    : 'absent'
}
