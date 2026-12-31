import { describe, expect, it } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { projectJsonSchema } from './projectSchema'
import {
  settingsSections,
  type SchemaNode,
  type Setting,
  type SettingsSection,
} from './settingsPage'

const SCHEMA = JSON.parse(projectJsonSchema()) as SchemaNode

const SAMPLE = JSON.parse(
  readFileSync(join(import.meta.dir, '../../test/fixtures/sample/content-studio.json'), 'utf8'),
) as Record<string, unknown>

const settingsOf = (sections: SettingsSection[]): Setting[] =>
  sections.flatMap((s) => s.groups.flatMap((g) => g.settings))

/** The one setting at `key`, over the real schema. */
function setting(file: unknown, key: string, schema: SchemaNode = SCHEMA): Setting {
  const found = settingsOf(settingsSections(file, schema)).filter((s) => s.key === key)
  expect(found).toHaveLength(1)
  return found[0]!
}

/** A schema of one section, `music`, holding `properties`. */
const oneSection = (properties: Record<string, SchemaNode>): SchemaNode => ({
  type: 'object',
  properties: {
    music: {
      type: 'object',
      title: 'Music',
      properties: { from: { type: 'string' }, ...properties },
    },
  },
})

describe('the settings page’s cards', () => {
  it('has a card for the project and one for each section, in the agreed order', () => {
    expect(settingsSections(SAMPLE, SCHEMA).map((s) => s.title)).toEqual([
      'Project',
      'Narration',
      'Music',
      'Images',
      'Meshes',
      'Sound effects',
      'Scenes',
    ])
  })

  it('keeps the project’s own settings in the first card, the game’s commands under a heading', () => {
    const project = settingsSections(SAMPLE, SCHEMA)[0]!
    expect(project.groups.map((g) => [g.heading, g.settings.map((s) => s.key)])).toEqual([
      [[], ['name', 'description', 'version', 'parts', 'languages', 'partLabel', 'env']],
      [['Commands from the game'], ['refresh.part', 'refresh.shared']],
    ])
  })

  it('puts a card’s own settings first and names two deep groups with both titles', () => {
    const narration = settingsSections(SAMPLE, SCHEMA)[1]!
    expect(narration.groups.map((g) => g.heading.join(' · '))).toEqual([
      '',
      'Lists from the game',
      'Models · Fish Audio',
      'Models · ElevenLabs',
      'Output',
      'Making takes',
      'Making takes · Fish Audio',
      'Making takes · ElevenLabs',
      'Audition',
    ])
    expect(narration.groups[0]!.settings.map((s) => s.key)).toEqual([
      'narration.clips',
      'narration.manifest',
    ])
  })

  it('shows every value the file sets, once', () => {
    const shown = new Set(settingsOf(settingsSections(SAMPLE, SCHEMA)).map((s) => s.key))
    const missing: string[] = []
    const walk = (value: unknown, path: string) => {
      if (shown.has(path) || path === '$schema') return
      if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        missing.push(path)
        return
      }
      for (const [key, child] of Object.entries(value)) walk(child, path ? `${path}.${key}` : key)
    }
    walk(SAMPLE, '')
    expect(missing).toEqual([])
    expect(settingsOf(settingsSections(SAMPLE, SCHEMA))).toHaveLength(shown.size)
  })

  it('shows a section the file leaves out, every setting of it left out', () => {
    const file = { ...SAMPLE, music: undefined }
    const music = settingsSections(file, SCHEMA)[2]!
    expect(settingsOf([music]).map((s) => s.inFile)).not.toContain(true)
    expect(settingsOf([music]).map((s) => s.key)).toContain('music.model')
  })
})

