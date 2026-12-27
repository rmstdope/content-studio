import { createContext, useContext, useRef, type ReactNode } from 'react'
import { ReadFailed } from '../api/core'
import { orStudioStopped, StudioStopped } from '../studioStopped'

/** The folder or file the open project could not be read for, which its box already names. */
export const ProjectUnreadFile = createContext<string | undefined>(undefined)

/** A failed read's reason, after the folder or file where the studio gave one. */
export function FileAndReason({ error }: { error: Error }) {
  const file = error instanceof ReadFailed ? error.file : undefined
  return (
    <>
      {file && (
        <>
          <code>{file}</code>:{' '}
        </>
      )}
      {error.message}
    </>
  )
}

/**
 * The amber box for a read that failed: `what` could not be read, where and why. With `shown`,
 * what an earlier read gave stays below it; a folder the project's own box names is then left to
 * that box. A stopped studio is its one line, without a box; over what is shown it is said only
 * with `sayStopped`, as the pages that emptied for it do, and not by a panel, whose actions say it.
 */
export function ReadFailedBox({
  what,
  error,
  shown,
  sayStopped = false,
}: {
  what: string
  error: Error
  shown: boolean
  sayStopped?: boolean
}) {
  const projectFile = useContext(ProjectUnreadFile)
  if (error instanceof StudioStopped) {
    return shown && !sayStopped ? null : <p className="adopt-error">{error.message}</p>
  }
  if (shown && error instanceof ReadFailed && error.file && error.file === projectFile) return null
  return (
    <section className="problems read-failed" role="alert">
      <h2>
        {what}
        {shown ? ' again' : ''}
      </h2>
      <p>
        <FileAndReason error={error} />
      </p>
      <p>
        {shown
          ? 'What you see is from the last time it could be read.'
          : 'The studio reads it again when you come back to this window.'}
      </p>
    </section>
  )
}

/** The red line for a read that failed where there is only a little room. */
export function ReadFailedLine({ what, error }: { what: string; error: Error }) {
  return (
    <span className="adopt-error read-failed-line" role="alert">
      {orStudioStopped(
        error,
        <>
          {what}: <FileAndReason error={error} />
        </>,
      )}
    </span>
  )
}

/** What of a query says whether it failed. */
export interface ReadState {
  data: unknown
  error: Error | null
  isFetching: boolean
}

/**
 * Why `query`'s latest read failed, or null. A read with nothing to show is tried again from
 * nothing, which would take its box away and bring it back: the reason is kept until the try ends.
 */
export function useReadError(query: ReadState): Error | null {
  const last = useRef<Error | null>(null)
  if (query.error) last.current = query.error
  else if (!query.isFetching || query.data !== undefined) last.current = null
  return last.current
}

/**
 * The failure among `queries` that one box over several reads of the same thing says, one with
 * nothing to show before any other: why, and whether that read has something from before.
 */
export function useFirstReadError(
  ...queries: ReadState[]
): { error: Error; shown: boolean } | null {
  // Each is followed, so that a query keeps its reason whichever is first.
  const failed = queries.map((query) => ({ query, error: useReadError(query) }))
  // One with nothing to show goes first: the box over what is shown may be left to another's.
  const first =
    failed.find(({ error, query }) => error !== null && query.data === undefined) ??
    failed.find(({ error }) => error !== null)
  return first ? { error: first.error!, shown: first.query.data !== undefined } : null
}

/**
 * What `query` read, drawn by `children`, with the box (or, with `little`, the red line) for a
 * read that failed: above what an earlier read gave, else in its place; `loading` until either.
 */
export function Read<T>({
  query,
  what,
  loading,
  little = false,
  children,
}: {
  query: { data: T | undefined; error: Error | null; isFetching: boolean }
  what: string
  loading: ReactNode
  little?: boolean
  children: (data: T) => ReactNode
}) {
  const error = useReadError(query)
  const { data } = query
  if (data === undefined && !error) return loading
  return (
    <>
      {error &&
        (little ? (
          <ReadFailedLine what={what} error={error} />
        ) : (
          <ReadFailedBox what={what} error={error} shown={data !== undefined} sayStopped />
        ))}
      {data !== undefined && children(data)}
    </>
  )
}

/** In place of an act's lines where a page cannot show them: that, and the folder and why. */
export function LinesUnread({ error }: { error: Error }) {
  return orStudioStopped(
    error,
    <>
      {LINES_UNREAD}: <FileAndReason error={error} />
    </>,
  )
}

/** What is said of lines that could not be read. */
export const LINES_UNREAD = 'The lines could not be read'

/** Says that the latest read of an open project failed, with the folder or file and the reason. */
export function ReadFailedNotice({ error }: { error: Error }) {
  return (
    <section className="problems" role="alert">
      <h2>The project could not be read again</h2>
      <ul>
        <li>
          <FileAndReason error={error} />
        </li>
        <li>What you see is from the last time it could be read.</li>
      </ul>
    </section>
  )
}
