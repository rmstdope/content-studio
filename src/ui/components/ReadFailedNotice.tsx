import { createContext, useContext } from 'react'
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
 * that box. A stopped studio is its one line, without a box.
 */
export function ReadFailedBox({
  what,
  error,
  shown,
}: {
  what: string
  error: Error
  shown: boolean
}) {
  const projectFile = useContext(ProjectUnreadFile)
  if (error instanceof StudioStopped) return <p className="adopt-error">{error.message}</p>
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
