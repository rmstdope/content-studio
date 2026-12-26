import { ProjectReadFailed } from '../api/openingProject'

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
