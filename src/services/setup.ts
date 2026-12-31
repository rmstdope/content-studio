import { dirname } from 'node:path'
import { computerKind } from '../core/computer'
import { readCards, type ReadCards } from './nvidia'
import { setupChecks, type ElevenAnswer, type SetupCheck, type SetupFacts } from '../core/setup'
import { elevenLabsApiKey, fishApiKey } from './env'
import { DEFAULT_MUSIC_MODEL, MUSIC_MODELS } from '../core/musicModels'
import { missingStableAudio } from './stableAudio'
import type { ImageDownload } from '../core/imageModels'
import { DEFAULT_IMAGE_MODEL, IMAGE_MODEL_IDS } from '../core/imageModels'
import { DEFAULT_EFFECT_MODEL, EFFECT_MODEL_IDS, type EffectModelId } from '../core/effectModels'
import { effectDownload } from './effects'
import { readEffects } from './effectsLists'
import { createEffectHealth, type EffectHealthStore } from './effectHealth'
import type { LookSize } from '../core/imageLook'
import { takeSize } from '../core/imageTakes'
import { upscaleFactor, type UpscaleFactor } from '../core/upscale'
import { missingUpscaler } from './upscaler'
import { createImageHealth, type ImageHealthStore } from './imageHealth'
import { readImages } from './imageLists'
import type { ModelFolders } from './modelFolders'
import {
  downloadOf,
  imageModelDownload,
  imageModelInstalled,
  mfluxReady,
  type ImageGenerator,
} from './images'
import { aceStepReady, withHome } from './music'
import { missingPcFolders } from './pcMusic'
import { accountOf, createElevenLabsClient } from './elevenlabs'
import type { CreditResult } from './fish'
import { openProject, type ProjectFailure } from './workspace'
import { meshFacts, parseBlenderVersion } from './meshSetup'
import { readSettings } from './settings'

/** The setup as checked, or why the project file could not be read. */
export type SetupResult = { ok: true; checks: SetupCheck[] } | ProjectFailure

/** What a lookup without its key gives: not asked. */
const NO_KEY = { ok: false, reason: 'no-key', message: 'no key' } as const

/** What the setup check asks the machine; replaced in tests. */
export interface Machine {
  /** Whether a command is on the PATH (`Bun.which`). */
  which: (command: string) => boolean
  platform: string
  arch: string
  /** The NVIDIA cards that answer, asked on Linux only; a machine that says nothing has none. */
  cards?: ReadCards
  /** The version of the `blender` on the PATH, asked for the Meshes row only; null when it says none. */
  blenderVersion?: () => Promise<string | null>
  /** The commit a git checkout stands on, asked for the Meshes row only; null when git says none. */
  commitOf?: (dir: string) => Promise<string | null>
}

/** What the setup check looks at on a computer: its tools and platform, and its environment. */
export interface Computer {
  machine: Machine
  environment: Record<string, string | undefined>
}

/** This computer's own tools. */
export const thisMachine: Machine = {
  which: (command) => Bun.which(command) !== null,
  platform: process.platform,
  arch: process.arch,
  cards: () => readCards(),
  blenderVersion: async () => parseBlenderVersion((await printed(['blender', '--version'])) ?? ''),
  commitOf: async (dir) => (await printed(['git', '-C', dir, 'rev-parse', 'HEAD']))?.trim() ?? null,
}

/** What a command prints, or null when it cannot be run or fails; given up on after ten seconds. */
async function printed(command: string[]): Promise<string | null> {
  try {
    const run = Bun.spawn(command, { stdout: 'pipe', stderr: 'ignore', timeout: 10_000 })
    const text = await new Response(run.stdout).text()
    return (await run.exited) === 0 ? text : null
  } catch {
    return null
  }
}

/**
 * Checks what the studio needs on this machine and in the project (ffmpeg, uv for Whisper, the
 * music generator's models, the Fish key and whether Fish answers, the refresh command, and the
 * optional ElevenLabs key and account), each with a fix. `credit` is the server's lookup of the
 * Fish account's credit and `account` the lookup of the ElevenLabs account with the key found;
 * each is called only when there is its key, and the two are asked at the same time.
 */
