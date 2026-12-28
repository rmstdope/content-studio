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
