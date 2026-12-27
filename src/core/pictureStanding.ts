/**
 * Where a chosen picture stands, in words: a picture of an act is in the game, one of a list of no
 * act is only chosen (as-6v26, as-agp5). Every sentence that differs between the two lives here and
 * takes the image's row, which knows its list, so no caller has to remember to ask.
 */

import type { PutStep } from './imageFineTunes'
import type { PatchLike } from './imagePatchLike'
import { lostPictureStem } from './chosenPicture'

/** A picture, as far as where it stands goes: an image's row, or what was made from one. */
export interface Standing {
  /** It is of a list of no act. */
  ownList?: true | undefined
}

/** A picture there is to fine-tune: a take, the game's own image, or none. */
type Shown = { kind: 'take'; n: number } | { kind: 'game' | 'none' }

/** The heading over the chosen picture. */
export const standingLabel = (image: Standing) => (image.ownList ? 'Chosen' : 'In the game')

/** What follows a take's number to say it is the one that stands. */
export const standingMark = (image: Standing) => (image.ownList ? 'chosen' : 'in the game')

/** The box that shows the takes as they are written, not as the model made them. */
export const writtenLabel = (image: Standing) =>
  image.ownList ? 'What is written' : 'What the game gets'

/** What a take's written picture is called to a screen reader. */
export const takeAlt = (image: Standing, n: number) =>
  `Take ${n}, what ${image.ownList ? 'is written' : 'the game gets'}`

/** The same for the copy left of a chosen take whose own picture is lost. */
export const lostTakeAlt = (image: Standing, n: number) =>
  `Take ${n}, what ${image.ownList ? 'is written' : 'the game has'}`

/** What Make says beside that copy. */
export const lostCopyText = (image: Standing, n: number) =>
  `${lostPictureStem(n)}. This is the ${image.ownList ? 'written' : 'game’s'} copy.`

/** The caption under Fine-tune's big picture: which picture it is. */
export function pictureCaption(image: Standing, picture: Shown): string {
  const what = picture.kind === 'take' ? `Take ${picture.n}` : "The game's own image"
  return `${what} — the ${image.ownList ? 'chosen picture' : 'picture in the game'} now`
}

/** The caption over it: the picture that stands, and which fine-tune is laid on it. */
export function stageCaption(image: Standing, picture: Shown, over: number | null): string {
  const base = picture.kind === 'take' ? `Take ${picture.n}` : "the game's own image"
  return `${standingLabel(image)} · ${base}${over === null ? '' : `, with Fine-tune ${over} over it`}`
}

/** The line under the game's own image while no take is chosen. */
export const chooseReplaceHint = (image: Standing) =>
  image.ownList ? 'Choose a take to replace it.' : 'Choose a take and the game shows it instead.'

/** The line in the empty frame while no take is chosen and there is no other picture. */
export const chooseFinishHint = (image: Standing) =>
  image.ownList ? 'Choose a take to finish it.' : 'Choose a take and the game shows it.'

/** What an out-of-date picture does meanwhile; `waiting` is one not yet written (as-325c). */
export const chosenStaysLine = (image: Standing, waiting: boolean) =>
  image.ownList || waiting
    ? 'The chosen image stays until you choose another.'
    : 'The game shows the chosen image until you choose another.'

/** What the Un-choose question says will happen. */
export function unchooseNote(image: Standing, take: number): string {
  const gone = image.ownList ? 'No picture here' : 'The game shows no image here'
  return `${gone} until you choose another. Take ${take} stays among the takes.`
}

/** What follows the size under a take's picture when it has a worn rim (as-ytjr): the game's picture, or the model's with the game's edge marked. */
export function edgesCaption(
  image: Standing,
  state: 'cut' | 'kept',
  showing: 'game' | 'model',
): string {
  if (state === 'kept') return 'Worn edges kept'
  if (showing === 'game') return 'Worn edges cut off'
  return image.ownList ? 'The dashed line is where it is cut' : "The dashed line is the game's edge"
}

/**
 * What the green line says after choosing a fine-tune: the new take stands, and the named areas and
 * chosen patches that came along, naming only what exists. `from` is the take it was made from,
 * null for the game's own image. Nothing comes along with a picture of no act.
 */
export function cameAlongLine(
  image: Standing,
  take: number,
  carried: { areas: number; patches: number },
  from: number | null,
): string {
  if (image.ownList) return `Take ${take} is chosen now.`
  if (from === null) return `Take ${take} is in the game now, fine-tuned from the game's own image.`
  const parts = [
    carried.areas > 0 ? `${carried.areas} named area${carried.areas === 1 ? '' : 's'}` : null,
    carried.patches > 0
      ? `${carried.patches} chosen patch${carried.patches === 1 ? '' : 'es'}`
      : null,
  ].filter((p): p is string => p !== null)
  if (parts.length === 0) return `Take ${take} is in the game now.`
  return `Take ${take} is in the game now. Its ${parts.join(' and ')} came along from Take ${from}.`
}

