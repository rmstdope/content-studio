import { describe, expect, it } from 'bun:test'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pcFolders, PC_MUSIC_TIMES } from '../core/pcMusic'
import { CARD_OUT_OF_MEMORY } from '../core/pcImages'
import { writeWav } from '../core/wav'
import { tempDir } from '../../test/tempDirs'
import { CardError, ImageToolError } from './images'
import type { MusicGenerator, MusicRequest } from './music'
import type { ReadCards } from './nvidia'
import { createPcAceStep, pcCannotRun } from './pcMusic'

const card = { name: 'GeForce RTX 5060 Ti', memoryMiB: 16380 }
const present: ReadCards = async () => [card]
const none: ReadCards = async () => []
const tone = writeWav({
  format: { channels: 1, sampleRate: 100, bitsPerSample: 16 },
  data: new Uint8Array(new Int16Array(100).fill(1000).buffer),
})

/** ACE-Step's checkpoints with everything Careful needs, or less. */
function checkpoints(folders: string[] = pcFolders('careful')) {
  const dir = tempDir()
  for (const folder of folders) {
    mkdirSync(join(dir, folder), { recursive: true })
    writeFileSync(join(dir, folder, 'model.safetensors'), 'x')
  }
  return dir
}

function worker(over: Partial<MusicGenerator> = {}): MusicGenerator {
  return {
    ready: () => ({ ok: true }),
    installed: () => true,
    generate: async () => ({ wav: tone, seed: 4 }),
    close() {},
    ...over,
  }
}

const failing = (message: string) =>
  worker({
    generate: async () => {
      throw new Error(message)
    },
  })

const request: MusicRequest = {
  brief: 'a calm village',
  kind: 'loop',
  seconds: 95,
  bpm: null,
  key: null,
  seed: 4,
  model: 'careful',
}

/** A card that answers `times` and then not at all. */
function answering(times: number): ReadCards {
  let asked = 0
  return async () => (asked++ < times ? [card] : [])
}

