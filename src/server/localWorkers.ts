import { homedir } from 'node:os'
import { dirname } from 'node:path'
import { createElevenMusic } from '../services/elevenMusic'
import { sharedMatcher } from '../services/effectMatcher'
import { createFakeMatcher } from '../services/effectMatcherFake'
import {
  createEffectGenerator,
  createEffectsWorker,
  createOpenEffects,
  type EffectGenerator,
} from '../services/effects'
import { createFakeEffects } from '../services/effectsFake'
import { elevenLabsApiKey } from '../services/env'
import { onGpu } from '../services/gpu'
import { keptWorker, type KeepWorker } from '../services/keptWorkers'
import { createMfluxGenerator } from '../services/images'
import { createPcOpenEffects } from '../services/pcEffects'
import { createMeshJobs, pythonStepRunner, type MeshJobs } from '../services/meshJob'
import { createFakeMeshJobs } from '../services/meshJobFake'
import { meshMakerDir, meshesReady } from '../services/meshSetup'
import { thisMachine } from '../services/setup'
import { downloadOf, type ImageGenerator } from '../services/images'
import { createPcImageGenerator } from '../services/pcImages'
import { createPcAceStep, pcCannotRun } from '../services/pcMusic'
import { createFakeImages } from '../services/imagesFake'
import { thisComputersFolders, type ModelFolders } from '../services/modelFolders'
import { createAceStepWorker, createMusicRouter, type MusicGenerator } from '../services/music'
import { createFakeMusic } from '../services/musicFake'
import { sharedMeter } from '../services/musicMeter'
import { createFakeMeter } from '../services/musicMeterFake'
import { createStableAudioWorker } from '../services/stableAudio'
import { sharedChecker } from '../services/takeChecker'
import { createFakeChecker } from '../services/takeCheckerFake'
import { createPcWhisper, createWhisperWorker, type Transcriber } from '../services/transcriber'
import { createLineChecking } from '../services/lineChecking'
import { readCards } from '../services/nvidia'
import { computerKind, type ComputerKind } from '../core/computer'
import type { MusicFamily } from '../core/musicModels'
import { sharedUpscaler } from '../services/upscaler'
import { createFakeUpscaler } from '../services/upscalerFake'
import { createVoiceWorker, type VoicePrinter } from '../services/voicePrint'
import { openProject } from '../services/workspace'
import type { ServerOptions } from './index'

/**
 * Small SFX's worker. A Linux PC's needs git, which uv fetches its library with; a Mac is never
 * asked. `hasGit` replaces the lookup (tests), `keep` hands in a worker made before.
 */
export function smallSfxWorker(
  hubDir: string | undefined,
  pc: boolean,
  hasGit: () => boolean = () => Bun.which('git') !== null,
  keep?: KeepWorker,
) {
  return createEffectsWorker({ hubDir, keep, ...(pc && { hasGit }) })
}

/**
 * This computer's sound effects generator. As with the music, only the processes of the workers
 * that hold a model are kept across `--dev` reloads: Small SFX's, and on a Linux PC Open 1.0's, on
 * the card, which an image take frees. Each starts with its first effect and ends with the studio.
 * On a Mac Open 1.0 is on the music's Stable Audio worker (`music`).
 */
function effectGenerator(
  music: MusicGenerator,
  folders: ReturnType<typeof thisComputersFolders>,
  pc: boolean,
): EffectGenerator {
  const kind = pc ? 'pc' : 'mac'
  return createEffectGenerator({
    'small-sfx': smallSfxWorker(folders.hub, pc, undefined, keptWorker(`small-sfx-${kind}`)),
    'open-1': pc
      ? createPcOpenEffects({
          dir: folders.stableAudio,
          keep: keptWorker('open-1-pc', { gpu: true }),
        })
      : createOpenEffects(music),
  })
}

/**
 * Whisper, its worker process kept across `--dev` reloads so a reload never leaves a worker and its
 * model behind. It starts on its first take and exits when the studio does.
 */
function sharedWhisper(pc: boolean): Transcriber {
  const keep = keptWorker(`whisper-${pc ? 'pc' : 'mac'}`, { gpu: true })
  return (pc ? createPcWhisper : createWhisperWorker)({ keep })
}

/**
 * The voice worker (speaker prints on the CPU), its process kept across `--dev` reloads like
 * Whisper's, started on its first print and ended with the studio.
 */
function sharedVoice(): VoicePrinter {
  return createVoiceWorker({ keep: keptWorker('voice') })
}

