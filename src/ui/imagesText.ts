import {
  namedChanges,
  type ActStyleNames,
  type ImageConflict,
  type ImageStatus,
  type ImagesSummary,
  type MissingParts,
} from '../core/images'
export type { ActStyleNames }
import { CHOSEN_UNREADABLE } from '../core/chosenPicture'
import { listPieces, type Change, type Piece } from '../core/whatChanged'
import type { OnTopQuestion, SetAsideAsk, SetAsideQuestion } from '../core/imagePatches'
import { shortTitle } from './format'
import type { ImagesRoute } from './route'
import type { LetteringState } from '../core/imageOverlay'

/** What an image's status chip says; the lock being unreadable says "not known", as music's and effects' do. */
export const IMAGE_STATUS_LABEL: Record<ImageStatus, string> = {
  'none yet': 'none yet',
  chosen: 'chosen',
  waiting: 'waiting for the lettering',
  incomplete: 'incomplete',
  'out of date': 'out of date',
  unknown: 'not known',
}

/** What a page of images is called: an act's short name; a list of no act, as the game names it. */
export function listName(list: { title: string; ownList?: true }): string {
  return list.ownList ? list.title : shortTitle(list.title)
}

/**
 * The line under the heading of an act, or of a list of no act (`ownList`): how many of its images
 * are finished; without a count while that is not known.
 */
export function finishedLine(
  name: string,
  total: number,
  finished: number | null,
  ownList = false,
): string {
  const lead = ownList ? `The images ${name} asks for.` : `The images the game asks for in ${name}.`
  return finished === null ? lead : `${lead} ${finished} of ${total} finished.`
}

/** Words joined as "a, b and c". */
export function joined(words: string[]): string {
  return words.length < 2
    ? (words[0] ?? '')
    : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`
}

/** The separator before item `index` of `count` in "a, b and c". */
export function listSeparator(index: number, count: number): string {
  return index === 0 ? '' : index === count - 1 ? ' and ' : ', '
}

/** `lead`, what changed, then `end`. */
function sentenceOf(lead: string, changes: Change[], end: string): Piece[] {
  return [{ text: lead }, ...listPieces(changes), { text: end }]
}

/**
 * What an out-of-date image changed since it was chosen, old and new; the act's style is named with
 * the act's short name, or for a shared image with the acts it was taken from now and when it was
 * chosen.
 */
export function outOfDatePieces(
  changes: Change[],
  actName: string,
  change?: ActStyleNames | null,
): Piece[] {
  return sentenceOf(
    'Out of date since it was chosen: ',
    namedChanges(changes, actName, change),
    '.',
  )
}

/** The green line's second sentence when the chosen fine-tune was counted as up to date. */
export function acceptedLinePieces(
  changes: Change[],
  from: number | null,
  actName: string,
  change?: ActStyleNames | null,
): Piece[] {
  const was = from === null ? 'it was made' : `Take ${from} was made`
  return sentenceOf(
    'Counted as up to date with ',
    namedChanges(changes, actName, change),
    `, which changed after ${was}.`,
  )
}

/** The green line's second sentence after Undo accept. */
export function leftOutOfDatePieces(
  changes: Change[],
  actName: string,
  change?: ActStyleNames | null,
): Piece[] {
  return sentenceOf('Left out of date: ', namedChanges(changes, actName, change), '.')
}

/** The green line's second sentence when a changed size kept the take from being accepted. */
export function sizeStillOutPieces(changes: Change[]): Piece[] {
  const size = changes.filter((c) => 'name' in c && c.name === 'the size')
  return sentenceOf('It is still out of date: ', size, ', bring it to the look to settle it.')
}

/** A reason from the server as the end of a sentence: with one full stop. */
const sentence = (why: string) => (why.endsWith('.') ? why : `${why}.`)

/** The green line when the take went in but counting it as up to date failed: the reason (shown red), then what is left. */
export function acceptFailedText(
  why: string,
  changes: Change[],
  actName: string,
  change?: ActStyleNames | null,
): { why: string; rest: Piece[] } {
  return {
    why: `It could not be counted as up to date: ${sentence(why)}`,
    rest: sentenceOf(
      'It is out of date for ',
      namedChanges(changes, actName, change),
      '; Accept is at the top of the page.',
    ),
  }
}

/** The green line when Undo accept failed (shown red). */
export function undoAcceptFailedText(why: string): string {
  return `It could not be put back out of date: ${sentence(why)}`
}

/**
 * What an image whose lists disagree says: which acts, and about what; or, where a list of no act
 * holds it besides another, that it belongs to one of them only.
 */
export function disagreeText({ acts: lists, differs, apart }: ImageConflict): string {
  const acts = lists.map(listName)
  if (apart) {
    return `The game lists this image ${joined(acts.map((name) => `in ${name}`))}; an image belongs to an act or to a list of its own, not both. Fix it in the game, then Refresh from the game.`
  }
  const about = joined(differs)
  return `The game's lists disagree about this image: ${joined(acts)} give it different ${about}. Fix them in the game, then Refresh from the game.`
}

