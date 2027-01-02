import { meshInGame, type MeshRow, type MeshesSummary } from '../core/meshes'
import { CLOSENESS_LABEL } from '../core/moreLike'
import {
  meshStatus,
  meshTimeText,
  type ChosenMeshState,
  type MeshActivity,
  type MeshFrom,
  type MeshPageView,
  type MeshStatus,
  type MeshTakeStage,
  type MeshTakeView,
  meshHeight,
  type Unpainted,
} from '../core/meshTakes'
import type { MeshEntry } from '../core/meshes'
import {
  meshTriangles,
  startDetail,
  type MeshColour,
  type MeshDetail,
  type MeshTexture,
  type MeshFacing,
} from '../core/meshSettings'

/** The kinds as the pages name them. */
export const KIND_LABEL = { prop: 'Prop', humanoid: 'Humanoid', creature: 'Creature' } as const

/** The status column's words; "Making 2 takes" says its own number. */
const STATUS_WORDS: Record<Exclude<MeshStatus['kind'], 'making'>, string> = {
  missing: 'File missing',
  changed: 'Changed since chosen',
  'another-picture': 'Another picture chosen',
  'choose-again': 'Choose again',
  'in-game': 'In the game',
  'mesh-chosen': 'Mesh chosen',
  failed: 'Could not be made',
  'picture-chosen': 'Picture chosen',
  'not-chosen': 'Not chosen',
  'none-yet': 'none yet',
  unknown: '—',
}

/** "1 take", "2 takes". */
export const takesText = (n: number) => `${n} ${n === 1 ? 'take' : 'takes'}`

/** A row's status, as words and the chip's class. */
export function rowStatus(row: MeshRow, activity?: MeshActivity): { text: string; chip: string } {
  const status = meshStatus(row.standing, activity)
  if (status.kind === 'making') {
    return { text: `Making ${takesText(status.takes)}`, chip: 'chip chip-accent' }
  }
  // Amber for what is amiss, and for a choice that is not all the way in the game yet.
  const warn = [
    'missing',
    'changed',
    'another-picture',
    'picture-chosen',
    'mesh-chosen',
    'choose-again',
  ].includes(status.kind)
  const chip = warn
    ? 'chip chip-warn'
    : status.kind === 'in-game'
      ? 'chip chip-ok'
      : status.kind === 'failed'
        ? 'chip chip-danger'
        : 'chip'
  return { text: STATUS_WORDS[status.kind], chip }
}

/** The line under the list's title. */
export function meshesSubtitle(meshes: MeshesSummary | null): string {
  const lead = 'The meshes the game asks for.'
  if (meshes?.status !== 'ok' || !meshes.rows.length || meshes.inGame === null) return lead
  const inGame = meshes.rows.filter((row) => meshInGame(row.standing)).length
  const unread = meshes.unreadable ? `; ${meshes.unreadable} could not be read` : ''
  return `${lead} ${inGame} of ${meshes.rows.length} in the game${unread}.`
}

/** The headline and lists of the panel after Refresh from the game. */
export function meshesRefreshSummary(
  total: number,
  change: { added: string[]; removed: string[] } | null,
): { headline: string; added: string[]; removed: string[] } {
  const count = `${total} ${total === 1 ? 'mesh' : 'meshes'}`
  if (!change) return { headline: `${count} · what changed is not known`, added: [], removed: [] }
  const parts = [
    change.added.length ? `${change.added.length} added` : null,
    change.removed.length ? `${change.removed.length} removed` : null,
  ].filter(Boolean)
  return {
    headline: [count, ...(parts.length ? parts : ['no changes'])].join(' · '),
    added: change.added,
    removed: change.removed,
  }
}

