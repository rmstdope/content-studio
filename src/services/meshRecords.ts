import { existsSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import {
  MeshLockSchema,
  MeshManifestSchema,
  readMeshEntries,
  type MeshLock,
  type MeshLockEntry,
  type MeshManifest,
  type MeshManifestEntry,
  type MeshesRead,
} from '../core/meshes'
import { resolveInRoot } from '../core/paths'
import { MESHES_LOCK_FILE, type MeshesConfig, type Problem } from '../core/project'
import { pythonJson } from '../core/pyjson'
import {
  formatEntriesPerLine,
  readJson,
  readResource,
  refusalSentence,
  refuseWrite,
  unread,
  writeOrRefuse,
} from './files'
import { choices, commitFailure, sorted, type CommitResult } from './musicClips'
import { errorText } from '../core/failure'

/** What reading the game's mesh list gave. */
export type MeshListState =
  | { status: 'missing' }
  | { status: 'invalid'; problems: Problem[] }
  | ({ status: 'ok' } & Omit<Extract<MeshesRead, { ok: true }>, 'ok'>)

/** The game's mesh list at `path`, entry by entry; a missing file is one the game has not written yet. */
export async function readMeshList(root: string, path: string): Promise<MeshListState> {
  const json = await readJson(resolveInRoot(root, path))
  if (json.status === 'missing') return { status: 'missing' }
  if (json.status === 'invalid') {
    return { status: 'invalid', problems: [{ file: path, path: '', message: json.message }] }
  }
  const read = readMeshEntries(json.value, path)
  if (!read.ok) return { status: 'invalid', problems: read.problems }
  const { ok: _ok, ...list } = read
  return { status: 'ok', ...list }
}

/** The meshes manifest and lock. */
export interface MeshRecords {
  manifest: MeshManifest
  lock: MeshLock
}

/**
 * The manifest and lock as they are now, each empty if there is none; null, with what is wrong
 * added to `problems`, if either cannot be read.
 */
export async function readMeshRecords(
  root: string,
  meshes: MeshesConfig,
  problems: Problem[],
): Promise<MeshRecords | null> {
  const manifest = await readResource(root, meshes.manifest, MeshManifestSchema, problems)
  const lock = await readResource(root, MESHES_LOCK_FILE, MeshLockSchema, problems)
  if (manifest === 'invalid' || lock === 'invalid') return null
  return {
    manifest: manifest === 'missing' ? {} : manifest,
    lock: lock === 'missing' ? {} : lock,
  }
}

/** What the records say of one mesh; a part left out is not there, or is taken out. */
export interface MeshRecord {
  lock?: MeshLockEntry
  manifest?: MeshManifestEntry
}

/** A file of one mesh that changes with its records: the game's GLB or the chosen picture. */
export interface MeshFileChange {
  /** The path in the project. */
  path: string
  /** What the file is to hold; null removes it. */
  bytes: Uint8Array | null
}

/** What the records are to say of one mesh after a change, and a second file that changes with them. */
export interface MeshRecordChange extends MeshRecord {
  also?: MeshFileChange
}

/** Writes or removes the file, and answers how to put back what was there. */
async function changeFile(root: string, { path, bytes }: MeshFileChange) {
  const file = resolveInRoot(root, path)
  const before = existsSync(file) ? await Bun.file(file).bytes() : null
  const remove = () => rm(file, { force: true }).catch(refuseWrite(path))
  if (bytes === null) await remove()
  else await writeOrRefuse(root, path, bytes)
  return before ? () => writeOrRefuse(root, path, before) : remove
}

/** `record` with `entry` at `id`, or without `id` when there is none. */
function withEntry<T>(record: Record<string, T>, id: string, entry: T | undefined) {
  const { [id]: _was, ...rest } = record
  return sorted<T>(entry === undefined ? rest : { ...rest, [id]: entry })
}

/**
 * Changes what the manifest and lock say of one mesh: in the project's turn, `change` is given
 * what they say now and answers what they are to say. `file` and the answer's `also` are changed
 * first, the manifest then and the lock last, and a write that fails puts back what was changed.
 * Of the manifest and lock, only one whose entry changes is written. Nothing is written while
 * either cannot be read. A failure is answered, never thrown,
 * with `gameChanged` when the manifest was changed and could not be put back.
 */
export async function writeMeshRecords({
  root,
  projectFile = root,
  meshes,
  id,
  file: changing,
  change,
}: {
  root: string
  /** What names the project in the queue; the root by default. */
  projectFile?: string
  meshes: MeshesConfig
  id: string
  file?: MeshFileChange
  change: (was: MeshRecord) => MeshRecordChange
}): Promise<CommitResult> {
  return choices().run(`mesh-choice\0${projectFile}`, async (): Promise<CommitResult> => {
    const undo: (() => Promise<void>)[] = []
    try {
      const problems: Problem[] = []
      const records = await readMeshRecords(root, meshes, problems)
      if (!records) {
        const broken = problems[0]?.file === meshes.manifest ? 'manifest' : 'lock'
        return { ok: false, message: unread(`the meshes ${broken} could not be read`, problems) }
      }
      const was = { lock: records.lock[id], manifest: records.manifest[id] }
      const next = change(was)
      const differs = (a: unknown, b: unknown) => JSON.stringify(a) !== JSON.stringify(b)
      // Parsed before writing: a wrong entry is refused, and its fields come in the schema's order.
      const manifest = MeshManifestSchema.parse(withEntry(records.manifest, id, next.manifest))
      const lock = MeshLockSchema.parse(withEntry(records.lock, id, next.lock))
      for (const one of [changing, next.also]) {
        if (one) undo.push(await changeFile(root, one))
      }
      if (differs(was.manifest, next.manifest)) {
        const file = resolveInRoot(root, meshes.manifest)
        // Only a manifest that is not there is none: one that cannot be read stops the change.
        const before = existsSync(file) ? await Bun.file(file).bytes() : null
        await writeOrRefuse(root, meshes.manifest, `${pythonJson(manifest)}\n`)
        undo.push(
          before
            ? () => writeOrRefuse(root, meshes.manifest, before)
            : () => rm(file, { force: true }).catch(refuseWrite(meshes.manifest)),
        )
      }
      if (differs(was.lock, next.lock)) {
        await writeOrRefuse(root, MESHES_LOCK_FILE, formatEntriesPerLine(lock))
      }
      return { ok: true }
    } catch (error) {
      try {
        for (const back of undo.reverse()) await back()
      } catch (stuck) {
        console.error('putting the game’s files back failed', stuck)
        const sentence = (refusalSentence(error) ?? errorText(error)).replace(/\.$/, '')
        return {
          ok: false,
          message: `${sentence}, and the game’s files could not be put back.`,
          gameChanged: true,
        }
      }
      return commitFailure(error)
    }
  })
}
