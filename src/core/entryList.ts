import type { z } from 'zod'
import { problemsFrom, type Problem } from './project'

/** What reading one of the game's lists gave. */
export type ListRead<T> =
  | {
      ok: true
      /** The entries that can be used, in the game's order. */
      entries: T[]
      problems: Problem[]
      /** How many entries were left out for a problem. */
      unreadable: number
      /** Every id the list mentions, readable or not. */
      seenIds: Set<string>
    }
  | { ok: false; problems: Problem[] }

/**
 * The entries of a game list, one by one: an entry with a problem is left out and reported with its
 * place (`[2].seconds`) in `file`, and an id used twice leaves out both entries. A file that is not
 * a list is unreadable as a whole, and is said with `expected`.
 */
export function readListEntries<T extends z.ZodType<{ id: string }>>(
  json: unknown,
  file: string,
  schema: T,
  expected: string,
): ListRead<z.output<T>> {
  if (!Array.isArray(json)) {
    return { ok: false, problems: [{ file, path: '', message: expected }] }
  }
  const problems: Problem[] = []
  const seenIds = new Set<string>()
  const valid: { index: number; entry: z.output<T> }[] = []
  json.forEach((item: unknown, index) => {
    const id = (item as { id?: unknown } | null)?.id
    if (typeof id === 'string') seenIds.add(id)
    const parsed = schema.safeParse(item)
    if (parsed.success) return void valid.push({ index, entry: parsed.data })
    for (const problem of problemsFrom(file, parsed.error)) {
      const path = problem.path ? `[${index}].${problem.path}` : `[${index}]`
      problems.push({ ...problem, path })
    }
  })
  // An id is used twice however its other copy fares: a copy with a problem counts too.
  const counts = new Map<string, number>()
  json.forEach((item: unknown) => {
    const id = (item as { id?: unknown } | null)?.id
    if (typeof id === 'string') counts.set(id, (counts.get(id) ?? 0) + 1)
  })
  const twice = valid.filter(({ entry }) => counts.get(entry.id)! > 1)
  for (const { index, entry } of twice) {
    problems.push({ file, path: `[${index}].id`, message: `"${entry.id}" is used twice` })
  }
  const entries = valid.filter(({ entry }) => counts.get(entry.id) === 1).map((v) => v.entry)
  problems.sort((a, b) => entryIndex(a.path) - entryIndex(b.path))
  return { ok: true, entries, problems, unreadable: json.length - entries.length, seenIds }
}

/** The entry number a problem's path starts with. */
function entryIndex(path: string): number {
  return Number(/^\[(\d+)\]/.exec(path)?.[1] ?? -1)
}
