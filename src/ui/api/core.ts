import {
  useIsMutating,
  useMutation,
  useMutationState,
  useQuery,
  useQueryClient,
  type Mutation,
  type MutationState,
  type QueryClient,
  type UseMutationOptions,
} from '@tanstack/react-query'
import type { ImageMakingSummary } from '../../core/imageTakes'
import { type Figures } from '../../core/takeTimes'
import { useEffect, useRef } from 'react'
import { StudioStopped } from '../studioStopped'

/**
 * Calls `clear`, while `shown` holds what puts a "not running" line on the page, when a later
 * action reaches the studio (the line is stale) or is refused too (that action's own line is the
 * one to show, unless it is marked `meta.silent`, having none). `shown` is null while there is no such line. A later action is any mutation that
 * had not ended when the line appeared.
 */
export function useClearedByNextAction(shown: unknown, clear: () => void) {
  const client = useQueryClient()
  const latest = useRef(clear)
  latest.current = clear
  useEffect(() => {
    if (!shown) return
    const cache = client.getMutationCache()
    const ended = new Set<Mutation<unknown, Error, unknown, unknown>>(
      cache.getAll().filter((m) => m.state.status === 'success' || m.state.status === 'error'),
    )
    return cache.subscribe((event) => {
      if (event.type !== 'updated' || ended.has(event.mutation)) return
      const { action } = event
      if (
        action.type === 'success' ||
        (action.type === 'error' &&
          !(action.error instanceof StudioStopped && event.mutation.meta?.silent))
      )
        latest.current()
    })
  }, [shown, client])
}

/**
 * `useMutation` for an action whose "not running" line is read from its `error`: the next action
 * that reaches the studio, or is refused, resets it.
 */
export function useStudioMutation<TData = unknown, TVariables = void, TContext = unknown>(
  options: UseMutationOptions<TData, Error, TVariables, TContext>,
) {
  const mutation = useMutation(options)
  useClearedByNextAction(
    mutation.error instanceof StudioStopped ? mutation.error : null,
    mutation.reset,
  )
  return mutation
}

/**
 * `fetch` to the studio, which every request of the page goes through: one that reaches no studio
 * (`fetch` rejects with a TypeError) throws `StudioStopped`, not the browser's words.
 */
export async function fetchStudio(path: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(path, init)
  } catch (error) {
    if (!(error instanceof TypeError)) throw error
    throw new StudioStopped()
  }
}

/** Reads a JSON answer of the studio's API, throwing when the answer is not a success. */
export async function getJson<T>(path: string): Promise<T> {
  const response = await fetchStudio(path)
  if (!response.ok) throw new Error(`${path} answered ${response.status}`)
  return (await response.json()) as T
}

/** POSTs to `path`. A 409 is an answer (the request was refused for a reason given in the body). */
export async function postJson<T>(path: string): Promise<T> {
  const response = await fetchStudio(path, { method: 'POST' })
  if (!response.ok && response.status !== 409)
    throw new Error(`${path} answered ${response.status}`)
  return (await response.json()) as T
}

/**
 * A refresh command run from the page: `start` posts to `url`, `pending` says whether it runs,
 * `outcome` is the last one's result until dismissed. The state lives in the mutation cache under
 * `mutationKey`, so leaving the page and coming back during a refresh still shows it running.
 * `reload` loads again what the refresh may have changed.
 */
export function useRefreshRun<R>(
  mutationKey: string[],
  url: string,
  reload: (client: QueryClient) => Promise<unknown>,
) {
  const client = useQueryClient()
  const mutation = useMutation({
    mutationKey,
    scope: { id: `refresh\0${mutationKey.join('\0')}` },
    mutationFn: async () => {
      const response = await fetchStudio(url, { method: 'POST' })
      if (!response.ok && response.status !== 409) {
        throw new Error(`refreshing answered ${response.status}`)
      }
      return (await response.json()) as R
    },
    onSettled: () => reload(client),
  })
  const pending = useIsMutating({ mutationKey }) > 0
  const last = useMutationState({
    filters: { mutationKey },
    select: (m) => m.state as MutationState<R, Error>,
  }).at(-1)
  const settled = last && last.status !== 'pending' && last.status !== 'idle'
  return {
    start: () => mutation.mutate(),
    pending,
    outcome: settled ? { result: last.data ?? null, error: last.error?.message ?? null } : null,
    // Closing forgets the finished refreshes, so the outcome does not come back on a later visit.
    dismiss: () => {
      const cache = client.getMutationCache()
      for (const done of cache.findAll({ mutationKey })) {
        if (done.state.status !== 'pending') cache.remove(done)
      }
    },
  }
}

