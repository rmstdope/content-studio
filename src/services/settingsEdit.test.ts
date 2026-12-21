import { describe, expect, it } from 'bun:test'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { projectJson, tempRepo } from '../../test/helpers'
import { saveSetting, settingEffect } from './settingsEdit'
import { adoptPart } from './workspace'

const lines = (ids: [string, string][]) =>
  ids.map(([id, speaker]) => ({ id, speaker, text: `Line ${id}.` }))

const none = { count: 0, voices: 0, parts: [] }

const clips = (ids: string[]) =>
  Object.fromEntries(ids.map((id) => [id, { file: `${id}.mp3`, duration: 1 }]))

/**
 * A game whose clips were all made from today's settings: two Fish voices (mira with her own
 * speed) and one ElevenLabs voice, in two acts.
 */
async function recorded(overrides: Record<string, unknown> = {}) {
  const act1: [string, string][] = [
    ['a', 'narrator'],
    ['b', 'mira'],
    ['c', 'old'],
  ]
  const act2: [string, string][] = [['d', 'narrator']]
  const root = tempRepo({
    'content-studio.json': projectJson(overrides),
    'content-studio/narration/cast.json': {
      speakers: {
        narrator: { voice: 'v1' },
        mira: { voice: 'v2', speed: 1.1 },
        old: { voice: 'eleven:v3' },
      },
    },
    'tts/act1/script.json': lines(act1),
    'tts/act2/script.json': lines(act2),
    'audio/act1/manifest.json': clips(['a', 'b', 'c']),
    'audio/act2/manifest.json': clips(['d']),
    'audio/act1/a.mp3': 'x',
    'audio/act1/b.mp3': 'x',
    'audio/act1/c.mp3': 'x',
    'audio/act2/d.mp3': 'x',
  })
  const project = join(root, 'content-studio.json')
  for (const part of ['act1', 'act2']) await adoptPart(project, part)
  return project
}