/** A tab's status: the chip beside its name, or none while what is chosen cannot be read. */
export function tabStatus(
  view: MeshPageView,
  stage: MeshTakeStage,
): { text: string; chip: string } | null {
  const { chosen, picture, mesh } = view
  if (!chosen.ok) return null
  const made = stage === 'picture' ? picture : mesh
  if (made.making) {
    const takes = made.making.waiting.length + (made.making.current ? 1 : 0)
    return { text: `Making ${takesText(takes)}`, chip: 'chip chip-accent' }
  }
  if (stage === 'picture') {
    return chosen.picture
      ? { text: `Take ${chosen.picture.n} chosen`, chip: 'chip chip-ok' }
      : { text: 'No take chosen', chip: 'chip' }
  }
  if (!chosen.picture && !made.takes.length && !chosen.mesh) {
    return { text: 'Choose a picture first', chip: 'chip' }
  }
  if (!chosen.mesh) return { text: 'No take chosen', chip: 'chip' }
  // What a humanoid has in the game is the Poses tab's to say.
  if (view.kind === 'humanoid')
    return { text: `Take ${chosen.mesh.n} chosen`, chip: 'chip chip-ok' }
  if (!chosen.mesh.fileExists || chosen.mesh.behind?.fileExists === false)
    return { text: 'File missing', chip: 'chip chip-warn' }
  return {
    text: `Take ${chosen.mesh.n} ${chosen.mesh.inGame ? 'in the game' : 'chosen'}`,
    chip: 'chip chip-ok',
  }
}

/** The Poses tab's status: the chip beside its name, or none while what is chosen cannot be read. */
export function posesStatus(view: MeshPageView): { text: string; chip: string } | null {
  if (!view.chosen.ok) return null
  const { mesh } = view.chosen
  if (!mesh) return { text: 'Choose a mesh first', chip: 'chip' }
  if ((mesh.inGame && !mesh.fileExists) || mesh.behind?.fileExists === false) {
    return { text: 'File missing', chip: 'chip chip-warn' }
  }
  const poses = view.poses?.[mesh.n]
  const turn = view.turning?.of === mesh.n ? view.turning.state : undefined
  if (turn === 'failed') return { text: 'Could not be made', chip: 'chip chip-danger' }
  if (turn || (poses?.state === 'making' && poses.turnedFrom !== undefined)) {
    return { text: 'Turning', chip: 'chip chip-accent' }
  }
  const state = poses?.state ?? 'none'
  if (state === 'making') return { text: 'Making poses', chip: 'chip chip-accent' }
  if (state === 'failed') return { text: 'Could not be made', chip: 'chip chip-danger' }
  if (mesh.inGame && mesh.movesOld) return { text: 'Choose again', chip: 'chip chip-warn' }
  if (mesh.inGame && (mesh.skeleton || !mesh.here)) {
    return { text: `Take ${mesh.n} in the game`, chip: 'chip chip-ok' }
  }
  return state === 'none'
    ? { text: 'No poses yet', chip: 'chip' }
    : { text: 'Not chosen', chip: 'chip' }
}

/** What is said of a take whose clothes hide its legs (§8.15). */
export const LONG_CLOTHES =
  'Long clothes hide its legs. They stretch at the feet in a wide step, so short steps look best.'

/** What is said of a robe in the game that was chosen before its clothes were held together. */
export const movesOldLine = (n: number) =>
  `Take ${n} is in the game with its long clothes moving the old way. Choose it again to put this better one in the game.`

/** What is wrong or not yet done about the chosen mesh, as the amber line says it; null if nothing. */
export function meshNotice(mesh: ChosenMeshState | null): string | null {
  if (!mesh) return null
  const take = `Take ${mesh.n}`
  if (mesh.behind?.fileExists === false) {
    return `Take ${mesh.behind.n} is chosen, but its file is no longer in the game.`
  }
  if (!mesh.inGame) {
    const still = mesh.behind ? `; take ${mesh.behind.n} still is` : ''
    return `${take} is chosen, but not in the game yet${still}.`
  }
  if (!mesh.fileExists) return `${take} is chosen, but its file is no longer in the game.`
  if (mesh.changed) {
    return `${take} is in the game. The game has changed this since the take was made.`
  }
  if (mesh.anotherPicture !== null) {
    return `${take} is in the game. Made from picture ${mesh.madeFrom}, not the chosen picture ${mesh.anotherPicture}.`
  }
  return null
}

/** The estimate under a Make button: "about 4 min", "about 8 min for 2". */
export function makeEstimate(stage: MeshTakeStage, secondsPerTake: number, count: number): string {
  const time = `about ${meshTimeText(secondsPerTake * count)}`
  if (stage === 'picture') return `${time} for ${count}`
  return count === 1 ? time : `${time} for ${count}`
}