/** The count at the head of the Named areas panel. */
export function areasCountText(placed: number, total: number): string {
  return `${placed} of ${total} placed`
}

/** The line under an image's status on the act's list: each kind of thing still missing; null when none is. */
export function missingText(missing: MissingParts): string | null {
  const parts = [
    missing.patches > 0 &&
      `${missing.patches} ${missing.patches === 1 ? 'patch' : 'patches'} not chosen`,
    missing.areas > 0 && `${missing.areas} ${missing.areas === 1 ? 'area' : 'areas'} not placed`,
  ].filter(Boolean)
  return parts.length ? parts.join(', ') : null
}

/** The palette's size, as the Style page shows it. */
export function paletteText(count: number): string {
  return `${count} ${count === 1 ? 'colour' : 'colours'}`
}

/**
 * The act whose page the route shows: the act asked for, for an image the act it was opened from
 * (else the first act that lists it), else the first. Null on the Style page.
 */
export function currentAct(images: ImagesSummary, route: ImagesRoute): string | null {
  if (route.page === 'style') return null
  if (route.page === 'act') return route.part
  if (route.page === 'image') {
    const lists = images.acts.filter((act) => act.order.includes(route.image))
    return (lists.find((act) => act.id === route.from) ?? lists[0])?.id ?? null
  }
  return images.acts[0]?.id ?? null
}

/** The link that marks the whole picture, inside a sentence. */
export const MARK_WHOLE_LINK = 'mark the whole picture'

/** The same link standing alone. */
export const MARK_WHOLE_ALONE = 'Mark the whole picture'

/** The Fine-tune tab's line up to the link. */
export const FINE_TUNE_MARK_LEAD = 'Drag on the picture to change only part of it, or '

/** What follows it while there is no mark. */
export const FINE_TUNE_NO_MARK = 'With no mark the whole picture is painted again.'

/** The Fine-tune tab's line while the whole picture is marked. */
export const FINE_TUNE_WHOLE = 'The whole picture is marked: only what changes is kept.'

/** The line of a patch with no mark; with `link` it ends before the link. */
export function patchMarkHint(link: boolean): string {
  return `Drag over the picture to mark what should change${link ? ', or ' : '.'}`
}

/** The line of a patch of its own while the whole picture is marked. */
export const PATCH_WHOLE = 'The whole picture is marked. Drag on it to mark only part.'

/** The line of a tied patch while the whole picture is marked, before the way back to its area. */
export const TIED_WHOLE = 'The whole picture is marked.'

/** The line saying a patch's mark came from its named area; with `link` it ends before the link. */
export function markedFromAreaText(title: string, link: boolean): string {
  return `Marked from the named area “${title}”, with a little room around it. Drag over the picture to change it${link ? ', or ' : '.'}`
}

/** The line saying a patch's named area has no place yet; with `link` it ends before the link. */
export function areaNoPlaceText(title: string, link: boolean): string {
  const lead = `“${title}” has no place yet. Mark it under Named areas and this patch starts there`
  return link
    ? `${lead}, drag over the picture to mark this patch by hand, or `
    : `${lead}, or drag over the picture to mark this patch by hand.`
}

/** The button that sends a patch's mark back to its named area. */
export function backToAreaText(title: string): string {
  return `Back to “${title}”`
}

/** The count menu's entry: "1 take", "2 takes". */
export function takeCountText(n: number): string {
  return `${n} ${n === 1 ? 'take' : 'takes'}`
}

/** "Take 3", or "Takes 3, 4 and 5". */
function namedTakes(ns: readonly number[]): string {
  if (ns.length === 1) return `Take ${ns[0]}`
  return `Takes ${ns.slice(0, -1).join(', ')} and ${ns.at(-1)}`
}

/** The link that ends the line about takes not shown. */
export const SEE_HISTORY_LINK = 'See History on Fine-tune'

/**
 * The line beside Make's Takes heading: which takes are not shown and what they are steps of, then
 * how to reach them: with `link` when the take in the game is one they belong to (its History is
 * the one Fine-tune shows), else what to do. Null with none hidden; `inGame` is `'unknown'` while
 * no take is known to be in the game, and the line is then only its first sentence.
 */
export function hiddenTakesLine(
  { hidden, owners, later }: { hidden: number[]; owners: number[]; later: boolean },
  inGame: number | null | 'unknown',
): { text: string; link: boolean } | null {
  if (hidden.length === 0) return null
  const one = hidden.length === 1
  const step = `${later ? 'later ' : ''}step${one ? '' : 's'}`
  const text =
    `${namedTakes(hidden)} ${one ? 'is' : 'are'} not shown: ` +
    `${one ? 'it is a' : 'they are'} ${step} of ${namedTakes(owners)}.`
  if (inGame === 'unknown') return { text, link: false }
  if (inGame !== null && owners.includes(inGame)) return { text, link: true }
  const which = owners.length === 1 ? `Take ${owners[0]}` : 'one'
  return { text: `${text} Choose ${which} to see its History on Fine-tune.`, link: false }
}

