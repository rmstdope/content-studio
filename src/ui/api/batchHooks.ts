import { useQueryClient } from '@tanstack/react-query'
import { orStudioStopped, StudioStopped } from '../studioStopped'
import { closeKept, useKeptBatch, useStudioMutation } from './core'
import { sendTake, type TakeAction } from './takeHooks'

/** Where a medium keeps Make all: its address, the queries it makes stale and how often it is read. */
export type MakeAllMedium = {
  /** The address before `/make-all`: `/api/effects`, or one list's or act's. */
  base: string
  /** The query holding the latest press. */
  batchKey: readonly unknown[]
  /** The query holding what is being made. */
  makingKey: readonly unknown[]
  /** The last part of Stop all's address, as `makeAllRoutes` declares it. */
  stop: 'stop' | 'stop-all'
  /**
   * Statuses of Stop all that still carry an answer (the effects' refusal); others throw. Make all
   * also takes a 409, the studio's refusal with its reason.
   */
  tolerated: readonly number[]
  /** Queries besides the making and the batch that a press or a stop changes. */
  alsoStale?: readonly (readonly unknown[])[]
  /** How often the batch is read while it runs (default 3000). */
  runningMs?: number
}

/** The requests of Make all and Stop all, written once; they match `makeAllRoutes` on the server. */
export function makeAllActions(stop: MakeAllMedium['stop'], tolerated: readonly number[]) {
  return {
    make: {
      what: 'asking for takes',
      request: (body?: unknown) => ({
        method: 'POST',
        path: '/make-all',
        ...(body !== undefined && { body }),
      }),
      tolerated: [...new Set([...tolerated, 409])],
    },
    stop: {
      what: 'stopping the takes',
      request: () => ({ method: 'POST', path: `/${stop}` }),
      tolerated,
    },
  } satisfies Record<string, TakeAction<never>>
}

/** What a press or a stop makes stale: the project when listed, what is being made, the batch. */
const staleKeys = (medium: MakeAllMedium) => [
  medium.makingKey,
  medium.batchKey,
  ...(medium.alsoStale ?? []),
]

/**
 * The latest press of Make all, or null, and `close`, which clears it for every tab. `busy` says
 * that takes are being made.
 */
export function useBatch<T extends { running: boolean }>(medium: MakeAllMedium, busy: boolean) {
  const client = useQueryClient()
  const batch = useKeptBatch<T>(medium.batchKey, `${medium.base}/batch`, busy, medium.runningMs)
  return {
    batch,
    close: () => closeKept(client, medium.batchKey, `${medium.base}/batch/close`),
  }
}

/** A press the studio refused, carrying the reason it gave as its message. */
export class MakeAllRefused extends Error {}

/**
 * The red line when a press of Make takes started nothing: the studio's reason when it refused
 * (a `MakeAllRefused`, or the reason itself), that the studio is not running when the press reached
 * none, else that the takes could not be started.
 */
export function notStartedLine(reason: unknown): string {
  if (reason instanceof MakeAllRefused || reason instanceof StudioStopped) return reason.message
  if (typeof reason === 'string') return reason
  return orStudioStopped(reason, 'The takes could not be started. Nothing was made; try again.')
}

/** The red line when Stop all failed: that the studio is not running, or that the takes go on. */
export function stopFailedLine(error: unknown): string {
  return orStudioStopped(
    error,
    'The takes could not be stopped. They are still being made; try again.',
  )
}

/** Throws a refusal (`ok: false`) that gives its reason as a `MakeAllRefused`. */
function throwRefusal(answer: unknown) {
  if (typeof answer !== 'object' || answer === null || !('ok' in answer) || answer.ok !== false)
    return
  if ('message' in answer && typeof answer.message === 'string')
    throw new MakeAllRefused(answer.message)
}

/**
 * Make all, then what it changes is read again. A refusal with a reason throws (`notStartedLine` reads
 * it); `check` may throw on another answer that made nothing;
 * what is being made is read before the mutation settles so the page never shows a gap.
 */
export function useMakeAllRequest<V, R>(
  medium: MakeAllMedium,
  bodyOf: (value: V) => unknown,
  check: (answer: R) => void = () => undefined,
) {
  const client = useQueryClient()
  const { make } = makeAllActions(medium.stop, medium.tolerated)
  return useStudioMutation({
    mutationFn: async (value: V) => {
      const answer = await sendTake<unknown, R>(medium.base, make, bodyOf(value))
      throwRefusal(answer)
      check(answer)
      await client.refetchQueries({ queryKey: medium.makingKey })
      return answer
    },
    onSettled: () =>
      Promise.all(staleKeys(medium).map((queryKey) => client.invalidateQueries({ queryKey }))),
  })
}

/** Stop all, then what it changes is read again. */
export function useStopAllRequest<R>(medium: MakeAllMedium) {
  const client = useQueryClient()
  const { stop } = makeAllActions(medium.stop, medium.tolerated)
  return useStudioMutation({
    mutationFn: () => sendTake<void, R>(medium.base, stop, undefined),
    onSettled: () =>
      Promise.all(staleKeys(medium).map((queryKey) => client.invalidateQueries({ queryKey }))),
  })
}