/** The band's line under the parts of the work. */
export function timeLeftLine(seconds: number, takes: number): string {
  const time = `about ${meshTimeText(seconds)} left`
  return takes > 1
    ? `${time} for all ${takes}. You can leave this page; they keep going.`
    : `${time}. You can leave this page; it keeps going.`
}

/** Under a mesh shown moving: whose the movements are. */
export const STOCK_MOVEMENTS =
  'These are the studio’s own movements, to show how the mesh bends. The game plays its own.'

/** The time a turn's skeleton and poses take, which is not measured. */
export const TURN_POSE_SECONDS = 10

/** The line under a turn's bar: "about 20 seconds left. …", to ten seconds. */
export function turnLeftLine(seconds: number): string {
  const rounded = Math.max(10, Math.round(seconds / 10) * 10)
  const time = rounded < 60 ? `${rounded} seconds` : meshTimeText(rounded)
  return `about ${time} left. You can leave this page; it keeps going.`
}

/** The line of the takes waiting: "Takes 3 and 4 · Waiting for another take to finish". */
export function waitingLine(ns: number[]): string {
  const [last, ...rest] = [...ns].reverse()
  const which = rest.length ? `Takes ${rest.reverse().join(', ')} and ${last}` : `Take ${last}`
  return `${which} · Waiting for another take to finish`
}

/** Said above the takes while their views are drawn again in the light of now. */
export const REDRAWING = 'Drawing the views of these takes again, in the light of the game…'

/** Said of the takes whose views could not be drawn again. */
export function notRedrawnLine(ns: number[]): string {
  const [last, ...rest] = [...ns].reverse()
  const which = rest.length ? `takes ${rest.reverse().join(', ')} and ${last}` : `take ${last}`
  return `The views of ${which} could not be drawn again, so they are darker than in the game.`
}

/** The words a take was made from, when they are not the words now. */
export const madeFromLine = (words: string) => `Made from "${words}"`

/** Under a picture: where the take came from. */
export function fromLine(from: MeshFrom): string {
  if (from.how === 'adjust') return `From take ${from.take}`
  return from.how === 'like'
    ? `Like take ${from.take} · ${CLOSENESS_LABEL[from.closeness]}`
    : `Take ${from.take} with "${from.instruction}"`
}

/** Under a take in the row, shorter. */
export const fromShort = (from: MeshFrom) =>
  `${from.how === 'like' ? 'like' : 'from'} take ${from.take}`

/** The words after "Making take 5" for a take made from another: ", like take 3" or " from take 3". */
export const makingFrom = (from: MeshFrom) =>
  from.how === 'like' ? `, like take ${from.take}` : ` from take ${from.take}`

/** The levels of detail as their buttons name them. */
export const DETAIL_LABEL: Record<MeshDetail, string> = {
  low: 'Low',
  normal: 'Normal',
  high: 'High',
}

/** What a level of detail means for a mesh of a kind, after its number of triangles. */
function detailMeaning(kind: MeshEntry['kind'], detail: MeshDetail): string {
  if (detail === startDetail(kind)) return `The usual amount for a ${kind}.`
  if (detail === 'low') return 'Simpler edges, and lighter for the game.'
  if (kind === 'prop' && detail === 'high') {
    return 'The roundest edges and finest parts, and the heaviest for the game.'
  }
  return 'Rounder edges and finer parts, and heavier for the game.'
}

/** The line under the levels of detail: how many triangles the one picked gives, and what it is. */
export const detailLine = (kind: MeshEntry['kind'], detail: MeshDetail) =>
  `${meshTriangles(kind, detail).toLocaleString('en-US')} triangles. ${detailMeaning(kind, detail)}`

/** The texture sizes as their buttons name them. */
export const TEXTURE_LABEL: Record<MeshTexture, string> = { 512: '512', 1024: '1024' }

/** The line under Texture: what the size picked gives, and costs. */
export const textureLine = (texture: MeshTexture) =>
  texture === 512
    ? '512 pixels a side. Made for a figure seen from afar.'
    : '1024 pixels a side. Sharper close up, and four times the memory in the game.'

