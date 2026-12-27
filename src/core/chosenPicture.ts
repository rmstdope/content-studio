/** How an image's chosen take has lost its picture, as every view of the image carries it. */
export interface ChosenLost {
  /** The chosen take's number. */
  take: number
  /** `gone` when its picture is not there or is no picture, `unlisted` when the board has no such take. */
  why: 'gone' | 'unlisted'
}

/** What a panel says of a chosen take whose picture cannot be used, before what that stops. */
export const CHOSEN_UNREADABLE = "The chosen take's picture is missing or cannot be read"

/** Why nothing is patched while the chosen take's picture cannot be used. */
export const CHOSEN_UNPATCHABLE = `${CHOSEN_UNREADABLE}, so it cannot be patched.`

/** That the studio has lost the picture of take `n`, without what follows from it. */
export const lostPictureStem = (n: number) => `The studio has lost the picture of take ${n}`

/** Why there is nothing to fine-tune while the picture of the chosen take `n` is lost. */
export const lostTakeText = (n: number) =>
  `${lostPictureStem(n)}, so it can’t be fine-tuned. In Make, choose another take or make new ones.`

/** What Make says beside the game's copy (or the written file) of take `n`, whose own picture is lost. */
export const lostCopyText = (n: number, written: boolean) =>
  `${lostPictureStem(n)}. This is the ${written ? 'written' : 'game’s'} copy.`
