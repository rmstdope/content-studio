import { MFLUX_NEEDS, type HubNeeds } from './hubDownload'
import { IMAGE_MODELS, type ImageModelId } from './imageModels'

/** What pictures a Linux PC with an NVIDIA card makes, and the words for what it does not. */

/** The image models a Linux PC makes takes with. */
export const PC_IMAGE_MODELS: readonly ImageModelId[] = ['klein']

/** The parts of the images pages that need a model; a computer may not have all of them built. */
export type ImagePart = 'checks'

/** The parts not built for a Linux PC yet. */
export const PC_NOT_BUILT: readonly ImagePart[] = ['checks']

/** What diffusers fetches of klein: what mflux does, and the two files that tell it what is what. */
export const PC_NEEDS: HubNeeds = {
  ...MFLUX_NEEDS,
  files: ['model_index.json', 'scheduler/scheduler_config.json'],
}

/** Downloads klein for a PC, leaving out the single-file copy of the whole model that it never loads. */
export const PC_DOWNLOAD = `uvx --from huggingface_hub hf download ${IMAGE_MODELS.klein.repo} --exclude flux-2-klein-4b.safetensors`

/** The heading of the box that stands while takes cannot be made. */
export const NOT_YET_HEADING = "Images can't be made yet."

/** Why, under that heading, when no card answers; also a take's own line when the card is lost. */
export const NO_CARD_WHY = 'No NVIDIA card was found. Setup says what is missing.'

/** Why, under that heading, when uv is missing. */
export const NO_UV_WHY = 'uv is not on the PATH. Setup says what is missing.'

/** A take's line when the card ran out of memory. */
export const CARD_OUT_OF_MEMORY =
  'The NVIDIA card ran out of memory. Close other programs that use it, then try again.'

/** A take's line when the model failed for any other reason. */
export const PC_TAKE_FAILED = `${IMAGE_MODELS.klein.name} could not make the image; the details are in the studio's log.`

/** The same, where what failed is a patch or a fine-tune. */
export const PC_CHANGE_FAILED = `${IMAGE_MODELS.klein.name} could not make the take; the details are in the studio's log.`

/** The line above Make while the takes are not checked. */
export const UNCHECKED_LINE =
  "Takes aren't checked for lettering, frames and missing things on this computer yet."

/** The line above Make when the project's model can't run here, so its takes use klein. */
export function cannotRunLine(main: ImageModelId, to: ImageModelId): string {
  return `${IMAGE_MODELS[main].short}, the project's image model, can't run on this computer, so these takes use ${IMAGE_MODELS[to].short}.`
}

/** The two tabs that change a picture. */
export type ChangeTab = 'patches' | 'fine-tunes'

/**
 * Whether patches or fine-tunes can be made, as their tab reads it: the sentence that says why not,
 * and, where a PC's card or uv stops them, the red box it stands in.
 */
export type ChangeMaker =
  { ok: true } | { ok: false; message: string; box?: { heading: string; why: string } }

/**
 * The maker answer of a tab for a computer that is not ready: `why` (a PC's reason) is told under
 * the tab's own heading, in a box; any other reason is its own message.
 */
export function unreadyMaker(
  tab: ChangeTab,
  ready: { message: string; why?: string },
): ChangeMaker {
  const { message, why } = ready
  if (!why) return { ok: false, message }
  const heading = `${tab === 'patches' ? 'Patches' : 'Fine-tunes'} can't be made yet.`
  return { ok: false, message: `${heading} ${why}`, box: { heading, why } }
}

/** The first guess of a take on a PC, per 1024 take (scaled to the take size like any guess). */
export const PC_STARTING_SECONDS = {
  klein: 30,
  'klein-like': 40,
  'klein-layout': 30,
  // A patch or a marked fine-tune: not yet measured on a PC (as-wr82).
  'klein-edit': 30,
} as const
