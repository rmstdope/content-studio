import { z } from 'zod'

/** The words a person wrote for a mesh, in place of the game's. */
const MeshEditSchema = z.object({
  words: z.string().min(1),
  /** The game's words when these were written, or when the person last kept them over new ones. */
  gameWords: z.string().min(1),
})

/** `content-studio/meshes/edits.json`, by mesh id. */
export const MeshEditsSchema = z.record(z.string(), MeshEditSchema)

/** A mesh's edited words. */
export type MeshEdit = z.output<typeof MeshEditSchema>
/** The meshes edits file. */
export type MeshEdits = z.output<typeof MeshEditsSchema>

/** A mesh's words as its page shows them. */
export interface MeshWords {
  /** What pictures are made from now. */
  text: string
  /** The game's words. */
  game: string
  /** The words are the person's own. */
  mine: boolean
  /** What the game said when the person's words were written, when it says something else now. */
  before?: string
}

/** The words of a mesh, from the person's edit (if any) and the game's. */
export function meshWords(edit: MeshEdit | undefined, game: string): MeshWords {
  if (!edit) return { text: game, game, mine: false }
  return {
    text: edit.words,
    game,
    mine: true,
    ...(edit.gameWords !== game && { before: edit.gameWords }),
  }
}

/**
 * The edit after the person has written `typed`: none for an emptied box or the game's own words.
 * What the game said when the person first wrote stays until they answer a change (`keepWords`).
 */
export function applyWords(
  edit: MeshEdit | undefined,
  typed: string,
  game: string,
): MeshEdit | undefined {
  const words = typed.trim()
  if (!words || words === game.trim()) return undefined
  return { words, gameWords: edit?.gameWords ?? game }
}

/** The edit after "Keep mine": the game's new words are seen. */
export const keepWords = (edit: MeshEdit, game: string): MeshEdit => ({ ...edit, gameWords: game })
