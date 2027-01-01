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
  type ModelEffects,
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
 * This computer's sound effects generator. Only the workers that hold a model are kept across
 * `--dev` reloads, like the music workers: Small SFX's, and on a Linux PC Open 1.0's, on the card,
 * which an image take frees. Each starts with its first effect and ends with the studio. The rest
 * is built anew, so a reload runs the current code; on a Mac Open 1.0 is on the music's Stable
 * Audio worker (`music`).
 */
function effectGenerator(
  music: MusicGenerator,
  folders: ReturnType<typeof thisComputersFolders>,
  pc: boolean,
): EffectGenerator {
  const state = globalThis as {
    contentStudioEffectWorkers?: Partial<
      Record<'mac' | 'pc', { smallSfx: ModelEffects; pcOpen?: ModelEffects }>
    >
  }
  const kept = (state.contentStudioEffectWorkers ??= {})
  const kind = pc ? 'pc' : 'mac'
  let workers = kept[kind]
  if (!workers) {
    const pcOpen = pc ? createPcOpenEffects({ dir: folders.stableAudio }) : undefined
    if (pcOpen) onGpuFree(() => pcOpen.close())
    workers = kept[kind] = { smallSfx: smallSfxWorker(folders.hub, pc), pcOpen }
  }
  return createEffectGenerator({
    'small-sfx': workers.smallSfx,
    'open-1': workers.pcOpen ?? createOpenEffects(music),
  })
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
 * The music generators as one. The ACE-Step and Stable Audio workers are kept across `--dev`
 * reloads like Whisper's, each started with its first take and ended with the studio, with which of
 * them ran last. The rest is built anew, so a reload runs the current code: the choice between
 * them and Eleven Music, with the project's ElevenLabs key read on every use.
 */
function musicGenerators(projectFile: string, folders: ModelFolders, pc: boolean): MusicGenerator {
  type Kept = {
    acestep: MusicGenerator
    'stable-audio': MusicGenerator
    held: { last: MusicGenerator | null }
  }
  const state = globalThis as {
    contentStudioMusicWorkers?: Partial<Record<'mac' | 'pc', Kept>>
  }
  const kept = (state.contentStudioMusicWorkers ??= {})
  const kind = pc ? 'pc' : 'mac'
  let workers = kept[kind]
  if (!workers) {
    const made: Kept = {
      acestep: pc
        ? createPcAceStep({ checkpoints: folders.aceStep })
        : createAceStepWorker({ checkpoints: folders.aceStep }),
      'stable-audio': pc ? pcCannotRun() : createStableAudioWorker({ dir: folders.stableAudio }),
      held: { last: null },
    }
    workers = kept[kind] = made
    // An image take closes the music workers first (they come back with the next take).
    onGpuFree(async () => {
      await Promise.all([made.acestep.close(), made['stable-audio'].close()])
    })
  }
  return createMusicRouter(
    {
      acestep: workers.acestep,
      'stable-audio': workers['stable-audio'],
      elevenlabs: createElevenMusic({
        apiKey: async () => {
          const opened = await openProject(projectFile)
          return opened.ok ? elevenLabsApiKey(dirname(projectFile), opened.project.env) : null
        },
      }),
    },
    workers.held,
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