export async function checkSetup(
  projectFile: string,
  credit: () => Promise<CreditResult>,
  machine: Machine = thisMachine,
  environment: Record<string, string | undefined> = process.env,
  /** Where the models are looked for; a folder left out holds none. */
  folders: ModelFolders = {},
  account: (apiKey: string) => Promise<ElevenAnswer> = (apiKey) =>
    accountOf(createElevenLabsClient(apiKey)),
  /** What says whether mflux can run and an image model's weights are on this computer. */
  images: Pick<ImageGenerator, 'installed' | 'ready' | 'download'> = {
    installed: (model) => imageModelInstalled(folders.hub, model),
    download: (model) => imageModelDownload(folders.hub, model),
    ready: () => mfluxReady(machine),
  },
  /** What remembers the image models whose last take failed. */
  health: Pick<ImageHealthStore, 'read'> = createImageHealth(),
  /** What remembers the effect models whose last effect failed. */
  effectHealth: Pick<EffectHealthStore, 'read'> = createEffectHealth(),
  /** What says how much of an effect model's weights are on this computer. */
  effectModels: { download: (model: EffectModelId) => ImageDownload | Promise<ImageDownload> } = {
    download: (model) => effectDownload(model, folders),
  },
  /** Whether the checking model that marks takes is on this computer. */
  checkerReady: () => boolean = () => true,
  /** Whether the tools that measure music takes are on this computer. */
  meterReady: () => boolean = () => true,
  /** Whether the model that compares effect takes with their description is downloaded (uv is the row's own step). */
  matcherReady: () => boolean = () => true,
): Promise<SetupResult> {
  const opened = await openProject(projectFile)
  if (!opened.ok) return opened
  const { project } = opened
  const root = dirname(projectFile)
  const { narration } = project
  const checkpoints = folders.aceStep
  const key = (await fishApiKey(root, project.env, environment)) !== null
  const elevenKey = await elevenLabsApiKey(root, project.env, environment)
  const [fishAnswer, elevenAnswer] = await Promise.all([
    key ? credit() : NO_KEY,
    elevenKey ? account(elevenKey) : NO_KEY,
  ])
  const facts: SetupFacts = {
    ffmpeg: machine.which('ffmpeg'),
    uv: machine.which('uv'),
    appleSilicon: computerKind(machine.platform, machine.arch) === 'mac',
    ...(computerKind(machine.platform, machine.arch) === 'linux'
      ? { pc: { cards: (await machine.cards?.()) ?? [], git: machine.which('git') } }
      : {}),
    transcriber: narration.generate.transcriber,
    whisperModel: narration.generate.whisperModel,
    envPath: project.env,
    key,
    fish: fishAnswer,
    refreshPart: Boolean(project.refresh?.part),
    parallel: narration.generate.parallel,
    fishTier: (await readSettings(root, [])).fishTier ?? null,
    music: project.music
      ? {
          ...(computerKind(machine.platform, machine.arch) === 'linux'
            ? {
                // A PC's row is judged by what each model lacks.
                ready: { ok: true as const },
                checkpoints: withHome(checkpoints ?? '~/.cache/ace-step/checkpoints'),
                pcMissing: {
                  balanced: missingPcFolders(checkpoints, 'balanced'),
                  careful: missingPcFolders(checkpoints, 'careful'),
                },
              }
            : {
                ready: aceStepReady(machine, checkpoints, project.music.model),
                checkpoints: checkpoints ?? '',
              }),
          model: project.music.model ?? DEFAULT_MUSIC_MODEL,
          ...(meterReady() ? {} : { meterMissing: true as const }),
          stableAudioMissing: MUSIC_MODELS.filter(
            ({ id, family }) =>
              family === 'stable-audio' && missingStableAudio(folders.stableAudio, id).length > 0,
          ).map(({ id }) => id),
        }
      : null,
    images: project.images
      ? await imageFacts(projectFile, project, images, health, folders.upscaler, checkerReady)
      : null,
    effects: {
      ...(await effectFacts(projectFile, project, machine, effectHealth, effectModels)),
      ...(matcherReady() ? {} : { matcherMissing: true as const }),
    },
    meshes: !project.meshes
      ? null
      : computerKind(machine.platform, machine.arch) !== 'mac'
        ? 'unprobed'
        : await meshFacts({
            root,
            machine,
            environment,
            hub: folders.hub,
            picture: (model) => downloadOf(images, model),
          }),
    elevenlabs: elevenAnswer,
  }
  return { ok: true, checks: setupChecks(facts) }
}