/** The make button: "Make 2 takes", or "Make 2 more takes" once the image has some. */
export function makeTakesText(count: number, hasTakes: boolean): string {
  return `Make ${count}${hasTakes ? ' more' : ''} ${count === 1 ? 'take' : 'takes'}`
}

/** What the Un-choose question says will happen. */
export function unchooseNote(take: number, ownList = false): string {
  const gone = ownList ? 'No picture here' : 'The game shows no image here'
  return `${gone} until you choose another. Take ${take} stays among the takes.`
}

/** The title of the question asked before choosing, un-choosing or dropping a take. */
export function setAsideTitle(ask: SetAsideAsk, from: number): string {
  return ask.kind === 'choose'
    ? `Choose take ${ask.n}?`
    : ask.kind === 'drop'
      ? `Drop take ${ask.n}?`
      : `Un-choose take ${from}?`
}

/** What choosing away from a take does to its chosen patches (`count` of them, made on take `from`). */
export function setAsideSentence(from: number, count: number): string {
  return count === 1
    ? `1 chosen patch was made on take ${from}. The game will stop showing it until you make a new one.`
    : `${count} chosen patches were made on take ${from}. The game will stop showing them until you make new ones.`
}

/** What dropping a take does to its chosen patches. */
export function setAsideDropSentence(from: number, count: number): string {
  return count === 1
    ? `1 chosen patch was made on take ${from}. After this it cannot be brought back; only a new one can be made.`
    : `${count} chosen patches were made on take ${from}. After this they cannot be brought back; only new ones can be made.`
}

/** "1 chosen patch" or "3 chosen patches". */
const patchCount = (n: number) => `${n} chosen ${n === 1 ? 'patch' : 'patches'}`

/** "1 placed named area" or "5 placed named areas". */
const areaCount = (n: number) => `${n} placed named ${n === 1 ? 'area' : 'areas'}`

/**
 * The sentence that opens a question: what the game does with what leaves. Patches alone keep the
 * words of the patch question; areas alone and both have their own.
 */
export function setAsideLead(ask: SetAsideAsk, q: SetAsideQuestion): string {
  const patches = q.leaving.length
  const areas = q.leavingAreas.length
  const dropping = ask.kind === 'drop'
  if (areas === 0) {
    return dropping ? setAsideDropSentence(q.from, patches) : setAsideSentence(q.from, patches)
  }
  if (patches === 0) {
    const one = areas === 1
    if (dropping) {
      return `${areas} named ${one ? 'area was' : 'areas were'} placed on take ${q.from}. After this ${one ? 'it cannot' : 'they cannot'} be brought back; only ${one ? 'a new one can' : 'new ones can'} be placed.`
    }
    const where = q.to === null ? 'another take' : `take ${q.to}`
    return `${areas} named ${one ? 'area is' : 'areas are'} placed on take ${q.from}. The game will stop using ${one ? 'it' : 'them'} until you place ${one ? 'it' : 'them'} on ${where}.`
  }
  const has = `Take ${q.from} has ${patchCount(patches)} and ${areaCount(areas)}.`
  return dropping
    ? `${has} After this they cannot be brought back; only new ones can be made and placed.`
    : `${has} The game will stop showing the ${patches === 1 ? 'patch' : 'patches'} and stop using the ${areas === 1 ? 'area' : 'areas'} until you make and place them again.`
}

/** The dim line of a Choose or Un-choose question: the way back, and what comes back with the new take. */
export function setAsideDim(q: SetAsideQuestion): string {
  const leaves = q.leaving.length + q.leavingAreas.length
  const withAreas = q.leavingAreas.length > 0 || q.returningAreas > 0
  if (q.returning.length === 0 && q.returningAreas === 0) {
    return `Choosing take ${q.from} again brings ${leaves === 1 ? 'it' : 'them all'} back.`
  }
  const comes: string[] = []
  if (q.returning.length > 0) {
    const n = q.returning.length
    comes.push(
      `${n} ${n === 1 ? 'patch' : 'patches'} made on take ${q.to} ${n === 1 ? 'comes' : 'come'} back: ${q.returning.join(', ')}.`,
    )
  }
  if (q.returningAreas > 0) {
    const n = q.returningAreas
    comes.push(
      `${n} named ${n === 1 ? 'area' : 'areas'} placed on take ${q.to} ${n === 1 ? 'comes' : 'come'} back.`,
    )
  }
  const brings = withAreas ? 'brings back what leaves now' : `brings ${joined(q.leaving)} back`
  return `${comes.join(' ')} Choosing take ${q.from} again ${brings}.`
}

/**
 * The line above the list while an area was boxed mostly on the worn edge that is now cut off the take in
 * the game (as-2pnx); said once, however many areas it covers.
 */
