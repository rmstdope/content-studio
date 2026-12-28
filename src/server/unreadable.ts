/**
 * A change refused because a file may not be read says which: the answers that would otherwise say
 * only that the thing is not there, or give no reason (as-xiai).
 */
import { dirname, relative } from 'node:path'
import { resolveInRoot } from '../core/paths'
import { assertReadable } from '../services/files'
import { readFailure } from '../services/opening'
import { openProject } from '../services/workspace'
import { partPathFor, type Problem, type Project } from '../core/project'
import { isUnreadMessage } from '../core/failure'

/** The first problem anywhere in `value` that says a file may not be read, or null. */
function unreadableIn(value: unknown): Problem | null {
  if (!value || typeof value !== 'object') return null
  const { file, message } = value as Partial<Problem>
  if (typeof file === 'string' && typeof message === 'string' && isUnreadMessage(message)) {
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
 * The game's lists that a route under `/api/<area>/<id>` looks things up in, as the project names
 * them: the only files that may be why it found nothing.
 */
function listsOf(project: Project, pathname: string): string[] {
  const [, , area, id] = pathname.split('/')
  const parts = project.parts.map((part) => part.id)
  const each = (template: string | undefined, ids = parts) =>
    template ? ids.map((part) => partPathFor(template, part)) : []
  const dialogs = (ids?: string[]) =>
    project.languages.flatMap((language) =>
      each(project.narration?.from.part, ids).map((path) => partPathFor(path, '', language)),
    )
  if (area === 'music') {
    const { part, shared } = project.music?.from ?? {}
    return [...each(part), ...(shared ? [shared] : [])]
  }
  if (area === 'images' || area === 'image-acts') {
    const { part, lists = [] } = project.images?.from ?? {}
    return [...each(part), ...lists.map((list) => list.file)]
  }
  if (area === 'effects') return project.effects ? [project.effects.from.shared] : []
  if (area === 'scenes') return each(project.scenes?.from.part, [id!])
  if (area === 'parts') return dialogs([id!])
  if (area === 'characters' || area === 'auditions') return dialogs()
  return []
}

/** The failure to read the first of the route's lists that may not be read, or null. */
async function unreadList(projectFile: string, pathname: string) {
  const opened = await openProject(projectFile)
  if (!opened.ok) return null
  const root = dirname(projectFile)
  for (const list of listsOf(opened.project, pathname)) {
    try {
      await assertReadable(resolveInRoot(root, list))
    } catch (error) {
      return readFailure(error, root)
    }
  }
  return null
}

/** The areas whose pages show a refusal's line alone, so one with problems only needs a line. */
const TAKE_AREAS = /^\/api\/(music|images|effects)\//

/**
 * `response` to a change at `url`, said by name where a file that may not be read is why: a "not
 * found" while a list the route depends on cannot be read is that list's failure (500, as any read
 * that failed), and a take's refusal that names a file with problems but gives no line of its own
 * is given one.
 */
export async function nameUnreadable(
  projectFile: string,
  url: string,
  response: Response,
): Promise<Response> {
  const { pathname } = new URL(url)
  if (response.status === 404) {
    const error = await unreadList(projectFile, pathname)
    return error ? Response.json({ error }, { status: 500 }) : response
  }
  if (response.status !== 409 || !TAKE_AREAS.test(pathname)) return response
  const body = (await response
    .clone()
    .json()
    .catch(() => null)) as { ok?: unknown; message?: unknown; problems?: unknown } | null
  if (body?.ok !== false || body.message !== undefined) return response
  const found = unreadableIn(body.problems)
  if (!found) return response
  const message = `${inProject(projectFile, found.file)}: ${found.message}.`
  return Response.json({ ...body, message }, { status: 409 })
}