/** The image models' facts: mflux, and for each model its download and its failed last take, if any. */
async function imageFacts(
  projectFile: string,
  project: Parameters<typeof readImages>[1],
  images: Pick<ImageGenerator, 'installed' | 'ready' | 'download'>,
  health: Pick<ImageHealthStore, 'read'>,
  upscalerDir: string | undefined,
  checkerReady: () => boolean,
): Promise<NonNullable<SetupFacts['images']>> {
  const failures = await health.read(projectFile)
  const lists = await readImages(dirname(projectFile), project, [])
  const rows = lists?.acts.flatMap((a) => a.rows) ?? []
  const titles = new Map(rows.map((r) => [r.id, r.title]))
  const models = Object.fromEntries(
    await Promise.all(
      IMAGE_MODEL_IDS.map(async (id) => {
        const failure = failures[id]
        const title = failure ? titles.get(failure.image) : undefined
        return [
          id,
          {
            download: await downloadOf(images, id),
            failure: failure
              ? {
                  error: failure.error,
                  image: title === undefined ? null : { id: failure.image, title },
                }
              : null,
          },
        ]
      }),
    ),
  ) as NonNullable<SetupFacts['images']>['models']
  return {
    mflux: await images.ready(),
    model: project.images?.model ?? DEFAULT_IMAGE_MODEL,
    patchModel: await downloadOf(images, 'qwen-edit'),
    models,
    upscaler: upscalerNeeded(rows, project.images?.takeSize?.longSide).filter(
      (factor) => missingUpscaler(upscalerDir, factor) !== null,
    ),
    ...(checkerReady() ? {} : { checkerMissing: true as const }),
  }
}

/** The upscaler weights the listed pictures need from takes of the size the project asks for. */
function upscalerNeeded(rows: LookSize[], longSide: number | undefined): UpscaleFactor[] {
  const needed = rows.map((row) => upscaleFactor(takeSize(row, longSide), row))
  return ([2, 4] as const).filter((factor) => needed.includes(factor))
}

/** The sound-effect models' facts: uv, whether the game lists effects, the main model, and for each model its download and its failed last effect, if any. */
async function effectFacts(
  projectFile: string,
  project: Parameters<typeof readEffects>[1],
  machine: Machine,
  health: Pick<EffectHealthStore, 'read'>,
  effects: { download: (model: EffectModelId) => ImageDownload | Promise<ImageDownload> },
): Promise<SetupFacts['effects']> {
  const failures = await health.read(projectFile)
  // The list is read to know whether the game lists effects, and to name the effect of a failure.
  const list = await readEffects(dirname(projectFile), project, [])
  const titles = new Map(list?.rows.map((row) => [row.id, row.name]))
  return {
    uv: machine.which('uv'),
    listed: Boolean(list?.rows.length),
    model: project.effects?.model ?? DEFAULT_EFFECT_MODEL,
    models: Object.fromEntries(
      await Promise.all(
        EFFECT_MODEL_IDS.map(async (id) => {
          const failure = failures[id]
          const title = failure?.effect === undefined ? undefined : titles.get(failure.effect)
          return [
            id,
            {
              download: await effects.download(id),
              failure: failure
                ? {
                    error: failure.error,
                    effect:
                      failure.effect === undefined || title === undefined
                        ? null
                        : { id: failure.effect, title },
                  }
                : null,
            },
          ]
        }),
      ),
    ) as SetupFacts['effects']['models'],
  }
}
