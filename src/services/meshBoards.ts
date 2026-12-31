import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { MeshEntry, MeshLockEntry } from '../core/meshes'
import {
  MeshBoardSchema,
  emptyMeshBoard,
  type ChosenMeshState,
  type ChosenPictureState,
  type MeshBoard,
} from '../core/meshTakes'
import { resolveInRoot } from '../core/paths'
import { CACHE_DIR, type MeshesConfig, type Problem } from '../core/project'
import { readResource } from './files'
import type { ProjectFailure } from './workspace'

/** Where a mesh's board is saved. */
export const MESH_BOARD_DIR = `${CACHE_DIR}/mesh-boards`

/** A mesh's board file, relative to the project root. */
export const boardFile = (id: string) => `${MESH_BOARD_DIR}/${id}.json`

/** A mesh's file in the game, relative to the project root. */
export const gameFile = (meshes: MeshesConfig, id: string) => join(meshes.clips, `${id}.glb`)

/** A mesh's board; an empty one before its first take; the problems if its file is broken. */
export async function readMeshBoard(root: string, id: string): Promise<MeshBoard | ProjectFailure> {
  const problems: Problem[] = []
  const path = boardFile(id)
  const board = await readResource(root, path, MeshBoardSchema, problems)
  if (board === 'missing') return emptyMeshBoard()
  return board === 'invalid' ? { ok: false, file: path, problems } : board
}

/** Whether the game has changed what a take was made from. */
const changedSince = (
  take: { gameWords: string; kind: string; height: number },
  now: MeshEntry,
  /** A picture does not go by the height. */
  height = true,
) => take.gameWords !== now.text || take.kind !== now.kind || (height && take.height !== now.height)

/** What is chosen of a mesh, from the lock and, for a humanoid, its board. */
export function chosenState(
  root: string,
  meshes: MeshesConfig,
  mesh: MeshEntry,
  board: MeshBoard,
  entry: MeshLockEntry | undefined,
): { picture: ChosenPictureState | null; mesh: ChosenMeshState | null } {
  const picture = entry?.picture
  const here = (takes: { n: number; sha?: string }[], take: number, sha: string) =>
    takes.some((t) => t.n === take && t.sha === sha)
  const another = (madeFrom: string) => (picture && picture.sha !== madeFrom ? picture.take : null)
  // A humanoid's choice waits on the board, and is what is chosen while what is in the game stays.
  const waiting =
    mesh.kind === 'humanoid' ? board.meshes.find((t) => t.n === board.chosenMesh) : undefined
  let model: ChosenMeshState | null = null
  const inGame = entry?.mesh
  if (waiting && !(inGame?.take === waiting.n && inGame.sha === waiting.sha)) {
    model = {
      n: waiting.n,
      here: true,
      inGame: false,
      fileExists: true,
      changed: changedSince(waiting, mesh),
      anotherPicture: another(waiting.picture.sha),
      madeFrom: waiting.picture.take,
    }
  } else if (entry?.mesh) {
    const chosen = entry.mesh
    model = {
      n: chosen.take,
      here: here(board.meshes, chosen.take, chosen.sha),
      inGame: true,
      fileExists: existsSync(resolveInRoot(root, gameFile(meshes, mesh.id))),
      changed: changedSince(chosen, mesh),
      anotherPicture: another(chosen.picture.sha),
      madeFrom: chosen.picture.take,
    }
  }
  return {
    picture: picture
      ? { n: picture.take, here: here(board.pictures, picture.take, picture.sha) }
      : null,
    mesh: model,
  }
}