/** Why a change to an image waits while a fine-tune is chosen. */
export function beingPutText(image: Standing, n: number): string {
  const doing = image.ownList ? 'chosen' : 'put in the game'
  return `Fine-tune ${n} is being ${doing}. Wait for it to finish.`
}

/** The line's first sentence while a fine-tune is chosen. */
export function putLineTitle(image: Standing, n: number): string {
  if (image.ownList) return `Choosing Fine-tune ${n}…`
  return `Putting Fine-tune ${n} in the game…`
}

/** The first sentence of the line when a fine-tune could not be chosen. */
export function notPutTitle(image: Standing, n: number): string {
  return `Fine-tune ${n} could not be ${image.ownList ? 'chosen' : 'put in the game'}.`
}

/** The line's second sentence: the step, then always what waits. */
export function putStepText(image: Standing, step: PutStep): string {
  const now =
    step.kind === 'saving'
      ? 'Saving it as a new take.'
      : step.kind === 'patch'
        ? `Bringing patch ${step.patch} of ${step.of} along.`
        : image.ownList
          ? 'Making it the listed size.'
          : 'Making it the size the game uses.'
  return `${now} Making takes and changing this image wait until it is done.`
}

/** What a failure to choose a fine-tune leaves in place; `base` is 0 for the game's own image. */
export function stillInGameText(image: Standing, n: number, base: number): string {
  if (image.ownList) {
    const kept = base === 0 ? 'Nothing has changed' : `Take ${base} is still chosen`
    return `${kept}, and Fine-tune ${n} is still here.`
  }
  const what = base === 0 ? "The game's own image" : `Take ${base}`
  return `${what} is still in the game, and Fine-tune ${n} is still here.`
}

/** Why the chosen take cannot be dropped. */
export const takeIsChosenText = (image: Standing) =>
  `That take is the ${image.ownList ? 'chosen one' : 'one in the game'}; choose another first.`

/** Why nothing is copied from an image with no take chosen. */
export const noPictureText = (image: Standing, title: string) =>
  `${title} has no ${image.ownList ? 'chosen picture' : 'picture in the game'} yet.`

/** What stands for any claim about a picture while the images lock cannot be read. */
export const takeUnknownText = (image: Standing) =>
  `Which take ${image.ownList ? 'is chosen' : 'the game shows'} is not known until the images lock can be read; fix it, then reload.`

/** Why a change of the chosen picture is refused while the manifest or the lock cannot be read. */
export const choiceUnreadText = (image: Standing, id: string, unread: 'manifest' | 'lock') =>
  `${image.ownList ? 'The picture' : "The game's picture"} for ${id} could not be changed: the images ${unread} could not be read. Nothing was changed.`

/** Why choosing take `n` failed. */
export const notChosenText = (image: Standing, n: number, why: string) =>
  `Take ${n} could not be ${image.ownList ? 'finished' : "brought to the game's look"}: ${why}`

/** The line under the title of the image a patch is to look like. */
export function likeSubline(like: PatchLike): string {
  if (like.state === 'ready') return `Take ${like.take}, ${standingMark(like)}`
  if (like.state === 'missing') return `Take ${like.take}, picture missing`
  if (like.state === 'none') return like.ownList ? 'no take chosen' : 'no take in the game'
  return like.state === 'gone' ? 'no longer in the game' : ''
}

/** What an image a patch is to look like has none of, when it has no take that stands. */
const noTake = (like: PatchLike) => (like.ownList ? 'no chosen take' : 'no take in the game')

/** The amber line under the picked image; null while there is nothing wrong with it. */
export function likeNotice(like: PatchLike): string | null {
  const { state, title, take } = like
  if (state === 'none') {
    return `${title} has ${noTake(like)} now. Choose one there, change the image, or remove it.`
  }
  if (state === 'missing') {
    return `The picture of ${title}, Take ${take}, is missing or cannot be read. Choose another take there, change the image, or remove it.`
  }
  if (state === 'gone') return `The game no longer lists ${title}. Change the image, or remove it.`
  return null
}

/** Why no takes can be made to look like the picked image; null when they can. */
export function likeMakeOff(like: PatchLike): string | null {
  const { state, title } = like
  const tail = 'so there is nothing to look like. Change the image, or remove it.'
  if (state === 'none') return `${title} has ${noTake(like)}, ${tail}`
  if (state === 'missing') return `The picture of ${title} is missing, ${tail}`
  if (state === 'gone') return `The game no longer lists ${title}, ${tail}`
  return null
}
