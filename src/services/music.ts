import { computerKind } from '../core/computer'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readFile, rm } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  DEFAULT_MUSIC_MODEL,
  musicModel,
  onThisComputer,
  type MusicFamily,
  type MusicModelId,
  type TakeTime,
} from '../core/musicModels'
import type { StyleWords } from '../core/musicStyle'
import { musicPrompt } from '../core/requestWording'
import type { KeepWorker } from './keptWorkers'
import { createLineWorker, type LineWorker } from './lineWorker'
import type { Machine } from './setup'
import { withStartingSound, type StartingSound } from './startingSound'

/** What ACE-Step is asked to make: one take of a brief. `seconds` is the length to generate. */
export interface MusicRequest {
  brief: string
  kind: 'loop' | 'stinger'
  seconds: number
  bpm: number | null
  key: string | null
  seed: number
  /** The music model to make it with. */
  model: MusicModelId
  /** A sound effect on the Stable Audio worker, not music: the brief is already worded and is sent as it is. */
  plain?: boolean
  /** The take to start from; absent for a take made from the brief alone. */
  like?: StartingSound
  /** The music style's words, worded into the prompt after the brief. */
  style?: StyleWords
}

/** One take as generated: a WAV, and the seed it was made from (absent from one that takes none). */
export interface GeneratedTake {
  wav: Uint8Array
  seed?: number
}

/** Whether takes can be made on this computer, and what is missing if not. */
export type MusicReady =
  | { ok: true }
  | {
      ok: false
      message: string
      fix: string
      /** What a PC lacks: its card, uv, git or the model's download. */
      why?: 'card' | 'uv' | 'git' | 'absent'
    }

/** What this computer changes of a model, where it is not as on a Mac. */
export interface ModelAbout {
  /** This computer makes no takes with it. */
  cannotRun?: true
  /** It waits for the NVIDIA card, and none answers. */
  noCard?: true
  /** Its library is installed with git, which is not there. */
  noGit?: true
  /** A take's time on this computer. */
  time?: TakeTime
}

/** Makes music from a brief. Behind an interface, so tests use a fake. */
export interface MusicGenerator {
  /**
   * Whether a take can be made now with this model: the machine, uv and its folders are there, or
   * for a model in the cloud its key. A cloud model may answer later.
   */
  ready(model: MusicModelId): MusicReady | Promise<MusicReady>
  /** Whether this model's folders are on this computer, or for a model in the cloud its key is set. */
  installed(model: MusicModelId): boolean | Promise<boolean>
  /** What this computer changes of the model; absent or empty on a Mac. */
  about?(model: MusicModelId): ModelAbout | Promise<ModelAbout>
  /**
   * One take of the brief; slow (minutes), and the first one loads the models. Aborting `signal`
   * ends it at once (Stop), and it rejects. A take that has to load its model says so with
   * `onLoading(true)` before it starts, and `onLoading(false)` when the model is loaded; one whose
   * model is loaded says nothing.
   */
  generate(
    request: MusicRequest,
    signal?: AbortSignal,
    onLoading?: (loading: boolean) => void,
  ): Promise<GeneratedTake>
  /** Stops the worker, if one is running; a promise settles when its memory is free. */
  close(): void | Promise<void>
}

/** The worker script, run with uv (which installs ACE-Step the first time). */
export const MUSIC_WORKER = join(import.meta.dir, '../../worker/music.py')

/** The same worker on a Linux PC's NVIDIA card, with the libraries a card needs. */
export const PC_MUSIC_WORKER = join(import.meta.dir, '../../worker/music_cuda.py')

/**
 * Sends takes to a music worker, saying when one has to load its model first: when no process
 * runs, or the running one last said it had another model (`key`) loaded, or none. The worker
 * says it has a model loaded with a stage line before it makes the take.
 */
export function modelRequests(worker: LineWorker) {
  // By worker and on `globalThis`: what its process has loaded outlives the code that asked it to.
  const state = globalThis as {
    contentStudioLoadedModels?: WeakMap<LineWorker, { process: object; key: string }>
  }
  const loaded = (state.contentStudioLoadedModels ??= new WeakMap())
  return (
    key: string,
    payload: Record<string, unknown>,
    onLoading?: (loading: boolean) => void,
  ): Promise<Record<string, unknown>> => {
    const running = worker.process()
    const had = loaded.get(worker)
    const cold = running === null || had?.process !== running || had.key !== key
    if (cold) {
      // Another model lets the old one go, so a load that fails leaves none.
      loaded.delete(worker)
      onLoading?.(true)
    }
    return worker.request(payload, () => {
      const process = worker.process()
      if (process) loaded.set(worker, { process, key })
      if (cold) onLoading?.(false)
    })
  }
}

/** The folders of a model's that are not in `checkpoints`. */
export function missingFolders(checkpoints: string | undefined, model: MusicModelId): string[] {
  return musicModel(model).folders.filter(
    (folder) => checkpoints === undefined || !existsSync(join(checkpoints, folder)),
  )
}

/** A path with the home folder written as `~`, as a person would name it. */
export function withHome(path: string): string {
  const home = homedir()
  return path === home || path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path
}

/**
 * Whether ACE-Step can run here, and the first thing that stops it if not: Apple silicon, uv,
 * the folders of `model` (the project's, by default Balanced) in `checkpoints`.
 */