export const CUT_EDGE_LINE =
  'Boxed mostly on the worn edge that was cut off, so the game does not use it now. Place it here, or press Keep the edges on Make to bring it back.'

/**
 * The line above the list of areas to place again (`count` of them): the takes they were placed on
 * (none: those takes were dropped) and how to get them back, given the take chosen now (null: none).
 */
export function placeAgainLine(takes: number[], chosen: number | null, count: number): string {
  const one = count === 1
  const use = `so the game does not use ${one ? 'it' : 'them'} now.`
  if (takes.length === 0) {
    return `Placed on an earlier take of the image, ${use}${chosen === null ? '' : ` Place ${one ? 'it' : 'them'} here.`}`
  }
  const where = `${takes.length === 1 ? 'take' : 'takes'} ${joined(takes.map(String))}`
  const back = takes.length === 1 ? `take ${takes[0]}` : 'one of those takes'
  const bring = `bring ${one ? 'it' : 'them'} back`
  const way =
    chosen === null
      ? `Choose ${back} again to ${bring}.`
      : `Place ${one ? 'it' : 'them'} here, or choose ${back} again to ${bring}.`
  return `Placed on ${where} of the image, ${use} ${way}`
}

/** The line on an act's row naming the patches to make again. */
export function makeAgainActLine(titles: string[]): string {
  return `make again: ${titles.join(', ')}`
}

/**
 * The line above an opened patch to make again: the takes of the image it was chosen on (none: they
 * were dropped) and how to get it back, given the take chosen now (null: none is).
 */
export function makeAgainOpenLine(takes: number[], chosen: number | null): string {
  if (takes.length === 0) {
    return 'Chosen on an earlier take of the image, so the game does not show it now. Make a new one here.'
  }
  const where = `${takes.length === 1 ? 'take' : 'takes'} ${joined(takes.map(String))}`
  const back = takes.length === 1 ? `take ${takes[0]}` : 'one of those takes'
  const way =
    chosen === null
      ? `Choose ${back} again to bring it back.`
      : `Make a new one here, or choose ${back} again to bring it back.`
  return `Chosen on ${where} of the image, so the game does not show it now. ${way}`
}

/** The caption under the model's picture: its size, and that its edges are cut when it is another shape. */
export function modelCaption(width: number, height: number, cropped: boolean): string {
  return `${width} × ${height}${cropped ? ' · cropped to fit' : ''}`
}

/** The caption of the game's picture: its size, and that it is a JPEG when the game gets one (as-lnbi). */
export function gameCaption(width: number, height: number, jpeg: boolean): string {
  return `${width} × ${height}${jpeg ? ' · JPEG' : ''}`
}

/** What follows the size under a take's picture when it has a worn rim (as-ytjr): the game's picture, or the model's with the game's edge marked. */
export function edgesCaption(
  state: 'cut' | 'kept',
  showing: 'game' | 'model',
  ownList?: boolean,
): string {
  if (state === 'kept') return 'Worn edges kept'
  if (showing === 'game') return 'Worn edges cut off'
  return ownList ? 'The dashed line is where it is cut' : "The dashed line is the game's edge"
}

/** The button under a take's picture that keeps its worn edges or cuts them off again. */
export function edgesButton(state: 'cut' | 'kept'): string {
  return state === 'cut' ? 'Keep the edges' : 'Cut them off'
}

/** The notice when the game's look changed, in three parts: bold, what changed, the rest. */
export function lookNoticeText(
  count: number,
  changed: string[],
  takesOnly = 0,
  unshown: readonly string[] = [],
  needTake: readonly string[] = [],
  needImageTake: readonly string[] = [],
): { head: string; what: string; rest: string } {
  const picture =
    count === 1
      ? '1 image and its takes still have the old look.'
      : `${count} images and their takes still have the old look.`
  const who =
    count > 0
      ? takesOnly === 1
        ? '1 more image has'
        : `${takesOnly} more images have`
      : takesOnly === 1
        ? '1 image has'
        : `${takesOnly} images have`
  const takes = `${who} takes that still have the old look.`
  const still = count === 0 ? takes : takesOnly > 0 ? `${picture} ${takes}` : picture
  const patches = [
    ...(unshown.length ? [unshownSentence(unshown)] : []),
    ...(needImageTake.length ? [needImageTakeSentence(needImageTake)] : []),
    ...(needTake.length ? [needTakeSentence(needTake)] : []),
  ]
  return {
    head: "The game's look changed",
    what: changed.length ? ` (${joined(changed)})` : '',
    // Bringing an image to the new look resizes it too, so no new take is needed for a size.
    // A patch whose picture is gone does need a new take, so it is named instead, whether the
    // game has stopped showing it (as-8mbj) or not yet (as-omjl). So does an image whose chosen
    // take lost its picture (as-e82d).
    rest: `${still} ${patches.join(' ') || 'Nothing needs making again.'}`,
  }
}

/**
 * The notice while images are being brought to the new look, or, when the look did not change,
 * while takes that waited for the upscaler are being brought to the game.
 */
