/**
 * What the Settings page shows: every setting of the project file, built by walking the file's
 * JSON Schema beside the file as written, so a setting added to the schema appears by itself.
 */

/** The parts of a JSON Schema node the page reads. */
export interface SchemaNode {
  type?: string
  title?: string
  description?: string
  default?: unknown
  properties?: Record<string, SchemaNode>
  items?: SchemaNode
  enum?: unknown[]
  const?: unknown
  anyOf?: SchemaNode[]
  minimum?: number
  maximum?: number
  exclusiveMinimum?: number
  exclusiveMaximum?: number
  /** Set on a command line, which is shown across the whole card. */
  contentMediaType?: string
}

/** One line of the box under a setting's name. */
export interface ValueLine {
  label?: string
  text: string
  /** Keys of a list's item that the schema does not know, each with its value. */
  unknown?: string[]
}

/** A setting's value: short enough for the right of its row, or lines in a box across the card. */
export type SettingValue =
  { kind: 'short'; text: string } | { kind: 'box'; lines: ValueLine[]; count?: string }

/** One setting: one row of a card. */
export interface Setting {
  /** Where it sits in the file, such as `narration.output.bitrate`. */
  key: string
  name: string
  description?: string
  /** False for a setting of the file that the schema does not know. */
  known: boolean
  /** False for a setting the file leaves out, whose value is then the default. */
  inFile: boolean
  /** Set on a left-out setting that has no default, so it is not tagged Default. */
  untagged?: true
  value: SettingValue
  /** What the line under the value says, its parts to be joined. */
  meta: string[]
  /** The values it can take, where the schema lists two or more. */
  choices?: { text: string; chosen: boolean }[]
}

/** The settings under one heading of a card; a card's own settings have no heading. */
export interface SettingsGroup {
  heading: string[]
  settings: Setting[]
}

/** One card of the page. */
export interface SettingsSection {
  id: string
  title: string
  note?: string
  groups: SettingsGroup[]
}

/** The longest text that still sits at the right of its row. */
const SHORT = 40

type Json = Record<string, unknown>

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** Whether the schema names `name`: its own key, not one every object inherits. */
const has = (properties: object | undefined, name: string): boolean =>
  Object.hasOwn(properties ?? {}, name)

