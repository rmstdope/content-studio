import { describe, expect, it } from 'bun:test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { projectJson, tempRepo } from '../../test/helpers'
import type { Encoder } from './audio'
import { createEffectTakes } from './effectTakes'
import { setEffectDescription } from './effectWords'
import type { EffectGenerator } from './effects'
import type { EffectMatcher } from './effectMatcher'
import { createSerial } from './serial'
import { writeWav } from '../core/wav'

const effects = {
  from: { shared: 'tts/effects.json' },
  clips: 'audio/effects',
  manifest: 'audio/effects/manifest.json',
}

const generator: EffectGenerator = {
  download: () => 'whole',
  ready: () => ({ ok: true }),
  async generate(request) {
    const samples = new Int16Array(1400).map((_, i) => Math.round(8000 * Math.sin(i / 20)))
    const format = { channels: 1, sampleRate: 1000, bitsPerSample: 16 }
    return { wav: writeWav({ format, data: new Uint8Array(samples.buffer) }), seed: request.seed }
  },
  close: async () => {},
}

/** A matcher that scores a take by its number: `scores[n]`, 0.1 when none; calls are kept. */
function fakeMatcher(scores: Record<number, number> = {}, ready = true) {
  const calls: { n: number; text: string }[] = []
  const matcher: EffectMatcher = {
    ready: () => (ready ? { ok: true } : { ok: false, message: 'not here' }),
    downloaded: () => ready,
    async score(path, text) {
      const n = Number(/\.(\d+)\.wav$/.exec(path)![1])
      calls.push({ n, text })
      if (scores[n] === -1) throw new Error('boom')
      return scores[n] ?? 0.1
    },
  }
  return { matcher, calls }
}