describe('what a setting affects', () => {
  it('counts the Fish voices’ clips for temperature', async () => {
    const project = await recorded()
    expect(await settingEffect(project, 'narration.generate.fish.temperature', 0.8)).toEqual({
      ok: true,
      effect: { kind: 'clips', wording: 'fish', count: 3, voices: 2, parts: [1, 2], back: none },
    })
  })

  it('counts, for speed, the voices without their own, ElevenLabs’ too', async () => {
    const project = await recorded()
    expect(await settingEffect(project, 'narration.generate.fish.speed', 1.2)).toEqual({
      ok: true,
      effect: { kind: 'clips', wording: 'speed', count: 3, voices: 2, parts: [1, 2], back: none },
    })
  })

  it('counts every clip for the longest piece, the bitrate and the channels', async () => {
    const project = await recorded()
    for (const [key, value] of [
      ['narration.generate.chunkLimit', 300],
      ['narration.output.bitrate', '96k'],
      ['narration.output.channels', 2],
    ] as const) {
      expect(await settingEffect(project, key, value)).toEqual({
        ok: true,
        effect: { kind: 'clips', wording: 'all', count: 4, voices: 3, parts: [1, 2], back: none },
      })
    }
  })

  it('counts the clips that come back when a setting returns to what they were made with', async () => {
    const project = await recorded()
    const key = 'narration.generate.fish.temperature'
    expect(await saveSetting(project, key, 0.4, 0.7)).toMatchObject({ ok: true })
    expect(await settingEffect(project, key, 0.7)).toEqual({
      ok: true,
      effect: {
        kind: 'clips',
        wording: 'fish',
        ...none,
        back: { count: 3, voices: 2, parts: [1, 2] },
      },
    })
    // A value none of them was made with brings none back.
    expect(await settingEffect(project, key, 0.5)).toMatchObject({ effect: { back: none } })
  })

  it('does not count as coming back a clip that is stale for another reason too', async () => {
    const project = await recorded()
    const key = 'narration.generate.fish.temperature'
    await saveSetting(project, key, 0.4, 0.7)
    await Bun.write(
      join(project, '..', 'tts/act2/script.json'),
      JSON.stringify([{ id: 'd', speaker: 'narrator', text: 'Other words.' }]),
    )
    expect(await settingEffect(project, key, 0.7)).toMatchObject({
      effect: { count: 0, back: { count: 2, voices: 2, parts: [1] } },
    })
  })

  it('counts both ways when one value brings clips back and puts others out of date', async () => {
    const project = await recorded()
    const key = 'narration.generate.fish.temperature'
    await saveSetting(project, key, 0.4, 0.7)
    // Act II's clip is made again at 0.4, so going back to 0.7 puts it out of date.
    rmSync(join(project, '..', 'content-studio/narration/act2.lock.json'))
    await adoptPart(project, 'act2')
    expect(await settingEffect(project, key, 0.7)).toEqual({
      ok: true,
      effect: {
        kind: 'clips',
        wording: 'fish',
        count: 1,
        voices: 1,
        parts: [2],
        back: { count: 2, voices: 2, parts: [1] },
      },
    })
  })

  it('counts nothing for a setting that only changes what is made from now on', async () => {
    const project = await recorded()
    expect(await settingEffect(project, 'narration.generate.takes', 5)).toEqual({
      ok: true,
      effect: { kind: 'none' },
    })
  })

  it('counts the lines not heard well before and after', async () => {
    const project = await recorded()
    const root = join(project, '..')
    const lock = join(root, 'content-studio/narration/act1.lock.json')
    const entries = await Bun.file(lock).json()
    entries.a.heard = 0.92
    entries.b.heard = 0.5
    await Bun.write(lock, JSON.stringify(entries))
    expect(await settingEffect(project, 'narration.generate.minHeard', 0.95)).toEqual({
      ok: true,
      effect: { kind: 'lines', after: 2, now: 1 },
    })
  })

  it('leaves the lines weak for their voice out of the lines not heard well', async () => {
    const project = await recorded()
    const lock = join(project, '..', 'content-studio/narration/act1.lock.json')
    const entries = await Bun.file(lock).json()
    entries.a.heard = 0.92
    entries.b.alike = 0.1
    await Bun.write(lock, JSON.stringify(entries))
    expect(await settingEffect(project, 'narration.generate.minHeard', 0.95)).toEqual({
      ok: true,
      effect: { kind: 'lines', after: 1, now: 0 },
    })
  })

  it('counts the lines not like their cast voice before and after', async () => {
    const project = await recorded()
    const lock = join(project, '..', 'content-studio/narration/act1.lock.json')
    const entries = await Bun.file(lock).json()
    entries.a.alike = 0.6
    entries.b.alike = 0.4
    await Bun.write(lock, JSON.stringify(entries))
    expect(await settingEffect(project, 'narration.generate.minAlike', 0.65)).toEqual({
      ok: true,
      effect: { kind: 'lines', why: 'voice', after: 2, now: 1 },
    })
  })

  it('counts the scenes off their loudness before and after', async () => {
    const root = tempRepo({
      'content-studio.json': projectJson({
        scenes: {
          from: { part: 'tts/{part}/scenes.json' },
          output: { lufs: -20, tolerance: 2 },
          mix: 'web/{part}.mix.json',
        },
      }),
      'tts/act1/scenes.json': [
        { id: 'inn', title: 'Inn' },
        { id: 'road', title: 'Road' },
      ],
      'content-studio/scenes/act1.lock.json': {
        inn: { saved: measure(-20), draft: null },
        road: { saved: measure(-24), draft: null },
      },
    })
    const project = join(root, 'content-studio.json')
    expect(await settingEffect(project, 'scenes.output.lufs', -23)).toEqual({
      ok: true,
      effect: { kind: 'scenes', after: 1, now: 1 },
    })
    expect(await settingEffect(project, 'scenes.output.tolerance', 5)).toEqual({
      ok: true,
      effect: { kind: 'scenes', after: 0, now: 1 },
    })
  })

  it('says why a value cannot be counted', async () => {
    const project = await recorded()
    expect(await settingEffect(project, 'narration.generate.fish.temperature', 2)).toEqual({
      ok: false,
      problems: [
        {
          file: 'content-studio.json',
          path: 'narration.generate.fish.temperature',
          message: 'Must be from 0 to 1.',
        },
      ],
    })
    expect((await settingEffect(project, 'name', 'x')).ok).toBe(false)
  })
})

/** A kept measure of a scene without a state, at `lufs`. */
function measure(lufs: number) {
  return {
    measuredAt: '2026-12-01T10:00:00.000Z',
    entry: null,
    clips: {},
    states: [{ state: null, lufs }],
    without: [],
    error: null,
  }
}
