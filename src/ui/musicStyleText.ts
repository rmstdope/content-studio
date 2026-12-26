/** The words of the music style's pages, and what they count. */
import type { MusicListSummary, TrackRow } from '../core/music'
import type { TakeView } from '../core/musicTake'
import { isStyleField } from '../core/musicChoose'
import { shortTitle } from '../core/title'

/** A list's tracks that a count names. */
export interface ListTracks {
  id: string
  kind: MusicListSummary['kind']
  /** "Act I", or "Stingers". */
  name: string
  tracks: { id: string; title: string }[]
}

/** Whether a track's chosen take was made from other style words. */
export const olderStyle = (track: TrackRow) => track.changed.some(isStyleField)

/** The tracks `picked` takes, by list and in the game's order; lists with none are left out. */
export function olderByList(
  lists: MusicListSummary[],
  picked: (track: TrackRow) => boolean,
): ListTracks[] {
  return lists
    .map((list) => ({
      id: list.id,
      kind: list.kind,
      name: list.kind === 'stingers' ? 'Stingers' : shortTitle(list.title),
      tracks: list.tracks.filter(picked).map(({ id, title }) => ({ id, title })),
    }))
    .filter((list) => list.tracks.length > 0)
}

/** The first line of the amber box. */
export function olderLine(n: number): string {
  return n === 1
    ? '1 track plays a take made before this style.'
    : `${n} tracks play a take made before this style.`
}

/** What the amber box says can be done. */
export function olderAdvice(n: number): string {
  const [them, a] = n === 1 ? ['it', 'it'] : ['them', 'them']
  return `The game keeps playing ${them}. Make new takes to hear the style, or Accept to count ${a} as up to date.`
}

/** The button that asks to accept them all. */
export function acceptLabel(n: number): string {
  return n === 1 ? 'Accept it' : `Accept all ${n}`
}

/** The question before accepting; `title` names the only track. */
export function acceptQuestion(n: number, title: string): string {
  const [what, they, them] = n === 1 ? [title, 'It', 'it'] : [`all ${n}`, 'They', 'them']
  return `Accept ${what}? ${they} will count as made in this style, and nothing will mark ${them} as older. The music itself does not change. This cannot be undone.`
}

/** The button that answers the question with yes. */
export function confirmLabel(n: number): string {
  return `Accept ${n} ${n === 1 ? 'track' : 'tracks'}`
}

/** The green line after accepting. */
export function acceptedLine(n: number): string {
  return n === 1
    ? '1 track now counts as up to date with this style.'
    : `${n} tracks now count as up to date with this style.`
}

/** What the green line adds for tracks something else changed on too. */
export function stillLine(n: number): string {
  return n === 1
    ? '1 is still marked: something else about it changed too.'
    : `${n} are still marked: something else about them changed too.`
}

/** What is earlier about a take, for "earlier …"; null when nothing is. */
export function earlierTag(
  take: Pick<TakeView, 'earlier' | 'earlierOf'>,
): 'brief' | 'style' | 'brief and style' | null {
  if (!take.earlier) return null
  if (take.earlierOf === 'style') return 'style'
  return take.earlierOf === 'both' ? 'brief and style' : 'brief'
}