describe('one setting', () => {
  it('has the schema’s title and description, its file name, value and default', () => {
    const file = { narration: { output: { bitrate: '64k' } } }
    expect(setting(file, 'narration.output.bitrate')).toEqual({
      key: 'narration.output.bitrate',
      name: 'Bitrate',
      description: 'How many bits a second each clip is encoded at.',
      known: true,
      inFile: true,
      value: { kind: 'short', text: '64k' },
      meta: ['Default 64k'],
    })
  })

  it('is left out when the file does not set it: the default, and "Not in the file"', () => {
    const speed = setting({}, 'narration.generate.fish.speed')
    expect(speed.inFile).toBe(false)
    expect(speed.value).toEqual({ kind: 'short', text: '1' })
    expect(speed.meta).toEqual(['Not in the file', 'more than 0'])
  })

  it('is not left out when the file sets the default’s value', () => {
    const file = { narration: { generate: { fish: { speed: 1 } } } }
    expect(setting(file, 'narration.generate.fish.speed').inFile).toBe(true)
  })

  it('says none for a left-out setting without a default', () => {
    const mix = setting({}, 'scenes.mix')
    expect(mix.value).toEqual({ kind: 'short', text: 'none' })
    expect(mix.meta).toEqual(['Not in the file'])
  })

  it('words a null default as none, and a range from both ends', () => {
    const file = { narration: { output: { lufs: -16 } } }
    expect(setting(file, 'narration.output.lufs').meta).toEqual(['Default none', 'from -70 to 0'])
  })

  it('words one-sided ranges, and leaves out the limits of a whole number', () => {
    const schema = oneSection({
      a: { type: 'integer', minimum: 100, maximum: Number.MAX_SAFE_INTEGER },
      b: { type: 'number', maximum: 5 },
      c: { type: 'number', exclusiveMaximum: 5 },
    })
    const of = (key: string) => setting({ music: { a: 100, b: 1, c: 1 } }, key, schema).meta
    expect(of('music.a')).toEqual(['at least 100'])
    expect(of('music.b')).toEqual(['at most 5'])
    expect(of('music.c')).toEqual(['less than 5'])
  })

  it('lists the values it can take, the one in use marked', () => {
    const file = { narration: { output: { channels: 2 } } }
    expect(setting(file, 'narration.output.channels').choices).toEqual([
      { text: '1', chosen: false },
      { text: '2', chosen: true },
    ])
    expect(setting({}, 'music.model').choices?.map((c) => c.text)).toContain('careful')
  })

  it('has no chips for a setting that can only be one thing', () => {
    expect(setting({ version: 2 }, 'version').choices).toBeUndefined()
  })

  it('shows its name from the file and no description when the schema has no title', () => {
    const schema = oneSection({ chunkLimit: { type: 'number', default: 400 } })
    const found = setting({}, 'music.chunkLimit', schema)
    expect(found.name).toBe('chunkLimit')
    expect(found.description).toBeUndefined()
  })

  it('appears as soon as the schema has it', () => {
    const schema = oneSection({
      tempo: { type: 'number', title: 'Tempo', description: 'Beats a minute.', default: 90 },
    })
    expect(setting({}, 'music.tempo', schema)).toMatchObject({
      name: 'Tempo',
      description: 'Beats a minute.',
      value: { kind: 'short', text: '90' },
    })
  })
})

