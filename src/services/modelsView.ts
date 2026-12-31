import { basename, dirname } from 'node:path'
import type { Dialog, Recorded, StageModels } from '../core/models'
import {
  DEFAULT_MUSIC_MODEL,
  MUSIC_MODELS,
  type MusicModelId,
  type TakeTime,
} from '../core/musicModels'
import type { ModelAbout } from './music'
import {
  IMAGE_MODEL_IDS,
  DEFAULT_IMAGE_MODEL,
  type ImageModelId,
  type ImageModelState,
} from '../core/imageModels'
import {
  DEFAULT_EFFECT_MODEL,
  EFFECT_MODEL_IDS,
  type EffectModelId,
  type EffectModelState,
} from '../core/effectModels'
import { planPart } from '../core/planner'
import type { ElevenTts } from '../core/project'
import { sentPieces, spokenPieces } from '../core/spoken'
import { providerOf } from '../core/voices'
import { createEffectHealth, type EffectHealthStore } from './effectHealth'
import type { EffectGenerator } from './effects'
import { createImageHealth, type ImageHealthStore } from './imageHealth'
import { downloadOf, type ImageGenerator } from './images'
import { readMusic } from './musicLists'
import { openProject, readPart, type ProjectFailure } from './workspace'

/** What the Models panel needs: the models, the whole dialog, and what recorded clips were made with. */
export type ModelsView =
  | {
      ok: true
      file: string
      models: StageModels
      /** ElevenLabs' stage models, for characters with ElevenLabs voices. */
      elevenlabs: StageModels
      /** The voice settings every ElevenLabs voice speaks with. */
      elevenTts: ElevenTts
      /** Whether any character has an ElevenLabs voice, in any language. */
      castsEleven: boolean
      dialog: Dialog
      recorded: Recorded
      music: MusicModels | null
      images: ImageModels | null
      effects: EffectModels | null
    }
  | ProjectFailure

/** The project's music model, and which models this computer has; null for a project with no music. */
export interface MusicModels {
  model: MusicModelId
  installed: Record<MusicModelId, boolean>
  /** Models this computer makes no takes with, which no menu lists unless the project names one. */
  cannotRun?: MusicModelId[]
  /** Models that wait for a PC's NVIDIA card, which is not found. */
  noCard?: MusicModelId[]
  /** Models installed with git, which is not found on a PC. */
  noGit?: MusicModelId[]
  /** A take's time on this computer, where it differs from the Mac's. */
  times?: Partial<Record<MusicModelId, TakeTime>>
  /** The length in seconds of every loop track, as it is in force (the studio's changes included). */
  loops: number[]
}

/** The project's main image model, which models this computer has; null for a project with no images. */
export interface ImageModels {
  model: ImageModelId
  /** Each model's download, and whether its last take failed. */
  states: Record<ImageModelId, ImageModelState>
  /** Models this computer makes no takes with, which no menu lists unless the project names one. */
  cannotRun?: ImageModelId[]
}

/** The project's main sound-effects model, which models this computer has; null for a project with no effects section. */
export interface EffectModels {
  model: EffectModelId
  /** Each model's download, and whether its last effect failed. */
  states: Record<EffectModelId, EffectModelState>
}

const encoder = new TextEncoder()

/**
 * Reads every part in every declared language and totals the dialog (each line once: how many,
 * and the bytes Fish would be sent for it) and, for the lines with a clip the lock knows, the
 * lines and bytes by the model they were made with. A part without a readable dialog counts for
 * nothing; a line not yet translated is not a line.
 */