/** The colourings as their buttons name them. */
export const COLOUR_LABEL: Record<MeshColour, string> = {
  picture: 'As the picture',
  own: 'Its own',
}

/**
 * The line under Colour: what the one picked does for a mesh of a kind. A humanoid has the picture
 * painted on; a prop and a creature are only given its colours. Which kinds are painted is
 * `PAINTED_KINDS` in `services/meshJob.ts`: keep the two the same.
 */
export function colourLine(kind: MeshEntry['kind'], colour: MeshColour): string {
  if (colour === 'picture') {
    return kind === 'humanoid'
      ? 'The picture is painted on its front. Its sides and back are drawn to match and painted on too, which takes a little longer. What does not fit the mesh is left off.'
      : 'Given the picture’s colours. Fine detail in the picture, such as a seam or lettering, is not painted on.'
  }
  const own = 'Left as the mesh was first coloured, often darker.'
  return kind === 'humanoid' ? `${own} Nothing is drawn or painted on.` : own
}

/** Where a front points, as each arrow is named. */
export const FACING_LABEL: Record<MeshFacing, string> = {
  towards: 'Towards you',
  left: 'To your left',
  away: 'Away from you',
  right: 'To your right',
}

/** What the arrow picked will do. */
export const FACING_LINE: Record<MeshFacing, string> = {
  towards: 'Its front is towards you: nothing is turned.',
  left: 'Its front points to your left. It will be turned to face you.',
  away: 'Its front points away from you. It will be turned to face you.',
  right: 'Its front points to your right. It will be turned to face you.',
}

/**
 * The line under a mesh take's views: what it came from and what is not as usual, against the
 * height the game asks for now; null when there is nothing to say.
 */
export function takeFacts({ from, made }: MeshTakeView, gameHeight: number): string | null {
  if (!made) return null
  const said = [
    from && fromLine(from),
    made.turned && 'Turned',
    made.height !== gameHeight &&
      `${meshHeight(made.height)} tall, the game says ${meshHeight(gameHeight)}`,
    made.detail !== startDetail(made.kind) && `${DETAIL_LABEL[made.detail]} detail`,
    made.texture !== 512 && `${made.texture} texture`,
    made.colour === 'own' && 'Its own colours',
  ].filter(Boolean)
  return said.length ? said.join(' · ') : null
}

const SIDE_NAMES = { left: 'left side', right: 'right side', back: 'back' } as const

/** "left side", "left side and back" or "left side, right side and back". */
const sideNames = (sides: readonly (keyof typeof SIDE_NAMES)[]) => {
  const names = sides.map((side) => SIDE_NAMES[side])
  const last = names.pop()!
  return names.length ? `${names.join(', ')} and ${last}` : last
}

/** Beside a mesh take's name, and in full screen: what its picture was not painted on. */
export function unpaintedMark(unpainted: Unpainted): string {
  if (unpainted === 'all') return 'Not painted'
  if (unpainted.length === 3) return 'Only the front painted'
  return `${sideNames(unpainted).replace(/^./, (c) => c.toUpperCase())} not painted`
}

/** Under a mesh take in the row, short enough for the card. */
export const unpaintedRowMark = (unpainted: Unpainted): string =>
  unpainted === 'all' ? 'Not painted' : 'Partly painted'

/** Under a mesh take's views: why its picture was not painted on it. */
export function unpaintedSentence(unpainted: Unpainted): string {
  if (unpainted === 'all') {
    return 'The picture does not fit this mesh well enough to be painted on it, so it has only the picture’s colours. Make another take, or choose another picture.'
  }
  const those = unpainted.length === 1 ? 'that side has' : 'those sides have'
  return `What was drawn for its ${sideNames(unpainted)} does not fit this mesh, so ${those} only the picture’s colours.`
}

/** The estimate under Make for new shapes; `more` when there are takes already. */
export function shapesEstimate(secondsPerTake: number, count: number, more: boolean): string {
  const time = makeEstimate('mesh', secondsPerTake, count)
  if (!more) return time
  return `${time}, with ${count === 1 ? 'a new shape' : 'new shapes'}`
}

/** The estimate under Make for an adjusted take. */
export const adjustEstimate = (seconds: number) =>
  `about ${meshTimeText(seconds)}. The shape stays the same.`
