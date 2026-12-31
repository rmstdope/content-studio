import { describe, expect, it } from 'bun:test'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import {
  CARD_OUT_OF_MEMORY,
  NO_CARD_WHY,
  NO_UV_WHY,
  PC_CHANGE_FAILED,
  PC_TAKE_FAILED,
} from '../core/pcImages'
import { tempDir } from '../../test/tempDirs'
import { CardError, ImageToolError, type ImageRequest } from './images'
import { createPcImageGenerator, pcCommand } from './pcImages'

const request: ImageRequest = {
  prompt: 'a room',
  width: 1024,
  height: 576,
  seed: 42,
  model: 'klein',
}
const card = { name: 'GeForce RTX 5060 Ti', memoryMiB: 16311 }
const machine = { which: () => true, platform: 'linux', arch: 'x64' }
/** A stand-in for the worker: a script given the worker's one argument. */
const fake = (script: string) => (json: string) => ['bun', '-e', script, json]
const writes = `const r = JSON.parse(process.argv[1]); await Bun.write(r.out, 'PNG:' + r.prompt)`

describe('createPcImageGenerator ready', () => {
  it('needs a card, then uv', async () => {
    const none = createPcImageGenerator({ cards: async () => [], machine })
    expect(await none.ready()).toMatchObject({ ok: false, reason: 'card', why: NO_CARD_WHY })
    const noUv = createPcImageGenerator({
      cards: async () => [card],
      machine: { ...machine, which: () => false },
    })
    expect(await noUv.ready()).toMatchObject({ ok: false, reason: 'uv', why: NO_UV_WHY })
    const all = createPcImageGenerator({ cards: async () => [card], machine })
    expect(await all.ready()).toEqual({ ok: true })
  })

  it('makes takes and changes with klein only, checks none, and guesses the time of a change', () => {
    const generator = createPcImageGenerator({ cards: async () => [card], machine })
    expect(['klein', 'z-image-turbo', 'qwen-image', 'qwen-edit'].map((m) => generator.runs!(m as never))).toEqual(
      [true, false, false, false],
    ) // prettier-ignore
    expect(generator.notBuilt).toEqual(['checks'])
    expect(generator.startingSeconds!['klein-edit']).toBe(30)
  })
})

describe('createPcImageGenerator download', () => {
  it('wants the files diffusers reads, beside what mflux reads', async () => {
    const hub = tempDir()
    const snapshot = join(hub, 'models--black-forest-labs--FLUX.2-klein-4B/snapshots/abc')
    const put = (path: string) => {
      mkdirSync(dirname(join(snapshot, path)), { recursive: true })
      writeFileSync(join(snapshot, path), '{}')
    }
    mkdirSync(join(hub, 'models--black-forest-labs--FLUX.2-klein-4B/refs'), { recursive: true })
    writeFileSync(join(hub, 'models--black-forest-labs--FLUX.2-klein-4B/refs/main'), 'abc')
    put('transformer/diffusion_pytorch_model.safetensors')
    put('tokenizer/vocab.json')
    const generator = createPcImageGenerator({ hubDir: hub, cards: async () => [card], machine })
    expect(await generator.download!('klein')).toBe('partial')
    put('model_index.json')
    put('scheduler/scheduler_config.json')
    expect(await generator.download!('klein')).toBe('whole')
    expect(await generator.installed('klein')).toBe(true)
    expect(await generator.download!('z-image-turbo')).toBe('absent')
  })
})

describe('pcCommand', () => {
  it('gives the worker the words, and a picture to look like as its reference', () => {
    expect(pcCommand({ ...request, editing: '/r/a.png' }, '/t/o.png')).toEqual({
      prompt: 'a room',
      width: 1024,
      height: 576,
      seed: 42,
      out: '/t/o.png',
      reference: '/r/a.png',
    })
  })

  it('gives a change the picture to edit, and then the one to look like', () => {
    expect(
      pcCommand({ ...request, editing: '/r/a.png', like: '/r/b.png' }, '/t/o.png'),
    ).toMatchObject({
      reference: '/r/a.png',
      like: '/r/b.png',
    })
  })

  it('starts a take from a picture for its layout, at the strength the trial found', () => {
    expect(pcCommand({ ...request, startFrom: '/r/a.png' }, '/t/o.png')).toMatchObject({
      startFrom: '/r/a.png',
      strength: 0.26,
    })
  })
})