/**
 * Close: reads already under way are dropped, the summary goes at once, and the studio is told;
 * the query is read again afterwards so a read that raced the Close cannot bring it back.
 */
export function closeKept(client: QueryClient, key: readonly unknown[], path: string) {
  void client.cancelQueries({ queryKey: key }).then(() => {
    client.setQueryData(key, null)
    // A mutation, so that a "not running" line sees that this action reached the studio. It shows
    // no line of its own.
    void client
      .getMutationCache()
      .build(client, {
        mutationFn: () => fetchStudio(path, { method: 'POST' }),
        meta: { silent: true },
      })
      .execute(undefined)
      // A studio that is not running has nothing to close: the read below says what is kept.
      .catch(() => {})
      .finally(() => client.invalidateQueries({ queryKey: key }))
  })
}

/**
 * Keeps a batch query fresh: polled while the press runs or anything is being made, again every
 * few seconds while a finished one shows (a Close in another tab arrives), and read once more
 * when the last take ends. `runningMs` is how often it is read while the press runs.
 */
export function useKeptBatch<T extends { running: boolean }>(
  key: readonly unknown[],
  path: string,
  busy: boolean,
  runningMs = 3000,
): T | null {
  const client = useQueryClient()
  const { data } = useQuery({
    queryKey: key,
    queryFn: () => getJson<T | null>(path),
    refetchInterval: (query) =>
      busy || query.state.data?.running ? runningMs : query.state.data ? 5000 : false,
  })
  // The key is rebuilt on every render; its text is what identifies the query.
  const id = JSON.stringify(key)
  const was = useRef(busy)
  useEffect(() => {
    if (was.current && !busy) void client.invalidateQueries({ queryKey: JSON.parse(id) })
    was.current = busy
  }, [busy, client, id])
  return data ?? null
}

/**
 * The time each image model takes for a take on this computer (a guess until one is timed); read
 * again while takes are being made, so the next menu drawn after a finished take is new.
 */
export function useTakeTimes() {
  const client = useQueryClient()
  return useQuery({
    queryKey: ['image-take-times'],
    queryFn: () => getJson<Figures>('/api/images/take-times'),
    refetchInterval: () =>
      Object.values(
        client.getQueryData<Record<string, ImageMakingSummary>>(['image-making']) ?? {},
      ).some((m) => m.takes > 0)
        ? 3000
        : false,
  })
}

/** A POST to the remake route of an image that answers nothing the page needs, then reloads its patches. */
export function useRemakeChange(imageId: string, what: 'stop' | 'close') {
  const client = useQueryClient()
  return useStudioMutation({
    mutationFn: async () => {
      const response = await fetchStudio(
        `/api/images/${encodeURIComponent(imageId)}/patches/remake/${what}`,
        { method: 'POST' },
      )
      if (!response.ok) throw new Error(`${what} answered ${response.status}`)
    },
    onSettled: () => client.invalidateQueries({ queryKey: ['image-patches', imageId] }),
  })
}

/**
 * Follows what an agent does through the MCP: polls the count of steps it has done every `every`
 * ms (not while the tab is hidden) and, when the count differs from the last one seen, reads every
 * query again, except the Fish credit, which each read charges a call to Fish for and which only
 * spending changes. Returns the function that stops it.
 */
export function followAgentChanges(client: QueryClient, every = 2000): () => void {
  let seen: number | null = null
  const poll = async () => {
    if (globalThis.document?.visibilityState === 'hidden') return
    const { count } = await client
      .fetchQuery({
        queryKey: ['agent-changes'],
        queryFn: () => getJson<{ count: number }>('/api/agent-changes'),
        staleTime: 0,
      })
      .catch(() => ({ count: seen }))
    const before = seen
    seen = count
    if (before !== null && count !== null && before !== count) {
      void client.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'credit' })
    }
  }
  void poll()
  const timer = setInterval(() => void poll(), every)
  return () => clearInterval(timer)
}

/** Keeps every open page current with what an agent does through the MCP; used once, by the app. */
export function useAgentChanges(every = 2000) {
  const client = useQueryClient()
  useEffect(() => followAgentChanges(client, every), [client, every])
}
