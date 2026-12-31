import { describe, expect, it } from 'bun:test'
import { PC_OPEN_SECONDS } from '../core/effectModels'
import { CARD_OUT_OF_MEMORY, NO_CARD_WHY } from '../core/pcImages'
import { writeWav } from '../core/wav'
import { CardError, ImageToolError } from './images'
import type { MusicGenerator } from './music'
import type { ReadCards } from './nvidia'
import { createPcOpenEffects, PC_EFFECT_FAILED } from './pcEffects'

const card = { name: 'GeForce RTX 5060 Ti', memoryMiB: 16380 }
const present: ReadCards = async () => [card]
const none: ReadCards = async () => []
const tone = writeWav({
  format: { channels: 1, sampleRate: 100, bitsPerSample: 16 },
  data: new Uint8Array(new Int16Array(100).fill(1000).buffer),
})

function music(over: Partial<MusicGenerator> = {}): MusicGenerator {
  return {
    ready: () => ({ ok: true }),
    installed: () => true,
    generate: async () => ({ wav: tone, seed: 4 }),
    close() {},
    ...over,
  }
}

const failing = (message: string) =>
  music({
    generate: async () => {
      throw new Error(message)
    },
  })

const request = { prompt: 'a door', seconds: 1, seed: 4 }

/** A card that answers `times` and then not at all. */
function answering(times: number): ReadCards {
  let asked = 0
  return async () => (asked++ < times ? [card] : [])
}

describe('Stable Audio Open effects on a Linux PC', () => {
  it('is ready with a card, uv and the model', async () => {
    const effects = createPcOpenEffects({ music: music(), cards: present, hasUv: () => true })
    expect(await effects.ready()).toEqual({ ok: true })
    expect(await effects.about!()).toEqual({ onCard: true, seconds: PC_OPEN_SECONDS })
  })

  it('says what is missing: the card, then uv, then the model', async () => {
    const effects = createPcOpenEffects({
      music: music({ installed: () => false }),
      cards: none,
      hasUv: () => false,
    })
    expect(await effects.ready()).toEqual({ ok: false, message: NO_CARD_WHY })
    expect(await effects.about!()).toEqual({ onCard: true, noCard: true, seconds: PC_OPEN_SECONDS })
    const noUv = createPcOpenEffects({ music: music(), cards: present, hasUv: () => false })
    expect(await noUv.ready()).toMatchObject({
      message: 'uv, which runs Stable Audio Open 1.0, is not on the PATH.',
    })
    const absent = createPcOpenEffects({
      music: music({ installed: () => false }),
      cards: present,
      hasUv: () => true,
    })
    expect(await absent.ready()).toMatchObject({
      message: 'Stable Audio Open 1.0 is not on this computer. Setup says how to download it.',
    })
    expect(await absent.download()).toBe('absent')
  })

  it('makes no take once the card is gone, before or after the worker runs', async () => {
    const before = createPcOpenEffects({ music: music(), cards: none })
    const lost = await before.generate(request).catch((error: unknown) => error)
    expect(lost).toBeInstanceOf(CardError)
    expect(lost).toMatchObject({ message: NO_CARD_WHY, kind: 'lost' })
    const after = createPcOpenEffects({
      music: failing('the worker stopped'),
      cards: answering(1),
    })
    expect(await after.generate(request).catch((error: unknown) => error)).toMatchObject({
      kind: 'lost',
    })
  })

  it('says the card ran out of memory in its own words', async () => {
    const effects = createPcOpenEffects({
      music: failing('The effects generator: OutOfMemoryError: CUDA out of memory. Tried'),
      cards: present,
    })
    expect(await effects.generate(request).catch((error: unknown) => error)).toMatchObject({
      message: CARD_OUT_OF_MEMORY,
      kind: 'memory',
    })
  })

  it('gives any other failure the plain sentence, keeping the tool’s last line for Setup', async () => {
    const logged: string[] = []
    const effects = createPcOpenEffects({
      music: failing('The effects generator: ValueError: bad thing'),
      cards: present,
      log: (line) => logged.push(line),
    })
    const error = await effects.generate(request).catch((error: unknown) => error)
    expect(error).toBeInstanceOf(ImageToolError)
    expect(error).toMatchObject({
      message: PC_EFFECT_FAILED,
      lastLine: 'The effects generator: ValueError: bad thing',
    })
    expect(PC_EFFECT_FAILED).toBe(
      "Stable Audio Open 1.0 could not make the sound; the details are in the studio's log.",
    )
    expect(logged.join()).toContain('bad thing')
  })

  it('passes a stopped take on as it is', async () => {
    const stop = new AbortController()
    stop.abort()
    const effects = createPcOpenEffects({ music: music(), cards: present })
    expect(
      await effects.generate(request, stop.signal).catch((e: unknown) => e),
    ).not.toBeInstanceOf(CardError)
  })
})
