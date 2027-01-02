import {
  CancelMeshTakesBody,
  MakeMeshTakesBody,
  MeshPosesBody,
  MeshPosesUnchooseBody,
  MeshRedrawBody,
  MeshSettingsBody,
  MeshStageBody,
  MeshTakeBody,
  MeshTurnBody,
  MeshWordsBody,
} from '../core/meshTakes'
import type { Action } from './mcpActions'

const mesh = (about: string, path: string, body?: Action['body']): Action => ({
  page: 'Meshes',
  method: 'POST',
  path,
  about,
  ...(body ? { body } : {}),
})

const asking = (action: Action, confirm: string): Action => ({ ...action, confirm })

/**
 * The Meshes steps an agent may do: one entry per change route of those pages (§9), in the words
 * the pages use. A take's progress is read, not asked for here (`/api/meshes/:id`).
 */
export const MESH_ACTIONS: readonly Action[] = [
  mesh("Refresh from the game: runs the project's refresh.shared command", '/api/meshes/refresh'),
  mesh(
    'save your own words for a mesh, or keep them over the game’s new ones',
    '/api/meshes/:id/words',
    MeshWordsBody,
  ),
  mesh('save how new shapes of a mesh are made', '/api/meshes/:id/settings', MeshSettingsBody),
  mesh(
    'make takes of a picture or a mesh; a mesh is made from the chosen picture',
    '/api/meshes/:id/make',
    MakeMeshTakesBody,
  ),
  mesh(
    'try a take that could not be made again, from the part that failed',
    '/api/meshes/:id/retry',
    MeshTakeBody,
  ),
  mesh(
    'cancel takes waiting or being made; takes already made stay',
    '/api/meshes/:id/cancel',
    CancelMeshTakesBody,
  ),
  asking(
    mesh('drop a take', '/api/meshes/:id/drop', MeshTakeBody),
    'throws this take away for good',
  ),
  mesh('mark a take as seen', '/api/meshes/:id/seen', MeshTakeBody),
  mesh(
    'draw again the views and poses of takes drawn in an older light; the page does it by itself',
    '/api/meshes/:id/redraw',
    MeshRedrawBody,
  ),
  mesh(
    'choose a take: a picture is what meshes are made from, a prop’s or creature’s mesh goes in the game, and a humanoid’s goes on to Poses, which are made at once; a mesh in the game makes the picture it was made from the chosen one, when that can still be chosen',
    '/api/meshes/:id/choose',
    MeshTakeBody,
  ),
  {
    ...mesh('un-choose the chosen take of a stage', '/api/meshes/:id/unchoose', MeshStageBody),
    confirm: {
      when: 'always',
      line: (body) =>
        (body as { stage?: unknown } | null)?.stage === 'picture'
          ? 'un-chooses the chosen picture: one whose take is not on this computer is gone for good'
          : 'un-chooses the chosen mesh: one in the game comes out of it, unless another is only waiting in Poses, when what is in the game stays; one whose take is not on this computer is gone for good',
    },
  },
  mesh(
    'make the Poses of a humanoid’s mesh take, or try them again',
    '/api/meshes/:id/poses',
    MeshPosesBody,
  ),
  mesh('cancel the Poses being made', '/api/meshes/:id/poses/cancel', MeshPosesBody),
  mesh(
    'turn a humanoid’s chosen mesh take that faces the wrong way: a new take, which is chosen and posed once made; cancel it as a mesh take',
    '/api/meshes/:id/poses/turn',
    MeshTurnBody,
  ),
  mesh(
    'choose in Poses: the humanoid’s mesh goes in the game with its skeleton, and the picture it was made from becomes the chosen one when it still can',
    '/api/meshes/:id/poses/choose',
    MeshPosesBody,
  ),
  asking(
    mesh(
      'un-choose in Poses, which takes the humanoid’s mesh out of the game',
      '/api/meshes/:id/poses/unchoose',
      MeshPosesUnchooseBody,
    ),
    'takes the mesh out of the game until another is chosen; a take that is not on this computer is gone for good',
  ),
]