/**
 * The music generators as one. The processes of the ACE-Step and Stable Audio workers are kept
 * across `--dev` reloads like Whisper's, each started with its first take and ended with the studio,
 * with which of them ran last; an image take closes them first (they come back with the next take).
 * The rest is built anew, so a reload runs the current code, the choice between them and Eleven
 * Music included, with the project's ElevenLabs key read on every use.
 */
function musicGenerators(projectFile: string, folders: ModelFolders, pc: boolean): MusicGenerator {
  const kind = pc ? 'pc' : 'mac'
  const state = globalThis as {
    contentStudioMusicHeld?: Partial<Record<'mac' | 'pc', { last: MusicFamily | null }>>
  }
  const held = ((state.contentStudioMusicHeld ??= {})[kind] ??= { last: null })
  const aceStep = keptWorker(`acestep-${kind}`, { gpu: true })
  return createMusicRouter(
    {
      acestep: pc
        ? createPcAceStep({ checkpoints: folders.aceStep, keep: aceStep })
        : createAceStepWorker({ checkpoints: folders.aceStep, keep: aceStep }),
      'stable-audio': pc
        ? pcCannotRun()
        : createStableAudioWorker({
            dir: folders.stableAudio,
            keep: keptWorker('stable-audio-mac', { gpu: true }),
          }),
      elevenlabs: createElevenMusic({
        apiKey: async () => {
          const opened = await openProject(projectFile)
          return opened.ok ? elevenLabsApiKey(dirname(projectFile), opened.project.env) : null
        },
      }),
    },
    held,
  )
}

/**
 * The queue of mesh jobs, built anew after a `--dev` reload so the next job runs the current steps:
 * it holds no model, and the jobs' turns are on the GPU queue, which is kept. The mesh maker is
 * where Setup finds it, beside the game's folder.
 */
function meshJobs(projectFile: string, env: Record<string, string | undefined>): MeshJobs {
  return createMeshJobs({
    runStep: pythonStepRunner({
      env: () => ({ TRELLIS_MAC: meshMakerDir(dirname(projectFile), env).path }),
    }),
  })
}

/**
 * The local workers and model folders of this computer, for the studio's production start: the
 * one place that names them, so a studio started any other way has none. None is started before
 * its first use. `CONTENT_STUDIO_FAKE_MUSIC=1`, `_IMAGES=1`, `_EFFECTS=1` and `_MESHES=1` swap those of a
 * kind for stand-ins, for working on the pages.
 */
export function localWorkers(
  projectFile: string,
  env: Record<string, string | undefined> = process.env,
  home: string = homedir(),
  computer: ComputerKind = computerKind(process.platform, process.arch),
) {
  const pc = computer === 'linux'
  const folders = thisComputersFolders(env, home)
  const fakeImages = env.CONTENT_STUDIO_FAKE_IMAGES === '1'
  const fakeMusic = env.CONTENT_STUDIO_FAKE_MUSIC === '1'
  const fakeEffects = env.CONTENT_STUDIO_FAKE_EFFECTS === '1'
  const fakeMeshes = env.CONTENT_STUDIO_FAKE_MESHES === '1'
  const music = fakeMusic ? createFakeMusic() : musicGenerators(projectFile, folders, pc)
  const images: ImageGenerator = fakeImages
    ? createFakeImages()
    : (pc ? createPcImageGenerator : createMfluxGenerator)({ hubDir: folders.hub })
  return {
    folders,
    meshes: fakeMeshes ? createFakeMeshJobs() : meshJobs(projectFile, env),
    // The stand-in meshes are changed by the stand-in pictures: no model is loaded.
    meshPainter: fakeMeshes ? createFakeImages(0) : images,
    meshesReady: fakeMeshes
      ? async () => true
      : () =>
          meshesReady({
            root: dirname(projectFile),
            machine: thisMachine,
            environment: env,
            hub: folders.hub,
            picture: (model) => downloadOf(images, model),
          }),
    transcriber: onGpu(sharedWhisper(pc)),
    lineChecking: pc ? createLineChecking(() => readCards()) : undefined,
    voicePrinter: sharedVoice(),
    music,
    effects: fakeEffects ? createFakeEffects() : effectGenerator(music, folders, pc),
    images,
    upscaler: fakeImages ? createFakeUpscaler() : sharedUpscaler(folders.upscaler),
    checker: fakeImages ? createFakeChecker(1500) : sharedChecker(folders.hub, pc),
    meter: fakeMusic ? createFakeMeter(1500) : sharedMeter(folders.hub),
    matcher: fakeEffects ? createFakeMatcher(800) : sharedMatcher(folders.hub),
  } satisfies Partial<ServerOptions>
}