describe('createPcImageGenerator generate', () => {
  const generate = (script: string, cards = async () => [card]) =>
    createPcImageGenerator({ cards, machine, command: fake(script), log: () => {} }).generate(
      request,
    )

  it('reads the picture the worker wrote', async () => {
    const made = await generate(writes)
    expect(new TextDecoder().decode(made.png)).toBe('PNG:a room')
    expect(made.seed).toBe(42)
  })

  it('says the card ran out of memory when the worker exits 3', async () => {
    const error = await generate(`process.exit(3)`).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(CardError)
    expect(error).toMatchObject({ kind: 'memory', message: CARD_OUT_OF_MEMORY })
  })

  it('says the card is lost when none answers, before a take or after it failed', async () => {
    const before = await generate(writes, async () => []).catch((e: unknown) => e)
    expect(before).toMatchObject({ kind: 'lost', message: NO_CARD_WHY })
    let asked = 0
    const after = await generate(`process.exit(1)`, async () => (asked++ ? [] : [card])).catch(
      (e: unknown) => e,
    )
    expect(after).toMatchObject({ kind: 'lost', message: NO_CARD_WHY })
  })

  it('gives any other failure one plain sentence and keeps the last line for Setup', async () => {
    const error = await generate(`console.error('boom\\nValueError: nope'); process.exit(1)`).catch(
      (e: unknown) => e,
    )
    expect(error).toBeInstanceOf(ImageToolError)
    expect(error).toMatchObject({ message: PC_TAKE_FAILED, lastLine: 'ValueError: nope' })
  })
})

describe('createPcImageGenerator with a change (a patch or a fine-tune)', () => {
  const change = { ...request, editing: '/r/a.png', changing: true as const }

  it('calls what it could not make a take', async () => {
    const error = await createPcImageGenerator({
      cards: async () => [card],
      machine,
      command: fake(`process.exit(1)`),
      log: () => {},
    })
      .generate(change)
      .catch((e: unknown) => e)
    expect(PC_CHANGE_FAILED).toBe(
      "FLUX.2 klein 4B could not make the take; the details are in the studio's log.",
    )
    expect(error).toMatchObject({ message: PC_CHANGE_FAILED })
  })

  it('says the same when the install fails', async () => {
    const generator = createPcImageGenerator({
      cards: async () => [card],
      machine,
      command: fake(writes),
      prepareCommand: ['bun', '-e', 'process.exit(2)'],
      log: () => {},
    })
    const error = await generator.prepare!(undefined, true).catch((e: unknown) => e)
    expect(error).toMatchObject({ message: PC_CHANGE_FAILED })
  })
})

describe('createPcImageGenerator prepare', () => {
  const made = (script: string) =>
    createPcImageGenerator({
      cards: async () => [card],
      machine,
      command: fake(writes),
      prepareCommand: ['bun', '-e', script],
      log: () => {},
    })

  it('installs what the worker needs once, before the first take is timed', async () => {
    const marks = join(tempDir(), 'marks')
    const generator = made(`require('node:fs').appendFileSync(${JSON.stringify(marks)}, 'x')`)
    await generator.prepare!()
    await generator.prepare!()
    expect(readFileSync(marks, 'utf8')).toBe('x')
  })

  it('installs nothing for a take already stopped', async () => {
    const marks = join(tempDir(), 'marks')
    const generator = made(`require('node:fs').appendFileSync(${JSON.stringify(marks)}, 'x')`)
    const error = await generator.prepare!(AbortSignal.abort()).catch((e: unknown) => e)
    expect(error).toMatchObject({ message: 'The image generator was stopped.' })
    expect(existsSync(marks)).toBe(false)
  })

  it('says a take failed when the install does, and tries again next time', async () => {
    const generator = made(`console.error('error: no network'); process.exit(2)`)
    for (let i = 0; i < 2; i++) {
      const error = await generator.prepare!().catch((e: unknown) => e)
      expect(error).toMatchObject({ message: PC_TAKE_FAILED, lastLine: 'error: no network' })
    }
  })
})

describe('createPcImageGenerator with a card that answers late', () => {
  it('asks twice before calling it lost', async () => {
    let asked = 0
    const generator = createPcImageGenerator({
      cards: async () => (asked++ ? [card] : []),
      machine,
      command: fake(writes),
      log: () => {},
    })
    expect((await generator.generate(request)).seed).toBe(42)
  })
})