export function bringingText(done: number, total: number, lookChanged = true): string {
  const what = lookChanged ? 'images to the new look' : 'takes to the game'
  return `Bringing ${what}… ${done} of ${total}`
}

/**
 * The notice about takes waiting for the upscaler: bold, then the rest. `missing` while its weights
 * are still to be downloaded.
 */
export function upscaleNoticeText(count: number, missing: boolean): { head: string; rest: string } {
  const images = count === 1 ? '1 image has' : `${count} images have`
  return missing
    ? {
        head: 'Waiting for the upscaler.',
        rest: `${images} takes that can't reach the game: the upscaler for the game's pictures is not on this computer. Download it, once:`,
      }
    : {
        head: 'Waiting to be upscaled.',
        rest: `${images} takes that have not reached the game yet.`,
      }
}

/**
 * The notice when some images could not be brought: what was done, and why the rest could not be.
 * One that left patches out of the game says so in place of its old look staying.
 */
export function bringFailureText(
  total: number,
  failed: { title: string; reason: string; unshown?: string[] | undefined }[],
): { head: string; rest: string } {
  const unshown = [...new Set(failed.flatMap((f) => f.unshown ?? []))]
  const kept = failed.filter((f) => !f.unshown?.length).length
  const stays =
    kept === 0
      ? ''
      : kept === failed.length
        ? ` ${kept === 1 ? 'Its' : 'Their'} old look stays until you make new takes.`
        : ` The ${kept === 1 ? 'other keeps its' : 'others keep their'} old look until you make new takes.`
  return {
    head: `Brought ${total - failed.length} of ${total} images to the new look.`,
    rest: `${failed.length} couldn't be: ${bringReasons(failed)}.${stays}${
      unshown.length ? ` ${unshownSentence(unshown)}` : ''
    }`,
  }
}

/**
 * That the game does not show these patches (by title), a picture of theirs being gone, and what
 * brings them back.
 */
export function unshownSentence(titles: readonly string[]): string {
  const one = titles.length === 1
  const named = titles.map((title) => `“${title}”`)
  const list = one ? named[0]! : `${named.slice(0, -1).join(', ')} or ${named.at(-1)}`
  return `The game does not show the ${one ? 'patch' : 'patches'} ${list}, nor any patch lying on ${
    one ? 'it' : 'them'
  }, until you choose ${one ? 'a new take of it' : 'new takes of them'}.`
}

/** That these images (by title) need new takes, their chosen take's picture being gone. */
function needImageTakeSentence(titles: readonly string[]): string {
  const named = titles.map((title) => `“${title}”`)
  return titles.length === 1
    ? `The image ${named[0]} needs a new take: the picture of its chosen take is missing.`
    : `The images ${joined(named)} need new takes: the pictures of their chosen takes are missing.`
}

/** That these patches (by title), which the game still shows, need new takes to be brought. */
function needTakeSentence(titles: readonly string[]): string {
  const named = titles.map((title) => `“${title}”`)
  return titles.length === 1
    ? `The patch ${named[0]} needs a new take: a picture of it is missing.`
    : `The patches ${joined(named)} need new takes: pictures of theirs are missing.`
}

/**
 * Why the images of a run could not be brought, each reason said once. Those missing a picture are
 * named, and last, so that another reason's "its patch" is not read as theirs.
 */
export function bringReasons(failed: { title: string; reason: string }[]): string {
  const reasons = [...new Set(failed.filter((f) => f.reason !== 'missing').map((f) => f.reason))]
  const named = failed.filter((f) => f.reason === 'missing').map((f) => `“${f.title}”`)
  if (named.length === 1) reasons.push(`the model's picture of ${named[0]} is missing`)
  if (named.length > 1) reasons.push(`the model's pictures of ${joined(named)} are missing`)
  // The sentence closes itself after the last reason.
  return reasons.join('; ').replace(/\.$/, '')
}

/** The line under the picture of the Named areas panel: what can be done now. */
export function areaLineText(selected: { title: string; placed: boolean } | null): string {
  if (!selected) return 'Press an area in the list or on the picture to change it.'
  return selected.placed
    ? 'Drag the box to move it, or its corners and sides to resize it. Drag the point to choose where What’s there marks it. Arrow keys move the box; with Shift they resize it; with Alt they move the point.'
    : `Drag over the picture to mark “${selected.title}”.`
}

/** The caption under the picture of the Named areas panel: the take shown and what can be done now. */
export function areaCaptionText(
  take: number,
  selected: { title: string; placed: boolean } | null,
  model = false,
): string {
  const head = model ? `Take ${take}, what the model made` : `Take ${take}`
  if (selected && !selected.placed) {
    return `${head} · drag on the picture to place “${selected.title}”`
  }
  const line = areaLineText(selected)
  return `${head} · ${line.charAt(0).toLowerCase()}${line.slice(1)}`
}

/** The red line when a box could not be saved: the area's title and the reason. */
export function areaSaveFailedText(title: string, reason: string): string {
  return `“${title}” could not be saved: ${reason.replace(/\.$/, '')}.`
}

