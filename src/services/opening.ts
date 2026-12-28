/** Opening a project, telling how far the reading has come (as-4nhv). */
import { dirname, relative } from 'node:path'
import type { OpeningEvent, OpeningFailure } from '../core/opening'
import { loadWorkspace, type LoadResult } from './workspace'
import { isDenied, PERMISSION_DENIED } from '../core/failure'

/**
 * Loads the project as `loadProject` does, telling `emit` the steps it takes and, last, the
 * project; a step that cannot be read ends it with `failed` instead.
 */
export async function openingEvents(
  projectFile: string,
  emit: (event: OpeningEvent<LoadResult>) => void,
  upscalerDir?: string,
): Promise<void> {
  let at: Extract<OpeningEvent, { type: 'at' }> | null = null
  try {
    const loaded = await loadWorkspace(
      projectFile,
      (event) => {
        if (event.type === 'at') at = event
        emit(event)
      },
      upscalerDir,
    )
    const result = loaded.ok ? { ok: true as const, summary: loaded.summary } : loaded
    emit({ type: 'loaded', result })
  } catch (error) {
    const last = at as Extract<OpeningEvent, { type: 'at' }> | null
    // Before the first step there is no row to mark: the request fails as a whole.
    if (!last) throw error
    emit({
      type: 'failed',
      step: last.step,
      ...(last.act !== undefined && { act: last.act }),
      ...readFailure(error, dirname(projectFile)),
    })
  }
}

/** An error as a person reads it: a system error without its code and call, and the file it met. */
export function readFailure(error: unknown, root: string): Pick<OpeningFailure, 'cause' | 'file'> {
  const { message, path, code } = error as NodeJS.ErrnoException
  const words = code ? /^[A-Z]+: (.*?), \w+/.exec(message)?.[1] : undefined
  const cause = isDenied(code) ? PERMISSION_DENIED : (words ?? message)
  return { cause, ...(path && { file: relative(root, path) }) }
}
