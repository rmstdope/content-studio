/** The first read of the project, which tells how far it has come (as-4nhv). */
import { skipToken, useQuery, type QueryClient } from '@tanstack/react-query'
import { applyOpening, initialOpening, type Opening, type OpeningEvent } from '../../core/opening'
import type { LoadResult } from '../../services/workspace'
import { StudioStopped } from '../studioStopped'
import { fetchStudio } from './core'

/** Where the opening under way is kept, for the checklist to show. */
export const OPENING_KEY = ['opening'] as const

/** A step of the opening that could not be loaded; the opening kept says which and why. */
export class OpeningFailed extends Error {}

/** A read of an open project that the studio answered with a failure: where and why. */
export class ProjectReadFailed extends Error {
  constructor(
    message: string,
    readonly file?: string,
  ) {
    super(message)
  }
}

/** Reads the project again, once it is open. */
export function readProject(): Promise<LoadResult> {
  return readOrSayWhy<LoadResult>('/api/project')
}

/** Reads `path`, throwing `ProjectReadFailed` with the studio's cause and file where it gives them. */
export async function readOrSayWhy<T>(path: string): Promise<T> {
  const response = await fetchStudio(path)
  if (response.ok) return (await response.json()) as T
  return throwReadFailed(path, response)
}

/** Throws `ProjectReadFailed` for a failed answer, with the studio's cause and file where it gives them. */
export async function throwReadFailed(path: string, response: Response): Promise<never> {
  const body = (await response.json().catch(() => null)) as {
    error?: { cause?: unknown; file?: unknown }
  } | null
  const { cause, file } = body?.error ?? {}
  if (typeof cause !== 'string') {
    throw new ProjectReadFailed(`${path} answered ${response.status}`)
  }
  throw new ProjectReadFailed(cause, typeof file === 'string' ? file : undefined)
}

/** Whether a failed read is tried again: once, but a failed step of the opening waits for Try again. */
export function retryRead(failures: number, error: Error): boolean {
  return !(error instanceof OpeningFailed) && failures < 1
}

/** Reads the project from the start, keeping each step it reports under `OPENING_KEY`. */
export async function readOpening(client: QueryClient): Promise<LoadResult> {
  let opening = initialOpening()
  client.setQueryData<Opening>(OPENING_KEY, opening)
  const response = await fetchStudio('/api/project/opening')
  if (!response.ok) throw new Error(`/api/project/opening answered ${response.status}`)
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader()
  let rest = ''
  for (;;) {
    // An answer that breaks, or ends before the project, is a studio that stopped.
    const { done, value } = await reader.read().catch(() => {
      throw new StudioStopped()
    })
    if (done) throw new StudioStopped()
    const lines = (rest + value).split('\n')
    rest = lines.pop()!
    for (const line of lines) {
      const event = JSON.parse(line) as OpeningEvent<LoadResult>
      if (event.type === 'loaded') return event.result
      opening = applyOpening(opening, event, Date.now())
      client.setQueryData<Opening>(OPENING_KEY, opening)
      if (event.type === 'failed') throw new OpeningFailed(event.cause)
    }
  }
}

/** The opening under way, or the one that failed. */
export function useOpening(): Opening {
  const { data } = useQuery<Opening>({ queryKey: OPENING_KEY, queryFn: skipToken })
  return data ?? initialOpening()
}