/** The widest a title is on the picture, in characters, before it is cut short with "…". */
export const AREA_TAG_WIDEST = 16

/** A title as the picture's tag shows it: cut short at the widest size. */
export function areaTagText(title: string): string {
  return title.length > AREA_TAG_WIDEST ? `${title.slice(0, AREA_TAG_WIDEST)}…` : title
}

/** What a change to takes answered, as a line to show when it was refused. */
export function refusal(answer: unknown): string | null {
  if (!answer || typeof answer !== 'object' || !('ok' in answer) || answer.ok) return null
  return 'message' in answer && typeof answer.message === 'string'
    ? answer.message
    : 'That could not be done.'
}

/** The heading of the warning on an image's page: the pair when there is one, else a shorter line above the list. */
export function overlapHeading(pairs: readonly [string, string][]): string {
  return pairs.length === 1
    ? `Two chosen patches overlap: ${overlapPairLine(pairs[0]!)}.`
    : 'Some chosen patches overlap.'
}

/** One overlapping pair, earlier patch first. */
export function overlapPairLine(pair: readonly [string, string]): string {
  return `${pair[0]} and ${pair[1]}`
}

/** What the warning on an image's page says under its heading. */
export const OVERLAP_EXPLANATION =
  'If the game shows both at once, one is drawn over the other where they meet.'

/** The line at the top of an open patch whose chosen take overlaps these patches. */
export function overlapOpenLine(titles: string[]): string {
  return `The chosen take overlaps ${joined(titles)}.`
}

/** The line in an image's Prompt cell on an act's page naming every overlapping pair. */
export function overlapActLine(pairs: readonly [string, string][]): string {
  return `patches overlap: ${pairs.map(overlapPairLine).join('; ')}`
}

/** The reason when a change is on its way to the studio and the control waits for the answer. */
export const WAIT_FOR_CHANGE = 'Wait for the current change to finish.'

/** The tip on a fine-tune's Choose and Drop in the second after it turns ready. */
export const JUST_FINISHED = 'Just finished — a moment…'

/** Why a model cannot be used: it is not on this computer. */
export function modelMissingWhy(name: string): string {
  return `${name} is not on this computer. Setup says how to download it.`
}

/** What keeps a patch's take count and model menu off, the first to deal with; null when nothing. */
export function patchMenuWhy(now: {
  makerMessage: string | null
  making: boolean
  savingWords: boolean
}): string | null {
  if (now.makerMessage) return now.makerMessage
  if (now.making)
    return 'Takes are being made for this patch. Change this when they are done, or Stop.'
  if (now.savingWords) return 'The patch’s words are being saved. This turns on when they are.'
  return null
}

/**
 * What keeps a patch's Make button off, the first to deal with: the maker, the model, the patch's
 * place, then the waiting. `mark` is `none` when the patch has no mark; null when nothing does.
 */
export function patchMakeWhy(now: {
  makerMessage: string | null
  modelName: string
  modelHere: boolean
  mark: 'placed' | 'none'
  /** The patch's named area, when it has one. */
  areaTitle: string | null
  making: boolean
  savingWords: boolean
}): string | null {
  if (now.makerMessage) return now.makerMessage
  if (!now.modelHere) return modelMissingWhy(now.modelName)
  if (now.mark === 'none')
    return now.areaTitle !== null
      ? `“${now.areaTitle}” has no place yet. Mark it under Named areas, or drag over the picture to mark this patch.`
      : 'This patch has no mark yet. Drag over the picture to mark where it goes.'
  if (now.making)
    return 'Takes are being made for this patch. Make more when they are done, or Stop.'
  if (now.savingWords) return 'The patch’s words are being saved. Make turns on when they are.'
  return null
}

/** Why an image's take count and model menu are off: the generator, takes being made, words saving. */
export function imageMenuWhy(now: {
  generatorOk: boolean
  making: boolean
  savingWords: boolean
}): string | null {
  if (!now.generatorOk) return GENERATOR_MISSING
  if (now.making)
    return 'Takes are being made for this image. Change this when they are done, or Stop.'
  if (now.savingWords) return 'The image’s words are being saved. This turns on when they are.'
  return null
}

/** Why an image's Make button is off, in the same order. */
export function imageMakeWhy(now: {
  generatorOk: boolean
  making: boolean
  savingWords: boolean
}): string | null {
  if (!now.generatorOk) return GENERATOR_MISSING
  if (now.making)
    return 'Takes are being made for this image. Make more when they are done, or Stop.'
  if (now.savingWords) return 'The image’s words are being saved. Make turns on when they are.'
  return null
}

/** Why nothing can be made: no image model can run here. */
const GENERATOR_MISSING = 'No image model can run on this computer. Setup says what is missing.'

/** Why choosing, dropping and un-choosing wait: the images lock cannot be read. */
export const IMAGES_LOCK_WHY =
  'The images lock cannot be read, so choosing, dropping and un-choosing wait. Fix the lock file, then reload.'

