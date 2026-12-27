import { useQueryClient } from '@tanstack/react-query'
import type { Fades } from '../../core/fades'
import { fetchStudio, useStudioMutation } from './core'

/** How often a takes view is read again while it says it is busy. */
const TAKES_POLL_MS = 1000

/**
 * The one rule for when a takes query of any medium asks again: while its view says `busy` (never
 * for a project failure, or before the first read). The service decides what busy covers.
 */
export function takesPoll(query: {
  state: { data: { busy: boolean } | { ok: false } | undefined }
}): number | false {
  const view = query.state.data
  return view && 'busy' in view && view.busy ? TAKES_POLL_MS : false
}

/** One request to a medium's take routes: its path is relative to the address of the track, effect or image. */
type TakeRequest = { method: string; path: string; body?: unknown }

/** What one take action sends, what its failure says, and the statuses that still carry an answer. */
export type TakeAction<V> = {
  what: string
  request: (value: V) => TakeRequest
  tolerated: readonly number[]
}

/**
 * The requests of the take actions every medium with takes has, written once. Paths are relative
 * to the address of one track, effect or image (`/api/effects/<id>`) and match `takeRoutes` and `takeListRoutes` on the server.
 */
export function takeActions() {
  const post = (path: string, body?: unknown): TakeRequest => ({
    method: 'POST',
    path,
    ...(body !== undefined && { body }),
  })
  const refusable = [409] as const
  return {
    make: {
      what: 'asking for takes',
      request: (body: unknown) => post('/takes', body),
      tolerated: refusable,
    },
    stop: { what: 'stopping the takes', request: () => post('/stop'), tolerated: [] },
    choose: {
      what: 'choosing the take',
      request: (name: string) => post('/choose', { file: name }),
      tolerated: refusable,
    },
    fades: {
      what: 'saving the fades',
      request: ({ file: name, fades }: { file: string; fades: Fades | null }): TakeRequest => ({
        method: fades ? 'PUT' : 'DELETE',
        path: `/takes/${encodeURIComponent(name)}/fades`,
        ...(fades && { body: fades }),
      }),
      tolerated: refusable,
    },
    level: {
      what: 'saving the level',
      request: (body: { file: string; level: number }): TakeRequest => ({
        method: 'PUT',
        path: `/takes/${encodeURIComponent(body.file)}/level`,
        body: { level: body.level },
      }),
      tolerated: refusable,
    },
    trim: {
      what: 'trimming the take',
      request: (body: { file: string; undo: boolean }) => post('/trim', body),
      tolerated: refusable,
    },
    drop: {
      what: 'dropping the take',
      request: (name: string): TakeRequest => ({
        method: 'DELETE',
        path: `/takes/${encodeURIComponent(name)}`,
      }),
      tolerated: refusable,
    },
    unchoose: {
      what: 'un-choosing the take',
      request: () => post('/unchoose'),
      tolerated: refusable,
    },
    accept: {
      what: 'accepting the change',
      request: () => post('/accept'),
      tolerated: refusable,
    },
  } satisfies Record<string, TakeAction<never>>
}

/** Where a medium keeps its takes' queries: the takes of one track, effect or image, and what is being made. */
export type TakeMedium = {
  /** The address of one track, effect or image, given its id. */
  base: (id: string) => string
  takesKey: string
  makingKey: string
  /** Other queries that lie on the takes (images' patches and fine-tunes), given the id. */
  alsoStale?: (id: string) => unknown[][]
}

/**
 * Sends one take action to the track, effect or image at `base`; a status not tolerated is an error,
 * and a request that reaches no studio is a `StudioStopped`.
 */
export async function sendTake<V, R>(base: string, action: TakeAction<V>, value: V): Promise<R> {
  const { method, path, body } = action.request(value)
  const response = await fetchStudio(`${base}${path}`, {
    method,
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!response.ok && !action.tolerated.includes(response.status)) {
    throw new Error(`${action.what} answered ${response.status}`)
  }
  return (await response.json()) as R
}

/** The queries a take action makes stale: the project, the track, effect or image's takes, what is being made. */
export const takeQueryKeys = (medium: TakeMedium, id: string): unknown[][] => [
  ['project'],
  [medium.takesKey, id],
  [medium.makingKey],
  ...(medium.alsoStale?.(id) ?? []),
]

/**
 * One change to a track, effect or image's takes, then its takes, the project (whose pages show the
 * status) and what is being made are read again, so a block never shows the old state.
 */
export function useTakeAction<V, R>(
  medium: TakeMedium,
  id: string,
  action: (actions: ReturnType<typeof takeActions>) => TakeAction<V>,
) {
  const client = useQueryClient()
  const chosen = action(takeActions())
  return useStudioMutation({
    mutationFn: (value: V) => sendTake<V, R>(medium.base(id), chosen, value),
    onSettled: () =>
      Promise.all(
        takeQueryKeys(medium, id).map((queryKey) => client.invalidateQueries({ queryKey })),
      ),
  })
}
