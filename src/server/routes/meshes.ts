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
  MESH_STAGES,
} from '../../core/meshTakes'
import { readMeshesList } from '../../services/meshList'
import { refreshMeshes } from '../../services/refresh'
import type { MeshAnswer } from '../../services/meshTakes'
import type { z } from 'zod'
import type { RouteContext } from '../context'
import { badBody, fileRoute, notFound, type RouteRequest } from '../shared'

/** The meshes routes. */
export function meshesRoutes(c: RouteContext) {
  const { meshTakes, fromOwnPage, guard, projectFile } = c

  /** A change to a mesh's takes: its body read, then 404 for no mesh and 409 for a refusal. */
  const change = <T>(
    body: z.ZodType<T>,
    act: (file: string, id: string, asked: T) => Promise<MeshAnswer>,
  ) => ({
    POST: fromOwnPage(async (request: RouteRequest) => {
      const asked = body.safeParse(await request.json().catch(() => null))
      if (!asked.success) return badBody(body, asked.error)
      const result = await act(projectFile, request.params.id, asked.data)
      if (!result) return notFound()
      return Response.json(result, { status: result.ok ? 200 : 409 })
    }),
  })

  return {
    '/api/meshes': {
      GET: guard(async () => {
        const result = await readMeshesList(projectFile)
        return Response.json(result, { status: result.ok ? 200 : 409 })
      }),
    },
    '/api/meshes/refresh': {
      POST: fromOwnPage(async () => {
        const result = await refreshMeshes(projectFile)
        return Response.json(result, { status: result.ok ? 200 : 409 })
      }),
    },
    '/api/meshes/making': {
      GET: guard(async () => Response.json(meshTakes.making(projectFile))),
    },
    '/api/meshes/:id': {
      GET: guard(async (request: RouteRequest) => {
        const view = await meshTakes.view(projectFile, request.params.id)
        if (!view) return notFound()
        return Response.json(view, { status: 'ok' in view ? 409 : 200 })
      }),
    },
    '/api/meshes/:id/words': change(MeshWordsBody, meshTakes.words),
    '/api/meshes/:id/settings': change(MeshSettingsBody, meshTakes.settings),
    '/api/meshes/:id/make': change(MakeMeshTakesBody, meshTakes.make),
    '/api/meshes/:id/retry': change(MeshTakeBody, meshTakes.retry),
    '/api/meshes/:id/cancel': change(CancelMeshTakesBody, meshTakes.cancel),
    '/api/meshes/:id/drop': change(MeshTakeBody, meshTakes.drop),
    '/api/meshes/:id/seen': change(MeshTakeBody, meshTakes.seen),
    '/api/meshes/:id/redraw': change(MeshRedrawBody, meshTakes.redraw),
    '/api/meshes/:id/choose': change(MeshTakeBody, meshTakes.choose),
    '/api/meshes/:id/unchoose': change(MeshStageBody, meshTakes.unchoose),
    '/api/meshes/:id/poses': change(MeshPosesBody, meshTakes.poses),
    '/api/meshes/:id/poses/turn': change(MeshTurnBody, meshTakes.turn),
    '/api/meshes/:id/poses/cancel': change(MeshPosesBody, meshTakes.cancelPoses),
    '/api/meshes/:id/poses/choose': change(MeshPosesBody, meshTakes.choosePoses),
    '/api/meshes/:id/poses/unchoose': change(MeshPosesUnchooseBody, meshTakes.unchoosePoses),
    '/api/meshes/:id/poses/:n': {
      GET: fileRoute(guard, async (request) => {
        const { id, n } = request.params
        return /^\d+$/.test(n!) ? meshTakes.posesFile(projectFile, id!, Number(n)) : null
      }),
    },
    '/api/meshes/:id/poses/:n/model': {
      GET: fileRoute(guard, async (request) => {
        const { id, n } = request.params
        return /^\d+$/.test(n!) ? meshTakes.posedModelFile(projectFile, id!, Number(n)) : null
      }),
    },
    '/api/meshes/:id/picture': {
      GET: fileRoute(guard, async (request) =>
        meshTakes.pictureFile(projectFile, request.params.id),
      ),
    },
    '/api/meshes/:id/takes/mesh/:n/model': {
      GET: fileRoute(guard, async (request) => {
        const { id, n } = request.params
        return /^\d+$/.test(n!) ? meshTakes.modelFile(projectFile, id!, Number(n)) : null
      }),
    },
    '/api/meshes/:id/takes/:stage/:n': {
      GET: fileRoute(guard, async (request) => {
        const { id, stage, n } = request.params
        const known = MESH_STAGES.find((s) => s === stage)
        return known && /^\d+$/.test(n!)
          ? meshTakes.takeFile(projectFile, id!, known, Number(n))
          : null
      }),
    },
  }
}