/** Why a take cannot be chosen: the style has a problem. */
export const STYLE_BROKEN_WHY = 'The style needs fixing first. Fix it to choose this take.'

/** Why a take cannot be chosen yet: it is still being brought to the game's look. */
export const BRINGING_WHY =
  'This take is still being brought to the game’s look. Choose it when that is done.'

/** Why a take's buttons are off while a question about it is open. */
export const QUESTION_OPEN_WHY = 'Answer or cancel the question first.'

/** What an image's page says in place of any claim about its take while the images lock cannot be read. */
export const IMAGE_TAKE_UNKNOWN =
  'Which take the game shows is not known until the images lock can be read; fix it, then reload.'

/** Why a named area cannot be picked yet, by what its picture is doing; null when it can be. */
export function areaRowWhy(
  state: 'loading' | 'gone' | 'none' | 'unknown' | 'ready',
): string | null {
  if (state === 'unknown') return IMAGE_TAKE_UNKNOWN
  if (state === 'loading') return 'The picture is still loading. Pick an area when it has.'
  if (state === 'gone') return `${CHOSEN_UNREADABLE}, so areas cannot be placed on it.`
  if (state === 'none')
    return 'Choose a take of the image first. Areas are placed on the take the game shows.'
  return null
}

/** A patch underneath another, with the take chosen on it. */
export interface UnderTake {
  title: string
  n: number
}

/** The dim words after a patch's title in its chip and its side list. */
export const onTopSuffix = (title: string) => `· on ${title}`

/**
 * What the open patch is painted on, given what lies underneath it, the bottom patch first: the
 * patch directly under it, and each one's chosen take, down to the image's own take.
 */
export function onTopLine(under: readonly UnderTake[]): string {
  const [top, ...rest] = [...under].reverse()
  const lower = rest.map((u) => `, which is on top of ${u.title} (take ${u.n})`).join('')
  return `The game asks for this on top of ${top!.title}, so it is painted on ${top!.title}’s chosen take (take ${top!.n})${lower}.`
}

/** The amber line while the patch underneath has no chosen take. */
export const onTopNoneLine = (title: string) =>
  `The game asks for this on top of ${title}, which has no chosen take yet. Choose a take of ${title} first.`

/** The box that stands where the picture would be while the patch underneath has no chosen take. */
export const onTopEmpty = (under: string, title: string) =>
  `Nothing to paint on yet: ${under} has no chosen take. Open ${under} and choose one; ${title} is then painted over it.`

/** The caption under the big picture of a patch on top of another. */
export function onTopCaption(title: string, under: readonly UnderTake[]): string {
  const [top, ...rest] = [...under].reverse()
  const lower = rest.map((u) => `, on ${u.title} (take ${u.n})`).join('')
  return `${title}, painted on ${top!.title} (take ${top!.n})${lower} on the image’s take`
}

/** The label over the big picture when no take is shown: the image's chosen take, and the chosen takes of the patches underneath that are laid in. */
export function chosenTakeLabel(under: readonly UnderTake[]): string {
  const base = 'The chosen take of the image'
  return under.length === 0
    ? base
    : `${base}, with ${joined(under.map((u) => `${u.title}’s chosen take`))} laid in`
}

/** What a take was painted on, after the model's name: a take of the patch underneath, or the image's take. */
export function onTopTake(model: string, on: { title: string; n: number } | null): string {
  return `${model} · ${on ? `on ${on.title} take ${on.n}` : 'on the image’s take'}`
}

/** The line on a patch whose chosen take was painted on something other than what lies underneath now. */
export function onTopStale(on: { title: string; n: number } | null, under: string): string {
  return on
    ? `Painted on take ${on.n} of ${on.title}, so the game does not show it now. Make a new one here.`
    : `Painted on the image’s take before the game asked for it on top of ${under}, so the game does not show it now. Make a new one here.`
}

/** "A, B and C". */
export const joinTitles = (titles: readonly string[]): string => joined([...titles])

/** The sentence that opens the question on a patch that others lie on top of. */
export function onTopQuestionLead(ask: SetAsideAsk, q: OnTopQuestion): string {
  const n = q.leaving.length
  const what = `${n} chosen ${n === 1 ? 'patch was' : 'patches were'} painted on take ${q.from} of ${q.of}: ${joined(q.leaving)}.`
  if (ask.kind === 'drop') {
    return `${what} After this ${n === 1 ? 'it cannot' : 'they cannot'} be brought back; only ${n === 1 ? 'a new one' : 'new ones'} can be made.`
  }
  return `${what} The game will stop showing ${n === 1 ? 'it' : 'them'} until you make ${n === 1 ? 'a new one' : 'new ones'}.`
}

/** The dim line of the question: the way back. */
export const onTopQuestionDim = (q: OnTopQuestion) =>
  `Choosing take ${q.from} again brings ${q.leaving.length === 1 ? 'it' : 'them all'} back.`

