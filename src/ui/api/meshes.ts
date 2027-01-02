import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { MeshSettings } from '../../core/meshSettings'
import type {
  MakeMeshTakes,
  MeshActivity,
  MeshPageView,
  MeshTakeStage,
  TurnMeshTake,
} from '../../core/meshTakes'
import type { MeshesListResult } from '../../services/meshList'
import type { MeshAnswer } from '../../services/meshTakes'
import type { RefreshMeshesResult } from '../../services/refresh'
import type { ProjectFailure } from '../../services/workspace'
import { fetchStudio, getJson, throwReadFailed, useRefreshRun, useStudioMutation } from './core'

/** The Meshes list, read on its own so the page can say it is loading or could not. */
export function useMeshes() {
  return useQuery({
    queryKey: ['meshes'],
    queryFn: () => getJson<MeshesListResult>('/api/meshes'),
  })
}

/** What is being made and what failed, by mesh; asked again each second while something is. */
export function useMeshesMaking() {
  return useQuery({
    queryKey: ['meshes-making'],
    queryFn: () => getJson<Record<string, MeshActivity>>('/api/meshes/making'),
    refetchInterval: (query) =>
      Object.values(query.state.data ?? {}).some((activity) => activity.making) ? 1000 : false,
  })
}

/** One mesh's page; asked again each second while a take is waiting, being made or drawn again. */
export function useMeshPage(id: string) {
  return useQuery({
    queryKey: ['mesh', id],
    // Null when the game lists no such mesh.
    queryFn: async (): Promise<MeshPageView | ProjectFailure | null> => {
      const response = await fetchStudio(`/api/meshes/${encodeURIComponent(id)}`)
      if (response.status === 404) return null
      if (!response.ok && response.status !== 409) return throwReadFailed(response)
      return (await response.json()) as MeshPageView | ProjectFailure
    },
    refetchInterval: (query) => {
      const data = query.state.data
      if (!data || !('busy' in data)) return false
      return data.busy || data.redraw?.drawing ? 1000 : false
    },
  })
}

/** A step on a mesh's takes: what the page posts, and the address' last word. */
export type MeshStep =
  | ({ do: 'make' } & MakeMeshTakes)
  | { do: 'words'; words: string }
  | { do: 'words'; keep: true }
  | ({ do: 'settings' } & MeshSettings)
  | { do: 'retry' | 'drop' | 'seen' | 'choose'; stage: MeshTakeStage; n: number }
  | { do: 'cancel'; stage: MeshTakeStage; ns: number[] }
  | { do: 'unchoose'; stage: MeshTakeStage }
  | { do: 'poses' | 'poses/cancel' | 'poses/choose'; n: number }
  | { do: 'poses/unchoose' }
  | ({ do: 'poses/turn' } & TurnMeshTake)
  | { do: 'redraw'; first: number[]; retry: boolean }

/** Does one step on a mesh's takes, then reads the mesh, the list and the project again. */
export function useMeshAction(id: string) {
  const client = useQueryClient()
  return useStudioMutation({
    scope: { id: `mesh-${id}` },
    mutationFn: async ({ do: step, ...body }: MeshStep) => {
      const response = await fetchStudio(`/api/meshes/${encodeURIComponent(id)}/${step}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (!response.ok && response.status !== 409) {
        throw new Error(`${step} answered ${response.status}`)
      }
      return (await response.json()) as NonNullable<MeshAnswer>
    },
    onSettled: (_result, _error, { do: step }) =>
      Promise.all([
        client.invalidateQueries({ queryKey: ['mesh', id] }),
        client.invalidateQueries({ queryKey: ['meshes'] }),
        client.invalidateQueries({ queryKey: ['meshes-making'] }),
        // Only these change what is in the game, which the sidebar counts.
        ...(['choose', 'unchoose', 'poses/choose', 'poses/unchoose'].includes(step)
          ? [client.invalidateQueries({ queryKey: ['project'] })]
          : []),
      ]),
  })
}

/** Refreshing the meshes with the project's `refresh.shared`: see `useRefreshRun`. */
export function useRefreshMeshes() {
  return useRefreshRun<RefreshMeshesResult>(['refresh-meshes'], '/api/meshes/refresh', (client) =>
    Promise.all([
      client.invalidateQueries({ queryKey: ['meshes'] }),
      client.invalidateQueries({ queryKey: ['project'] }),
    ]),
  )
}