describe('long values and lists', () => {
  it('shows the parts a line each, id then title, with a count', () => {
    expect(setting(SAMPLE, 'parts').value).toEqual({
      kind: 'box',
      lines: [
        { label: 'act1', text: 'Act I: The Lantern' },
        { label: 'act2', text: 'Act II: The Road' },
        { label: 'act3', text: 'Act III: The Crown' },
      ],
      count: '3 parts',
    })
    const one = setting({ parts: [{ id: 'act1', title: 'Act I' }] }, 'parts')
    expect(one.value).toMatchObject({ count: '1 part' })
  })

  it('tags a key of a part the schema does not know', () => {
    const file = { parts: [{ id: 'act1', title: 'Act I', colour: 'red' }] }
    expect(setting(file, 'parts').value).toMatchObject({
      lines: [{ label: 'act1', text: 'Act I', unknown: ['colour: "red"'] }],
    })
  })

  it('puts several languages in the box and one on the right', () => {
    expect(setting(SAMPLE, 'languages').value).toEqual({
      kind: 'box',
      lines: [{ text: 'en' }, { text: 'sv' }, { text: 'de' }],
    })
    expect(setting({ languages: ['en'] }, 'languages')).toMatchObject({
      value: { kind: 'short', text: 'en' },
      meta: ['Default en'],
    })
  })

  it('shows the words that sound the same per language', () => {
    const file = {
      narration: {
        generate: {
          soundAlike: {
            en: [
              ['all right', 'alright'],
              ['deer', 'dear'],
            ],
          },
        },
      },
    }
    expect(setting(file, 'narration.generate.soundAlike').value).toEqual({
      kind: 'box',
      lines: [{ label: 'en', text: 'all right = alright · deer = dear' }],
    })
  })

  it('shows an empty table as none', () => {
    expect(setting({}, 'narration.generate.soundAlike')).toMatchObject({
      value: { kind: 'short', text: 'none' },
      meta: ['Not in the file'],
    })
  })

  it('gives a command and a long text the box, whole', () => {
    const file = { description: 'x'.repeat(41), refresh: { shared: 'make' } }
    expect(setting(file, 'refresh.shared').value).toEqual({
      kind: 'box',
      lines: [{ text: 'make' }],
    })
    expect(setting(file, 'description').value).toEqual({
      kind: 'box',
      lines: [{ text: 'x'.repeat(41) }],
    })
  })
})

describe('what the studio does not know', () => {
  it('shows a setting where it sits, its value as written', () => {
    const file = { narration: { output: { colour: 'red' } } }
    expect(setting(file, 'narration.output.colour')).toEqual({
      key: 'narration.output.colour',
      name: 'colour',
      known: false,
      inFile: true,
      value: { kind: 'short', text: '"red"' },
      meta: [],
    })
    const output = settingsSections(file, SCHEMA)[1]!.groups.find((g) => g.heading[0] === 'Output')
    expect(output!.settings.at(-1)!.key).toBe('narration.output.colour')
  })

  it('shows a key named like something every object has', () => {
    const file = { constructor: 'x', narration: { output: { valueOf: 3 } }, toString: { a: 1 } }
    const keys = settingsOf(settingsSections(file, SCHEMA))
      .filter((s) => !s.known)
      .map((s) => s.key)
    expect(keys).toEqual(['constructor', 'narration.output.valueOf', 'toString'])
  })

  it('shows what the file has where the schema has a group but the file a plain value', () => {
    const output = setting({ narration: { output: 'loud' } }, 'narration.output')
    expect(output).toMatchObject({
      name: 'Output',
      inFile: true,
      value: { kind: 'short', text: 'loud' },
    })
  })

  it('puts an unknown setting of the project in the first card', () => {
    const [project] = settingsSections({ author: 'me' }, SCHEMA)
    expect(project!.groups[0]!.settings.at(-1)).toMatchObject({ key: 'author', known: false })
  })

  it('gives unknown sections their own card at the end, values in the box', () => {
    const file = { voices: { narrator: 'warm' } }
    const last = settingsSections(file, SCHEMA).at(-1)!
    expect(last).toMatchObject({
      title: 'Not known to the studio',
      note: "Settings in the file that the studio doesn't know.",
    })
    expect(settingsOf([last])).toEqual([
      {
        key: 'voices',
        name: 'voices',
        known: false,
        inFile: true,
        value: { kind: 'box', lines: [{ text: '{ "narrator": "warm" }' }] },
        meta: [],
      },
    ])
  })
})

describe('the scenes’ loudness left out of the file', () => {
  it('reads "not set", without the Default tag', () => {
    const schema = JSON.parse(projectJsonSchema()) as SchemaNode
    const scenes = settingsSections({ scenes: {} }, schema).find((s) => s.id === 'scenes')!
    const rows = scenes.groups.flatMap((g) => g.settings)
    for (const key of ['scenes.output.lufs', 'scenes.output.tolerance']) {
      const row = rows.find((r) => r.key === key)!
      expect(row.value).toEqual({ kind: 'short', text: 'not set' })
      expect(row.untagged).toBe(true)
    }
  })
})