/** The red line in an act's row naming the patches that cannot be made. */
export function onTopActLine(problems: readonly { title: string; rowText: string }[]): string {
  return `cannot be made: ${problems.map((p) => `${p.title} (${p.rowText})`).join('; ')}`
}

/** The box that stands where the picture would be while the game's ask for a patch cannot be followed. */
export const NO_TAKES_UNTIL_FIXED = 'No takes can be made until the game’s list is fixed.'

/** A picture's subtitle part saying the name is laid on it. */
export const NAME_LAID_ON = 'the name laid on'

/** The outline's words where the name will sit. */
export const NAME_GOES_HERE = 'The name goes here'

/** The end of the chosen take's caption while it waits. */
export const WAITING_CAPTION = 'waiting for the lettering'

/** An icon's subtitle part, before its swatch and colour. */
export const IN_A_DISC_ON = 'in a disc on'

/** The amber line above the stage while the lettering is not usable. */
export function letteringWarning(status: 'missing' | 'unreadable' | 'solid', file: string): string {
  const choose = 'You can still choose a take: it goes into the game once the lettering'
  if (status === 'missing') {
    return `The lettering isn't in the game's folder yet (${file}). ${choose} is there.`
  }
  if (status === 'unreadable') {
    return `The lettering in ${file} can't be read as a picture. ${choose} can be read.`
  }
  return `The lettering in ${file} has a solid background, so it would hide the painting. Save it with nothing behind the name; until then, chosen takes wait.`
}

/** "1 picture", "3 pictures". */
const pictures = (n: number) => `${n} ${n === 1 ? 'picture' : 'pictures'}`

/** The line above a list naming a lettering file and how many of its pictures carry the name. */
export function letteringListLine(count: number, file: string, state: LetteringState): string {
  const lead = `The name is laid on ${pictures(count)} from ${file},`
  switch (state.status) {
    case 'ok':
      return `${lead} ${state.width} × ${state.height}.`
    case 'missing':
      return `${lead} which isn't there yet. Put the lettering there, with nothing behind it.`
    case 'unreadable':
      return `${lead} which can't be read as a picture. Save it there as a PNG with nothing behind the name.`
    case 'solid':
      return `${lead} which has a solid background. Save it with nothing behind the name.`
  }
}

/** The list's lead with the number of pictures waiting for the lettering, when any do. */
export function withWaiting(line: string, waiting: number): string {
  return waiting ? `${line.replace(/\.$/, '')}, ${waiting} ${WAITING_CAPTION}.` : line
}

/** The notice about pictures in the game that carry a lettering that has since changed. */
export function oldLetteringText(count: number): string {
  return `The lettering changed. ${pictures(count)} in the game still ${count === 1 ? 'carries' : 'carry'} the old one.`
}

/** The button that lays the new lettering on them. */
export const layNewText = (count: number) => `Lay the new lettering on ${pictures(count)}`

/** What is said once it is done. */
export const laidNewText = (count: number) => `Laid the new lettering on ${pictures(count)}.`
/** The line under a chosen picture saved in a place of its own. */
export const SAVED_TO = 'Saved to'

/** The empty frame's line: where a chosen take will go; the file is set apart by the page. */
export const CHOOSE_SAVES_TO = 'Choose a take and it is saved to'

/** The question's lead before a file the studio did not save is replaced by take `n`. */
export function replaceLead(file: string, n: number): string {
  return `${file} was not saved by the studio. Choosing take ${n} replaces it, and the studio keeps no copy.`
}

/** What un-choosing take `n` does to a picture with a saved file. */
export function unchooseDeletesNote(file: string, n: number): string {
  return `${file} is deleted. Take ${n} stays among the takes.`
}

/** The list page's line naming the folder all its pictures share. */
export const FOLDER_LINE = 'Chosen pictures are saved in'

/** The list page's notice about `n` chosen pictures still in their old places. */
export function movedPlacesText(n: number): string {
  return n === 1
    ? 'The game changed where 1 chosen picture is saved. It is still in the old place.'
    : `The game changed where ${n} chosen pictures are saved. They are still in the old place.`
}

/** The button moving `n` pictures. */
export const moveButtonText = (n: number) => `Move ${takenCount(n)}`

const takenCount = (n: number) => (n === 1 ? '1 picture' : `${n} pictures`)

/** What "Move N pictures" answers: how many moved, and those something in the way kept. */
export function movedText(
  moved: number,
  blocked: { title: string; file: string; holder?: string }[],
): string {
  const done = `Moved ${takenCount(moved)}.`
  const left = blocked.map(({ title, file, holder }) =>
    holder
      ? `${title} was not moved: ${holder}’s picture is still in ${file}. Move it first.`
      : `${title} was not moved: another file is already in ${file}.`,
  )
  const files = blocked.filter((b) => !b.holder).length
  const open = files === 1 ? 'Open it to replace that file.' : 'Open them to replace those files.'
  return [done, ...left, ...(files ? [open] : [])].join(' ')
}