describe('ACE-Step on a Linux PC', () => {
  it('is ready with a card, uv and every part of the model', async () => {
    const music = createPcAceStep({
      checkpoints: checkpoints(),
      cards: present,
      hasUv: () => true,
      worker: worker(),
    })
    expect(await music.ready('careful')).toEqual({ ok: true })
    expect(await music.installed('careful')).toBe(true)
    expect(await music.installed('balanced')).toBe(false)
    expect(await music.about!('careful')).toEqual({ time: PC_MUSIC_TIMES.careful! })
  })

  it('says what is missing: the card, then uv, then the model', async () => {
    const empty = tempDir()
    const gone = createPcAceStep({ checkpoints: empty, cards: none, hasUv: () => false })
    expect(await gone.ready('careful')).toMatchObject({
      why: 'card',
      message: 'No NVIDIA card was found.',
    })
    expect(await gone.about!('careful')).toMatchObject({ noCard: true })
    const noUv = createPcAceStep({ checkpoints: empty, cards: present, hasUv: () => false })
    expect(await noUv.ready('careful')).toMatchObject({
      why: 'uv',
      message: 'uv is not on the PATH.',
    })
    const absent = createPcAceStep({ checkpoints: empty, cards: present, hasUv: () => true })
    expect(await absent.ready('careful')).toMatchObject({
      message: 'Careful is not on this computer.',
    })
  })

  it('needs git, after the card and uv and before the download, asked each time', async () => {
    const empty = tempDir()
    let git = false
    const hasGit = () => git
    const music = createPcAceStep({
      checkpoints: empty,
      cards: present,
      hasUv: () => true,
      hasGit,
    })
    expect(await music.ready('careful')).toMatchObject({
      why: 'git',
      message: 'git was not found.',
    })
    expect(await music.about!('careful')).toMatchObject({ noGit: true })
    git = true
    expect(await music.ready('careful')).toMatchObject({ why: 'absent' })
    expect(await music.about!('careful')).not.toHaveProperty('noGit')
    const noUv = createPcAceStep({
      checkpoints: empty,
      cards: present,
      hasUv: () => false,
      hasGit: () => false,
    })
    expect(await noUv.ready('careful')).toMatchObject({ why: 'uv' })
  })

  it('counts a model whose shards or shared parts are not all there as not here', async () => {
    const dir = checkpoints()
    const music = createPcAceStep({ checkpoints: dir, cards: present, hasUv: () => true })
    const lm = join(dir, 'acestep-5Hz-lm-4B')
    writeFileSync(
      join(lm, 'model.safetensors.index.json'),
      JSON.stringify({ weight_map: { a: 'model-00001-of-00002.safetensors' } }),
    )
    expect(await music.installed('careful')).toBe(false)
    writeFileSync(join(lm, 'model-00001-of-00002.safetensors'), 'x')
    expect(await music.installed('careful')).toBe(true)
    rmSync(join(dir, 'vae'), { recursive: true })
    expect(await music.installed('careful')).toBe(false)
  })

  it('does not count a folder an interrupted download left as whole', async () => {
    const dir = checkpoints()
    const music = createPcAceStep({ checkpoints: dir, cards: present, hasUv: () => true })
    const turbo = join(dir, 'acestep-v15-turbo')
    rmSync(join(turbo, 'model.safetensors'))
    // The repository's small file beside the weights, which may arrive first.
    writeFileSync(join(turbo, 'silence_latent.pt'), 'x')
    expect(await music.installed('careful')).toBe(false)
    writeFileSync(join(turbo, 'model.safetensors'), 'x')
    const dit = join(dir, 'acestep-v15-xl-sft')
    rmSync(join(dit, 'model.safetensors'))
    writeFileSync(join(dit, 'model-00001-of-00004.safetensors'), 'x')
    expect(await music.installed('careful')).toBe(false)
    writeFileSync(join(dit, 'diffusion_pytorch_model.safetensors'), 'x')
    expect(await music.installed('careful')).toBe(true)
  })

  it('does not run the other models', async () => {
    const music = createPcAceStep({ checkpoints: checkpoints(), cards: present })
    expect(await music.about!('quick')).toEqual({ cannotRun: true })
    expect(await music.ready('quick')).toMatchObject({
      message: "Quick can't run on this computer.",
    })
    const stable = pcCannotRun()
    expect(await stable.about!('short')).toEqual({ cannotRun: true })
    expect(await stable.installed('short')).toBe(false)
  })

  it('makes no take once the card is gone, before or after the worker runs', async () => {
    const dir = checkpoints()
    const before = createPcAceStep({ checkpoints: dir, cards: none, worker: worker() })
    const lost = await before.generate(request).catch((error: unknown) => error)
    expect(lost).toBeInstanceOf(CardError)
    expect(lost).toMatchObject({
      message: 'No NVIDIA card was found. Setup says what is missing.',
      kind: 'lost',
    })
    const after = createPcAceStep({
      checkpoints: dir,
      worker: failing('the worker stopped'),
      cards: answering(1),
    })
    expect(await after.generate(request).catch((error: unknown) => error)).toMatchObject({
      kind: 'lost',
    })
  })

  it('tells a full card from a model that failed', async () => {
    const dir = checkpoints()
    const logged: string[] = []
    const full = createPcAceStep({
      checkpoints: dir,
      cards: present,
      worker: failing('The music generator: OutOfMemoryError: CUDA out of memory.'),
    })
    expect(await full.generate(request).catch((error: unknown) => error)).toMatchObject({
      message: CARD_OUT_OF_MEMORY,
      kind: 'memory',
    })
    const broken = createPcAceStep({
      checkpoints: dir,
      cards: present,
      worker: failing('The music generator: ValueError: bad\nlast line'),
      log: (line) => logged.push(line),
    })
    const error = await broken.generate(request).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ImageToolError)
    expect(error).toMatchObject({
      message: "Careful could not make the music; the details are in the studio's log.",
    })
    expect(logged.join('\n')).toContain('ValueError: bad')
    // A worker the computer killed says "out of memory" too, and it is not the card's.
    const killed = createPcAceStep({
      checkpoints: dir,
      cards: present,
      worker: failing('The music generator was stopped by the computer, it ran out of memory.'),
      log: () => {},
    })
    expect(await killed.generate(request).catch((e: unknown) => e)).toBeInstanceOf(ImageToolError)
  })
})
