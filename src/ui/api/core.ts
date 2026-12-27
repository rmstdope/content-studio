import {
  useIsMutating,
  useMutation,
  useMutationState,
  useQuery,
  useQueryClient,
  type MutationState,
  type QueryClient,
  type UseMutationOptions,
} from '@tanstack/react-query'
import type { ImageMakingSummary } from '../../core/imageTakes'
import type { EffectResult } from '../../services/settingsEdit'
import type { SettingsAnswer } from '../../services/settingsView'
import { type Figures } from '../../core/takeTimes'
import { useEffect, useRef } from 'react'
import {
  ActionFailed,
  STUDIO_STOPPED,
  studioAction,
  StudioStopped,
  useClearedByNextAction,
  useGoneAfterNextAction,
} from '../studioStopped'

/**
 * `useMutation` for every action of the page: its "not running" error is gone once a later action
 * reaches the studio, or is refused too.
 */
export function useStudioMutation<TData = unknown, TVariables = void, TContext = unknown>(
  options: UseMutationOptions<TData, Error, TVariables, TContext>,
) {
  const mutation = useMutation(options)
  const gone = useGoneAfterNextAction(
    mutation.error instanceof StudioStopped ? mutation.error : null,
  )
  return gone ? ({ ...mutation, error: null, isError: false } as typeof mutation) : mutation
}

/**
 * Throws `ActionFailed` when a failed action's answer names a file: a refused write's own sentence,
 * or the file and why. An answer that names none is left to the caller.
 */
async function throwActionFailed(response: Response): Promise<void> {
  const body = (await response
    .clone()
    .json()
    .catch(() => null)) as { error?: string | { cause?: unknown; file?: unknown } } | null
  if (typeof body?.error === 'string') throw new ActionFailed(body.error)
  const { cause, file } = body?.error ?? {}
  if (typeof cause === 'string' && typeof file === 'string') {
    throw new ActionFailed(`${file}: ${cause}`)
  }
}

/**
 * `fetch` to the studio, which every request of the page goes through: one that reaches no studio
 * (`fetch` rejects with a TypeError) throws `StudioStopped`, not the browser's words.
 */
export async function fetchStudio(
  path: string,
  init?: RequestInit,
  { silent = false }: { silent?: boolean } = {},
): Promise<Response> {
  // A read is no action of the person's: it neither clears a "not running" line nor stands for one.
  const action = (init?.method ?? 'GET') !== 'GET'
  try {
    const response = await fetch(path, init)
    if (action) studioAction()
    if (action && response.status === 500) await throwActionFailed(response)
    return response
  } catch (error) {
    if (!(error instanceof TypeError)) throw error
    // A silent request shows no line of its own, so it leaves an earlier one standing.
    if (action && !silent) studioAction()
    throw new StudioStopped()
  }
}

/** What is said of a failed read the studio gave no reason for. */
export const NO_REASON = 'The studio gave no reason. The terminal it runs in may say more.'

/** A read the studio answered with a failure: why, and the folder or file where it gives one. */
export class ReadFailed extends Error {
  constructor(
    message: string,
    readonly file?: string,
  ) {
    super(message)
  }
}

/** Throws `ReadFailed` for a failed answer, with the studio's cause and file where it gives them. */
export async function throwReadFailed(response: Response): Promise<never> {
  const body = (await response.json().catch(() => null)) as {
    error?: string | { cause?: unknown; file?: unknown }
  } | null
  // A refused write says which file and why in a sentence of its own.
  if (typeof body?.error === 'string') throw new ReadFailed(body.error)
  const { cause, file } = body?.error ?? {}
  if (typeof cause !== 'string') throw new ReadFailed(NO_REASON)
  throw new ReadFailed(cause, typeof file === 'string' ? file : undefined)
}

/**
 * Reads a JSON answer of the studio's API, the one place a failed read is read. A 409 is an answer
 * (the reason it cannot be given is in the body); any other failure throws `ReadFailed`.
 */
export async function getJson<T>(path: string): Promise<T> {
  const response = await fetchStudio(path)
  if (!response.ok && response.status !== 409) return throwReadFailed(response)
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
  // Closing forgets the finished refreshes, so the outcome does not come back on a later visit.
  const dismiss = () => {
    const cache = client.getMutationCache()
    for (const done of cache.findAll({ mutationKey })) {
      if (done.state.status !== 'pending') cache.remove(done)
    }
  }
  useClearedByNextAction(
    settled && last.error?.message === STUDIO_STOPPED ? last.error : null,
    dismiss,
  )
  return {
    start: () => mutation.mutate(),
    pending,
    outcome: settled ? { result: last.data ?? null, error: last.error?.message ?? null } : null,
    dismiss,
  }
}

/**
 * Close: reads already under way are dropped, the summary goes at once, and the studio is told;
 * the query is read again afterwards so a read that raced the Close cannot bring it back.
 */
export function closeKept(client: QueryClient, key: readonly unknown[], path: string) {
  void client.cancelQueries({ queryKey: key }).then(() => {
    client.setQueryData(key, null)
    void fetchStudio(path, { method: 'POST' }, { silent: true })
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

/** The project file as written with its schema, read again each time the Settings page opens. */
export function useSettings() {
  return useQuery({
    queryKey: ['settings'],
    queryFn: () => getJson<SettingsAnswer>('/api/settings'),
    gcTime: 0,
  })
}

/**
 * What saving `value` at `key` would affect, asked while `enabled`: counted afresh each time, since
 * the clips it counts change under it.
 */
export function useSettingEffect(key: string, value: unknown, enabled: boolean) {
  const json = JSON.stringify(value)
  return useQuery({
    queryKey: ['settings-effect', key, json],
    queryFn: async () => {
      const query = new URLSearchParams({ key, value: json })
      return getJson<EffectResult>(`/api/settings/effect?${query}`)
    },
    enabled,
    gcTime: 0,
    retry: false,
  })
}

/**
 * Saves one setting. The page's file is read again before the save is done, so the row shows the
 * new value at once; everything else the setting may change is read again after.
 */
export function useSaveSetting() {
  const client = useQueryClient()
  return useStudioMutation({
    mutationFn: async (change: { key: string; value: unknown; was: unknown }) => {
      const response = await fetchStudio('/api/settings', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(change),
      })
      if (!response.ok && response.status !== 409) {
        throw new Error(`saving answered ${response.status}`)
      }
      return (await response.json()) as EffectResult
    },
    onSettled: async () => {
      await client.invalidateQueries({ queryKey: ['settings'] })
      void client.invalidateQueries({
        predicate: ({ queryKey: [first] }) =>
          first !== 'settings' && first !== 'settings-effect' && first !== 'credit',
      })
    },
  })
}
