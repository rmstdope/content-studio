/**
 * A change refused because a file may not be read says which: the answers that would otherwise say
 * only that the thing is not there, or give no reason (as-xiai).
 */
import { dirname, relative } from 'node:path'
import { UNREAD } from '../services/files'
import { loadProject } from '../services/workspace'
import type { Problem } from '../core/project'

/** The first problem anywhere in `value` that says a file may not be read, or null. */
function unreadableIn(value: unknown): Problem | null {
  if (!value || typeof value !== 'object') return null
  const { file, message } = value as Partial<Problem>
  if (typeof file === 'string' && typeof message === 'string' && message.startsWith(UNREAD)) {
    return value as Problem
  }
  for (const inner of Object.values(value)) {
    const found = unreadableIn(inner)
    if (found) return found
  }
  return null
}

/** A problem's file as the project names it. */
const inProject = (projectFile: string, file: string) =>
  file.startsWith('/') ? relative(dirname(projectFile), file) : file

/**
 * `response` to a change, said by name where a file that may not be read is why: a "not found"
 * while one of the project's lists cannot be read is that list's failure (500, as any read that
 * failed), and a refusal that names a file with problems but gives no line of its own is given one.
 */
export async function nameUnreadable(projectFile: string, response: Response): Promise<Response> {
  if (response.status === 404) {
    const loaded = await loadProject(projectFile)
    const found = loaded.ok ? unreadableIn(loaded.summary) : null
    if (!found) return response
    const cause = /\((EACCES|EPERM)\)/.test(found.message) ? 'permission denied' : found.message
    return Response.json(
      { error: { cause, file: inProject(projectFile, found.file) } },
      { status: 500 },
    )
  }
  if (response.status !== 409) return response
  const body = (await response
    .clone()
    .json()
    .catch(() => null)) as { ok?: unknown; message?: unknown; problems?: unknown } | null
  if (body?.ok !== false || body.message !== undefined) return response
  const found = unreadableIn(body.problems)
  if (!found) return response
  const message = `${inProject(projectFile, found.file)} ${found.message}.`
  return Response.json({ ...body, message }, { status: 409 })
}
