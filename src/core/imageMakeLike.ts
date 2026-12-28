/**
 * Takes on Make that are to look like the picture of another image (as-6qpr.2): the words Make adds
 * to those Patches and Fine-tune have (`imagePatchLike.ts`).
 */

import { imageModel, type ImageModelId } from './imageModels'

/** The one model that can be given another picture to look at (§12, item 13). */
export const LIKE_MODEL: ImageModelId = 'klein'

/** The window's group of the images named in the image's words. */
export const NAMED_IN_PROMPT = 'Named in the prompt'

/** What the model is told: the prompt, then that the picture it is given is the look. */
export function promptWithLikePicture(prompt: string): string {
  const said = prompt.trim()
  return `${/[.!?…]$/.test(said) ? said : `${said}.`} It looks the same as in the picture.`
}

/** The greyed entry of the model menu for a model that cannot take a picture. */
export const wordsOnlyEntry = (model: ImageModelId) =>
  `${imageModel(model).short} — paints from words only`

/** Under the menu when it moved off a model that cannot take a picture. */
export const movedFrom = (model: ImageModelId) =>
  `Moved from ${imageModel(model).short}, which paints from words only.`

/** Why a request for a model that cannot take a picture is refused. */
export const wordsOnlyRefusal = (model: ImageModelId) =>
  `${imageModel(model).short} paints from words only, so it cannot make a take look like another image.`

/** Under the menu, and why Make is off, while the model that takes a picture is not here. */
export const LIKE_MODEL_MISSING =
  'FLUX.2 klein is not on this computer. Setup says how to download it.'

/** Why a request is refused while the installed mflux has no command that takes a picture. */
export const LIKE_COMMAND_MISSING =
  'The installed mflux cannot make a take look like another image; update it with uv tool install --upgrade mflux, then try again.'

/** Why no takes are made while the picked image cannot be read. */
export const likeNotReadOff = (title: string) =>
  `${title} could not be read, so there is nothing to look like. Change the image, or remove it.`

/**
 * The two ways new takes can look like the picked image (as-6qpr.3), as a request names them: klein
 * given the picture, or klein started from it.
 */
export const LIKE_WAYS = ['character-or-thing', 'layout'] as const

/** One of the two ways; the first when nothing says. */
export type LikeWay = (typeof LIKE_WAYS)[number]

/** How strongly klein starts from the picture for the same layout (§12, item 13). */
export const LAYOUT_STRENGTH = 0.26

/** The two choices under the Looks like line, each with its small line. */
export const LIKE_CHOICES: Record<LikeWay, { name: string; line: string }> = {
  'character-or-thing': {
    name: 'Same character or thing',
    line: 'Its scene can come along too, where the two are alike.',
  },
  layout: {
    name: 'Same layout',
    line: 'Loosely its framing and colours. The prompt says what is in it.',
  },
}

/** Under the whole prompt, with the same layout: the picture the model starts from. */
export const startsFromText = (title: string, take: number) =>
  `It starts from the picture of ${title}, Take ${take}.`

/** Why a request for the same layout without an image to look like is refused. */
export const LAYOUT_NEEDS_IMAGE = 'Same layout needs an image to look like. Name one.'
