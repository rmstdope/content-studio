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
import { onGpu, onGpuFree } from '../services/gpu'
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
import { sharedUpscaler } from '../services/upscaler'
import { createFakeUpscaler } from '../services/upscalerFake'
import { createVoiceWorker, type VoicePrinter } from '../services/voicePrint'
import { openProject } from '../services/workspace'
import type { ServerOptions } from './index'

/**
 * Small SFX's worker. A Linux PC's needs git, which uv fetches its library with; a Mac is never
 * asked. `hasGit` replaces the lookup (tests).
 */
export function smallSfxWorker(
  hubDir: string | undefined,
  pc: boolean,
  hasGit: () => boolean = () => Bun.which('git') !== null,
) {
  return createEffectsWorker({ hubDir, ...(pc && { hasGit }) })
}

/**
 * The process's one sound effects generator of each kind of computer, kept across `--dev` reloads
 * like the music workers: Small SFX's worker, and Open 1.0 on the music's Stable Audio worker
 * (`music`) on a Mac, on a worker of its own on a Linux PC's card, which an image take frees. Each
 * starts with its first effect and ends with the studio.
 */
function sharedEffects(
  music: MusicGenerator,
  folders: ReturnType<typeof thisComputersFolders>,
  pc: boolean,
): EffectGenerator {
  const state = globalThis as {
    contentStudioEffects?: Partial<Record<'mac' | 'pc', EffectGenerator>>
  }
  const generators = (state.contentStudioEffects ??= {})
  const kind = pc ? 'pc' : 'mac'
  let shared = generators[kind]
  if (!shared) {
    const open = pc ? createPcOpenEffects({ dir: folders.stableAudio }) : createOpenEffects(music)
    if (pc) onGpuFree(() => open.close())
    shared = generators[kind] = createEffectGenerator({
      'small-sfx': smallSfxWorker(folders.hub, pc),
      'open-1': open,
    })
  }
  return shared
}

/**
 * The process's one Whisper worker, kept across `--dev` reloads (which rerun this module) so a
 * reload never leaves a worker and its model behind. It starts on its first take and exits when
 * the studio does.
 */
function sharedWhisper(pc: boolean): Transcriber {
  const state = globalThis as { contentStudioWhisper?: Transcriber }
  if (!state.contentStudioWhisper) {
    state.contentStudioWhisper = pc ? createPcWhisper() : createWhisperWorker()
    onGpuFree(() => state.contentStudioWhisper?.close())
  }
  return state.contentStudioWhisper
}

/**
 * The process's one voice worker (speaker prints on the CPU), kept across `--dev` reloads like
 * Whisper's, started on its first print and ended with the studio.
 */
function sharedVoice(): VoicePrinter {
  const state = globalThis as { contentStudioVoice?: VoicePrinter }
  return (state.contentStudioVoice ??= createVoiceWorker())
}

/**
 * The process's music generators as one, kept across `--dev` reloads like Whisper's: the ACE-Step
 * and Stable Audio workers, each started with its first take and ended with the studio, and Eleven
 * Music, with the project's ElevenLabs key read on every use.
 */
function sharedMusic(projectFile: string, folders: ModelFolders, pc: boolean): MusicGenerator {
  const state = globalThis as {
    contentStudioMusic?: Partial<Record<'mac' | 'pc', MusicGenerator>>
  }
  const generators = (state.contentStudioMusic ??= {})
  const kind = pc ? 'pc' : 'mac'
  let shared = generators[kind]
  if (!shared) {
    shared = generators[kind] = createMusicRouter({
      acestep: pc
        ? createPcAceStep({ checkpoints: folders.aceStep })
        : createAceStepWorker({ checkpoints: folders.aceStep }),
      'stable-audio': pc ? pcCannotRun() : createStableAudioWorker({ dir: folders.stableAudio }),
      elevenlabs: createElevenMusic({
        apiKey: async () => {
          const opened = await openProject(projectFile)
          return opened.ok ? elevenLabsApiKey(dirname(projectFile), opened.project.env) : null
        },
      }),
    })
    // An image take closes the music workers first (they come back with the next take).
    onGpuFree(() => generators[kind]?.close())
  }
  return shared
}

/**
 * The process's one queue of mesh jobs, kept across `--dev` reloads. The mesh maker is where
 * Setup finds it, beside the game's folder.
 */
function sharedMeshes(projectFile: string, env: Record<string, string | undefined>): MeshJobs {
  const state = globalThis as { contentStudioMeshJobs?: MeshJobs }
  return (state.contentStudioMeshJobs ??= createMeshJobs({
    runStep: pythonStepRunner({
      env: () => ({ TRELLIS_MAC: meshMakerDir(dirname(projectFile), env).path }),
    }),
  }))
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
  const music = fakeMusic ? createFakeMusic() : sharedMusic(projectFile, folders, pc)
  const images: ImageGenerator = fakeImages
    ? createFakeImages()
    : (pc ? createPcImageGenerator : createMfluxGenerator)({ hubDir: folders.hub })
  return {
    folders,
    meshes: fakeMeshes ? createFakeMeshJobs() : sharedMeshes(projectFile, env),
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
    effects: fakeEffects ? createFakeEffects() : sharedEffects(music, folders, pc),
    images,
    upscaler: fakeImages ? createFakeUpscaler() : sharedUpscaler(folders.upscaler),
    checker: fakeImages ? createFakeChecker(1500) : sharedChecker(folders.hub, pc),
    meter: fakeMusic ? createFakeMeter(1500) : sharedMeter(folders.hub),
    matcher: fakeEffects ? createFakeMatcher(800) : sharedMatcher(folders.hub),
  } satisfies Partial<ServerOptions>
}