/** A value as JSON on one line, spaced so that it can wrap. */
function spaced(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(spaced).join(', ')}]`
  if (!isObject(value)) return JSON.stringify(value)
  const entries = Object.entries(value).map(([k, v]) => `${JSON.stringify(k)}: ${spaced(v)}`)
  return entries.length ? `{ ${entries.join(', ')} }` : '{}'
}

/** True for a value that says nothing: absent, null, or an empty text, list or table. */
const isNone = (value: unknown): boolean =>
  value === undefined ||
  value === null ||
  value === '' ||
  (Array.isArray(value) && value.length === 0) ||
  (isObject(value) && Object.keys(value).length === 0)

/** A value in words: groups of words that sound the same as `a = b · c = d`. */
export function words(value: unknown): string {
  if (isNone(value)) return 'none'
  if (typeof value === 'string') return value
  if (!Array.isArray(value)) return spaced(value)
  if (value.every(Array.isArray)) return value.map((group) => group.join(' = ')).join(' · ')
  return value.map(words).join(', ')
}

/** One item of a list of objects: the first field its label, the others its text. */
function itemLine(item: unknown, schema: SchemaNode): ValueLine {
  if (!isObject(item)) return { text: words(item) }
  const fields = Object.keys(schema.properties ?? {})
  const [first, ...rest] = fields
    .filter((field) => field in item)
    .map((field) => words(item[field]))
  const unknown = Object.entries(item)
    .filter(([field]) => !fields.includes(field))
    .map(([field, value]) => `${field}: ${spaced(value)}`)
  return {
    ...(rest.length ? { label: first, text: rest.join(' · ') } : { text: first ?? '' }),
    ...(unknown.length && { unknown }),
  }
}

/** A known setting's value as the page shows it; `name` is what a list of its items counts. */
function shownValue(value: unknown, schema: SchemaNode, name: string): SettingValue {
  if (isNone(value)) return { kind: 'short', text: 'none' }
  if (Array.isArray(value)) {
    const items = schema.items
    if (items?.properties) {
      const noun = value.length === 1 ? name.replace(/s$/, '') : name
      return {
        kind: 'box',
        lines: value.map((item) => itemLine(item, items)),
        count: `${value.length} ${noun}`,
      }
    }
    const lines = value.map((item) => ({ text: words(item) }))
    const only = lines.length === 1 ? lines[0]!.text : null
    return only !== null && only.length <= SHORT
      ? { kind: 'short', text: only }
      : { kind: 'box', lines }
  }
  if (isObject(value)) {
    return {
      kind: 'box',
      lines: Object.entries(value).map(([label, entry]) => ({ label, text: words(entry) })),
    }
  }
  const text = String(value)
  return schema.contentMediaType || text.length > SHORT
    ? { kind: 'box', lines: [{ text }] }
    : { kind: 'short', text }
}

/** What a number may be, in words; the limits a whole number has anyway are not worth saying. */
export function numberRange(schema: SchemaNode): string | null {
  const node =
    schema.anyOf?.find((n) => n.minimum !== undefined || n.maximum !== undefined) ?? schema
  const real = (limit: number | undefined) =>
    limit === undefined || Math.abs(limit) >= Number.MAX_SAFE_INTEGER ? undefined : limit
  const min = real(node.minimum)
  const max = real(node.maximum)
  if (min !== undefined && max !== undefined) return `from ${min} to ${max}`
  const parts = [
    node.exclusiveMinimum !== undefined && `more than ${node.exclusiveMinimum}`,
    min !== undefined && `at least ${min}`,
    node.exclusiveMaximum !== undefined && `less than ${node.exclusiveMaximum}`,
    max !== undefined && `at most ${max}`,
  ].filter((part) => part !== false)
  return parts.join(' · ') || null
}

/** The values the schema lists, or nothing when the setting is free or can only be one thing. */
function choices(schema: SchemaNode, value: unknown): Setting['choices'] {
  const listed =
    schema.enum ??
    (schema.anyOf?.every((n) => n.const !== undefined) ? schema.anyOf.map((n) => n.const) : [])
  return listed.length > 1
    ? listed.map((choice) => ({ text: String(choice), chosen: choice === value }))
    : undefined
}

/** The settings that are off until set in the file, and read "not set" until then. */
const OFF_UNTIL_SET = ['scenes.output.lufs', 'scenes.output.tolerance']

/** The row of a setting the schema knows; `raw` is what the file has, undefined when left out. */
function known(key: string[], schema: SchemaNode, raw: unknown): Setting {
  const name = key.at(-1)!
  const inFile = raw !== undefined
  const value = inFile ? raw : schema.default
  const listed = choices(schema, value)
  const unset = !inFile && OFF_UNTIL_SET.includes(key.join('.'))
  const meta = [
    !inFile ? 'Not in the file' : 'default' in schema ? `Default ${words(schema.default)}` : null,
    numberRange(schema),
  ].filter((part) => part !== null)
  return {
    key: key.join('.'),
    name: schema.title ?? name,
    ...(schema.description && { description: schema.description }),
    known: true,
    inFile,
    value: unset ? { kind: 'short', text: 'not set' } : shownValue(value, schema, name),
    ...(unset && { untagged: true as const }),
    meta,
    ...(listed && { choices: listed }),
  }
}

/** The row of a setting the schema does not know, its value as written. */
function unknownSetting(key: string[], raw: unknown, inBox: boolean): Setting {
  const text = spaced(raw)
  return {
    key: key.join('.'),
    name: key.at(-1)!,
    known: false,
    inFile: true,
    value:
      inBox || text.length > SHORT ? { kind: 'box', lines: [{ text }] } : { kind: 'short', text },
    meta: [],
  }
}

/** The groups of an object of the file: its own settings first, then each object in it. */
function groupsOf(
  schema: SchemaNode,
  file: unknown,
  path: string[],
  heading: string[],
): SettingsGroup[] {
  const written = isObject(file) ? file : {}
  const own: Setting[] = []
  const nested: SettingsGroup[] = []
  for (const [name, node] of Object.entries(schema.properties ?? {})) {
    const at = [...path, name]
    if (node.properties) {
      // A plain value where the schema has a group is still shown, as written.
      if (written[name] !== undefined && !isObject(written[name])) {
        own.push(known(at, node, written[name]))
      }
      nested.push(...groupsOf(node, written[name], at, [...heading, node.title ?? name]))
    } else {
      own.push(known(at, node, written[name]))
    }
  }
  for (const [name, value] of Object.entries(written)) {
    if (!has(schema.properties, name)) {
      own.push(unknownSetting([...path, name], value, false))
    }
  }
  return [{ heading, settings: own }, ...nested].filter((group) => group.settings.length > 0)
}

/** A section of the file has lists of the game's (`from`), and a card of its own. */
const isSection = (node: SchemaNode): boolean => node.properties?.from !== undefined

/**
 * The page's cards: the project's own settings, one per section of the schema, and one for the
 * sections of the file that the schema does not know. `file` is the project file as written.
 */
export function settingsSections(file: unknown, schema: SchemaNode): SettingsSection[] {
  const written = isObject(file) ? file : {}
  const properties = Object.entries(schema.properties ?? {}).filter(([name]) => name !== '$schema')
  const strange = Object.entries(written).filter(
    ([name]) => !has(schema.properties, name) && name !== '$schema',
  )
  const strangeSections = strange.filter(([, value]) => isObject(value))

  const own = Object.fromEntries(properties.filter(([, node]) => !isSection(node)))
  const ownFile = Object.fromEntries(
    Object.entries(written).filter(
      ([name]) =>
        has(own, name) || strange.some(([key, value]) => key === name && !isObject(value)),
    ),
  )
  const sections: SettingsSection[] = [
    { id: 'project', title: 'Project', groups: groupsOf({ properties: own }, ownFile, [], []) },
    ...properties
      .filter(([, node]) => isSection(node))
      .map(([name, node]) => ({
        id: name,
        title: node.title ?? name,
        groups: groupsOf(node, written[name], [name], []),
      })),
  ]
  if (strangeSections.length) {
    sections.push({
      id: 'unknown',
      title: 'Not known to the studio',
      note: "Settings in the file that the studio doesn't know.",
      groups: [
        {
          heading: [],
          settings: strangeSections.map(([name, value]) => unknownSetting([name], value, true)),
        },
      ],
    })
  }
  return sections
}
