import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { MeshEntry, MeshLockEntry } from '../core/meshes'
import {
  MeshBoardSchema,
  emptyMeshBoard,
  type ChosenMeshState,
  type ChosenPictureState,
  type MeshBoard,
  type MeshTakeStage,
} from '../core/meshTakes'
import { resolveInRoot } from '../core/paths'
import { CACHE_DIR, type MeshesConfig, type Problem } from '../core/project'
import { readResource } from './files'
import { takeHasLongClothes } from './meshClothes'
import type { ProjectFailure } from './workspace'

/** Where a mesh's board is saved. */
export const MESH_BOARD_DIR = `${CACHE_DIR}/mesh-boards`

/** Where a mesh's takes are cached, one folder per mesh and in it one per take. */
export const MESH_TAKES_DIR = `${CACHE_DIR}/mesh-takes`

/** A take's own folder, relative to the project root. */
export const takeDir = (id: string, stage: MeshTakeStage, n: number) =>
  `${MESH_TAKES_DIR}/${id}/${stage}-${n}`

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

/** The checksum of the take's mesh in the game, whether or not a skeleton was added to it. */
export const takeShaInGame = (mesh: NonNullable<MeshLockEntry['mesh']>) => mesh.takeSha ?? mesh.sha

/** Whether a take is the one the lock says is in the game. */
export const isInGame = (take: { n: number; sha?: string }, entry: MeshLockEntry | undefined) =>
  entry?.mesh?.take === take.n && takeShaInGame(entry.mesh) === take.sha

/**
 * A humanoid's choice that waits on the board while what is in the game stays; undefined when there
 * is none, or when it is the take in the game.
 */
export function waitingChoice(mesh: MeshEntry, board: MeshBoard, entry: MeshLockEntry | undefined) {
  if (mesh.kind !== 'humanoid') return undefined
  const take = board.meshes.find((t) => t.n === board.chosenMesh)
  return take && !isInGame(take, entry) ? take : undefined
}

/** Whether the game has changed what a take was made from. */
const changedSince = (
  take: { gameWords: string; kind: string; height: number; gameHeight?: number },
  now: MeshEntry,
  /** A picture does not go by the height. */
  height = true,
) =>
  take.gameWords !== now.text ||
  take.kind !== now.kind ||
  (height && (take.gameHeight ?? take.height) !== now.height)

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
  const waiting = waitingChoice(mesh, board, entry)
  const fileExists = () => existsSync(resolveInRoot(root, gameFile(meshes, mesh.id)))
  /**
   * Whether the robe in the game was given its skeleton before clothes were held together. Only of
   * a take on this computer, which alone can be chosen again.
   */
  const movesOld = (chosen: NonNullable<MeshLockEntry['mesh']>) =>
    chosen.takeSha !== undefined &&
    !chosen.longClothes &&
    here(board.meshes, chosen.take, chosen.takeSha) &&
    takeHasLongClothes(resolveInRoot(root, takeDir(mesh.id, 'mesh', chosen.take)))
  let model: ChosenMeshState | null = null
  if (waiting) {
    model = {
      n: waiting.n,
      here: true,
      inGame: false,
      fileExists: true,
      changed: changedSince(waiting, mesh),
      anotherPicture: another(waiting.picture.sha),
      madeFrom: waiting.picture.take,
      ...(entry?.mesh && {
        behind: {
          n: entry.mesh.take,
          here: here(board.meshes, entry.mesh.take, takeShaInGame(entry.mesh)),
          fileExists: fileExists(),
          ...(movesOld(entry.mesh) && { movesOld: true as const }),
        },
      }),
    }
  } else if (entry?.mesh) {
    const chosen = entry.mesh
    model = {
      n: chosen.take,
      here: here(board.meshes, chosen.take, takeShaInGame(chosen)),
      inGame: true,
      fileExists: fileExists(),
      changed: changedSince(chosen, mesh),
      anotherPicture: another(chosen.picture.sha),
      madeFrom: chosen.picture.take,
      ...(chosen.takeSha !== undefined && { skeleton: true as const }),
      ...(movesOld(chosen) && { movesOld: true as const }),
    }
  }
  return {
    picture: picture
      ? { n: picture.take, here: here(board.pictures, picture.take, picture.sha) }
      : null,
    mesh: model,
  }
}
