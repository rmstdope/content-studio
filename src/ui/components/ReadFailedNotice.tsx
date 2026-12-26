import { ProjectReadFailed } from '../api/openingProject'

/** Says that the latest read of an open project failed, with the folder or file and the reason. */
export function ReadFailedNotice({ error }: { error: Error }) {
  const file = error instanceof ProjectReadFailed ? error.file : undefined
  return (
    <section className="problems" role="alert">
      <h2>The project could not be read again</h2>
      <ul>
        <li>
          {file && (
            <>
              <code>{file}</code>:{' '}
            </>
          )}
          {error.message}
        </li>
        <li>What you see is from the last time it could be read.</li>
      </ul>
    </section>
  )
}
