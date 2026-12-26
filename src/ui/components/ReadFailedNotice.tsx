import { ProjectReadFailed } from '../api/openingProject'
import { orStudioStopped } from '../studioStopped'

/** A failed read's reason, after the folder or file where the studio gave one. */
export function FileAndReason({ error }: { error: Error }) {
  const file = error instanceof ProjectReadFailed ? error.file : undefined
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
