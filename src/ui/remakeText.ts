import { EDIT_MODELS, type EditModelId } from '../core/imageModels'
import { timeText } from '../core/takeTimes'
import { joined } from './imagesText'

const patches = (n: number) => (n === 1 ? 'patch' : 'patches')
const takes = (n: number) => (n === 1 ? 'take' : 'takes')

/** The line's sentence: how many patches the press would remake, on which take of the image. */
export function remakeSentence(count: number, take: number): string {
  return `${count} ${patches(count)} to make again on take ${take}`
}

/** The small line under the press: what the takes are made from and why the person still looks. */
export const REMAKE_USES =
  'Each from the area and words it was chosen with. You still choose each one: the new picture may have moved what the area covered.'

/**
 * The line naming the patches left out for lack of an area: under the press while others are
 * remade, alone (and worded for having no area to make them from) when every covered patch is out.
 */
export function leftOutLine(titles: readonly string[], all: boolean): string {
  const one = titles.length === 1
  const names = joined([...titles])
  return all
    ? `${names} ${one ? 'has' : 'have'} no area to make ${one ? 'it' : 'them'} from: open ${one ? 'it' : 'them'} and mark ${one ? 'one' : 'one each'}.`
    : `${names} ${one ? 'gets' : 'get'} none: ${one ? 'its area is' : 'their areas are'} gone with the ${one ? 'take' : 'takes'} ${one ? 'it was' : 'they were'} made on. Open ${one ? 'it' : 'them'} and mark the ${one ? 'area' : 'areas'}.`
}

/** The progress line while the press runs. */
export function remakeProgress(
  total: number,
  patchCount: number,
  left: number,
  model: EditModelId,
  alsoKlein = false,
): string {
  const models = alsoKlein
    ? `${EDIT_MODELS[model].short} and ${EDIT_MODELS.klein.short}`
    : EDIT_MODELS[model].short
  return `Making ${total} ${takes(total)} for ${patchCount} ${patches(patchCount)} with ${models} · about ${timeText(left, 'up')} left`
}

/** What the summary says besides the names of the patches with a failed take. */
export function remakeSummary(press: {
  total: number
  made: number
  stopped: number
  failedTakes: number
  patches: number
  /** The takes the press's patches in the game were painted on, when it replaces any (as-v0bh). */
  replaces?: { from: number[]; all: boolean } | undefined
}): { lead: string; failed: { before: string; after: (names: number) => string } | null } {
  const { total, made, stopped, failedTakes } = press
  let lead = `Made ${made} of ${total} takes.`
  if (stopped > 0) lead += ` ${stopped} ${stopped === 1 ? 'was' : 'were'} stopped.`
  if (failedTakes === 0 && stopped === 0) {
    const one = press.patches === 1
    const { replaces } = press
    lead += replaces?.all
      ? ` Choose one${one ? '' : ' for each patch'} to replace the one from ${
          replaces.from.length === 1 ? `Take ${replaces.from[0]}` : 'an earlier take'
        }.`
      : replaces
        ? ' Choose one for each patch to put it in the game.'
        : one
          ? ' Choose one to put the patch back in the game.'
          : ' Choose one for each patch to put it back in the game.'
  }
  return {
    lead,
    failed:
      failedTakes > 0
        ? {
            before: `${failedTakes} could not be made — `,
            after: (names) => (names === 1 ? ' says why.' : ' say why.'),
          }
        : null,
  }
}

/** "Take 1" when every one of `froms` is that take, else "earlier takes". */
function paintedOn(froms: readonly number[]): string {
  return new Set(froms).size === 1 ? `Take ${froms[0]}` : 'earlier takes'
}

/**
 * The amber sentence under the green line after a fine-tune (as-v0bh). `titles` and `froms` are of
 * the patches counted, `came` how many chosen patches came along: all of them are not named.
 */
export function usedEarlierSentence(
  titles: readonly string[],
  came: number,
  froms: readonly number[],
): string {
  const one = titles.length === 1
  const who = titles.length >= came ? (one ? 'It' : 'They') : joined([...titles])
  return `${who} ${one ? 'was' : 'were'} painted on ${paintedOn(froms)}, so ${
    one ? 'its' : 'their'
  } own colours may not match the new picture.`
}

/** The button beside that sentence, for this many patches. */
export function usedEarlierButton(count: number): string {
  return count === 1 ? 'Make it again…' : 'Make them again…'
}

/** The Patches line's sentence when every patch it covers was painted on an earlier take. */
export function paintedSentence(count: number, froms: readonly number[]): string {
  return `${count} ${patches(count)} ${count === 1 ? 'was' : 'were'} painted on ${paintedOn(froms)}`
}

/** The line's sentence when it covers patches not in the game and patches painted on earlier takes. */
export function bothSentence(missing: number, froms: readonly number[], take: number): string {
  const painted = froms.length
  return `${remakeSentence(missing + painted, take)}: ${missing} ${
    missing === 1 ? 'is' : 'are'
  } not in the game, ${painted} ${painted === 1 ? 'was' : 'were'} painted on ${paintedOn(froms)}`
}

/** The line with only Keep: new takes are made, or cannot be remade by a press. */
export function waitingSentence(froms: readonly number[]): string {
  const one = froms.length === 1
  return `${paintedSentence(froms.length, froms)}. Choose a new take for ${
    one ? 'it, or keep it.' : 'each, or keep them.'
  }`
}

/** The Keep button's words; `mixed` when the line also covers patches not in the game. */
export function keepLabel(froms: readonly number[], mixed: boolean): string {
  if (mixed) return `Keep the ${froms.length} from ${paintedOn(froms)}`
  return froms.length === 1 ? 'Keep it as it is' : 'Keep them as they are'
}

/** The chip on a patch painted on an earlier take. */
export function fromChip(from: number): string {
  return `From Take ${from}`
}

/** The open patch's own amber line. */
export function openEarlierLine(from: number): string {
  return `In the game, but painted on Take ${from}: its own colours may not match this picture.`
}

/** The line on an act's row naming the patches painted on an earlier take. */
export function actEarlierLine(titles: readonly string[]): string {
  return `painted on an earlier take: ${titles.join(', ')}`
}

/** The red line when keeping could not be saved. */
export function keepFailed(why: string, count: number): string {
  return `Not saved: ${why.replace(/\.*$/, '')}. The ${
    count === 1 ? 'patch is' : 'patches are'
  } still marked.`
}

/** What a closed row says while takes are made: how many, or that they wait their turn. */
export function rowMaking(making: readonly { state: 'waiting' | 'making' }[]): string {
  return making.some((m) => m.state === 'making')
    ? `Making ${making.length} ${takes(making.length)}`
    : 'Waiting'
}

/** The end of a closed row's text for takes that could not be made: " · 1 could not be made". */
export function rowFailed(count: number): string {
  return count > 0 ? ` · ${count} could not be made` : ''
}
