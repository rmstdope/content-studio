import { z } from 'zod'
import type { MeshEntry } from './meshes'
import { hasTexture, MESH_DETAILS, startDetail, type MeshSettings } from './meshSettings'

/** What a person set for a mesh in place of the game's words and the usual settings. */
const MeshEditSchema = z
  .object({
    words: z.string().min(1).optional(),
    /** The game's words when these were written, or when the person last kept them over new ones. */
    gameWords: z.string().min(1).optional(),
    /** How tall new shapes are, in metres; absent: as tall as the game says. */
    height: z.number().positive().optional(),
    /** The level picked, when it is not the one the mesh's kind starts at. */
    detail: z.enum(MESH_DETAILS).optional(),
    /** A humanoid's texture size, when not the 512 it starts at. */
    texture: z.literal(1024).optional(),
    colour: z.literal('own').optional(),
  })
  .refine((edit) => (edit.words === undefined) === (edit.gameWords === undefined), {
    error: 'words and gameWords go together',
  })

/** `content-studio/meshes/edits.json`, by mesh id. */
export const MeshEditsSchema = z.record(z.string(), MeshEditSchema)

/** A mesh's edited words and settings. */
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
  if (!edit?.words) return { text: game, game, mine: false }
  return {
    text: edit.words,
    game,
    mine: true,
    ...(edit.gameWords !== game && { before: edit.gameWords }),
  }
}

/** The entry with these words and settings, in the file's order; none when it would hold nothing. */
function entryOf(
  { words, gameWords }: Pick<MeshEdit, 'words' | 'gameWords'>,
  { height, detail, texture, colour }: Pick<MeshEdit, 'height' | 'detail' | 'texture' | 'colour'>,
): MeshEdit | undefined {
  const entry: MeshEdit = {
    ...(words !== undefined && { words, gameWords }),
    ...(height !== undefined && { height }),
    ...(detail !== undefined && { detail }),
    ...(texture !== undefined && { texture }),
    ...(colour !== undefined && { colour }),
  }
  return Object.keys(entry).length ? entry : undefined
}

/**
 * The edit after the person has written `typed`: the game's words again for an emptied box or those
 * words typed back. What the game said when the person first wrote stays until they answer a change
 * (`keepWords`).
 */
export function applyWords(
  edit: MeshEdit | undefined,
  typed: string,
  game: string,
): MeshEdit | undefined {
  const words = typed.trim()
  const own = words && words !== game.trim()
  return entryOf(own ? { words, gameWords: edit?.gameWords ?? game } : {}, edit ?? {})
}

/** The edit after "Keep mine": the game's new words are seen. */
export const keepWords = (edit: MeshEdit, game: string): MeshEdit =>
  edit.words === undefined ? edit : { ...edit, gameWords: game }

/**
 * The edit after the person has set how new shapes are made: only what is not as usual for the
 * mesh's kind is kept, and the game's own height is no height of theirs.
 */
export function applySettings(
  edit: MeshEdit | undefined,
  { height, detail, texture, colour }: MeshSettings,
  game: Pick<MeshEntry, 'height' | 'kind'>,
): MeshEdit | undefined {
  return entryOf(edit ?? {}, {
    ...(height !== null && height !== game.height && { height }),
    ...(detail !== startDetail(game.kind) && { detail }),
    ...(texture === 1024 && hasTexture(game.kind) && { texture }),
    ...(colour !== 'picture' && { colour }),
  })
}
