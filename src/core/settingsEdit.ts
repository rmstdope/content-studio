/**
 * Changing a setting on the Settings page: which settings can be changed there, which are changed
 * elsewhere, what each may be, and the project file with one of them written.
 */
import { MAX_IMAGE_SIDE, MIN_TAKE_LONG_SIDE } from './imageModels'
import { DEFAULT_PHRASE } from './standardPhrase'
import { numberRange, type SchemaNode } from './settingsPage'

/** What a setting is changed with: a number (with a slider beside it), a choice or words. */
export type SettingControl = 'slider' | 'number' | 'choice' | 'text' | 'phrases'

/** Where the person changes a setting: on its own row, on Setup or on Characters. */
export type SettingLink =
  { to: 'here' } | { to: 'setup'; section: 'models' | 'voice' } | { to: 'characters' }

/** A setting's value as a control holds it: a number, a word, or a phrase per language. */
export type SettingData = number | string | Record<string, string>

/** A setting opened to be changed. */
export interface EditField {
  key: string
  name: string
  control: SettingControl
  /** The value in force: the file's, else the default. */
  value: SettingData
  /** The default, for Use default; absent where the setting has none. */
  fallback?: number | string
  /** What it may be, in the page's words; absent where there is nothing to say. */
  range?: string
  choices?: (number | string)[]
  min?: number
  max?: number
  /** The slider's step. */
  step?: number
  /** For the phrases: a field per language, with the built-in phrase behind an empty one. */
  languages?: { code: string; placeholder?: string }[]
}

/** The bitrates offered, so that one cannot be mistyped. */
export const BITRATES = ['32k', '48k', '64k', '96k', '128k', '192k']

/** The longest piece the schema fills in. */
const CHUNK_LIMIT = 400

const CHUNK_KEY = 'narration.generate.chunkLimit'
const PHRASE_KEY = 'narration.audition.phrase'

/** The settings changed on the page, each with its control. */
const EDITABLE: Record<string, SettingControl> = {
  description: 'text',
  partLabel: 'text',
  'narration.generate.fish.temperature': 'slider',
  'narration.generate.fish.topP': 'slider',
  'narration.generate.fish.speed': 'number',
  'narration.generate.minHeard': 'slider',
  'narration.generate.minAlike': 'slider',
  'narration.generate.paceLimit': 'number',
  'narration.generate.takes': 'number',
  [CHUNK_KEY]: 'number',
  'narration.generate.parallel': 'number',
  'narration.generate.transcriber': 'choice',
  'narration.generate.whisperModel': 'text',
  [PHRASE_KEY]: 'phrases',
  'narration.audition.candidatesPerRound': 'number',
  'narration.audition.searchLanguage': 'text',
  'narration.output.bitrate': 'choice',
  'narration.output.channels': 'choice',
  'images.takeSize.longSide': 'slider',
  'scenes.output.lufs': 'slider',
  'scenes.output.tolerance': 'number',
}

/** The keys of the settings the page changes. */
export const EDITABLE_KEYS = Object.keys(EDITABLE) as [string, ...string[]]

const STEPS: Record<string, number> = { 'images.takeSize.longSide': 16, 'scenes.output.lufs': 0.5 }

type Json = Record<string, unknown>

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** What the file has at a dotted key; undefined where it has nothing. */
export function written(file: unknown, key: string): unknown {
  return key.split('.').reduce<unknown>((at, name) => (isObject(at) ? at[name] : undefined), file)
}

/** Where a setting is changed; null for one that is changed only in the file. */
export function settingLink(file: unknown, key: string): SettingLink | null {
  if (key.startsWith('narration.models.')) return { to: 'setup', section: 'models' }
  if (key.startsWith('narration.generate.elevenlabs.')) return { to: 'setup', section: 'voice' }
  if (key === 'narration.generate.soundAlike') return { to: 'characters' }
  if (key === 'music.model' || key === 'images.model' || key === 'effects.model') {
    return written(file, key.split('.')[0]!) === undefined
      ? null
      : { to: 'setup', section: 'models' }
  }
  if (!Object.hasOwn(EDITABLE, key)) return null
  // A section the file does not have is not started from here, nor one figure of a pair.
  if (key.startsWith('images.') && written(file, 'images') === undefined) return null
  if (
    key.startsWith('scenes.') &&
    (written(file, 'scenes.output.lufs') === undefined ||
      written(file, 'scenes.output.tolerance') === undefined)
  ) {
    return null
  }
  return { to: 'here' }
}

/** The schema's node at a dotted key. */
function nodeAt(schema: SchemaNode, key: string): SchemaNode | undefined {
  return key
    .split('.')
    .reduce<SchemaNode | undefined>((node, name) => node?.properties?.[name], schema)
}

/** The setting at `key` as the page opens it, or null for one it does not change. */
export function editField(file: unknown, schema: SchemaNode, key: string): EditField | null {
  if (settingLink(file, key)?.to !== 'here') return null
  const node = nodeAt(schema, key)
  if (!node) return null
  const control = EDITABLE[key]!
  const raw = written(file, key)
  const name = node.title ?? key.split('.').at(-1)!
  if (control === 'phrases') {
    const languages = written(file, 'languages')
    const codes = Array.isArray(languages) ? (languages as string[]) : ['en']
    return {
      key,
      name,
      control,
      value: (raw ?? {}) as Record<string, string>,
      languages: codes.map((code, index) => ({
        code,
        ...(index === 0 && { placeholder: DEFAULT_PHRASE }),
      })),
    }
  }
  const fallback = node.default as number | string | undefined
  const range = numberRange(node)
  const choices =
    key === 'narration.output.bitrate' ? BITRATES : (node.enum ?? node.anyOf?.map((n) => n.const))
  return {
    key,
    name,
    control,
    value: (raw ?? fallback ?? '') as number | string,
    ...(fallback !== undefined && { fallback }),
    ...(range !== null && { range }),
    ...(control === 'choice' && { choices: choices as (number | string)[] }),
    ...(control === 'slider' && {
      min: node.minimum,
      max: node.maximum,
      step: STEPS[key] ?? 0.01,
    }),
  }
}

