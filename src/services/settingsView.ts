import { projectJsonSchema } from '../core/projectSchema'
import type { SchemaNode } from '../core/settingsPage'
import { readJson } from './files'

/** What the Settings page is sent: the project file and its schema, or why it cannot be read. */
export type SettingsAnswer =
  { ok: true; file: unknown; schema: SchemaNode } | { ok: false; reason: string }

/**
 * The project file as written (an unknown key kept, no default filled in) and the schema the
 * studio reads it by. Reads only.
 */
export async function settingsView(projectFile: string): Promise<SettingsAnswer> {
  const json = await readJson(projectFile)
  if (json.status === 'missing') return { ok: false, reason: 'the file is gone' }
  if (json.status === 'invalid') return { ok: false, reason: json.message }
  return { ok: true, file: json.value, schema: JSON.parse(projectJsonSchema()) as SchemaNode }
}