export async function modelsView(
  projectFile: string,
  installed: (model: MusicModelId) => boolean | Promise<boolean> = () => true,
  images: Pick<ImageGenerator, 'installed' | 'download' | 'runs'> = { installed: () => true },
  health: Pick<ImageHealthStore, 'read'> = createImageHealth(),
  effects: Pick<EffectGenerator, 'download' | 'about'> = { download: () => 'absent' },
  effectHealth: Pick<EffectHealthStore, 'read'> = createEffectHealth(),
  aboutMusic: (model: MusicModelId) => ModelAbout | Promise<ModelAbout> = () => ({}),
): Promise<ModelsView> {
  const opened = await openProject(projectFile)
  if (!opened.ok) return opened
  const { project } = opened
  const dialog: Dialog = { lines: 0, bytes: 0 }
  const recorded: Recorded = {}
  let castsEleven = false
  for (const part of project.parts) {
    for (const language of project.languages) {
      const read = await readPart(projectFile, part.id, language)
      if (!read?.ok || read.dialog.status !== 'ok') continue
      const { input } = read
      castsEleven ||= Object.values(input.cast.speakers).some(
        (character) =>
          character.voice !== undefined && providerOf(character.voice) === 'elevenlabs',
      )
      const state = planPart(input)
      for (const line of state.lines) {
        if (line.status === 'untranslated') continue
        const bytes = spokenPieces(
          line.text,
          line.cue,
          input.cast.pronounce,
          project.narration.generate.chunkLimit,
          line.inside,
        ).reduce((sum, text) => sum + encoder.encode(text).length, 0)
        dialog.lines++
        dialog.bytes += bytes
        const made = input.lock[line.key]?.model
        if (line.file && made) {
          // What the clip was sent, on the model it was made with (no cues for one that speaks them).
          const sent = sentPieces(
            line,
            made,
            input.cast.pronounce,
            project.narration.generate.chunkLimit,
          )
          const { pronounce } = input.cast
          const { chunkLimit } = project.narration.generate
          const count = (texts: string[]) => texts.reduce((sum, text) => sum + [...text].length, 0)
          const got = (recorded[made] ??= { lines: 0, bytes: 0, characters: 0, bare: 0 })
          got.lines++
          got.bytes += sent.reduce((sum, text) => sum + encoder.encode(text).length, 0)
          got.characters += count(
            spokenPieces(line.text, line.cue, pronounce, chunkLimit, line.inside),
          )
          got.bare += count(spokenPieces(line.text, '', pronounce, chunkLimit))
        }
      }
    }
  }
  return {
    ok: true,
    file: basename(projectFile),
    models: project.narration.models.fish,
    elevenlabs: project.narration.models.elevenlabs,
    elevenTts: project.narration.generate.elevenlabs,
    castsEleven,
    dialog,
    recorded,
    music: project.music
      ? {
          loops: (await readMusic(dirname(projectFile), project, []))!.lists
            .filter((list) => list.kind === 'act')
            .flatMap((list) => list.tracks.map((track) => track.seconds)),
          model: project.music.model ?? DEFAULT_MUSIC_MODEL,
          installed: Object.fromEntries(
            await Promise.all(MUSIC_MODELS.map(async ({ id }) => [id, await installed(id)])),
          ) as Record<MusicModelId, boolean>,
          ...(await musicAbout(aboutMusic)),
        }
      : null,
    images: project.images
      ? {
          model: project.images.model ?? DEFAULT_IMAGE_MODEL,
          states: await imageStates(projectFile, images, health),
          ...(images.runs && { cannotRun: IMAGE_MODEL_IDS.filter((id) => !images.runs!(id)) }),
        }
      : null,
    effects: project.effects
      ? {
          model: project.effects.model ?? DEFAULT_EFFECT_MODEL,
          states: await effectStates(projectFile, effects, effectHealth),
        }
      : null,
  }
}

/** Each image model's download, and whether its last take failed. */
async function imageStates(
  projectFile: string,
  images: Pick<ImageGenerator, 'installed' | 'download'>,
  health: Pick<ImageHealthStore, 'read'>,
): Promise<Record<ImageModelId, ImageModelState>> {
  const failures = await health.read(projectFile)
  return Object.fromEntries(
    await Promise.all(
      IMAGE_MODEL_IDS.map(async (id) => [
        id,
        { download: await downloadOf(images, id), failed: Boolean(failures[id]) },
      ]),
    ),
  ) as Record<ImageModelId, ImageModelState>
}

/** Each effect model's download, and whether its last effect failed. */
async function effectStates(
  projectFile: string,
  effects: Pick<EffectGenerator, 'download' | 'about'>,
  health: Pick<EffectHealthStore, 'read'>,
): Promise<Record<EffectModelId, EffectModelState>> {
  const failures = await health.read(projectFile)
  return Object.fromEntries(
    await Promise.all(
      EFFECT_MODEL_IDS.map(async (id) => [
        id,
        {
          download: await effects.download(id),
          failed: Boolean(failures[id]),
          ...(await effects.about?.(id)),
        },
      ]),
    ),
  ) as Record<EffectModelId, EffectModelState>
}

/** What this computer changes of the music models, as the Models panel reads it; nothing on a Mac. */
async function musicAbout(
  about: (model: MusicModelId) => ModelAbout | Promise<ModelAbout>,
): Promise<Pick<MusicModels, 'cannotRun' | 'noCard' | 'noGit' | 'times'>> {
  const all = await Promise.all(MUSIC_MODELS.map(async ({ id }) => ({ id, ...(await about(id)) })))
  const cannotRun = all.filter((m) => m.cannotRun).map((m) => m.id)
  const noCard = all.filter((m) => m.noCard).map((m) => m.id)
  const noGit = all.filter((m) => m.noGit).map((m) => m.id)
  const times = all.flatMap((m) => (m.time ? [[m.id, m.time] as const] : []))
  return {
    ...(cannotRun.length && { cannotRun }),
    ...(noCard.length && { noCard }),
    ...(noGit.length && { noGit }),
    ...(times.length && { times: Object.fromEntries(times) }),
  }
}