function setup(matcher?: EffectMatcher, main?: 'small-sfx' | 'open-1') {
  const root = tempRepo({
    'content-studio.json': projectJson({ effects: main ? { ...effects, model: main } : effects }),
    'tts/effects.json': [{ id: 'coins', text: 'Coins spill on stone', seconds: 0.5 }],
  })
  const file = join(root, 'content-studio.json')
  const encode: Encoder = async (_wav, out) => {
    mkdirSync(dirname(out), { recursive: true })
    writeFileSync(out, 'mp3')
  }
  let seed = 1
  const takes = createEffectTakes({
    generator,
    matcher,
    encode,
    queue: createSerial(),
    gpu: createSerial(),
    hasUv: () => true,
    now: () => 0,
    newSeed: () => seed++,
  })
  /** The view once nothing is being made or compared. */
  async function settled() {
    for (let i = 0; i < 300; i++) {
      const view = await takes.view(file, 'coins')
      if (!view || !('ok' in view) || !view.ok) throw new Error('expected a view')
      const comparing = view.takes.some((t) => t.match?.state === 'comparing')
      if (!view.making.length && !comparing) return view
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    throw new Error('never settled')
  }
  return { file, takes, settled }
}

describe('effect takes put in order by the matching model', () => {
  it('makes three for each asked on Small SFX and scores each against the description', async () => {
    const { matcher, calls } = fakeMatcher({ 2: 0.4 })
    const { file, takes, settled } = setup(matcher)
    expect(await takes.make(file, 'coins', { count: 2 })).toEqual({ ok: true })
    const view = await settled()
    expect(view.takes).toHaveLength(6)
    expect(view.asked).toBe(2)
    expect(view.batches).toBe(1)
    expect(view.matcher).toBeUndefined()
    expect(view.takes.find((t) => t.n === 2)?.match).toEqual({ state: 'scored', score: 0.4 })
    expect(calls.map((c) => c.text)).toEqual(Array(6).fill('Coins spill on stone'))
  })

  it('says the view is busy while a take is being compared, and not after', async () => {
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    const { matcher } = fakeMatcher()
    const slow: EffectMatcher = {
      ...matcher,
      async score(path, text) {
        await held
        return matcher.score(path, text)
      },
    }
    const { file, takes, settled } = setup(slow, 'open-1')
    await takes.make(file, 'coins', { count: 1 })
    const read = async () => {
      const view = await takes.view(file, 'coins')
      if (!view || !('ok' in view) || !view.ok) throw new Error('expected a view')
      return view
    }
    let view = await read()
    expect(view.busy).toBe(true)
    for (let i = 0; i < 300 && (view.making.length || !view.takes.length); i++) {
      await new Promise((resolve) => setTimeout(resolve, 5))
      view = await read()
    }
    expect(view.making).toEqual([])
    expect(view.busy).toBe(true)
    release()
    expect((await settled()).busy).toBe(false)
  })

  it('makes only what is asked on Open 1.0', async () => {
    const { matcher } = fakeMatcher()
    const { file, takes, settled } = setup(matcher)
    await takes.make(file, 'coins', { count: 2, model: 'open-1' })
    expect((await settled()).takes).toHaveLength(2)
  })

  it('makes exactly the number asked for More like this and counts it as asked', async () => {
    const { matcher } = fakeMatcher()
    const { file, takes, settled } = setup(matcher)
    await takes.make(file, 'coins', { count: 1 })
    const first = await settled()
    const source = first.takes[0]!
    await takes.make(file, 'coins', { count: 2, like: { file: source.file, closeness: 'close' } })
    const view = await settled()
    expect(view.takes).toHaveLength(3 + 2)
    expect(view.asked).toBe(3)
    expect(view.batches).toBe(2)
  })

  it('makes no extras and sends no match while the matching model is missing', async () => {
    const { matcher } = fakeMatcher({}, false)
    const { file, takes, settled } = setup(matcher)
    await takes.make(file, 'coins', { count: 2 })
    const view = await settled()
    expect(view.takes).toHaveLength(2)
    expect(view.takes.every((t) => t.match === undefined)).toBe(true)
    expect(view.matcher).toEqual({ ok: false, message: 'not here' })
  })

  it('makes no extras and sends nothing when there is no matcher at all', async () => {
    const { file, takes, settled } = setup(undefined)
    await takes.make(file, 'coins', { count: 2 })
    const view = await settled()
    expect(view.takes).toHaveLength(2)
    expect(view.matcher).toBeUndefined()
  })

  it('says a take that could not be compared failed', async () => {
    const { matcher } = fakeMatcher({ 1: -1 })
    const { file, takes } = setup(matcher)
    await takes.make(file, 'coins', { count: 1 })
    for (let i = 0; i < 300; i++) {
      const view = await takes.view(file, 'coins')
      if (view && 'ok' in view && view.ok && view.takes.some((t) => t.match?.state === 'failed'))
        return expect(view.takes.find((t) => t.n === 1)?.match).toEqual({ state: 'failed' })
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    throw new Error('never failed')
  })

  it('compares every take again with a changed description', async () => {
    const { matcher, calls } = fakeMatcher()
    const { file, takes, settled } = setup(matcher)
    await takes.make(file, 'coins', { count: 1 })
    await settled()
    calls.length = 0
    expect(await setEffectDescription(file, 'coins', 'Coins on glass')).toEqual({ ok: true })
    const view = await settled()
    expect(calls.map((c) => c.text)).toEqual(Array(3).fill('Coins on glass'))
    expect(view.takes.every((t) => t.match?.state === 'scored')).toBe(true)
  })

  it('keeps a score with the take, so a new studio reads the same order without comparing', async () => {
    const { matcher, calls } = fakeMatcher({ 1: 0.3 })
    const first = setup(matcher)
    await first.takes.make(first.file, 'coins', { count: 1 })
    await first.settled()
    calls.length = 0
    const again = createEffectTakes({
      generator,
      matcher,
      queue: createSerial(),
      gpu: createSerial(),
      hasUv: () => true,
    })
    const view = await again.view(first.file, 'coins')
    expect(view && 'takes' in view && view.takes.find((t) => t.n === 1)?.match).toEqual({
      state: 'scored',
      score: 0.3,
    })
    expect(calls).toEqual([])
  })
})
