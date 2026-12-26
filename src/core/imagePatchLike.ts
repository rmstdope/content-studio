/**
 * A patch that is to look like the picture of another image (as-87qg.2): what is kept, what the
 * model is told, and what the page says.
 */

import { z } from 'zod'
import { filterCopySources, type CopyGroup } from './imageCopy'

/** The image a patch is to look like, as the edits keep it: its id, and its title for when it is gone. */
export const PatchLikeRefSchema = z.object({ image: z.string().min(1), title: z.string() })

/** The image a patch is to look like. */
export type PatchLikeRef = z.infer<typeof PatchLikeRefSchema>

/** What a take of a patch was made to look like: the image and the take of it. */
export const LikeTakeSchema = z.strictObject({
  image: z.string().min(1),
  title: z.string(),
  take: z.number().int().positive(),
})

/** What a take of a patch was made to look like. */
export type LikeTake = z.infer<typeof LikeTakeSchema>

/** The body of saving what a patch is to look like: an image's id, or null to take it away. */
export const PatchLikeBody = z.object({ image: z.string().min(1).nullable() }).strict()

/**
 * The image a patch is to look like, as it stands now. `none`: it has no take in the game;
 * `missing`: that take's picture cannot be read; `gone`: the game no longer lists it; `unknown`:
 * the images lock cannot be read.
 */
export interface PatchLike extends PatchLikeRef {
  state: 'ready' | 'none' | 'missing' | 'gone' | 'unknown'
  /** The take of it in the game (chosen, for a list of no act); null when it has none or that is not known. */
  take: number | null
  /** It is of a list of no act, so its take is chosen, not in the game. */
  ownList?: true
}

/** What the model is told: the patch's words as written, then that the second picture is the look. */
export function promptWithLike(words: string): string {
  const said = words.trim()
  return `${/[.!?…]$/.test(said) ? said : `${said}.`} It looks the same as in the second picture.`
}

/** Whether `title` stands as whole words in `text`, in any letter case. */
function named(title: string, text: string): boolean {
  const escaped = title.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  if (!escaped) return false
  return new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, 'iu').test(text)
}

/** The window's group of the images named in the patch. */
export const NAMED_GROUP = 'Named in this patch'

/**
 * The window's groups: first the images whose title is named in the patch's title or words, then
 * the others by act, both narrowed by the search.
 */
export function likeGroups(
  groups: readonly CopyGroup[],
  patchTitle: string,
  words: string,
  query: string,
): CopyGroup[] {
  const text = `${patchTitle}\n${words}`
  const first = groups.flatMap((g) => g.images).filter((i) => named(i.title, text))
  const taken = new Set(first.map((i) => i.id))
  const rest = groups.map((g) => ({ ...g, images: g.images.filter((i) => !taken.has(i.id)) }))
  return filterCopySources(
    [{ id: '', title: NAMED_GROUP, images: first }, ...rest].filter((g) => g.images.length),
    query,
  )
}

/** The link under a patch's words. */
export const LIKE_LINK = 'Make it look like another image…'

/** The window's title. */
export const likeWindowTitle = (patch: string) => `What should “${patch}” look like?`

/** The window's foot once an image is picked. */
export const likeFooter = (title: string, take: number) =>
  `${title} · Take ${take}: new takes are painted to look like it.`

/** The line under the image's title. */
export function likeSubline(like: PatchLike): string {
  if (like.state === 'ready') return `Take ${like.take}, ${like.ownList ? 'chosen' : 'in the game'}`
  if (like.state === 'missing') return `Take ${like.take}, picture missing`
  if (like.state === 'none') return like.ownList ? 'no take chosen' : 'no take in the game'
  return like.state === 'gone' ? 'no longer in the game' : ''
}

/** The amber line under the picked image; null while there is nothing wrong with it. */
export function likeNotice({ state, title, take, ownList }: PatchLike): string | null {
  if (state === 'none') {
    const has = ownList ? 'no chosen take' : 'no take in the game'
    return `${title} has ${has} now. Choose one there, change the image, or remove it.`
  }
  if (state === 'missing') {
    return `The picture of ${title}, Take ${take}, is missing or cannot be read. Choose another take there, change the image, or remove it.`
  }
  if (state === 'gone') return `The game no longer lists ${title}. Change the image, or remove it.`
  return null
}

/** Why no takes can be made to look like the picked image; null when they can. */
export function likeMakeOff({ state, title, ownList }: PatchLike): string | null {
  const tail = 'so there is nothing to look like. Change the image, or remove it.'
  if (state === 'none') {
    return `${title} has ${ownList ? 'no chosen take' : 'no take in the game'}, ${tail}`
  }
  if (state === 'missing') return `The picture of ${title} is missing, ${tail}`
  if (state === 'gone') return `The game no longer lists ${title}, ${tail}`
  return null
}

/** Whether a take made to look like take `made` of the image is marked: another take is in the game now. */
export function earlierLike(made: number, now: PatchLike): boolean {
  return now.take !== null && now.take !== made
}

/** What a take's card says it was made to look like. */
export const likeCardText = (title: string, earlier = false) =>
  earlier ? `like ${title} · an earlier take of it` : `like ${title}`

/** Beside the take looked at, after the small picture. */
export const likeLookingText = (title: string, take: number) => `${title} · Take ${take}`

/** Added after it when the image has another take in the game now. */
export const EARLIER_TAKE_OF_IT = '· an earlier take of it'

/** The greyed entry of the model menu while an image is picked. */
export const WORDS_ONLY_ENTRY = 'Qwen Image Edit — paints from words only'

/** Under the menu when it moved off the model that cannot take a picture. */
export const MOVED_FROM_WORDS_ONLY = 'Moved from Qwen Image Edit, which paints from words only.'

/** Why the model refuses a picture to look like (a request that asked for both). */
export const WORDS_ONLY_REFUSAL =
  'Qwen Image Edit paints from words only, so it cannot make a patch look like another image.'

/** The red line when the pick could not be saved; `was` is the image picked before, if any. */
export const likeNotSaved = (reason: string, was: string | null) =>
  `Not saved: ${reason.replace(/\.$/, '')}. ${
    was === null ? 'The patch still goes by its words alone.' : `The patch still looks like ${was}.`
  }`

/** The remake line for a patch that is made with the other model. */
export const likeRemakeKlein = (patch: string) =>
  `${patch} looks like another image, so it is made with FLUX.2 klein.`

/** The remake line for a patch whose image has no picture. */
export const likeRemakeNone = (patch: string) =>
  `${patch} gets none: the image it should look like has no picture. Open it to change the image, or remove it.`
