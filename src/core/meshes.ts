import { z } from 'zod'
import { readListEntries } from './entryList'
import type { MeshStanding } from './meshTakes'
import type { Problem } from './project'

/** What a mesh is: it decides how the mesh is made, and only a humanoid gets a skeleton. */
export const MESH_KINDS = ['prop', 'humanoid', 'creature'] as const

const kind = z.enum(MESH_KINDS)

/** A mesh as the game lists it. The id names the mesh everywhere, so it is a slug. */
export const MeshEntrySchema = z.object({
  id: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'use lower-case letters, digits and - only'),
  /** What the studio calls the mesh; absent, a name is made from the id. */
  title: z.string().min(1).optional(),
  /** What the mesh is, in the game's words. */
  text: z.string().min(1),
  kind,
  /** How tall the mesh stands, in metres. */
  height: z.number().positive(),
})

/** A mesh of the game's list. */
export type MeshEntry = z.output<typeof MeshEntrySchema>

/** What reading the game's mesh list gave. */
export type MeshesRead =
  | {
      ok: true
      /** The entries that can be used, in the game's order. */
      meshes: MeshEntry[]
      problems: Problem[]
      /** How many entries were left out for a problem. */
      unreadable: number
      /** Every id the list mentions, readable or not. */
      seenIds: Set<string>
    }
  | { ok: false; problems: Problem[] }

/** The entries of the game's mesh list, read one by one as `readListEntries` does. */
export function readMeshEntries(json: unknown, file: string): MeshesRead {
  const read = readListEntries(json, file, MeshEntrySchema, 'expected a list of meshes')
  if (!read.ok) return read
  const { entries, ...rest } = read
  return { ...rest, meshes: entries }
}

/** The manifest in the meshes folder, which the game reads: `{ mesh: { file, kind, height } }`. */
export const MeshManifestSchema = z.record(
  z.string(),
  z.object({ file: z.string(), kind, height: z.number().positive() }),
)

/** A SHA-256 as hexadecimal: the checksum of a file the studio wrote. */
const sha = z.string().regex(/^[0-9a-f]{64}$/, 'use a SHA-256 checksum')

const take = z.number().int().positive()
const seed = z.number().int().nonnegative()
/** The models that made a take, each with the licence its output was made under. */
const models = z.array(z.object({ name: z.string().min(1), licence: z.string().min(1) })).min(1)

/** The chosen picture of a mesh, `content-studio/meshes/pictures/<id>.png`. Written in this order. */
const MeshPictureSchema = z.object({
  take,
  seed,
  /** The words it was made from. */
  words: z.string().min(1),
  /** The game's words when the take was made, also when it was made from the person's own. */
  gameWords: z.string().min(1),
  kind,
  /** The whole prompt sent. */
  prompt: z.string().min(1),
  models,
  /** The checksum of the picture file. */
  sha,
  /** When it was chosen (ISO time). */
  at: z.string(),
})

/** The mesh in the game, `<clips>/<id>.glb`. Written in this order. */
const MeshModelSchema = z.object({
  take,
  seed,
  /** The picture it was made from. */
  picture: z.object({ take, sha }),
  /** That picture's words. */
  words: z.string().min(1),
  /** The game's words when the take was made. */
  gameWords: z.string().min(1),
  kind,
  /** The height it was made at, in metres. */
  height: z.number().positive(),
  /** The game's height when it was asked for, when the mesh was not made that tall. */
  gameHeight: z.number().positive().optional(),
  /** How finely it was shaped, when not at normal; absent: normal, whatever the kind. */
  detail: z.enum(['low', 'high']).optional(),
  /** Its colour texture is 1024 pixels a side; absent: 512. */
  texture: z.literal(1024).optional(),
  /** It has the mesh model's own colours, not the picture's. */
  colour: z.literal('own').optional(),
  /** The degrees it was turned from how it was generated. */
  turn: z.union([z.literal(90), z.literal(180), z.literal(270)]).optional(),
  models,
  /** The checksum of the GLB. */
  sha,
  /** The checksum of the take's mesh, when the GLB is that mesh with a skeleton added. */
  takeSha: sha.optional(),
  /** Its skeleton holds its long clothes together. */
  longClothes: z.literal(true).optional(),
  /** When it was chosen (ISO time). */
  at: z.string(),
})

/** A mesh's entry in the lock: its chosen picture, what is in the game, or both. */
export const MeshLockEntrySchema = z
  .object({ picture: MeshPictureSchema.optional(), mesh: MeshModelSchema.optional() })
  .refine((entry) => entry.picture !== undefined || entry.mesh !== undefined, {
    error: 'name the picture, the mesh or both',
  })

/** `content-studio/meshes/lock.json`, by mesh id. */
export const MeshLockSchema = z.record(z.string(), MeshLockEntrySchema)

/** A mesh's entry in the lock. */
export type MeshLockEntry = z.infer<typeof MeshLockEntrySchema>
/** The meshes lock. */
export type MeshLock = z.infer<typeof MeshLockSchema>
/** The meshes manifest. */
export type MeshManifest = z.infer<typeof MeshManifestSchema>
/** A mesh's entry in the manifest. */
export type MeshManifestEntry = MeshManifest[string]

/** The name the studio shows for a mesh: the game's title, else its id as words. */
export function meshName({ id, title }: Pick<MeshEntry, 'id' | 'title'>): string {
  if (title !== undefined) return title
  const words = id.replaceAll('-', ' ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** A mesh as the Meshes list shows it. */
export interface MeshRow {
  id: string
  name: string
  words: string
  kind: MeshEntry['kind']
  height: number
  /** What is chosen of it, and whether it has any take. */
  standing: MeshStanding
}

/** The Meshes pages of a project. */
export type MeshesSummary = {
  /** The game's list can be asked for again. */
  canRefresh: boolean
} & (
  | { status: 'missing' }
  | { status: 'invalid'; problems: Problem[] }
  | {
      status: 'ok'
      rows: MeshRow[]
      /** What could not be read: entries of the list, and the records. */
      problems: Problem[]
      /** How many entries of the list were left out. */
      unreadable: number
      /** How many meshes are in the game; null when that cannot be read. */
      inGame: number | null
    }
)

/** Whether a mesh is in the game: chosen, not only for a later step, and its file there. */
export function meshInGame({ chosen }: MeshStanding): boolean {
  const mesh = chosen?.mesh
  return Boolean((mesh?.inGame && mesh.fileExists) || mesh?.behind?.fileExists)
}

/** What a refresh of the game's list changed: the ids added and removed. */
export function meshesDiff(
  before: readonly MeshEntry[],
  after: readonly MeshEntry[],
): { added: string[]; removed: string[] } {
  const had = new Set(before.map((m) => m.id))
  const has = new Set(after.map((m) => m.id))
  return {
    added: after.filter((m) => !had.has(m.id)).map((m) => m.id),
    removed: before.filter((m) => !has.has(m.id)).map((m) => m.id),
  }
}
