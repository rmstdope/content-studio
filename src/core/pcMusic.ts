import { musicModel, type MusicModelId, type TakeTime } from './musicModels'

/** What music a Linux PC with an NVIDIA card makes, what it downloads, and the words for the rest. */

/** The music models a Linux PC makes takes with: Balanced and Careful on its card, Eleven Music. */
export const PC_MUSIC_MODELS: readonly MusicModelId[] = ['balanced', 'careful', 'eleven']

/** The time of a take on a PC, not yet measured on a card (as-wr82). */
export const PC_MUSIC_TIMES: Partial<Record<MusicModelId, TakeTime>> = {
  balanced: { seconds: 90, perSecond: 0.3 },
  careful: { seconds: 240, perSecond: 1.35 },
}

/** Whether a PC makes takes with this model. */
export function pcRuns(id: MusicModelId): boolean {
  return PC_MUSIC_MODELS.includes(id)
}

/** Whether this model's takes are made on the PC's card. */
export function needsCard(id: MusicModelId): boolean {
  return pcRuns(id) && musicModel(id).family === 'acestep'
}

/**
 * The model a PC's takes start on: the project's when it runs there, else Balanced, or Careful when
 * only that one is downloaded.
 */
export function standInModel(
  project: MusicModelId,
  installed: (id: MusicModelId) => boolean,
): MusicModelId {
  if (pcRuns(project)) return project
  return !installed('balanced') && installed('careful') ? 'careful' : 'balanced'
}

/**
 * The parts of ACE-Step's main repository. ACE-Step fetches the whole repository on its first load
 * while any of them is missing, so a PC has them all before a take.
 */
const SHARED_PARTS = [
  'acestep-v15-turbo',
  'vae',
  'Qwen3-Embedding-0.6B',
  'acestep-5Hz-lm-1.7B',
] as const

/** ACE-Step's main repository, and about what it downloads. */
const MAIN = { repo: 'ACE-Step/Ace-Step1.5', gigabytes: 10 }

/** About what each model folder of its own downloads. */
const GIGABYTES: Record<string, number> = {
  'acestep-v15-xl-turbo': 20,
  'acestep-v15-xl-sft': 20,
  'acestep-5Hz-lm-4B': 8,
}

/** The folders a PC needs in ACE-Step's checkpoints to make takes with a model. */
export function pcFolders(model: MusicModelId): string[] {
  return [...musicModel(model).folders, ...SHARED_PARTS]
}

/** What to download for the `missing` folders: about how much, and the commands. */
export function pcDownload(
  missing: readonly string[],
  checkpoints: string,
): { gigabytes: number; commands: string[] } {
  const download = (repo: string, into: string) =>
    `uvx --from huggingface_hub hf download ${repo} --local-dir ${into}`
  const own = missing.filter((folder) => !(SHARED_PARTS as readonly string[]).includes(folder))
  const shared = own.length < missing.length
  return {
    gigabytes:
      own.reduce((sum, folder) => sum + (GIGABYTES[folder] ?? 0), 0) +
      (shared ? MAIN.gigabytes : 0),
    commands: [
      ...own.map((folder) => download(`ACE-Step/${folder}`, `${checkpoints}/${folder}`)),
      ...(shared ? [download(MAIN.repo, checkpoints)] : []),
    ],
  }
}

/** The line above Make when the project's model can't run here, so its takes use another. */
export function pcCannotRunLine(project: MusicModelId, to: MusicModelId): string {
  return `${musicModel(project).name}, the project's music model, can't run on this computer, so these takes use ${musicModel(to).name}.`
}

/** The line above Make while the picked model waits for a card. */
export function pcNeedsCardLine(id: MusicModelId): string {
  return `${musicModel(id).name} needs the NVIDIA card, and none was found. Pick another model for these takes, or see Setup for what is missing.`
}

/** The line above Make while the picked model waits for git. */
export function pcNeedsGitLine(id: MusicModelId): string {
  return `${musicModel(id).name} needs git, which was not found. Pick another model for these takes, or see Setup for what is missing.`
}

/** The act's and Stingers page's line, with an ElevenLabs key, while no card is found. */
export function pcPageCardLine(id: MusicModelId): string {
  return `${musicModel(id).name} needs the NVIDIA card, and none was found. Setup says what is missing.`
}

/** A take's line when the model failed for any other reason than the card. */
export function pcMusicFailed(id: MusicModelId): string {
  return `${musicModel(id).name} could not make the music; the details are in the studio's log.`
}

/** Why no card model is here, as the red box says it (Setup's words are added by the page). */
export const PC_NO_CARD = 'No NVIDIA card was found.'
