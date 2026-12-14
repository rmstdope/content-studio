import { describe, expect, it } from 'bun:test'
import { projectJsonSchema } from './projectSchema'
import {
  editField,
  NUMBERS,
  sameValue,
  settingLink,
  settingProblem,
  withSetting,
  type EditField,
} from './settingsEdit'
import type { SchemaNode } from './settingsPage'

const schema = JSON.parse(projectJsonSchema()) as SchemaNode

const file = {
  version: 2,
  name: 'Sample Quest',
  partLabel: 'Act',
  parts: [{ id: 'act1', title: 'Act I' }],
  languages: ['en', 'sv'],
  narration: {
    from: { part: 'tts/{part}/{language}.json' },
    clips: 'audio/{part}/{language}',
    manifest: 'audio/{part}/{language}/manifest.json',
  },
}

const field = (key: string, of: unknown = file): EditField => editField(of, schema, key)!

describe('where a setting is changed', () => {
  it('is here for an agreed setting', () => {
    for (const key of [
      'description',
      'partLabel',
      'narration.generate.fish.temperature',
      'narration.generate.fish.topP',
      'narration.generate.fish.speed',
      'narration.generate.chunkLimit',
      'narration.output.bitrate',
      'narration.output.channels',
      'narration.generate.minHeard',
      'narration.generate.takes',
      'narration.generate.parallel',
      'narration.generate.transcriber',
      'narration.generate.whisperModel',
      'narration.audition.candidatesPerRound',
      'narration.audition.searchLanguage',
      'narration.audition.phrase',
    ]) {
      expect([key, settingLink(file, key)]).toEqual([key, { to: 'here' }])
    }
  })

  it('is nowhere for the rest', () => {
    for (const key of [
      'name',
      'version',
      'parts',
      'languages',
      'env',
      'narration.output.lufs',
      'narration.output.codec',
      'narration.clips',
      'narration.generate.sceneCueSpeakers',
    ]) {
      expect([key, settingLink(file, key)]).toEqual([key, null])
    }
  })

  it('is on Setup for the models and ElevenLabs voice settings', () => {
    expect(settingLink(file, 'narration.models.fish.draft')).toEqual({
      to: 'setup',
      section: 'models',
    })
    expect(settingLink(file, 'narration.models.elevenlabs.final')).toEqual({
      to: 'setup',
      section: 'models',
    })
    for (const name of ['stability', 'similarityBoost', 'style']) {
      expect(settingLink(file, `narration.generate.elevenlabs.${name}`)).toEqual({
        to: 'setup',
        section: 'voice',
      })
    }
    // Only where the file has the section Setup would show a row for.
    expect(settingLink(file, 'music.model')).toBeNull()
    expect(settingLink({ ...file, music: {} }, 'music.model')).toEqual({
      to: 'setup',
      section: 'models',
    })
  })

  it('is on Characters for the words that sound the same', () => {
    expect(settingLink(file, 'narration.generate.soundAlike')).toEqual({ to: 'characters' })
  })

  it('needs the section: the take size an images one, scene loudness both figures', () => {
    expect(settingLink(file, 'images.takeSize.longSide')).toBeNull()
    expect(settingLink({ ...file, images: {} }, 'images.takeSize.longSide')).toEqual({ to: 'here' })
    expect(settingLink(file, 'scenes.output.lufs')).toBeNull()
    expect(settingLink({ ...file, scenes: {} }, 'scenes.output.tolerance')).toBeNull()
    const both = { ...file, scenes: { output: { lufs: -20, tolerance: 2 } } }
    expect(settingLink(both, 'scenes.output.lufs')).toEqual({ to: 'here' })
    expect(settingLink(both, 'scenes.output.tolerance')).toEqual({ to: 'here' })
  })
})

describe('a setting opened to be changed', () => {
  it('has the value in force, its default and its range', () => {
    expect(field('narration.generate.fish.temperature')).toEqual({
      key: 'narration.generate.fish.temperature',
      name: 'Temperature',
      control: 'slider',
      value: 0.7,
      fallback: 0.7,
      range: 'from 0 to 1',
      min: 0,
      max: 1,
      step: 0.01,
    })
    expect(field('narration.generate.takes')).toMatchObject({
      control: 'number',
      range: 'at least 1',
    })
    expect(field('narration.generate.fish.speed').range).toBe('more than 0')
  })

  it('offers buttons for a choice, six for the bitrate', () => {
    expect(field('narration.output.channels')).toMatchObject({
      control: 'choice',
      choices: [1, 2],
      value: 1,
    })
    expect(field('narration.generate.transcriber').choices).toEqual(['mlx-whisper', 'none'])
    expect(field('narration.output.bitrate').choices).toEqual([
      '32k',
      '48k',
      '64k',
      '96k',
      '128k',
      '192k',
    ])
  })

  it('has a phrase per language, the first with the built-in one behind it', () => {
    const phrase = field('narration.audition.phrase')
    expect(phrase.control).toBe('phrases')
    expect(phrase.value).toEqual({})
    expect(phrase.fallback).toBeUndefined()
    expect(phrase.languages!.map((l) => l.code)).toEqual(['en', 'sv'])
    expect(phrase.languages![0]!.placeholder).toStartWith('Come in out of the rain')
    expect(phrase.languages![1]!.placeholder).toBeUndefined()
  })
})