export function aceStepReady(
  machine: Machine,
  checkpoints: string | undefined,
  model: MusicModelId = DEFAULT_MUSIC_MODEL,
): MusicReady {
  if (computerKind(machine.platform, machine.arch) !== 'mac') {
    return {
      ok: false,
      message: 'ACE-Step runs on macOS with Apple silicon only.',
      fix: 'Music is made on a Mac with Apple silicon; there is nothing to install on this computer.',
    }
  }
  if (!machine.which('uv')) {
    return {
      ok: false,
      message: 'uv is not on the PATH; it runs the music worker.',
      fix: 'brew install uv (then start the studio again if it is still not found)',
    }
  }
  // A Stable Audio model keeps its own folders elsewhere: nothing of ACE-Step's is needed for it.
  if (musicModel(model).family !== 'acestep') return { ok: true }
  const missing = missingFolders(checkpoints, model)
  if (!missing.length) return { ok: true }
  const { name, folders, download } = musicModel(model)
  return {
    ok: false,
    message: `The project's music model, ${name}, is not on this computer: ${missing.join(', ')} ${missing.length > 1 ? 'are' : 'is'} missing from ${withHome(checkpoints ?? 'the models folder')}.`,
    fix: `Put the models ${folders.join(' and ')}${download ? ` (${download})` : ''} in ${checkpoints ?? 'the models folder'}, or set ACESTEP_CHECKPOINTS to the folder that holds them.`,
  }
}

/**
 * The generators of every family as one: each model goes to its own family's, and when a take needs
 * another family on this computer the last one used here is stopped, so its models leave memory
 * (one GPU, one at a time). A family in the cloud stops nothing.
 * `held` is which local family ran last, for a router that takes over another's workers.
 */
export function createMusicRouter(
  generators: Record<MusicFamily, MusicGenerator>,
  held: { last: MusicFamily | null } = { last: null },
): MusicGenerator {
  const of = (model: MusicModelId) => generators[musicModel(model).family]
  return {
    ready: (model) => of(model).ready(model),
    installed: (model) => of(model).installed(model),
    about: async (model) => (await of(model).about?.(model)) ?? {},
    async generate(request, signal, onLoading) {
      const { family } = musicModel(request.model)
      if (onThisComputer(request.model)) {
        if (held.last && held.last !== family) {
          // Its worker was stopped when the other family took over, so it has to load again.
          onLoading?.(true)
          await generators[held.last].close()
        }
        held.last = family
      }
      return of(request.model).generate(request, signal, onLoading)
    },
    async close() {
      await Promise.all(Object.values(generators).map((generator) => generator.close()))
    },
  }
}

/**
 * The ACE-Step worker (worker/music.py: the model each request names), started on the
 * first take so the models load once and stopped with the studio. It writes each take to a
 * temporary file the request names. `command` replaces the worker (tests), and `ready` the check
 * that it can run here.
 */
export function createAceStepWorker({
  command = ['uv', 'run', '--quiet', '--script', MUSIC_WORKER],
  timeoutMs = 30 * 60_000,
  checkpoints,
  machine = { which: (c) => Bun.which(c) !== null, platform: process.platform, arch: process.arch },
  ready = (model) => aceStepReady(machine, checkpoints, model),
  needs = 'uv and Apple silicon',
  keep = (make) => make(),
}: {
  command?: string[]
  timeoutMs?: number
  /** The folder of ACE-Step's models; left out, none are downloaded. */
  checkpoints?: string
  machine?: Machine
  ready?: (model: MusicModelId) => MusicReady
  /** What the worker needs, as said when it cannot start. */
  needs?: string
  /** Hands in a worker made before. */
  keep?: KeepWorker
} = {}): MusicGenerator {
  const worker = keep(() =>
    createLineWorker({
      name: 'The music generator',
      command,
      timeoutMs,
      env: {
        // ACE-Step gives a take up after 600 s unless told otherwise, which a take of 50 steps can
        // pass on a busy computer: it gets as long as the studio waits for the worker.
        ACESTEP_GENERATION_TIMEOUT: String(timeoutMs / 1000),
        ...(checkpoints === undefined ? {} : { ACESTEP_CHECKPOINTS: checkpoints }),
      },
      couldNotStart: (why) => `The music generator could not start (${why}). It needs ${needs}.`,
      killed:
        'The music generator was stopped by the computer, most likely because it ran out of memory. Close other music jobs, then Try again.',
    }),
  )
  const send = modelRequests(worker)
  return {
    ready,
    installed: (model) => missingFolders(checkpoints, model).length === 0,
    async generate({ model, like, style, ...request }, signal, onLoading) {
      const out = join(tmpdir(), `content-studio-music-${randomUUID()}.wav`)
      // The worker makes one take at a time, so ending this one means stopping the worker; the
      // next take starts it again.
      const stop = () => worker.close()
      signal?.addEventListener('abort', stop, { once: true })
      try {
        if (signal?.aborted) throw new Error('The music generator was stopped.')
        // Else the worker would take the folder this process's environment names, or fail.
        if (checkpoints === undefined) throw new Error('No folder of ACE-Step models is named.')
        const [dit, lm] = musicModel(model).folders
        const answer = await withStartingSound(like, (told) =>
          send(
            `${dit} ${lm}`,
            {
              ...request,
              brief: musicPrompt('acestep', { ...request, style }),
              ...told,
              dit,
              lm,
              steps: musicModel(model).steps,
              out,
            },
            onLoading,
          ),
        )
        return { wav: new Uint8Array(await readFile(out)), seed: Number(answer.seed) }
      } finally {
        signal?.removeEventListener('abort', stop)
        await rm(out, { force: true })
      }
    },
    close: () => worker.close(),
  }
}
