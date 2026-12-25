/** The words of the Walk through page. */
export const WALK = {
  name: 'Walk through',
  loading: 'Loading…',
  hintBefore: 'Press Space to play. Every place you step to then plays by itself.',
  hintAfter: '← → step from place to place · Space plays and stops · L plays the next line',
  nothing: 'Nothing in this place makes a sound yet.',
  noPicture: 'No picture chosen yet.',
  makeOne: 'Make one on its page',
  noneChosen: 'None chosen yet',
  notListed: 'The game lists no picture for this place.',
  notInList: 'Not in the game’s list',
  noTake: 'No take chosen yet',
  noMusic: 'No music',
  pictureLost: 'The game’s picture is missing or cannot be read.',
  openPage: 'Open its page',
  failed: 'Couldn’t be played',
  still: 'Shown still: the game’s movement can’t be loaded.',
  noEffects: 'No scene',
  noLineNames: 'No recorded line names this place',
} as const

/** "Walk through · Act I". */
export const walkCrumb = (act: string) => `${WALK.name} · ${act}`

/** "1 couldn’t be played" for a number of effects that failed. */
export const failedCount = (n: number) => `${n} couldn’t be played`

/** "From elsewhere in Act I · Narrator". */
export const elsewhere = (act: string, speaker: string) => `From elsewhere in ${act} · ${speaker}`

/** "No lines recorded in Act I yet". */
export const noLines = (act: string) => `No lines recorded in ${act} yet`

/** "Line 1 of 4 · Narrator" (`at` counted from 0). */
export const lineLabel = (at: number, count: number, speaker: string) =>
  `Line ${at + 1} of ${count} · ${speaker}`

/** The words when the act has no places to walk. */
export function noPlaces(
  state: 'missing' | 'invalid' | 'empty',
  act: string,
): { title: string; detail?: string } {
  if (state === 'missing') {
    return {
      title: `The game hasn’t listed its places in ${act} yet.`,
      detail: `Refresh from the game on ${act}’s Scenes page, then come back.`,
    }
  }
  if (state === 'invalid') {
    return { title: `The places in ${act} cannot be read; see the problems above.` }
  }
  return { title: `The game lists no places in ${act}.` }
}
