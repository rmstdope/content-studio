import { afterAll, describe, expect, it } from 'bun:test'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { tempRepo } from '../../test/helpers'
import { localWorkers, smallSfxWorker } from './localWorkers'

// An empty folder for a home: the workers are made, none is started.
const home = tempRepo({})
afterAll(() => rmSync(home, { recursive: true, force: true }))

describe('localWorkers', () => {
  it('names every local worker and the model folders of the home it is given', () => {
    const workers = localWorkers(join(home, 'content-studio.json'), {}, home, 'mac')

    for (const name of [
      'transcriber',
      'voicePrinter',
      'music',
      'effects',
      'images',
      'upscaler',
      'checker',
      'meter',
      'matcher',
    ] as const) {
      expect(workers[name], name).toBeDefined()
    }
    expect(workers.folders.upscaler).toBe(join(home, '.cache', 'realesrgan'))
  })

  // `--dev` reruns the modules, which asks for the workers again: nothing it was given before may
  // be the object it was, or it goes on running the code the studio was started with.
  it('builds anew after a reload what puts requests to the workers', () => {
    const file = join(home, 'content-studio.json')
    for (const computer of ['mac', 'linux'] as const) {
      const before = localWorkers(file, {}, home, computer)
      const after = localWorkers(file, {}, home, computer)

      expect(after.meshes, computer).not.toBe(before.meshes)
      expect(after.music, computer).not.toBe(before.music)
      expect(after.effects, computer).not.toBe(before.effects)
      expect(after.checker, computer).not.toBe(before.checker)
      expect(after.voicePrinter, computer).not.toBe(before.voicePrinter)
      expect(after.upscaler, computer).not.toBe(before.upscaler)
      expect(after.meter, computer).not.toBe(before.meter)
      expect(after.matcher, computer).not.toBe(before.matcher)
    }
  })

  // The other way round: a worker made anew would leave the old one's process and model behind.
  // Only the process is kept: what puts a request to it is built anew with the rest.
  it('keeps after a reload only the processes of the workers that hold a model', () => {
    const file = join(home, 'content-studio.json')
    const kept = () =>
      (globalThis as { contentStudioWorkers?: Map<string, object> }).contentStudioWorkers!
    for (const computer of ['mac', 'linux'] as const) localWorkers(file, {}, home, computer)
    const before = new Map(kept())
    for (const computer of ['mac', 'linux'] as const) localWorkers(file, {}, home, computer)

    expect([...before.keys()]).toEqual(
      expect.arrayContaining([
        'whisper-mac',
        'whisper-pc',
        'voice',
        'acestep-mac',
        'acestep-pc',
        'stable-audio-mac',
        'small-sfx-mac',
        'small-sfx-pc',
        'open-1-pc',
        'checker-mac',
        'checker-pc',
        'upscaler',
        'meter',
        'matcher',
      ]),
    )
    for (const [name, worker] of before) {
      expect(kept().get(name), name).toBe(worker)
      expect(Object.keys(worker).sort(), name).toEqual(['close', 'process', 'request'])
    }
  })

  it('makes and checks images on a Linux PC with workers of its own', () => {
    const file = join(home, 'content-studio.json')
    const pc = localWorkers(file, {}, home, 'linux')

    expect(pc.images.runs?.('klein')).toBe(true)
    expect(pc.images.runs?.('qwen-image')).toBe(false)
    // The PC's checker names its own model, or finds it: never the Mac's.
    const ready = pc.checker!.ready()
    expect(!ready.ok && ready.message).toContain('unsloth/Qwen2.5-VL-7B-Instruct-bnb-4bit')

    const mac = localWorkers(file, {}, home, 'mac')
    expect(mac.checker).toBeDefined()
  })

  it('makes Stable Audio Open effects on a Linux PC on the card, and on a Mac as before', async () => {
    const file = join(home, 'content-studio.json')

    const pc = localWorkers(file, {}, home, 'linux')
    expect(await pc.effects.about!('open-1')).toMatchObject({ onCard: true })
    expect(await pc.effects.about!('small-sfx')).not.toHaveProperty('onCard')

    const mac = localWorkers(file, {}, home, 'mac')
    expect(await mac.effects.about!('open-1')).toEqual({})
  })

  it('looks for git for Small SFX on a Linux PC only', async () => {
    const without = () => false
    const pc = smallSfxWorker(home, true, without)
    expect(await pc.about!()).toEqual({ noGit: true })
    const mac = smallSfxWorker(home, false, without)
    expect(await mac.about!()).toEqual({})
  })

  it('makes music on a Linux PC’s card, and not the models it has no worker for', async () => {
    const file = join(home, 'content-studio.json')

    const pc = localWorkers(file, {}, home, 'linux')
    expect(await pc.music.about!('quick')).toEqual({ cannotRun: true })
    expect(await pc.music.about!('short')).toEqual({ cannotRun: true })
    expect(await pc.music.about!('eleven')).toEqual({})
    expect(await pc.music.about!('balanced')).toHaveProperty('time')

    const mac = localWorkers(file, {}, home, 'mac')
    expect(await mac.music.about!('balanced')).toEqual({})
  })

  it('takes stand-ins where the environment asks for them', async () => {
    const workers = localWorkers(
      join(home, 'content-studio.json'),
      {
        CONTENT_STUDIO_FAKE_IMAGES: '1',
        CONTENT_STUDIO_FAKE_MUSIC: '1',
        CONTENT_STUDIO_FAKE_EFFECTS: '1',
      },
      home,
      'mac',
    )

    expect((await workers.images.ready()).ok).toBe(true)
    expect((await workers.music.ready('short')).ok).toBe(true)
    expect((await workers.effects.ready('small-sfx')).ok).toBe(true)
  })

  it('gives each worker the folders of that home', async () => {
    const put = (path: string) => {
      mkdirSync(dirname(join(home, path)), { recursive: true })
      writeFileSync(join(home, path), '')
    }
    for (const model of ['acestep-v15-xl-turbo', 'acestep-5Hz-lm-4B']) {
      put(`.cache/ace-step/checkpoints/${model}/.keep`)
    }
    put('.cache/stable-audio/stable-audio-open-1.0/.keep')
    put('.cache/huggingface/hub/models--black-forest-labs--FLUX.2-klein-4B/blobs/a.incomplete')
    const workers = localWorkers(join(home, 'content-studio.json'), {}, home, 'mac')

    expect(await workers.music.installed('balanced')).toBe(true)
    expect(await workers.effects.download('open-1')).toBe('whole')
    expect(await workers.images.download?.('klein')).toBe('partial')
  })
})