/** The number of characters as the project file counts them. */
const length = (text: string) => [...text].length

/** Which voices' clips a setting puts out of date, for the words that say so. */
export type ClipWording = 'fish' | 'speed' | 'all'

/** The settings that put clips out of date, each with whose. */
export const CLIP_WORDINGS: Record<string, ClipWording> = {
  'narration.generate.fish.temperature': 'fish',
  'narration.generate.fish.topP': 'fish',
  'narration.generate.fish.speed': 'speed',
  [CHUNK_KEY]: 'all',
  'narration.output.bitrate': 'all',
  'narration.output.channels': 'all',
}

/** Whether what a value of `key` affects must be counted; the rest only change what is made later. */
export function isCounted(key: string): boolean {
  return (
    Object.hasOwn(CLIP_WORDINGS, key) ||
    key === 'narration.generate.minHeard' ||
    key === 'narration.generate.minAlike' ||
    key === 'narration.generate.paceLimit' ||
    key.startsWith('scenes.')
  )
}

/** Why `value` cannot be saved, or null if it can. `value` is null for an empty number field. */
export function settingProblem(file: unknown, field: EditField, value: unknown): string | null {
  const { control, key, range } = field
  if (control === 'choice') {
    return field.choices!.includes(value as number | string)
      ? null
      : `Must be one of ${field.choices!.join(', ')}.`
  }
  if (control === 'phrases') {
    if (!isObject(value) || Object.values(value).some((v) => typeof v !== 'string' || !v)) {
      return 'Must be at least 1 character.'
    }
    const limit = (written(file, CHUNK_KEY) as number | undefined) ?? CHUNK_LIMIT
    return Object.values(value as Record<string, string>).some((v) => length(v) > limit)
      ? `Must be at most ${limit} characters.`
      : null
  }
  if (control === 'text') {
    if (typeof value !== 'string') return 'Must be words.'
    // The part label and the model's name may not be empty; a description and a language may.
    const required = key === 'partLabel' || key === 'narration.generate.whisperModel'
    return required && !value.trim() ? 'Must be at least 1 character.' : null
  }
  const node = NUMBERS[key]!
  const number = typeof value === 'number' && Number.isFinite(value) ? value : null
  if (key === CHUNK_KEY) {
    const phrases = written(file, PHRASE_KEY)
    const longest = Math.max(
      0,
      ...Object.values(isObject(phrases) ? phrases : {}).map((p) => length(String(p))),
    )
    if (longest > node.min! && (number === null || number < longest)) {
      return `Must be at least ${longest}.`
    }
  }
  const outside =
    number === null ||
    (node.min !== undefined && number < node.min) ||
    (node.over !== undefined && number <= node.over) ||
    (node.max !== undefined && number > node.max)
  if (outside) return `Must be ${range}.`
  return node.whole && !Number.isInteger(number) ? `Must be a whole number, ${range}.` : null
}

/** Each number's limits, as the schema has them (a test holds them to it). */
export const NUMBERS: Record<string, { min?: number; over?: number; max?: number; whole?: true }> =
  {
    'narration.generate.fish.temperature': { min: 0, max: 1 },
    'narration.generate.fish.topP': { min: 0, max: 1 },
    'narration.generate.fish.speed': { over: 0 },
    'narration.generate.minHeard': { min: 0, max: 1 },
    'narration.generate.minAlike': { min: 0, max: 1 },
    'narration.generate.paceLimit': { min: 1 },
    'narration.generate.takes': { min: 1, whole: true },
    [CHUNK_KEY]: { min: 100, whole: true },
    'narration.generate.parallel': { min: 1, whole: true },
    'narration.audition.candidatesPerRound': { min: 1, whole: true },
    'images.takeSize.longSide': { min: MIN_TAKE_LONG_SIDE, max: MAX_IMAGE_SIDE, whole: true },
    'scenes.output.lufs': { min: -70, max: 0 },
    'scenes.output.tolerance': { min: 0 },
  }

/** Whether two values of a setting are the same, a table of phrases whatever its order. */
export function sameValue(a: unknown, b: unknown): boolean {
  if (!isObject(a) || !isObject(b)) return a === b
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length && keys.every((k) => a[k] === b[k])
}

/**
 * A copy of the file with `value` at `key` and nothing else changed; the objects the key goes
 * through are made where the file left them out, and a table of phrases keeps the order it had.
 */
export function withSetting(file: unknown, key: string, value: unknown): unknown {
  const [name, ...rest] = key.split('.')
  const object = isObject(file) ? file : {}
  if (rest.length) return { ...object, [name!]: withSetting(object[name!], rest.join('.'), value) }
  const had = object[name!]
  if (!isObject(value) || !isObject(had)) return { ...object, [name!]: value }
  const names = [
    ...Object.keys(had).filter((k) => k in value),
    ...Object.keys(value).filter((k) => !(k in had)),
  ]
  return { ...object, [name!]: Object.fromEntries(names.map((k) => [k, value[k]])) }
}
