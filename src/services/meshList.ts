import { meshInGame, meshName, type MeshRow, type MeshesSummary } from '../core/meshes'
import type { Problem, Project } from '../core/project'
import { chosenState, readMeshBoard } from './meshBoards'
import { readMeshList, readMeshRecords } from './meshRecords'
import { openProject, type ProjectFailure } from './workspace'
import { dirname } from 'node:path'

/**
 * The Meshes pages of a project, read fresh from disk. Null without a `meshes` section. Records
 * that cannot be read are added to `problems`, and each mesh then stands as not known.
 */
export async function readMeshes(
  root: string,
  project: Project,
  problems: Problem[],
): Promise<MeshesSummary | null> {
  const { meshes } = project
  if (!meshes) return null
  const canRefresh = Boolean(project.refresh?.shared)
  const list = await readMeshList(root, meshes.from.shared)
  if (list.status !== 'ok') return { ...list, canRefresh }
  const unreadRecords: Problem[] = []
  const records = await readMeshRecords(root, meshes, unreadRecords)
  problems.push(...unreadRecords)
  const rows = await Promise.all(
    list.meshes.map(async (mesh): Promise<MeshRow> => {
      const board = await readMeshBoard(root, mesh.id)
      // A board that cannot be read is said on the mesh's own page.
      const read = 'ok' in board ? null : board
      return {
        id: mesh.id,
        name: meshName(mesh),
        words: mesh.text,
        kind: mesh.kind,
        height: mesh.height,
        standing: {
          chosen:
            records && read ? chosenState(root, meshes, mesh, read, records.lock[mesh.id]) : null,
          takes: Boolean(read && (read.pictures.length || read.meshes.length)),
        },
      }
    }),
  )
  return {
    status: 'ok',
    canRefresh,
    rows,
    problems: [...list.problems, ...unreadRecords],
    unreadable: list.unreadable,
    inGame: records ? rows.filter((row) => meshInGame(row.standing)).length : null,
  }
}

/** What the Meshes list reads: the pages' summary (null with no section), or why the project cannot be read. */
export type MeshesListResult = { ok: true; meshes: MeshesSummary | null } | ProjectFailure

/** The Meshes list of the project at `projectFile`, read fresh. */
export async function readMeshesList(projectFile: string): Promise<MeshesListResult> {
  const opened = await openProject(projectFile)
  if (!opened.ok) return opened
  return { ok: true, meshes: await readMeshes(dirname(projectFile), opened.project, []) }
}