describe('a value that is not allowed', () => {
  const problem = (key: string, value: unknown, of: unknown = file) =>
    settingProblem(of, field(key, of), value)

  it('says the range', () => {
    expect(problem('narration.generate.fish.temperature', 1.4)).toBe('Must be from 0 to 1.')
    expect(problem('narration.generate.fish.temperature', null)).toBe('Must be from 0 to 1.')
    expect(problem('narration.generate.fish.speed', 0)).toBe('Must be more than 0.')
    expect(problem('narration.generate.takes', 0)).toBe('Must be at least 1.')
    expect(problem('narration.generate.takes', 1.5)).toBe('Must be a whole number, at least 1.')
    expect(problem('narration.generate.fish.temperature', 0.8)).toBeNull()
  })

  it('refuses an empty word where one is required, and a choice that is not offered', () => {
    expect(problem('partLabel', '')).toBe('Must be at least 1 character.')
    // Blank is as good as empty: the studio could not use it.
    expect(problem('partLabel', '  ')).toBe('Must be at least 1 character.')
    expect(problem('narration.generate.whisperModel', ' ')).toBe('Must be at least 1 character.')
    expect(problem('description', '')).toBeNull()
    expect(problem('narration.output.channels', 3)).toBe('Must be one of 1, 2.')
    expect(problem('narration.output.bitrate', '80k')).toStartWith('Must be one of 32k, 48k')
  })

  it('keeps every audition phrase within the longest piece', () => {
    const long = {
      ...file,
      narration: { ...file.narration, audition: { phrase: { sv: 'a'.repeat(150) } } },
    }
    expect(problem('narration.generate.chunkLimit', 120, long)).toBe('Must be at least 150.')
    expect(problem('narration.generate.chunkLimit', 99, long)).toBe('Must be at least 150.')
    expect(problem('narration.generate.chunkLimit', 99)).toBe('Must be at least 100.')
    expect(problem('narration.generate.chunkLimit', 200, long)).toBeNull()
    expect(problem('narration.audition.phrase', { en: 'a'.repeat(401) })).toBe(
      'Must be at most 400 characters.',
    )
    expect(problem('narration.audition.phrase', { en: 'Hello.' })).toBeNull()
  })
})

describe('writing one setting', () => {
  it('writes only that key, making the objects it needs', () => {
    const before = JSON.stringify(file)
    const after = withSetting(file, 'narration.generate.fish.temperature', 0.8) as typeof file
    expect(after.narration).toEqual({
      ...file.narration,
      generate: { fish: { temperature: 0.8 } },
    } as typeof file.narration)
    expect(Object.keys(after)).toEqual(Object.keys(file))
    expect(JSON.stringify(file)).toBe(before)
  })

  it('keeps the order of the phrases it had', () => {
    const had = withSetting(file, 'narration.audition.phrase', { sv: 'Hej.', en: 'Hi.' })
    const now = withSetting(had, 'narration.audition.phrase', { en: 'Hello.', sv: 'Hej.' })
    expect(JSON.stringify(now)).toContain('"phrase":{"sv":"Hej.","en":"Hello."}')
  })

  it('compares tables of phrases whatever their order', () => {
    expect(sameValue({ a: '1', b: '2' }, { b: '2', a: '1' })).toBe(true)
    expect(sameValue({ a: '1' }, {})).toBe(false)
    expect(sameValue(0.7, 0.7)).toBe(true)
    expect(sameValue(1, '1')).toBe(false)
  })
})

describe('the limits the page checks', () => {
  it('are the schema’s', () => {
    for (const [key, limits] of Object.entries(NUMBERS)) {
      const node = key.split('.').reduce<SchemaNode>((at, name) => at.properties![name]!, schema)
      const real = (n: number | undefined) =>
        n === undefined || Math.abs(n) >= Number.MAX_SAFE_INTEGER ? undefined : n
      expect([key, limits.min, limits.over, limits.max, limits.whole === true]).toEqual([
        key,
        real(node.minimum),
        real(node.exclusiveMinimum),
        real(node.maximum),
        node.type === 'integer',
      ])
    }
  })
})
