import { describe, expect, it } from 'bun:test'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { CARD_OUT_OF_MEMORY, NO_CARD_WHY, PC_TAKE_FAILED } from '../core/pcImages'
import { encodePng } from './png'
import { projectJson, tempRepo } from '../../test/helpers'
import { createImageHealth } from './imageHealth'
import { createImageTakes } from './imageTakes'
import { createPcImageGenerator } from './pcImages'
import { createSerial } from './serial'
import { createFakeUpscaler } from './upscalerFake'

const images = {
  from: { part: 'tts/{part}/images.json' },
  clips: 'web/images',
  manifest: 'web/images/manifest.json',
}
const inn = { id: 'inn', title: 'Inn', text: 'a low inn', width: 320, height: 200 }
const card = { name: 'GeForce RTX 5060 Ti', memoryMiB: 16311 }

/** A studio on a Linux PC: the PC generator over a fake worker that copies a picture, or does `end`. */
function setup(
  model: 'klein' | 'z-image-turbo' = 'klein',
  prepare?: (signal?: AbortSignal) => Promise<void>,
) {
  const root = tempRepo({
    'content-studio.json': projectJson({ images: { ...images, model } }),
    'tts/act1/images.json': [inn, { ...inn, id: 'hall', title: 'Hall' }],
  })
  const file = join(root, 'content-studio.json')
  const picture = join(root, 'picture.png')
  writeFileSync(
    picture,
    encodePng({ width: 1024, height: 576, data: new Uint8Array(1024 * 576 * 4) }),
  )
  const pc = { there: true, end: '' }
  const go = join(root, 'go')
  const script = () => `
    const r = JSON.parse(process.argv[1])
    const fs = require('node:fs')
    while (!fs.existsSync(${JSON.stringify(go)})) await Bun.sleep(5)
    ${pc.end || `fs.copyFileSync(${JSON.stringify(picture)}, r.out)`}
  `
  const generator = createPcImageGenerator({
    cards: async () => (pc.there ? [card] : []),
    machine: { which: () => true, platform: 'linux', arch: 'x64' },
    command: (json) => ['bun', '-e', script(), json],
    log: () => {},
  })
  const health = createImageHealth()
  const takes = createImageTakes({
    generator: {
      ...generator,
      ...(prepare && { prepare }),
      download: (m) => (m === 'klein' ? 'whole' : 'absent'),
      installed: (m) => m === 'klein',
    },
    upscaler: createFakeUpscaler(),
    upscalerDir: join(root, 'upscaler'),
    queue: createSerial(),
    free: () => {},
    health,
  })
  const view = async (id = 'inn') => {
    const got = await takes.view(file, id)
    if (!got || !('ok' in got) || !got.ok) throw new Error('no view')
    return got
  }
  const until = async (done: () => Promise<boolean>) => {
    for (let i = 0; i < 1000; i++) {
      if (await done()) return
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    throw new Error('never')
  }
  const settled = async (id = 'inn') => {
    await until(async () => !(await view(id)).making.length)
    return view(id)
  }
  const release = () => writeFileSync(go, '')
  return { file, takes, pc, view, settled, release, until, health }
}

describe('takes on a Linux PC', () => {
  it('makes them with klein, says takes are not checked, and marks what cannot run', async () => {
    const studio = setup()
    studio.release()
    expect(await studio.takes.make(studio.file, 'inn', { count: 1 })).toMatchObject({ ok: true })
    const view = await studio.settled()
    expect(view.takes).toHaveLength(1)
    expect(view.takes[0]!.model).toBe('klein')
    expect(view.unchecked).toBe(true)
    expect(view.models.map((m) => [m.id, m.cannotRun ?? false])).toEqual([
      ['klein', false],
      ['z-image-turbo', true],
      ['qwen-image', true],
    ])
  })

  it("uses klein for a project model that can't run, and refuses that model when asked", async () => {
    const studio = setup('z-image-turbo')
    studio.release()
    expect(
      await studio.takes.make(studio.file, 'inn', { count: 1, model: 'z-image-turbo' }),
    ).toMatchObject({ ok: false, message: "Z-Image-Turbo can't run on this computer." })
    expect(await studio.takes.make(studio.file, 'inn', { count: 1 })).toMatchObject({ ok: true })
    expect((await studio.settled()).takes[0]!.model).toBe('klein')
  })

  it('says a take ran out of memory, and calls the model none the worse', async () => {
    const studio = setup()
    studio.pc.end = 'process.exit(3)'
    studio.release()
    await studio.takes.make(studio.file, 'inn', { count: 2 })
    const view = await studio.settled()
    expect(view.failed.map((f) => f.message)).toEqual([CARD_OUT_OF_MEMORY, CARD_OUT_OF_MEMORY])
    expect(view.models.some((m) => m.failed)).toBe(false)
    expect(await studio.health.read(studio.file)).toEqual({})
  })

  it('stops making when the card is lost: one take says why, the waiting ones leave', async () => {
    const studio = setup()
    studio.pc.end = 'process.exit(1)'
    await studio.takes.make(studio.file, 'inn', { count: 3 })
    await studio.takes.make(studio.file, 'hall', { count: 2 })
    await studio.until(async () => (await studio.view()).making.some((m) => m.state === 'making'))
    studio.pc.there = false
    studio.release()
    const inn = await studio.settled('inn')
    const hall = await studio.settled('hall')
    expect(inn.failed.map((f) => [f.n, f.message])).toEqual([[1, NO_CARD_WHY]])
    expect(hall.failed).toEqual([])
    expect(inn.generator).toMatchObject({ ok: false, why: NO_CARD_WHY })
    expect(await studio.health.read(studio.file)).toEqual({})
    expect((await studio.takes.making(studio.file)).hall).toMatchObject({ stopped: 2 })
    expect((await studio.takes.making(studio.file)).inn).toMatchObject({ failed: 1, stopped: 2 })
  })

  it('records any other failure as the model’s', async () => {
    const studio = setup()
    studio.pc.end = `console.error('ValueError: nope'); process.exit(1)`
    studio.release()
    await studio.takes.make(studio.file, 'inn', { count: 1 })
    const view = await studio.settled()
    expect(view.failed[0]!.message).toBe(PC_TAKE_FAILED)
    expect(view.models.find((m) => m.id === 'klein')!.failed).toBe(true)
  })
})

describe('the first take on a Linux PC', () => {
  it('waits, not being made, while what the worker needs is installed', async () => {
    let asked = false
    let installed = () => {}
    const studio = setup(
      'klein',
      () =>
        new Promise<void>((resolve) => {
          asked = true
          installed = resolve
        }),
    )
    studio.release()
    await studio.takes.make(studio.file, 'inn', { count: 1 })
    await studio.until(async () => asked)
    expect((await studio.view()).making.map((m) => m.state)).toEqual(['waiting'])
    installed()
    expect((await studio.settled()).takes).toHaveLength(1)
  })
})
