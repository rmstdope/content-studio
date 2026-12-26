/**
 * The music style: words every track is made from, for the whole game and per act. The studio's
 * own, in `content-studio/music/style.json`. No Node built-ins: the page uses it too.
 */
import { z } from 'zod'

/** `content-studio/music/style.json`: the words for the whole game, and each act's by part id. */
export const MusicStyleSchema = z.strictObject({
  game: z.string().min(1).optional(),
  acts: z.record(z.string(), z.string().min(1)).default({}),
})

/** The music style as read. */
export type MusicStyle = z.infer<typeof MusicStyleSchema>

/** The style words one take is made from; either may be empty, not both. */
export const StyleWordsSchema = z.object({ game: z.string(), act: z.string() })

/** The style words one take is made from. */
export type StyleWords = z.infer<typeof StyleWordsSchema>

/** The style file's text: the game's words first, then the acts' in id order, empty parts left out. */
export function formatMusicStyle({ game, acts }: MusicStyle): string {
  const ids = Object.keys(acts).sort()
  const out = {
    ...(game && { game }),
    ...(ids.length && { acts: Object.fromEntries(ids.map((id) => [id, acts[id]!])) }),
  }
  return `${JSON.stringify(out, null, 1)}\n`
}

/** The style with the words for the whole game (`part` null) or one act set; empty words go away. */
export function applyStyleWords(style: MusicStyle, part: string | null, text: string): MusicStyle {
  const words = text.trim()
  if (part === null) {
    const { game: _was, ...rest } = style
    return words ? { game: words, ...rest } : rest
  }
  const { [part]: _was, ...others } = style.acts
  return { ...style, acts: words ? { ...others, [part]: words } : others }
}

/**
 * The words a track of the list `listId` is made from: the game's, and for a loop that keeps them
 * its act's. Undefined when there are none, which is how a take made without a style records it.
 */
export function styleWordsFor(
  style: MusicStyle,
  listId: string,
  kind: 'loop' | 'stinger',
  actOn: boolean,
): StyleWords | undefined {
  const game = style.game ?? ''
  const act = kind === 'loop' && actOn ? (style.acts[listId] ?? '') : ''
  return game || act ? { game, act } : undefined
}

/** The most words a box of the style holds, in characters. */
export const MAX_STYLE_CHARS = 2000

/** The body of a save of the style's words: an act's, or (`part` null) the whole game's. */
export const StyleWordsBody = z
  .object({ part: z.string().min(1).nullable(), text: z.string().max(MAX_STYLE_CHARS) })
  .strict()

/** The body of "Accept all": the tracks the question counted. */
export const AcceptStyleBody = z.object({ tracks: z.array(z.string().min(1)) }).strict()

/** The body of a loop's act style tick. */
export const ActStyleTickBody = z.object({ on: z.boolean() }).strict()
