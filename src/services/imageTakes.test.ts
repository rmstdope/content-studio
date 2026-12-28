import { describe, expect, it, spyOn } from 'bun:test'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import {
  projectJson,
  tempRepo,
  heldTakeTime,
  stillWaiting,
  refusedSentence,
  canRefuseWrites,
  refusingWrites,
} from '../../test/helpers'
import { WriteRefused } from './files'
import { setImageAreaBox, setImageEffects, setImageWords } from './imageEdits'
import { readImages } from './imageLists'
import { UPSCALER_WEIGHTS, weightsCommand } from '../core/upscale'
import { createImageTakes } from './imageTakes'
import { patchFolder, patchGameOf } from './imagePatchGame'
import type { EditModelId, ImageModelId } from '../core/imageModels'
import { ImageToolError, type ImageGenerator, type ImageReady, type ImageRequest } from './images'
import { createImageHealth } from './imageHealth'
import { decodePng, encodePng, pngSize } from './png'
import { START_FIT } from '../core/imageFit'
import { gameJpeg } from './jpeg'
import { fakePng } from './imagesFake'
import { createSerial } from './serial'
import { openProject } from './workspace'
import type { Upscaler } from './upscaler'
import { createFakeUpscaler } from './upscalerFake'

const images = {
  from: { part: 'tts/{part}/images.json' },
  clips: 'web/images',
  manifest: 'web/images/manifest.json',
}
/** A picture's bytes as the text `readFileSync` gives. */
const bytes = (png: Uint8Array) => Buffer.from(png).toString('utf8')
const inn = { id: 'inn', title: 'Inn', text: 'a low inn', width: 320, height: 200 }
const EDITS = 'content-studio/images/edits.json'
const LOCK = 'content-studio/images/lock.json'
const STYLE = { look: 'pixel art', keepOut: 'text', palette: ['#000000'] }

/** Writes `style` over the style in the images edits of the project at `root`, keeping the rest. */
function writeStyle(root: string, style: object) {
  const file = join(root, EDITS)
  const edits = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { images: {} }
  writeFileSync(file, JSON.stringify({ ...edits, style }))
}

/**
 * How big the fake model's pictures are: the size asked for ('full', for the groups that read
 * pixels or picture sizes), or with each side a sixteenth of it ('small': the same shape, and the
 * service spends next to nothing decoding it).
 */
type Pictures = 'small' | 'full'

/** A generator that makes a patterned picture of the seed and fails for a prompt saying "fail"; `gate` holds it back. */
function fakeGenerator(
  ready: ImageReady = { ok: true },
  gate?: Promise<void>,
  here: Partial<Record<ImageModelId | EditModelId, boolean>> = {},
  pictures: Pictures = 'small',
) {
  const requests: ImageRequest[] = []
  /** The picture each request to edit was given, read while the model has it. */
  const given: string[] = []
  /** What a test does while the model has a take, and whether mflux can edit. */
  const model = { during: () => {}, canEdit: true, hold: Promise.resolve() }
  const generator: ImageGenerator = {
    canEdit: () => model.canEdit,
    ready: () => ready,
    installed: (model) => here[model] ?? true,
    async generate(request, signal) {
      requests.push(request)
      const shown = request.editing ?? request.startFrom
      if (shown) given.push(bytes(readFileSync(shown)))
      await gate
      await model.hold
      model.during()
      if (signal?.aborted) throw new Error('The image generator was stopped.')
      if (request.prompt.includes('tool'))
        throw new ImageToolError(
          'Klein could not load.',
          request.prompt.includes('silent') ? '' : 'FileNotFoundError: model.safetensors',
        )
      if (request.prompt.includes('fail')) throw new Error('The image generator: out of memory')
      // A take's asked sides are multiples of 16, so a sixteenth keeps the shape exactly.
      const part = pictures === 'full' ? 1 : 16
      const png = fakePng(request.width / part, request.height / part, request.seed)
      return { png, seed: request.seed }
    },
  }
  return { generator, requests, given, model }
}

function setup(
  ready?: ImageReady,
  extra: Record<string, unknown> = {},
  gate?: Promise<void>,
  options: {
    here?: Partial<Record<ImageModelId, boolean>>
    model?: ImageModelId
    pictures?: Pictures
    takeSize?: { longSide: number }
    upscaler?: Upscaler
  } = {},
) {
  const root = tempRepo({
    'content-studio.json': projectJson({
      images: {
        ...images,
        ...(options.model && { model: options.model }),
        ...(options.takeSize && { takeSize: options.takeSize }),
      },
    }),
    'tts/act1/images.json': [inn, { ...inn, id: 'hall', title: 'Hall' }],
    [EDITS]: { style: STYLE, images: {} },
    ...extra,
  })
  const file = join(root, 'content-studio.json')
  const { generator, requests, given, model } = fakeGenerator(
    ready,
    gate,
    options.here,
    options.pictures,
  )
  const clock = { now: 0 }
  let seed = 100
  const takes = createImageTakes({
    upscaler: options.upscaler ?? createFakeUpscaler(),
    upscalerDir: join(root, 'upscaler'),
    generator,
    queue: createSerial(),
    free: () => {},
    now: () => clock.now,
    newSeed: () => seed++,
  })
  async function settled(id: string) {
    for (let i = 0; i < 200; i++) {
      const view = await takes.view(file, id)
      if (!view || !('ok' in view) || !view.ok) return view
      if (!view.making.length && !view.takes.some((t) => t.look === 'bringing')) return view
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    throw new Error('takes never finished')
  }
  const read = (path: string) => readFileSync(join(root, path), 'utf8')
  const row = async (id = 'inn') => {
    const opened = await openProject(file)
    if (!opened.ok) throw new Error('project')
    const project = opened.project
    const summary = await readImages(root, project, [])
    return summary!.acts.flatMap((a) => a.rows).find((r) => r.id === id)!
  }
  return { root, file, takes, requests, given, model, settled, read, row, clock }
}

describe.skipIf(process.getuid?.() === 0)('a board that cannot be written', () => {
  it('raises one typed refusal naming the board, and changes nothing', async () => {
    const { takes, file, root, settled } = setup()
    await takes.make(file, 'inn', { count: 1 })
    await settled('inn')
    const folder = join(root, 'content-studio/cache/images')
    chmodSync(folder, 0o555)
    try {
      const error = await takes.drop(file, 'inn', 1).catch((e: unknown) => e)
      expect(error).toBeInstanceOf(WriteRefused)
      expect((error as WriteRefused).message).toBe(
        refusedSentence('content-studio/cache/images/inn.json'),
      )
    } finally {
      chmodSync(folder, 0o755)
    }
    expect(JSON.parse(readFileSync(join(folder, 'inn.json'), 'utf8')).takes).toHaveLength(1)
  })
})

describe.skipIf(process.getuid?.() === 0)(
  'a take the model made but the studio cannot save',
  () => {
    /** Holds the model at its picture, so the board can be spoiled once the picture is made. */
    async function heldAtTheBoard() {
      let release = () => {}
      const gate = new Promise<void>((resolve) => (release = resolve))
      const made = setup(undefined, {}, gate)
      await made.takes.make(made.file, 'inn', { count: 1 })
      const folder = join(made.root, 'content-studio/cache/image-takes/inn')
      const failedOf = async () => {
        const view = await made.settled('inn')
        if (!view || !('failed' in view)) throw new Error('no view')
        return view
      }
      return { ...made, release, folder, failedOf }
    }

    it('names the board file, removes the picture and does not blame the model, when the board cannot be written', async () => {
      const held = await heldAtTheBoard()
      const boards = join(held.root, 'content-studio/cache/images')
      chmodSync(boards, 0o555)
      const quiet = console.error
      console.error = () => {}
      try {
        held.release()
        const view = await held.failedOf()
        expect(view.failed.map((f) => f.message)).toEqual([
          `${refusedSentence('content-studio/cache/images/inn.json')}.`,
        ])
        expect(view.models.every((m) => !m.failed)).toBe(true)
      } finally {
        console.error = quiet
        chmodSync(boards, 0o755)
      }
      expect(readdirSync(held.folder)).toEqual([])
    })

    it('names the board file, removes the picture and does not blame the model, when the board cannot be read', async () => {
      const held = await heldAtTheBoard()
      const board = join(held.root, 'content-studio/cache/images/inn.json')
      const text = readFileSync(board, 'utf8')
      writeFileSync(board, '{ nope')
      held.release()
      // Once the entry shows failed, the take is not kept without its place on the board.
      for (let i = 0; i < 400 && !(await held.takes.making(held.file)).inn?.failed; i++) {
        await new Promise((r) => setTimeout(r, 5))
      }
      writeFileSync(board, text)
      const view = await held.failedOf()
      expect(view.failed.map((f) => f.message)).toEqual([
        'content-studio/cache/images/inn.json cannot be used.',
      ])
      expect(view.models.every((m) => !m.failed)).toBe(true)
      expect(readdirSync(held.folder)).toEqual([])
    })
  },
)

describe('making takes', () => {
  it.skipIf(process.getuid?.() === 0)(
    'names the board file, and starts nothing, when the board cannot be written for new takes',
    async () => {
      const { takes, file, root, requests, settled, read } = setup()
      await takes.make(file, 'inn', { count: 1 })
      await settled('inn')
      const board = read('content-studio/cache/images/inn.json')
      const folder = join(root, 'content-studio/cache/images')
      chmodSync(folder, 0o555)
      const quiet = console.error
      console.error = () => {}
      try {
        expect(await takes.make(file, 'inn', { count: 2 })).toEqual({
          ok: false,
          message: `No takes were made: ${refusedSentence('content-studio/cache/images/inn.json')}.`,
        })
      } finally {
        console.error = quiet
        chmodSync(folder, 0o755)
      }
      expect(read('content-studio/cache/images/inn.json')).toBe(board)
      const view = await settled('inn')
      if (!view || !('making' in view)) throw new Error('no view')
      expect(view.making).toEqual([])
      expect(requests).toHaveLength(1)
    },
  )

  it('makes takes one after another from the whole prompt, at the take size, and lists them', async () => {
    const { takes, file, requests, settled, read, row } = setup()
    expect(await takes.make(file, 'inn', { count: 2 })).toEqual({ ok: true })
    const view = await settled('inn')
    expect(view).toMatchObject({
      ok: true,
      generator: { ok: true },
      chosen: { known: true, take: null },
    })
    if (!view || !('takes' in view)) throw new Error('no view')
    expect(view.takes).toMatchObject([
      { n: 1, width: 1024, height: 640, earlier: false, isNew: true },
      { n: 2, isNew: true },
    ])
    expect(requests).toHaveLength(2)
    expect(requests[0]).toMatchObject({ width: 1024, height: 640, seed: 100, model: 'klein' })
    expect(requests[0]!.prompt).toBe((await row()).prompt)
    expect(read('content-studio/cache/image-takes/inn/1.png')).toBe(bytes(fakePng(64, 40, 100)))
    expect(read('content-studio/cache/image-takes/inn/2.png')).toBe(bytes(fakePng(64, 40, 101)))
    const board = JSON.parse(read('content-studio/cache/images/inn.json'))
    expect(board.next).toBe(3)
    expect(board.takes[0].madeFrom).toEqual((await row()).madeFrom)
  })

  it('guesses what a larger take takes from its number of pixels', async () => {
    let release = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    const { takes, file, settled } = setup(undefined, {}, gate, {
      takeSize: { longSide: 2048 },
    })
    await takes.make(file, 'inn', { count: 1 })
    const view = await takes.view(file, 'inn')
    if (!view || !('making' in view)) throw new Error('no view')
    expect(view.making[0]!.expected).toBe(80)
    release()
    await settled('inn')
  })

  it('paints at the longer side the project file sets', async () => {
    const { takes, file, requests, settled, read } = setup(undefined, {}, undefined, {
      takeSize: { longSide: 1920 },
    })
    await takes.make(file, 'inn', { count: 1 })
    await settled('inn')
    expect(requests[0]).toMatchObject({ width: 1920, height: 1200 })
    expect(JSON.parse(read('content-studio/cache/images/inn.json')).takes[0]).toMatchObject({
      width: 1920,
      height: 1200,
    })
  })

  it('shows takes waiting and being made, and never reuses a number', async () => {
    let release = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    const { takes, file, settled } = setup(undefined, {}, gate)
    await takes.make(file, 'inn', { count: 2 })
    await new Promise((resolve) => setTimeout(resolve, 10))
    const view = await takes.view(file, 'inn')
    if (!view || !('making' in view)) throw new Error('no view')
    expect(view.making.map((m) => [m.n, m.state])).toEqual([
      [1, 'making'],
      [2, 'waiting'],
    ])
    expect(view.making[0]!.expected).toBe(20)
    expect(await takes.making(file)).toEqual({ inn: { takes: 2, left: 40, failed: 0, stopped: 0 } })
    release()
    await settled('inn')
    await takes.make(file, 'inn', { count: 1 })
    const again = await settled('inn')
    if (!again || !('takes' in again)) throw new Error('no view')
    expect(again.takes.map((t) => t.n)).toEqual([1, 2, 3])
    expect(await takes.making(file)).toEqual({})
  })

  it('times a finished take on this computer', async () => {
    let release = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    const { takes, file, settled, read, clock } = setup(undefined, {}, gate)
    await takes.make(file, 'inn', { count: 1 })
    await new Promise((resolve) => setTimeout(resolve, 10))
    clock.now = 25_000
    release()
    await settled('inn')
    expect(JSON.parse(read('content-studio/cache/take-times.json'))).toEqual({ klein: [25] })
  })

  it('expects a take to take as long as the timings on this computer say', async () => {
    const gate = new Promise<void>(() => {})
    const { takes, file, root } = setup(undefined, {}, gate)
    mkdirSync(join(root, 'content-studio/cache'), { recursive: true })
    writeFileSync(join(root, 'content-studio/cache/take-times.json'), '{"klein":[25]}')
    await takes.make(file, 'inn', { count: 1 })
    await new Promise((resolve) => setTimeout(resolve, 10))
    const view = await takes.view(file, 'inn')
    if (!view || !('making' in view)) throw new Error('no view')
    expect(view.making[0]!.expected).toBe(25)
  })

  it('does not count the wait for its turn, and not a stopped take', async () => {
    let release = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    const { takes, file, settled, read, clock } = setup(undefined, {}, gate)
    await takes.make(file, 'inn', { count: 2 })
    await new Promise((resolve) => setTimeout(resolve, 10))
    clock.now = 30_000
    release()
    await settled('inn')
    expect(JSON.parse(read('content-studio/cache/take-times.json'))).toEqual({ klein: [30] })
  })

  it('does not time a take that was stopped', async () => {
    const gate = new Promise<void>(() => {})
    const { takes, file, root, clock } = setup(undefined, {}, gate)
    await takes.make(file, 'inn', { count: 1 })
    await new Promise((resolve) => setTimeout(resolve, 10))
    clock.now = 30_000
    await takes.stop(file, 'inn')
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(existsSync(join(root, 'content-studio/cache/take-times.json'))).toBe(false)
  })

  it('does not time a take that failed', async () => {
    const { takes, file, settled, root } = setup(undefined, {
      [EDITS]: { style: STYLE, images: { inn: { text: 'fail now', gameWas: 'a low inn' } } },
    })
    await takes.make(file, 'inn', { count: 1 })
    await settled('inn')
    expect(existsSync(join(root, 'content-studio/cache/take-times.json'))).toBe(false)
  })

  it('keeps a take that failed with its reason, and Try again makes the same number', async () => {
    const { takes, file, settled } = setup(undefined, {
      [EDITS]: { style: STYLE, images: { inn: { text: 'fail now', gameWas: 'a low inn' } } },
    })
    await takes.make(file, 'inn', { count: 1 })
    const failed = await settled('inn')
    if (!failed || !('failed' in failed)) throw new Error('no view')
    expect(failed.failed).toEqual([{ n: 1, message: expect.stringContaining('out of memory') }])
    expect(failed.takes).toEqual([])
    await setImageWords(file, 'inn', 'a low inn')
    expect(await takes.make(file, 'inn', { retry: 1 })).toEqual({ ok: true })
    const done = await settled('inn')
    if (!done || !('takes' in done)) throw new Error('no view')
    expect(done.takes.map((t) => t.n)).toEqual([1])
    expect(done.failed).toEqual([])
    expect(await takes.make(file, 'inn', { retry: 9 })).toMatchObject({ ok: false })
  })

  it('makes a failed take again once when Try again is pressed twice at once', async () => {
    const { takes, file, settled, requests } = setup(undefined, {
      [EDITS]: { style: STYLE, images: { inn: { text: 'fail now', gameWas: 'a low inn' } } },
    })
    await takes.make(file, 'inn', { count: 1 })
    await settled('inn')
    await setImageWords(file, 'inn', 'a low inn')
    const answers = await Promise.all([
      takes.make(file, 'inn', { retry: 1 }),
      takes.make(file, 'inn', { retry: 1 }),
    ])
    expect(answers.filter((a) => a && 'ok' in a && a.ok)).toHaveLength(1)
    expect(answers.filter((a) => a && 'ok' in a && !a.ok)).toHaveLength(1)
    await settled('inn')
    expect(requests).toHaveLength(2)
  })

  it('reports an image whose takes all failed with no takes being made and its failures counted', async () => {
    const { takes, file, settled } = setup(undefined, {
      [EDITS]: { style: STYLE, images: { inn: { text: 'fail now', gameWas: 'a low inn' } } },
    })
    await takes.make(file, 'inn', { count: 2 })
    await settled('inn')
    expect(await takes.making(file)).toEqual({ inn: { takes: 0, left: 0, failed: 2, stopped: 0 } })
  })

  it('stops the take being made and the ones waiting, and writes nothing for them', async () => {
    let release = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    const { takes, file, root, requests } = setup(undefined, {}, gate)
    await takes.make(file, 'inn', { count: 3 })
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(await takes.stop(file, 'inn')).toEqual({ ok: true, stopped: 3 })
    release()
    await new Promise((resolve) => setTimeout(resolve, 30))
    const view = await takes.view(file, 'inn')
    if (!view || !('takes' in view)) throw new Error('no view')
    expect(view.takes).toEqual([])
    expect(view.making).toEqual([])
    expect(requests).toHaveLength(1)
    expect(existsSync(join(root, 'content-studio/cache/image-takes/inn/1.png'))).toBe(false)
  })

  it('refuses when images cannot be made here, and says what the view shows', async () => {
    const ready = {
      ok: false as const,
      reason: 'mflux' as const,
      message: 'mflux is not on the PATH',
      fix: 'uv tool install mflux',
    }
    const { takes, file } = setup(ready)
    expect(await takes.make(file, 'inn', { count: 1 })).toEqual({
      ok: false,
      message: 'mflux is not on the PATH',
    })
    const view = await takes.view(file, 'inn')
    expect(view).toMatchObject({ ok: true, generator: ready })
  })

  it('knows no image the game does not list, and no unsafe id', async () => {
    const { takes, file } = setup()
    expect(await takes.view(file, 'nope')).toBeNull()
    expect(await takes.make(file, '../x', { count: 1 })).toBeNull()
    expect(await takes.takeFile(file, 'inn', '1')).toBeNull()
  })

  it('marks a take earlier when the words changed since, and not new once seen', async () => {
    const { takes, file, settled } = setup()
    await takes.make(file, 'inn', { count: 2 })
    await settled('inn')
    await setImageWords(file, 'inn', 'a high inn')
    expect(await takes.markSeen(file, 'inn', 2)).toEqual({ ok: true })
    const view = await takes.view(file, 'inn')
    if (!view || !('takes' in view)) throw new Error('no view')
    expect(view.takes.map((t) => [t.n, t.earlier, t.isNew])).toEqual([
      [1, true, true],
      [2, true, false],
    ])
    expect(await takes.markSeen(file, 'inn', 9)).toMatchObject({ ok: false })
  })

  it('serves a take’s picture by number only', async () => {
    const { takes, file, root, settled } = setup()
    await takes.make(file, 'inn', { count: 1 })
    await settled('inn')
    expect(await takes.takeFile(file, 'inn', '1')).toBe(
      join(root, 'content-studio/cache/image-takes/inn/1.png'),
    )
    expect(await takes.takeFile(file, 'inn', '2')).toBeNull()
    expect(await takes.takeFile(file, 'inn', '../1')).toBeNull()
  })
})

describe('choosing', () => {
  async function made(extra: Record<string, unknown> = {}) {
    const s = setup(undefined, extra)
    await s.takes.make(s.file, 'inn', { count: 2 })
    await s.settled('inn')
    return s
  }

  it('writes the picture, the manifest and the lock, and the image is then chosen', async () => {
    const { takes, file, root, read, row } = await made()
    expect(await takes.choose(file, 'inn', 2)).toEqual({ ok: true })
    expect(read('web/images/inn.png')).toBe(read('content-studio/cache/image-takes/inn/2.game.png'))
    expect(JSON.parse(read('web/images/manifest.json'))).toEqual({
      inn: { file: 'inn.png', width: 320, height: 200 },
    })
    expect(read('web/images/manifest.json')).toContain('"width": 320,')
    const lock = JSON.parse(read(LOCK))
    expect(lock.inn).toMatchObject({
      model: 'flux2-klein-4b',
      seed: 101,
      take: 2,
      inputs: {
        text: 'a low inn',
        width: 320,
        height: 200,
        style: { look: 'pixel art', keepOut: 'text', part: null },
        look: { palette: ['#000000'], dithering: 'patterned' },
      },
    })
    expect(read(LOCK)).toStartWith('{\n "inn": {"model":')
    const r = await row()
    expect(r).toMatchObject({ status: 'chosen', chosen: { known: true, take: 2 } })
    const view = await takes.view(file, 'inn')
    if (!view || !('takes' in view)) throw new Error('no view')
    expect(view.chosen).toEqual({ known: true, take: 2 })
    expect(view.takes.map((t) => [t.n, t.isNew])).toEqual([
      [1, true],
      [2, false],
    ])
    expect(await takes.currentFile(file, 'inn')).toBe(join(root, 'web/images/inn.png'))
  })

  it('says the game still shows the chosen take when its picture is gone', async () => {
    const { takes, file, root } = await made()
    await takes.choose(file, 'inn', 2)
    const view = async () => {
      const v = await takes.view(file, 'inn')
      if (!v || !('takes' in v)) throw new Error('no view')
      return v
    }
    expect((await view()).chosenLost).toBeUndefined()
    rmSync(join(root, 'content-studio/cache/image-takes/inn/2.png'))
    expect(await view()).toMatchObject({
      chosen: { known: true, take: null },
      chosenLost: { take: 2, why: 'gone' },
    })
    // With the game's copy gone too, the game shows no take.
    rmSync(join(root, 'web/images/inn.png'))
    expect((await view()).chosenLost).toBeUndefined()
  })

  it('notes on the board which take was last in the game, choosing and un-choosing', async () => {
    const { takes, file, read } = await made()
    const noted = () =>
      JSON.parse(read('content-studio/cache/images/inn.json')).takes.map(
        (t: { inGameAt?: number }) => t.inGameAt,
      )
    await takes.choose(file, 'inn', 1)
    expect(noted()).toEqual([1, undefined])
    await takes.choose(file, 'inn', 2)
    expect(noted()).toEqual([1, 2])
    await takes.choose(file, 'inn', 1)
    expect(noted()).toEqual([3, 2])
    await takes.unchoose(file, 'inn')
    expect(noted()).toEqual([3, 2])
    const view = await takes.view(file, 'inn')
    if (!view || !('takes' in view)) throw new Error('no view')
    expect(view.takes.map((t) => t.inGameAt)).toEqual([3, 2])
  })

  it('notes a take chosen before the studio noted any, when it leaves the game', async () => {
    const { takes, file, read, root } = await made()
    await takes.choose(file, 'inn', 1)
    const board = join(root, 'content-studio/cache/images/inn.json')
    const old = JSON.parse(readFileSync(board, 'utf8'))
    for (const take of old.takes) delete take.inGameAt
    writeFileSync(board, JSON.stringify(old))
    await takes.unchoose(file, 'inn')
    expect(JSON.parse(read('content-studio/cache/images/inn.json')).takes[0].inGameAt).toBe(1)
  })

  it.skipIf(process.getuid?.() === 0)(
    'still chooses and un-chooses when only the note of the take in the game cannot be saved',
    async () => {
      const { takes, file, read, root } = await made()
      await takes.choose(file, 'inn', 1)
      await takes.choose(file, 'inn', 2)
      const boards = join(root, 'content-studio/cache/images')
      const quiet = console.error
      console.error = () => {}
      chmodSync(boards, 0o555)
      try {
        expect(await takes.choose(file, 'inn', 1)).toEqual({ ok: true })
        expect(JSON.parse(read(LOCK)).inn.take).toBe(1)
        expect(await takes.unchoose(file, 'inn')).toEqual({ ok: true })
      } finally {
        console.error = quiet
        chmodSync(boards, 0o755)
      }
    },
  )

  it('keeps the other shown takes shown when one is dropped', async () => {
    const { takes, file, read, root, settled } = await made()
    await takes.make(file, 'inn', { count: 3 })
    const board = join(root, 'content-studio/cache/images/inn.json')
    await takes.choose(file, 'inn', 1)
    await settled('inn')
    const data = JSON.parse(read('content-studio/cache/images/inn.json'))
    const from = { take: 2, words: 'w' }
    Object.assign(data.takes[1], { inGameAt: 1 })
    Object.assign(data.takes[2], { inGameAt: 2, fineTunedFrom: from })
    Object.assign(data.takes[3], { fineTunedFrom: from })
    delete data.takes[0].inGameAt
    writeFileSync(board, JSON.stringify(data))
    expect(await takes.drop(file, 'inn', 3)).toEqual({ ok: true })
    const after = JSON.parse(read('content-studio/cache/images/inn.json')).takes
    const at = (n: number) => after.find((t: { n: number }) => t.n === n).inGameAt ?? 0
    expect(at(4)).toBeGreaterThan(at(2))
    expect(at(1)).toBeGreaterThan(at(4))
  })

  it('choosing the take that is already chosen changes nothing', async () => {
    const { takes, file, read } = await made()
    await takes.choose(file, 'inn', 1)
    const before = read(LOCK)
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect(await takes.choose(file, 'inn', 1)).toEqual({ ok: true })
    expect(read(LOCK)).toBe(before)
  })

  it('goes out of date when the words change, and choosing another replaces the picture', async () => {
    const { takes, file, read, row } = await made()
    await takes.choose(file, 'inn', 1)
    await setImageWords(file, 'inn', 'a high inn')
    expect((await row()).status).toBe('out of date')
    expect(await takes.choose(file, 'inn', 2)).toEqual({ ok: true })
    expect(read('web/images/inn.png')).toBe(read('content-studio/cache/image-takes/inn/2.game.png'))
    expect((await row()).status).toBe('out of date')
    expect(JSON.parse(read(LOCK)).inn.take).toBe(2)
  })

  it('keeps the other images and the other manifest entries, the lock in id order', async () => {
    const hall = { take: 4, inputs: { text: 'w', width: 1, height: 2 } }
    const { takes, file, read } = await made({
      [LOCK]: { zeta: hall, hall },
      'web/images/manifest.json': { hall: { file: 'hall.png', width: 8, height: 8 } },
    })
    await takes.choose(file, 'inn', 1)
    const lock = JSON.parse(read(LOCK))
    expect(Object.keys(lock)).toEqual(['hall', 'inn', 'zeta'])
    expect(lock.hall).toEqual(hall)
    expect(Object.keys(JSON.parse(read('web/images/manifest.json')))).toEqual(['hall', 'inn'])
  })

  it('changes nothing when the lock or the manifest cannot be read', async () => {
    const lockBroken = await made({ [LOCK]: '{ nope' })
    expect(await lockBroken.takes.choose(lockBroken.file, 'inn', 1)).toMatchObject({ ok: false })
    expect(existsSync(join(lockBroken.root, 'web/images/inn.png'))).toBe(false)
    const view = await lockBroken.takes.view(lockBroken.file, 'inn')
    expect(view).toMatchObject({ ok: true, chosen: { known: false } })
    const manifestBroken = await made({ 'web/images/manifest.json': '[1' })
    const result = await manifestBroken.takes.choose(manifestBroken.file, 'inn', 1)
    expect(result).toMatchObject({ ok: false })
    expect(existsSync(join(manifestBroken.root, LOCK))).toBe(false)
    expect(await manifestBroken.takes.choose(manifestBroken.file, 'inn', 9)).toMatchObject({
      ok: false,
    })
  })

  it('un-chooses: the manifest entry, the picture and the lock entry go, the take stays', async () => {
    const { takes, file, root, read, row } = await made()
    expect(await takes.unchoose(file, 'inn')).toMatchObject({ ok: false })
    await takes.choose(file, 'inn', 1)
    expect(await takes.unchoose(file, 'inn')).toEqual({ ok: true })
    expect(existsSync(join(root, 'web/images/inn.png'))).toBe(false)
    expect(JSON.parse(read('web/images/manifest.json'))).toEqual({})
    expect(JSON.parse(read(LOCK))).toEqual({})
    expect((await row()).status).toBe('none yet')
    expect(existsSync(join(root, 'content-studio/cache/image-takes/inn/1.png'))).toBe(true)
    expect(await takes.currentFile(file, 'inn')).toBeNull()
  })

  it.skipIf(process.getuid?.() === 0)(
    'leaves the picture, manifest and lock as they were when the lock cannot be written',
    async () => {
      const { takes, file, root, read } = await made()
      await takes.choose(file, 'inn', 1)
      const picture = readFileSync(join(root, 'web/images/inn.png'))
      const manifest = read('web/images/manifest.json')
      const lock = read(LOCK)
      const studio = join(root, 'content-studio/images')
      chmodSync(studio, 0o555)
      try {
        expect(await takes.unchoose(file, 'inn')).toMatchObject({
          ok: false,
          message: `${refusedSentence('content-studio/images/lock.json')}.`,
        })
      } finally {
        chmodSync(studio, 0o755)
      }
      expect(readFileSync(join(root, 'web/images/inn.png'))).toEqual(picture)
      expect(read('web/images/manifest.json')).toBe(manifest)
      expect(read(LOCK)).toBe(lock)
    },
  )

  it.skipIf(process.getuid?.() === 0)(
    'refuses, changing nothing, when the picture cannot be taken out of the clips folder',
    async () => {
      const { takes, file, root, read } = await made()
      await takes.choose(file, 'inn', 1)
      // The game's manifest has no entry, so the picture is the first thing taken out.
      writeFileSync(join(root, 'web/images/manifest.json'), '{}')
      const manifest = read('web/images/manifest.json')
      const lock = read(LOCK)
      const clips = join(root, 'web/images')
      chmodSync(clips, 0o555)
      try {
        expect(await takes.unchoose(file, 'inn')).toMatchObject({
          ok: false,
          message: `${refusedSentence('web/images/inn.png')}.`,
        })
      } finally {
        chmodSync(clips, 0o755)
      }
      expect(existsSync(join(root, 'web/images/inn.png'))).toBe(true)
      expect(read('web/images/manifest.json')).toBe(manifest)
      expect(read(LOCK)).toBe(lock)
    },
  )

  it('keeps the placed areas on the manifest entry, points as marks: choosing writes them, un-choosing takes them with it', async () => {
    const box = { x: 80, y: 50, width: 160, height: 100, point: { x: 96, y: 60 } }
    const { takes, file, read } = await made({
      'tts/act1/images.json': [{ ...inn, areas: [{ id: 'fountain', title: 'Fountain' }] }],
      [EDITS]: { style: STYLE, images: { inn: { areas: { fountain: box } } } },
    })
    const areas = {
      fountain: { x: 0.25, y: 0.25, width: 0.5, height: 0.5, mark: { x: 0.3, y: 0.3 } },
    }
    await takes.choose(file, 'inn', 1)
    expect(JSON.parse(read('web/images/manifest.json')).inn).toEqual({
      file: 'inn.png',
      width: 320,
      height: 200,
      areas,
    })
    await takes.unchoose(file, 'inn')
    expect(JSON.parse(read('web/images/manifest.json'))).toEqual({})
    await takes.choose(file, 'inn', 1)
    expect(JSON.parse(read('web/images/manifest.json')).inn.areas).toEqual(areas)
  })

  it('gives the game the effects saved for the image, whichever take is chosen', async () => {
    const dust = { on: true, settings: { amount: 1.5 } }
    const { takes, file, read } = await made({
      [EDITS]: { style: STYLE, images: { inn: { effects: { dust } } } },
    })
    const effects = [{ kind: 'dust', settings: { amount: 1.5 } }]
    await takes.choose(file, 'inn', 1)
    expect(JSON.parse(read('web/images/manifest.json')).inn.effects).toEqual(effects)
    await takes.choose(file, 'inn', 2)
    expect(JSON.parse(read('web/images/manifest.json')).inn.effects).toEqual(effects)
  })

  it('gives the game the slow zoom saved for the image, off included, whichever take is chosen', async () => {
    const zoom = { on: true, seconds: 24, percent: 5 }
    const { takes, file, read } = await made({
      [EDITS]: { style: STYLE, images: { inn: { zoom } } },
    })
    await takes.choose(file, 'inn', 1)
    expect(JSON.parse(read('web/images/manifest.json')).inn.zoom).toEqual({
      seconds: 24,
      percent: 5,
    })
    const off = await made({
      [EDITS]: { style: STYLE, images: { inn: { zoom: { ...zoom, on: false } } } },
    })
    await off.takes.choose(off.file, 'inn', 2)
    expect(JSON.parse(off.read('web/images/manifest.json')).inn.zoom).toBeNull()
    const none = await made()
    await none.takes.choose(none.file, 'inn', 1)
    expect('zoom' in JSON.parse(none.read('web/images/manifest.json')).inn).toBe(false)
  })

  describe('the boxes of each take', () => {
    const box = { x: 80, y: 50, width: 160, height: 100 }
    const other = { x: 0, y: 0, width: 32, height: 20 }
    const fountain = { x: 0.25, y: 0.25, width: 0.5, height: 0.5 }
    const withBox = () =>
      made({
        'tts/act1/images.json': [{ ...inn, areas: [{ id: 'fountain', title: 'Fountain' }] }],
        [EDITS]: { style: STYLE, images: { inn: { areas: { fountain: box } } } },
      })
    const manifestAreas = (read: (p: string) => string) =>
      JSON.parse(read('web/images/manifest.json')).inn?.areas

    it('gives the game only the boxes of the take chosen, and gives them back with it', async () => {
      const { takes, file, read } = await withBox()
      await takes.choose(file, 'inn', 1)
      expect(manifestAreas(read)).toEqual({ fountain })
      // The boxes of no take yet went onto the take that was in the game.
      expect(JSON.parse(read(EDITS)).images.inn).toEqual({ takeAreas: { '1': { fountain: box } } })
      expect(await takes.choose(file, 'inn', 2)).toEqual({ ok: true })
      expect(manifestAreas(read)).toBeUndefined()
      expect(JSON.parse(read(EDITS)).images.inn.takeAreas).toEqual({ '1': { fountain: box } })
      expect(await takes.choose(file, 'inn', 1)).toEqual({ ok: true })
      expect(manifestAreas(read)).toEqual({ fountain })
    })

    it('places a box on the take in the game and keeps the other take’s', async () => {
      const { takes, file, read } = await withBox()
      await takes.choose(file, 'inn', 1)
      await takes.choose(file, 'inn', 2)
      expect(await setImageAreaBox(file, 'inn', 'fountain', other)).toEqual({ ok: true })
      expect(manifestAreas(read)).toEqual({ fountain: { x: 0, y: 0, width: 0.1, height: 0.1 } })
      expect(JSON.parse(read(EDITS)).images.inn.takeAreas).toEqual({
        '1': { fountain: box },
        '2': { fountain: { ...other, of: { width: 320, height: 200 } } },
      })
      await takes.choose(file, 'inn', 1)
      expect(manifestAreas(read)).toEqual({ fountain })
    })

    it('keeps a box marked on a take that has left the game on that take (as-glb5)', async () => {
      const { takes, file, read } = await withBox()
      await takes.choose(file, 'inn', 1)
      await takes.choose(file, 'inn', 2)
      expect(await setImageAreaBox(file, 'inn', 'fountain', other, { take: 1 })).toEqual({
        ok: true,
      })
      expect(manifestAreas(read)).toBeUndefined()
      expect(JSON.parse(read(EDITS)).images.inn.takeAreas).toEqual({
        '1': { fountain: { ...other, of: { width: 320, height: 200 } } },
      })
    })

    it('keeps a box for a take this computer’s board has not got (as-glb5)', async () => {
      const { takes, file, read } = await withBox()
      await takes.choose(file, 'inn', 1)
      // The board is in the cache and may have started again, while the boxes are committed.
      expect(await setImageAreaBox(file, 'inn', 'fountain', other, { take: 9 })).toEqual({
        ok: true,
      })
      expect(JSON.parse(read(EDITS)).images.inn.takeAreas['9'].fountain).toMatchObject(other)
    })

    it('keeps the boxes of no take yet on the take in the game when a box is marked on another (as-glb5)', async () => {
      const { takes, file, read } = await withBox()
      await takes.choose(file, 'inn', 1)
      const edits = JSON.parse(read(EDITS))
      edits.images.inn = { areas: { fountain: box } }
      writeFileSync(join(dirname(file), EDITS), JSON.stringify(edits))
      await setImageAreaBox(file, 'inn', 'fountain', other, { take: 2 })
      expect(JSON.parse(read(EDITS)).images.inn.takeAreas).toEqual({
        '1': { fountain: box },
        '2': { fountain: { ...other, of: { width: 320, height: 200 } } },
      })
    })

    it('keeps a box sent from a take that is no longer chosen, with no entry to give it to (as-glb5)', async () => {
      const { takes, file, read } = await withBox()
      await takes.choose(file, 'inn', 1)
      await takes.unchoose(file, 'inn')
      expect(await setImageAreaBox(file, 'inn', 'fountain', other, { take: 1 })).toEqual({
        ok: true,
      })
      expect(JSON.parse(read(EDITS)).images.inn.takeAreas['1'].fountain).toMatchObject(other)
    })

    it.each([
      [320, 120],
      [3840, 1440],
    ])(
      'keeps a box on the same things when Bring all follows a new listed size, %d × %d',
      async (width, height) => {
        const s = await withBox()
        await s.takes.choose(s.file, 'inn', 1)
        await setImageAreaBox(s.file, 'inn', 'fountain', box)
        writeFileSync(
          join(s.root, 'tts/act1/images.json'),
          JSON.stringify([
            { ...inn, width, height, areas: [{ id: 'fountain', title: 'Fountain' }] },
          ]),
        )
        expect(await takes_bringAll(s, {})).toBeNull()
        expect(manifestAreas(s.read)).toEqual({
          fountain: { x: 0.25, y: 0.083333, width: 0.5, height: 0.833333 },
        })
      },
    )

    it('takes the boxes of no take yet along with the next take chosen', async () => {
      const { takes, file, read } = await withBox()
      await takes.choose(file, 'inn', 2)
      expect(manifestAreas(read)).toEqual({ fountain })
      expect(JSON.parse(read(EDITS)).images.inn).toEqual({ takeAreas: { '2': { fountain: box } } })
    })

    it('moves the boxes of no take yet onto the take in the game when it is un-chosen', async () => {
      const { takes, file, read } = await withBox()
      await takes.choose(file, 'inn', 1)
      // Boxes of no take yet, written by hand (or placed before takes kept their own).
      const edits = JSON.parse(read(EDITS))
      edits.images.inn = { areas: { fountain: box } }
      writeFileSync(join(dirname(file), EDITS), JSON.stringify(edits))
      expect(await takes.unchoose(file, 'inn')).toEqual({ ok: true })
      expect(JSON.parse(read(EDITS)).images.inn).toEqual({ takeAreas: { '1': { fountain: box } } })
    })

    it('does not wait forever when a box is saved while the take is un-chosen', async () => {
      const { takes, file } = await withBox()
      await takes.choose(file, 'inn', 1)
      const both = Promise.all([
        takes.unchoose(file, 'inn'),
        setImageAreaBox(file, 'inn', 'fountain', other),
      ])
      const timeout = new Promise((resolve) => setTimeout(() => resolve('stuck'), 3000))
      expect(await Promise.race([both, timeout])).not.toBe('stuck')
    })

    it('refuses Choose and Un-choose, changing nothing, when the edits cannot be read', async () => {
      const { takes, file, read } = await withBox()
      await takes.choose(file, 'inn', 1)
      writeFileSync(
        join(dirname(file), EDITS),
        JSON.stringify({ style: STYLE, images: { inn: { areas: { fountain: { x: 'a' } } } } }),
      )
      for (const answer of [
        await takes.choose(file, 'inn', 2),
        await takes.unchoose(file, 'inn'),
      ]) {
        expect(answer).toMatchObject({ ok: false })
        expect(JSON.stringify(answer)).toContain('The named areas could not be kept')
      }
      expect(JSON.parse(read(LOCK)).inn.take).toBe(1)
    })

    it('keeps a dropped take’s boxes in the edits, its rows reading Place again with no take to name', async () => {
      const { takes, file, read, row } = await withBox()
      await takes.choose(file, 'inn', 1)
      await takes.choose(file, 'inn', 2)
      expect(await takes.drop(file, 'inn', 1)).toEqual({ ok: true })
      expect(JSON.parse(read(EDITS)).images.inn.takeAreas).toEqual({ '1': { fountain: box } })
      expect((await row()).areas[0]).toMatchObject({ placed: false, elsewhereGone: true })
    })
  })

  it('accepts changed words and style: the chosen take counts as made from them, up to date again', async () => {
    const { takes, file, root, read, row } = await made()
    await takes.choose(file, 'inn', 1)
    const picture = read('web/images/inn.png')
    await setImageWords(file, 'inn', 'a high inn')
    writeStyle(root, { look: 'oil paint', keepOut: 'text', palette: ['#000000'], parts: {} })
    expect((await row()).reasons).toEqual(['the words', 'the style'])
    expect(await takes.accept(file, 'inn')).toEqual({ ok: true })
    expect((await row()).status).toBe('chosen')
    const chosen = JSON.parse(read(LOCK)).inn
    expect([chosen.inputs.text, chosen.inputs.style, chosen.take]).toEqual([
      'a high inn',
      { look: 'oil paint', keepOut: 'text', part: null },
      1,
    ])
    expect(read('web/images/inn.png')).toBe(picture)
  })

  it('puts an accepted take back out of date: the words and style it was made from, picture untouched', async () => {
    const { takes, file, root, read, row } = await made()
    await takes.choose(file, 'inn', 1)
    expect(await takes.unaccept(file, 'inn')).toEqual({
      ok: false,
      message: 'Nothing was accepted for this take.',
    })
    const picture = read('web/images/inn.png')
    await setImageWords(file, 'inn', 'a high inn')
    writeStyle(root, { look: 'oil paint', keepOut: 'text', palette: ['#000000'], parts: {} })
    await takes.accept(file, 'inn')
    expect((await row()).status).toBe('chosen')
    expect(await takes.unaccept(file, 'inn')).toEqual({ ok: true })
    expect((await row()).reasons).toEqual(['the words', 'the style'])
    expect(JSON.parse(read(LOCK)).inn.take).toBe(1)
    expect(read('web/images/inn.png')).toBe(picture)
  })

  it.skipIf(process.getuid?.() === 0)(
    'refuses an accept or an undo with the lock file named when it cannot be written, the lock as it was',
    async () => {
      const { takes, file, root, read } = await made()
      await takes.choose(file, 'inn', 1)
      await setImageWords(file, 'inn', 'a high inn')
      const refused = {
        ok: false as const,
        message: `${refusedSentence(LOCK)}.`,
      }
      const folder = join(root, 'content-studio/images')
      const chosen = read(LOCK)
      chmodSync(folder, 0o555)
      try {
        expect(await takes.accept(file, 'inn')).toEqual(refused)
      } finally {
        chmodSync(folder, 0o755)
      }
      expect(read(LOCK)).toBe(chosen)
      await takes.accept(file, 'inn')
      const accepted = read(LOCK)
      chmodSync(folder, 0o555)
      try {
        expect(await takes.unaccept(file, 'inn')).toEqual(refused)
      } finally {
        chmodSync(folder, 0o755)
      }
      expect(read(LOCK)).toBe(accepted)
    },
  )

  it.skipIf(process.getuid?.() === 0)(
    'refuses a choice with the lock file named when it cannot be written, the picture, manifest and lock as they were',
    async () => {
      const { takes, file, root, read } = await made()
      await takes.choose(file, 'inn', 1)
      const was = ['web/images/inn.png', 'web/images/manifest.json', LOCK].map(read)
      const folder = join(root, 'content-studio/images')
      chmodSync(folder, 0o555)
      try {
        expect(await takes.choose(file, 'inn', 2)).toEqual({
          ok: false,
          message: `${refusedSentence(LOCK)}.`,
        })
      } finally {
        chmodSync(folder, 0o755)
      }
      expect(['web/images/inn.png', 'web/images/manifest.json', LOCK].map(read)).toEqual(was)
    },
  )

  it.skipIf(process.getuid?.() === 0)(
    'refuses a choice whose lock cannot be written without leaving the new take’s patch in the game',
    async () => {
      const door = { id: 'door', title: 'The door', text: 'the door is gone' }
      const s = setup(undefined, {
        'tts/act1/images.json': [{ ...inn, patches: [door] }],
        [`${patchFolder('inn', 'door')}/board.json`]: {
          next: 2,
          takes: [
            {
              n: 1,
              base: 2,
              seed: 1,
              words: 'old',
              area: { x: 0, y: 0, width: 8, height: 8 },
              seen: true,
            },
          ],
          chosen: { '2': 1 },
          inGame: { '2': 1 },
        },
      })
      writeFileSync(join(s.root, patchGameOf('inn', 'door', 1)), fakePng(320, 200, 7))
      await s.takes.make(s.file, 'inn', { count: 2 })
      await s.settled('inn')
      await s.takes.choose(s.file, 'inn', 1)
      const folder = join(s.root, 'content-studio/images')
      chmodSync(folder, 0o555)
      try {
        expect(await s.takes.choose(s.file, 'inn', 2)).toMatchObject({ ok: false })
      } finally {
        chmodSync(folder, 0o755)
      }
      expect(existsSync(join(s.root, 'web/images/inn.door.png'))).toBe(false)
      expect(await s.takes.choose(s.file, 'inn', 2)).toEqual({ ok: true })
      expect(existsSync(join(s.root, 'web/images/inn.door.png'))).toBe(true)
    },
  )

  it('writes nothing while the lock cannot be read', async () => {
    const { takes, file, root, read } = await made()
    await takes.choose(file, 'inn', 1)
    await setImageWords(file, 'inn', 'a high inn')
    writeFileSync(join(root, LOCK), '{ broken')
    expect(await takes.accept(file, 'inn')).toEqual({
      ok: false,
      message: 'The images lock could not be read.',
    })
    expect(read(LOCK)).toBe('{ broken')
  })

  it('refuses to accept a changed size, which bringing settles, or an image with nothing to accept', async () => {
    const { takes, file, root, read, row } = await made()
    expect(await takes.accept(file, 'inn')).toEqual({
      ok: false,
      message: 'No take is chosen for this image.',
    })
    await takes.choose(file, 'inn', 1)
    expect(await takes.accept(file, 'inn')).toEqual({
      ok: false,
      message: 'Nothing has changed since the take was chosen.',
    })
    writeFileSync(
      join(root, 'tts/act1/images.json'),
      JSON.stringify([
        { ...inn, text: 'a high inn', width: 160 },
        { ...inn, id: 'hall', title: 'Hall' },
      ]),
    )
    const before = read(LOCK)
    expect(await takes.accept(file, 'inn')).toEqual({
      ok: false,
      message:
        "A changed size cannot be accepted: the image was made at 320×200 and is now 160×200. Bring the image to the game's look instead.",
    })
    expect(read(LOCK)).toBe(before)
    expect((await row()).status).toBe('out of date')
  })

  it('drops a take that is not chosen, and refuses the chosen one', async () => {
    const { takes, file, root } = await made()
    await takes.choose(file, 'inn', 2)
    expect(await takes.drop(file, 'inn', 2)).toMatchObject({ ok: false })
    expect(await takes.drop(file, 'inn', 1)).toEqual({ ok: true })
    expect(existsSync(join(root, 'content-studio/cache/image-takes/inn/1.png'))).toBe(false)
    const view = await takes.view(file, 'inn')
    if (!view || !('takes' in view)) throw new Error('no view')
    expect(view.takes.map((t) => t.n)).toEqual([2])
    expect(await takes.drop(file, 'inn', 1)).toMatchObject({ ok: false })
  })

  it('refuses a drop while the lock cannot be read', async () => {
    const { takes, file } = await made({ [LOCK]: '{ nope' })
    expect(await takes.drop(file, 'inn', 1)).toMatchObject({ ok: false })
  })

  it('plays the game’s own image when none is chosen', async () => {
    const own = setup(undefined, {
      'tts/act1/images.json': [{ ...inn, file: 'web/own.png' }],
    })
    expect(await own.takes.currentFile(own.file, 'inn')).toBeNull()
    mkdirSync(join(own.root, 'web'), { recursive: true })
    writeFileSync(join(own.root, 'web/own.png'), 'own')
    expect(await own.takes.currentFile(own.file, 'inn')).toBe(join(own.root, 'web/own.png'))
  })
})

describe('image models', () => {
  const viewOf = async (s: ReturnType<typeof setup>) => {
    const view = await s.takes.view(s.file, 'inn')
    if (!view || !('takes' in view)) throw new Error('no view')
    return view
  }

  it('reports the project’s model and which models are here', async () => {
    const s = setup(undefined, {}, undefined, { model: 'z-image-turbo', here: { klein: false } })
    expect(await viewOf(s)).toMatchObject({
      projectModel: 'z-image-turbo',
      models: [
        { id: 'klein', installed: false },
        { id: 'z-image-turbo', installed: true },
        { id: 'qwen-image', installed: true },
      ],
      generator: { ok: true },
    })
  })

  it('cannot make images only when none of the three models can run', async () => {
    const none = setup(undefined, {}, undefined, {
      here: { klein: false, 'z-image-turbo': false, 'qwen-image': false },
    })
    expect(await viewOf(none)).toMatchObject({ generator: { ok: false } })
    const onlyQwen = setup(undefined, {}, undefined, {
      here: { klein: false, 'z-image-turbo': false },
    })
    expect(await viewOf(onlyQwen)).toMatchObject({ generator: { ok: true } })
    expect(await onlyQwen.takes.make(onlyQwen.file, 'inn', { count: 1 })).toMatchObject({
      ok: true,
    })
    await onlyQwen.settled('inn')
    expect(onlyQwen.requests[0]!.model).toBe('qwen-image')
    const noMflux = setup({
      ok: false,
      reason: 'mflux',
      message: 'mflux is not on the PATH',
      fix: 'x',
    })
    expect(await viewOf(noMflux)).toMatchObject({ generator: { ok: false } })
  })

  it('makes a take with the model asked for, and records it', async () => {
    const s = setup()
    expect(await s.takes.make(s.file, 'inn', { count: 1, model: 'z-image-turbo' })).toEqual({
      ok: true,
    })
    const view = (await s.settled('inn')) as Awaited<ReturnType<typeof viewOf>>
    expect(s.requests[0]!.model).toBe('z-image-turbo')
    expect(view.takes[0]!.model).toBe('z-image-turbo')
    expect(JSON.parse(s.read('content-studio/cache/images/inn.json')).takes[0].model).toBe(
      'z-image-turbo',
    )
  })

  it('without a model asked for, uses the project’s, else the other one that is here', async () => {
    const main = setup(undefined, {}, undefined, { model: 'z-image-turbo' })
    await main.takes.make(main.file, 'inn', { count: 1 })
    await main.settled('inn')
    expect(main.requests[0]!.model).toBe('z-image-turbo')
    const missing = setup(undefined, {}, undefined, { here: { klein: false } })
    await missing.takes.make(missing.file, 'inn', { count: 1 })
    await missing.settled('inn')
    expect(missing.requests[0]!.model).toBe('z-image-turbo')
  })

  it('refuses a model that is not on this computer, making nothing', async () => {
    const s = setup(undefined, {}, undefined, { here: { 'z-image-turbo': false } })
    expect(await s.takes.make(s.file, 'inn', { count: 1, model: 'z-image-turbo' })).toEqual({
      ok: false,
      message: 'Z-Image-Turbo is not on this computer. Setup says how to download it.',
    })
    expect(s.requests).toEqual([])
  })

  it('remakes a failed take with the model it was asked with', async () => {
    const s = setup(undefined, {
      [EDITS]: { style: STYLE, images: { inn: { text: 'fail now', gameWas: 'a low inn' } } },
    })
    await s.takes.make(s.file, 'inn', { count: 1, model: 'z-image-turbo' })
    await s.settled('inn')
    await setImageWords(s.file, 'inn', 'a low inn')
    await s.takes.make(s.file, 'inn', { retry: 1 })
    await s.settled('inn')
    expect(s.requests.map((r) => r.model)).toEqual(['z-image-turbo', 'z-image-turbo'])
  })

  it('expects a take as long as its model takes', async () => {
    let release = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    const s = setup(undefined, {}, gate)
    await s.takes.make(s.file, 'inn', { count: 1, model: 'z-image-turbo' })
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect((await viewOf(s)).making[0]!.expected).toBe(60)
    expect(await s.takes.making(s.file)).toEqual({
      inn: { takes: 1, left: 60, failed: 0, stopped: 0 },
    })
    release()
    await s.settled('inn')
  })
})

describe('making for a whole act', () => {
  const chosenInn = async (s: ReturnType<typeof setup>) => {
    await s.takes.make(s.file, 'inn', { count: 1 })
    await s.settled('inn')
    expect(await s.takes.choose(s.file, 'inn', 1)).toEqual({ ok: true })
  }

  it('reports Setup’s model, each model’s state and whether images can be made', async () => {
    const s = setup(undefined, {}, undefined, { here: { klein: false } })
    expect(await s.takes.modelState(s.file)).toEqual({
      ok: true,
      main: 'klein',
      ready: true,
      states: {
        klein: { download: 'absent', failed: false },
        'z-image-turbo': { download: 'whole', failed: false },
        'qwen-image': { download: 'whole', failed: false },
      },
    })
  })

  it('makes four takes for every image with no chosen take, and none for the chosen', async () => {
    const s = setup()
    await chosenInn(s)
    expect(await s.takes.makeAll(s.file, 'act1')).toEqual({
      ok: true,
      images: ['hall'],
      takes: 4,
    })
    await s.settled('hall')
    const hall = await s.takes.view(s.file, 'hall')
    const inn = await s.takes.view(s.file, 'inn')
    if (!hall || !('takes' in hall) || !inn || !('takes' in inn)) throw new Error('no view')
    expect(hall.takes.map((t) => t.n)).toEqual([1, 2, 3, 4])
    expect(inn.takes.map((t) => t.n)).toEqual([1])
  })

  it('makes the takes on the other model when Setup’s is not on this computer', async () => {
    const s = setup(undefined, {}, undefined, { here: { klein: false } })
    expect(await s.takes.makeAll(s.file, 'act1')).toMatchObject({ ok: true, takes: 8 })
    await s.settled('inn')
    await s.settled('hall')
    expect(s.requests).toHaveLength(8)
    expect(new Set(s.requests.map((r) => r.model))).toEqual(new Set(['z-image-turbo']))
  })

  it('leaves out an image already making takes', async () => {
    let release = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    const s = setup(undefined, {}, gate)
    await s.takes.make(s.file, 'inn', { count: 1 })
    expect(await s.takes.makeAll(s.file, 'act1')).toEqual({
      ok: true,
      images: ['hall'],
      takes: 4,
    })
    expect(await s.takes.making(s.file)).toMatchObject({
      inn: { takes: 1 },
      hall: { takes: 4 },
    })
    release()
    await s.settled('hall')
  })

  it('makes nothing and says so when images cannot be made', async () => {
    const s = setup(undefined, {}, undefined, {
      here: { klein: false, 'z-image-turbo': false, 'qwen-image': false },
    })
    expect(await s.takes.makeAll(s.file, 'act1')).toMatchObject({ ok: false })
    expect(await s.takes.making(s.file)).toEqual({})
  })

  it('makes nothing when one image is refused, and stops the ones already queued', async () => {
    let release = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    const s = setup(undefined, {}, gate)
    mkdirSync(join(s.root, 'content-studio/cache/images'), { recursive: true })
    writeFileSync(join(s.root, 'content-studio/cache/images/hall.json'), '{ not json')
    expect(await s.takes.makeAll(s.file, 'act1')).toMatchObject({ ok: false })
    expect(Object.values(await s.takes.making(s.file)).every((m) => m.takes === 0)).toBe(true)
    release()
  })

  it('makes a shared image once, and it shows as making in every act', async () => {
    let release = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    const s = setup(undefined, { 'tts/act2/images.json': [inn] }, gate)
    expect(await s.takes.makeAll(s.file, 'act1')).toMatchObject({ ok: true, takes: 8 })
    expect(await s.takes.makeAll(s.file, 'act2')).toEqual({ ok: true, images: [], takes: 0 })
    expect((await s.takes.making(s.file)).inn).toMatchObject({ takes: 4 })
    release()
  })

  it('knows no act the game does not list', async () => {
    const s = setup()
    expect(await s.takes.makeAll(s.file, 'nowhere')).toBeNull()
    expect(await s.takes.stopAll(s.file, 'nowhere')).toBeNull()
  })

  it('stops every take of the act that is waiting or being made, and counts them', async () => {
    let release = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    const s = setup(undefined, {}, gate)
    await s.takes.makeAll(s.file, 'act1')
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(await s.takes.stopAll(s.file, 'act1')).toEqual({ ok: true, stopped: 8 })
    expect(await s.takes.making(s.file)).toEqual({
      inn: { takes: 0, left: 0, failed: 0, stopped: 4 },
      hall: { takes: 0, left: 0, failed: 0, stopped: 4 },
    })
    release()
  })
})

describe('the summary of a press on an act is kept by the studio', () => {
  it('is there for a caller who never saw the press, says it runs, and is per act', async () => {
    let release = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    const s = setup(
      undefined,
      { 'tts/act2/images.json': [{ ...inn, id: 'yard', title: 'Yard' }] },
      gate,
    )
    expect(await s.takes.batch(s.file, 'act1')).toBeNull()
    await s.takes.makeAll(s.file, 'act1')
    expect(await s.takes.batch(s.file, 'act1')).toEqual({
      total: 8,
      images: ['inn', 'hall'],
      failedBefore: { inn: 0, hall: 0 },
      stoppedBefore: { inn: 0, hall: 0 },
      running: true,
    })
    expect(await s.takes.batch(s.file, 'act2')).toBeNull()
    release()
    await s.settled('inn')
    await s.settled('hall')
    expect(await s.takes.batch(s.file, 'act1')).toMatchObject({ total: 8, running: false })
    expect(await s.takes.batch(s.file, 'nowhere')).toBeNull()
  })

  it('is forgotten by closeBatch, and by takes started by hand once it has ended', async () => {
    const s = setup()
    await s.takes.makeAll(s.file, 'act1')
    await s.settled('inn')
    await s.settled('hall')
    expect(await s.takes.closeBatch(s.file, 'act1')).toEqual({ ok: true })
    expect(await s.takes.batch(s.file, 'act1')).toBeNull()
    await s.takes.makeAll(s.file, 'act1')
    await s.settled('inn')
    await s.settled('hall')
    expect(await s.takes.batch(s.file, 'act1')).toMatchObject({
      stoppedBefore: { inn: 0, hall: 0 },
    })
    await s.takes.make(s.file, 'inn', { count: 1 })
    expect(await s.takes.batch(s.file, 'act1')).toBeNull()
  })

  it('goes on while takes are started by hand during the press, and takes the stops before it as given', async () => {
    let release = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    const s = setup(undefined, {}, gate)
    await s.takes.make(s.file, 'inn', { count: 1 })
    await s.takes.stop(s.file, 'inn')
    await s.takes.makeAll(s.file, 'act1')
    await s.takes.make(s.file, 'inn', { count: 1 })
    expect(await s.takes.batch(s.file, 'act1')).toMatchObject({
      total: 8,
      stoppedBefore: { inn: 1, hall: 0 },
      running: true,
    })
    release()
  })
})

describe('the game’s look', () => {
  const warm = ['#000000', '#ffffff', '#ff0000']
  const style = (extra: object = {}) => ({
    [EDITS]: {
      style: { look: 'pixel art', keepOut: 'text', palette: warm, parts: {}, ...extra },
      images: {},
    },
  })
  /** Two takes made under `files`' style. */
  async function made(files: Record<string, unknown> = style()) {
    const s = setup(undefined, files, undefined, { pictures: 'full' })
    await s.takes.make(s.file, 'inn', { count: 2 })
    await s.settled('inn')
    return s
  }
  const decode = (root: string, path: string) =>
    decodePng(new Uint8Array(readFileSync(join(root, path))))
  const coloursOf = (p: { data: Uint8Array }) => {
    const seen = new Set<string>()
    for (let i = 0; i < p.data.length; i += 4)
      seen.add(`${p.data[i]},${p.data[i + 1]},${p.data[i + 2]}`)
    return seen
  }
  const takesOf = async (s: Awaited<ReturnType<typeof made>>) => {
    const view = await s.takes.view(s.file, 'inn')
    if (!view || !('takes' in view)) throw new Error('no view')
    return view
  }

  it('brings a take to the listed size and the palette as soon as it is made, keeping the model’s picture', async () => {
    const s = await made()
    const game = decode(s.root, 'content-studio/cache/image-takes/inn/1.game.png')
    expect([game.width, game.height]).toEqual([320, 200])
    for (const c of coloursOf(game)) {
      expect(['0,0,0', '255,255,255', '255,0,0']).toContain(c)
    }
    const model = decode(s.root, 'content-studio/cache/image-takes/inn/1.png')
    expect([model.width, model.height]).toEqual([1024, 640])
    const view = await takesOf(s)
    expect(view.takes.map((t) => [t.look, t.cropped])).toEqual([
      ['ready', false],
      ['ready', false],
    ])
    expect(view.lookError).toBeNull()
    const board = JSON.parse(s.read('content-studio/cache/images/inn.json'))
    expect(board.takes[0].look).toBe((await s.row()).look.key)
  })

  it('shows a take as being brought until the game’s version is there', async () => {
    const s = await made()
    const marks = (globalThis as unknown as Record<string, Map<string, Set<number>>>)
      .contentStudioImageTakesMarks!
    marks.set(`${s.file}\0inn`, new Set([1]))
    const view = await takesOf(s)
    expect(view.takes.map((t) => t.look)).toEqual(['bringing', 'ready'])
    expect(view.busy).toBe(true)
    marks.delete(`${s.file}\0inn`)
    expect((await takesOf(s)).busy).toBe(false)
  })

  it('never shows a take as of an old look when it is brought to the look while the page reads', async () => {
    const s = setup(undefined, {}, undefined, { pictures: 'full' })
    const picture = join(s.root, 'content-studio/cache/image-takes/inn/1.png')
    // The bring reads the take's picture with `arrayBuffer`, the page asks whether it `exists`:
    // each can be held.
    let bringStarted = () => {}
    const started = new Promise<void>((resolve) => (bringStarted = resolve))
    let releaseBring = () => {}
    const bringHeld = new Promise<void>((resolve) => (releaseBring = resolve))
    // The page asks three times: reading the game's images, once more for the take's list, and again after it read the board.
    let pageAsks: (() => Promise<void>) | null = null
    let asked = 0
    const realFile = Bun.file
    const spy = spyOn(Bun, 'file').mockImplementation(((
      path: string,
      options?: BlobPropertyBag,
    ) => {
      const real = realFile(path, options)
      if (path !== picture) return real
      return new Proxy(real, {
        get(target, prop) {
          if (prop === 'arrayBuffer')
            return async () => {
              bringStarted()
              await bringHeld
              return target.arrayBuffer()
            }
          if (prop === 'exists' && pageAsks && ++asked === 3) {
            const before = pageAsks
            pageAsks = null
            return async () => {
              await before()
              return target.exists()
            }
          }
          const value: unknown = Reflect.get(target, prop, target)
          return typeof value === 'function' ? value.bind(target) : value
        },
      })
    }) as typeof Bun.file)
    try {
      await s.takes.make(s.file, 'inn', { count: 1 })
      await started
      // The page has read the board, the take not yet brought; the bring ends before it asks.
      pageAsks = async () => {
        releaseBring()
        for (let i = 0; i < 400; i++) {
          const other = await s.takes.view(s.file, 'inn')
          if (other && 'takes' in other && other.takes[0]?.look === 'ready') return
          await new Promise((resolve) => setTimeout(resolve, 5))
        }
        throw new Error('the take was never brought')
      }
      const view = await s.takes.view(s.file, 'inn')
      if (!view || !('takes' in view)) throw new Error('no view')
      expect(view.takes[0]!.look).toBe('bringing')
    } finally {
      releaseBring()
      spy.mockRestore()
    }
  })

  it('is the same game’s version every time it is made from the same picture and look', async () => {
    const s = await made()
    const first = s.read('content-studio/cache/image-takes/inn/1.game.png')
    await takes_bringAll(s, { palette: warm, dithering: 'patterned' })
    expect(s.read('content-studio/cache/image-takes/inn/1.game.png')).toBe(first)
  })

  it('keeps the take, as the model made it, when the style cannot be used, and says what to fix', async () => {
    const s = await made(style({ palette: ['#000000', '#7fb0e'] }))
    const view = await takesOf(s)
    expect(view.takes.map((t) => t.look)).toEqual(['missing', 'missing'])
    expect(view.lookError).toBe(
      "Can't bring this take to the game's look: the style's palette has a colour that isn't one: palette 2, “#7fb0e”.",
    )
    expect(existsSync(join(s.root, 'content-studio/cache/image-takes/inn/1.png'))).toBe(true)
    expect(existsSync(join(s.root, 'content-studio/cache/image-takes/inn/1.game.png'))).toBe(false)
    expect(await s.takes.choose(s.file, 'inn', 1)).toEqual({
      ok: false,
      message: view.lookError!,
    })
    expect(existsSync(join(s.root, 'web/images/inn.png'))).toBe(false)
  })

  it('tells a take that was never brought, or whose game version is gone, from one with an old look', async () => {
    const s = await made()
    rmSync(join(s.root, 'content-studio/cache/image-takes/inn/1.game.png'))
    expect((await takesOf(s)).takes.map((t) => t.look)).toEqual(['missing', 'ready'])
    // none is chosen, so only its takes count as old, and Bring all makes the version again
    expect(await s.row()).toMatchObject({ looksOld: false, takesOld: true })
    expect(await takes_bringAll(s, { palette: warm })).toBeNull()
    expect(existsSync(join(s.root, 'content-studio/cache/image-takes/inn/1.game.png'))).toBe(true)
    expect((await takesOf(s)).takes.map((t) => t.look)).toEqual(['ready', 'ready'])
    // a version with no note on the board was brought to no known look
    const board = JSON.parse(s.read('content-studio/cache/images/inn.json'))
    delete board.takes[0].look
    writeFileSync(join(s.root, 'content-studio/cache/images/inn.json'), JSON.stringify(board))
    expect((await takesOf(s)).takes.map((t) => t.look)).toEqual(['old', 'ready'])
  })

  it('serves the game’s version of a take by number only', async () => {
    const s = await made()
    expect(await s.takes.gameFile(s.file, 'inn', '1')).toBe(
      join(s.root, 'content-studio/cache/image-takes/inn/1.game.png'),
    )
    expect(await s.takes.gameFile(s.file, 'inn', '9')).toBeNull()
    expect(await s.takes.gameFile(s.file, 'inn', '../1')).toBeNull()
  })

  it('chooses the game’s version: clip, manifest at the listed size, and the look in the lock', async () => {
    const s = await made()
    expect(await s.takes.choose(s.file, 'inn', 2)).toEqual({ ok: true })
    expect(s.read('web/images/inn.png')).toBe(
      s.read('content-studio/cache/image-takes/inn/2.game.png'),
    )
    expect(JSON.parse(s.read('web/images/manifest.json')).inn).toEqual({
      file: 'inn.png',
      width: 320,
      height: 200,
    })
    expect(JSON.parse(s.read(LOCK)).inn.inputs.look).toEqual({
      palette: warm,
      dithering: 'patterned',
    })
    expect((await s.row()).looksOld).toBe(false)
  })

  it('brings a take with an old look to the look when it is chosen', async () => {
    const s = await made()
    writeStyle(s.root, { look: 'pixel art', keepOut: 'text', palette: ['#ff0000'], parts: {} })
    expect((await takesOf(s)).takes.map((t) => t.look)).toEqual(['old', 'old'])
    expect(await s.takes.choose(s.file, 'inn', 1)).toEqual({ ok: true })
    const clip = decode(s.root, 'web/images/inn.png')
    expect(coloursOf(clip)).toEqual(new Set(['255,0,0']))
    expect((await takesOf(s)).takes.map((t) => t.look)).toEqual(['ready', 'old'])
  })
})

/** Brings every old image to the look and waits for the run. */
async function takes_bringAll(
  s: { takes: ReturnType<typeof createImageTakes>; file: string; root: string },
  style: object,
) {
  writeStyle(s.root, { look: 'pixel art', keepOut: 'text', parts: {}, ...style })
  expect(await s.takes.bringAll(s.file)).toEqual({ ok: true })
  for (let i = 0; i < 400; i++) {
    const run = s.takes.lookRun(s.file)
    if (!run || !run.running) return run
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error('the run never ended')
}

describe('bringing everything to a new look', () => {
  const warm = ['#000000', '#ffffff', '#ff0000']
  async function chosenImages() {
    const files = {
      [EDITS]: {
        style: { look: 'pixel art', keepOut: 'text', palette: warm, parts: {} },
        images: {},
      },
    }
    const s = setup(undefined, files, undefined, { pictures: 'full' })
    await s.takes.make(s.file, 'inn', { count: 2 })
    await s.takes.make(s.file, 'hall', { count: 1 })
    await s.settled('inn')
    await s.settled('hall')
    await s.takes.choose(s.file, 'inn', 2)
    return s
  }
  const colours = (s: { root: string }, path: string) => {
    const p = decodePng(new Uint8Array(readFileSync(join(s.root, path))))
    const seen = new Set<string>()
    for (let i = 0; i < p.data.length; i += 4)
      seen.add(`${p.data[i]},${p.data[i + 1]},${p.data[i + 2]}`)
    return seen
  }

  /** The game lists the inn at another size from now on. */
  const resizeInn = (root: string) =>
    writeFileSync(
      join(root, 'tts/act1/images.json'),
      JSON.stringify([
        { ...inn, width: 160 },
        { ...inn, id: 'hall', title: 'Hall' },
      ]),
    )

  it('no longer names a failed image once a new take of it is chosen (as-78j5)', async () => {
    const s = await chosenImages()
    await s.takes.make(s.file, 'hall', { count: 1 })
    await s.settled('hall')
    await s.takes.choose(s.file, 'hall', 1)
    rmSync(join(s.root, 'content-studio/cache/image-takes/inn/2.png'))
    rmSync(join(s.root, 'content-studio/cache/image-takes/hall/1.png'))
    writeFileSync(
      join(s.root, 'tts/act1/images.json'),
      JSON.stringify([
        { ...inn, width: 160 },
        { ...inn, id: 'hall', title: 'Hall', width: 160 },
      ]),
    )
    await takes_bringAll(s, { palette: warm })
    const named = async () =>
      (await s.takes.notices(s.file))!.run!.failed.map((failure) => failure.id)
    expect(await named()).toEqual(['inn', 'hall'])
    expect(await s.takes.choose(s.file, 'hall', 2)).toEqual({ ok: true })
    expect(await named()).toEqual(['inn'])
    // the look changing again makes the new take old, but it has lost nothing to be named for
    writeStyle(s.root, { look: 'pixel art', keepOut: 'text', parts: {}, palette: ['#000000'] })
    expect((await s.row('hall')).looksOld).toBe(true)
    expect(await named()).toEqual(['inn'])
  })

  it('brings a resized image to its new size once, and a second run leaves it as it is', async () => {
    const s = await chosenImages()
    resizeInn(s.root)
    expect((await s.row('inn')).looksOld).toBe(true)
    const run = await takes_bringAll(s, { palette: warm })
    expect(run).toBeNull()
    expect((await s.row('inn')).looksOld).toBe(false)
    // bringing is enough for a changed size: no new take is asked for afterwards
    expect((await s.row('inn')).reasons).toEqual([])
    expect((await s.row('inn')).status).toBe('chosen')
    expect((await readImages(s.root, await openProjectOk(s.file), []))!.lookNotice).toBeNull()
    // the made-at size stays as it was: the look holds the size the picture was brought to
    expect(JSON.parse(s.read(LOCK)).inn.inputs).toMatchObject({
      width: 320,
      height: 200,
      look: { palette: warm, dithering: 'patterned', width: 160, height: 200 },
    })
    const clip = statSync(join(s.root, 'web/images/inn.png')).mtimeMs
    const lock = s.read(LOCK)
    await new Promise((resolve) => setTimeout(resolve, 5))
    await takes_bringAll(s, { palette: warm })
    expect(statSync(join(s.root, 'web/images/inn.png')).mtimeMs).toBe(clip)
    expect(s.read(LOCK)).toBe(lock)
  })

  it('keeps a take made at the old size, chosen after a resize, at the look it was brought to', async () => {
    const s = await chosenImages()
    resizeInn(s.root)
    expect(await s.takes.choose(s.file, 'inn', 1)).toEqual({ ok: true })
    // Take 1 was brought to the size the game asks for, so choosing it leaves nothing out of date.
    expect((await s.row('inn')).reasons).toEqual([])
    expect(JSON.parse(s.read(LOCK)).inn.inputs).toMatchObject({
      width: 320,
      height: 200,
      look: { width: 160, height: 200 },
    })
    // Take 2 is still at the old size: the game's picture is not old, only that take is (as-j9uw).
    expect(await s.row('inn')).toMatchObject({ looksOld: false, takesOld: true })
    // Once it is brought, nothing looks old.
    expect(await takes_bringAll(s, { palette: warm })).toBeNull()
    expect((await s.row('inn')).looksOld).toBe(false)
  })

  it('notices the change, then brings the takes and the chosen picture from the model’s pictures without making anything again', async () => {
    const s = await chosenImages()
    const made = s.requests.length
    writeStyle(s.root, {
      look: 'pixel art',
      keepOut: 'text',
      palette: ['#00ff00', '#0000ff'],
      parts: {},
    })
    const summary = await readImages(s.root, await openProjectOk(s.file), [])
    expect(summary!.lookNotice).toEqual({ count: 1, takesOnly: 1, changed: ['its palette'] })
    expect((await s.row('inn')).looksOld).toBe(true)
    // the game keeps what it has until the button is pressed
    expect(colours(s, 'web/images/inn.png')).not.toContain('0,255,0')
    const model = s.read('content-studio/cache/image-takes/inn/2.png')
    // These tests read pixels, so the model's pictures are as big as a real take.
    const taken = readFileSync(join(s.root, 'content-studio/cache/image-takes/inn/2.png'))
    expect(pngSize(taken)).toEqual({ width: 1024, height: 640 })

    const run = await takes_bringAll(s, { palette: ['#00ff00', '#0000ff'] })
    expect(run).toBeNull()
    expect(s.requests).toHaveLength(made)
    expect(s.read('content-studio/cache/image-takes/inn/2.png')).toBe(model)
    for (const c of colours(s, 'web/images/inn.png')) expect(['0,255,0', '0,0,255']).toContain(c)
    for (const c of colours(s, 'content-studio/cache/image-takes/hall/1.game.png')) {
      expect(['0,255,0', '0,0,255']).toContain(c)
    }
    expect(JSON.parse(s.read(LOCK)).inn.inputs.look).toEqual({
      palette: ['#00ff00', '#0000ff'],
      dithering: 'patterned',
    })
    expect((await s.row('inn')).looksOld).toBe(false)
    expect((await s.row('hall')).looksOld).toBe(false)
    const after = await readImages(s.root, await openProjectOk(s.file), [])
    expect(after!.lookNotice).toBeNull()
  })

  it('counts its progress, refuses a second run while one goes, and reports the images it could not bring', async () => {
    const s = await chosenImages()
    rmSync(join(s.root, 'content-studio/cache/image-takes/inn/2.png'))
    writeStyle(s.root, { look: 'pixel art', keepOut: 'text', palette: ['#00ff00'], parts: {} })
    const first = await s.takes.bringAll(s.file)
    expect(first).toEqual({ ok: true })
    expect(s.takes.lookRun(s.file)).toMatchObject({ running: true, total: 2 })
    expect(await s.takes.bringAll(s.file)).toEqual({
      ok: false,
      message: 'Images are already being brought to the new look.',
    })
    let run = s.takes.lookRun(s.file)
    for (let i = 0; i < 400 && run?.running; i++) {
      await new Promise((resolve) => setTimeout(resolve, 5))
      run = s.takes.lookRun(s.file)
    }
    expect(run).toEqual({
      running: false,
      total: 2,
      done: 2,
      failed: [{ id: 'inn', title: 'Inn', reason: 'missing' }],
    })
    // the old look stays for the image that could not be brought
    expect((await s.row('inn')).looksOld).toBe(true)
    expect((await s.row('hall')).looksOld).toBe(false)
  })

  it('names an image whose chosen take lost its picture, before Bring all (as-e82d)', async () => {
    const s = await chosenImages()
    rmSync(join(s.root, 'content-studio/cache/image-takes/inn/2.png'))
    resizeInn(s.root)
    const summary = await readImages(s.root, await openProjectOk(s.file), [])
    expect(summary!.lookNotice).toMatchObject({ needImageTake: [(await s.row('inn')).title] })
  })

  it('names it too when only another take has the old look, and when the board is gone (as-e82d)', async () => {
    const needed = async (s: { root: string; file: string }) =>
      (await readImages(s.root, await openProjectOk(s.file), []))!.lookNotice?.needImageTake
    const s = await chosenImages()
    resizeInn(s.root)
    expect(await takes_bringAll(s, { palette: warm })).toBeNull()
    rmSync(join(s.root, 'content-studio/cache/image-takes/inn/2.png'))
    // nothing is old, so Bring all would not touch the image
    expect(await needed(s)).toBeUndefined()
    // take 1 alone is old, but Bring all renders the chosen take with it, and fails
    rmSync(join(s.root, 'content-studio/cache/image-takes/inn/1.game.png'))
    expect(await needed(s)).toEqual(['Inn'])
    expect((await takes_bringAll(s, { palette: warm }))?.failed).toEqual([
      { id: 'inn', title: 'Inn', reason: 'missing' },
    ])

    // a fresh clone has the lock and none of the takes
    const clone = await chosenImages()
    rmSync(join(clone.root, 'content-studio/cache'), { recursive: true })
    expect(await needed(clone)).toBeUndefined()
    resizeInn(clone.root)
    expect(await needed(clone)).toEqual(['Inn'])
  })

  it('brings an image several acts list once', async () => {
    const s = setup(undefined, {
      'tts/act2/images.json': [inn],
      [EDITS]: {
        style: { look: 'pixel art', keepOut: 'text', palette: warm, parts: {} },
        images: {},
      },
    })
    await s.takes.make(s.file, 'inn', { count: 1 })
    await s.settled('inn')
    await s.takes.choose(s.file, 'inn', 1)
    writeStyle(s.root, { look: 'pixel art', keepOut: 'text', palette: ['#ff00ff'], parts: {} })
    expect(await s.takes.bringAll(s.file)).toEqual({ ok: true })
    expect(s.takes.lookRun(s.file)).toMatchObject({ total: 1 })
  })

  it('starts one run when it is pressed twice at once', async () => {
    const s = await chosenImages()
    writeStyle(s.root, { look: 'pixel art', keepOut: 'text', palette: ['#00ff00'], parts: {} })
    const [a, b] = await Promise.all([s.takes.bringAll(s.file), s.takes.bringAll(s.file)])
    expect([a, b].filter((r) => r && 'ok' in r && r.ok)).toHaveLength(1)
    let run = s.takes.lookRun(s.file)
    for (let i = 0; i < 400 && run?.running; i++) {
      await new Promise((resolve) => setTimeout(resolve, 5))
      run = s.takes.lookRun(s.file)
    }
    expect(run).toBeNull()
    expect((await s.row('inn')).looksOld).toBe(false)
  })

  it('does nothing when every picture is up to date', async () => {
    const s = await chosenImages()
    expect(await s.takes.bringAll(s.file)).toEqual({ ok: true })
    expect(s.takes.lookRun(s.file)).toBeNull()
  })
})

/** The opened project of a test repository. */
async function openProjectOk(file: string) {
  const opened = await openProject(file)
  if (!opened.ok) throw new Error('project')
  return opened.project
}

describe('the failure of a model’s last take', () => {
  const words = (w: string) => ({
    [EDITS]: { style: STYLE, images: { inn: { text: w, gameWas: 'a low inn' } } },
  })
  const health = (file: string) => createImageHealth().read(file)

  it('remembers the last line of the tool’s error, the image and the take, and a working take clears it', async () => {
    const { takes, file, settled } = setup(undefined, words('tool now'))
    await takes.make(file, 'inn', { count: 1 })
    await settled('inn')
    expect((await health(file)).klein).toMatchObject({
      image: 'inn',
      take: 1,
      error: 'FileNotFoundError: model.safetensors',
    })
    const view = await takes.view(file, 'inn')
    if (!view || !('models' in view)) throw new Error('no view')
    expect(view.models.find((m) => m.id === 'klein')).toMatchObject({
      download: 'whole',
      failed: true,
    })
    // Another model's working take leaves it; the model's own working take clears it.
    await takes.make(file, 'hall', { count: 1, model: 'z-image-turbo' })
    await settled('hall')
    expect((await health(file)).klein).toBeDefined()
    await takes.make(file, 'hall', { count: 1, model: 'klein' })
    await settled('hall')
    expect(await health(file)).toEqual({})
  })

  it('keeps a failure the page shows as a sentence for a take that did not end in the tool’s error', async () => {
    const { takes, file, settled } = setup(undefined, words('fail now'))
    await takes.make(file, 'inn', { count: 1 })
    await settled('inn')
    expect((await health(file)).klein?.error).toBe('The image generator: out of memory.')
  })

  it('keeps the sentence when the tool’s error had no last line', async () => {
    const { takes, file, settled } = setup(undefined, words('tool silent'))
    await takes.make(file, 'inn', { count: 1 })
    await settled('inn')
    expect((await health(file)).klein?.error).toBe('Klein could not load.')
  })

  it('records nothing for a take that was stopped', async () => {
    let release = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    const { takes, file } = setup(undefined, words('tool now'), gate)
    await takes.make(file, 'inn', { count: 1 })
    await new Promise((resolve) => setTimeout(resolve, 10))
    await takes.stop(file, 'inn')
    release()
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(await health(file)).toEqual({})
  })
})

describe('a fine-tuned take', () => {
  it('says what it was fine-tuned from, and a take made before says nothing', async () => {
    const { takes, file, root } = setup(undefined, {
      'content-studio/cache/images/inn.json': {
        next: 3,
        takes: [1, 2].map((n) => ({
          n,
          seed: n,
          model: 'black-forest-labs/FLUX.2-klein-4B',
          width: 1024,
          height: 640,
          madeFrom: { words: 'a low inn', style: 'x', width: 320, height: 200 },
          ...(n === 2 ? { fineTunedFrom: { take: 1, words: 'Add a cat' } } : {}),
        })),
      },
    })
    for (const n of [1, 2]) {
      mkdirSync(join(root, 'content-studio/cache/image-takes/inn'), { recursive: true })
      writeFileSync(
        join(root, `content-studio/cache/image-takes/inn/${n}.png`),
        fakePng(1024, 640, n),
      )
    }
    const view = await takes.view(file, 'inn')
    if (!view || !('takes' in view)) throw new Error('no view')
    expect(view.takes.map((t) => t.fineTunedFrom)).toEqual([
      undefined,
      { take: 1, words: 'Add a cat' },
    ])
  })
})

describe('adding a fine-tuned take', () => {
  const made = {
    png: fakePng(1024, 640, 9),
    model: 'black-forest-labs/FLUX.2-klein-4B',
    seed: 9,
    words: 'Add a cat',
  }
  it('adds the next take with its picture and what it came from, made from the image’s words now', async () => {
    const { takes, file, read, row, root, settled } = setup()
    await takes.make(file, 'inn', { count: 1 })
    await settled('inn')
    const answer = await takes.addTake(file, 'inn', { ...made, from: null })
    expect(answer).toEqual({ ok: true, n: 2 })
    expect(read('content-studio/cache/image-takes/inn/2.png')).toBe(bytes(made.png))
    const board = JSON.parse(read('content-studio/cache/images/inn.json'))
    expect(board.next).toBe(3)
    expect(board.takes[1]).toMatchObject({
      n: 2,
      seed: 9,
      width: 1024,
      height: 640,
      madeFrom: (await row()).madeFrom,
      fineTunedFrom: { take: null, words: 'Add a cat' },
      seen: false,
    })
    expect(existsSync(join(root, 'content-studio/cache/image-takes/inn/1.png'))).toBe(true)
  })
  it('copies the words and style of the take it came from, not the image’s now', async () => {
    const { takes, file, read, settled } = setup()
    await takes.make(file, 'inn', { count: 1 })
    await settled('inn')
    await setImageWords(file, 'inn', 'a high inn')
    expect(await takes.addTake(file, 'inn', { ...made, from: 1 })).toEqual({ ok: true, n: 2 })
    const board = JSON.parse(read('content-studio/cache/images/inn.json'))
    expect(board.takes[1].madeFrom).toEqual(board.takes[0].madeFrom)
    expect(board.takes[1].fineTunedFrom).toEqual({ take: 1, words: 'Add a cat' })
  })
  it('of the chosen take after an accept, is made from what was accepted: choosing it leaves the image up to date', async () => {
    const { takes, file, root, row, settled } = setup()
    await takes.make(file, 'inn', { count: 1 })
    await settled('inn')
    await takes.choose(file, 'inn', 1)
    await setImageWords(file, 'inn', 'a high inn')
    writeStyle(root, { look: 'oil paint', keepOut: 'text', palette: ['#000000'], parts: {} })
    expect(await takes.accept(file, 'inn')).toEqual({ ok: true })
    expect(await takes.addTake(file, 'inn', { ...made, from: 1 })).toEqual({ ok: true, n: 2 })
    expect(await takes.choose(file, 'inn', 2)).toEqual({ ok: true })
    expect((await row()).reasons).toEqual([])
    expect((await row()).status).toBe('chosen')
  })
  it('ignores a lock entry with the take’s number that is of another take', async () => {
    const { takes, file, read, root, settled } = setup()
    await takes.make(file, 'inn', { count: 1 })
    await settled('inn')
    await takes.choose(file, 'inn', 1)
    // A board made again numbers from 1, so the lock can name a take that is no longer this one.
    const lock = JSON.parse(read(LOCK))
    lock.inn = { ...lock.inn, seed: lock.inn.seed + 1, words: 'a high inn' }
    writeFileSync(join(root, LOCK), JSON.stringify(lock))
    expect(await takes.addTake(file, 'inn', { ...made, from: 1 })).toEqual({ ok: true, n: 2 })
    const board = JSON.parse(read('content-studio/cache/images/inn.json'))
    expect(board.takes[1].madeFrom).toEqual(board.takes[0].madeFrom)
  })
  it('of a take not in the game keeps that take’s own words and style, whatever was accepted', async () => {
    const { takes, file, read, settled } = setup()
    await takes.make(file, 'inn', { count: 2 })
    await settled('inn')
    await takes.choose(file, 'inn', 1)
    await setImageWords(file, 'inn', 'a high inn')
    expect(await takes.accept(file, 'inn')).toEqual({ ok: true })
    expect(await takes.addTake(file, 'inn', { ...made, from: 2 })).toEqual({ ok: true, n: 3 })
    const board = JSON.parse(read('content-studio/cache/images/inn.json'))
    expect(board.takes[2].madeFrom).toEqual(board.takes[1].madeFrom)
  })
  it('of the chosen take after an accept and a resize, is up to date: choosing brings the take to the size', async () => {
    const { takes, file, row, settled, root } = setup()
    await takes.make(file, 'inn', { count: 1 })
    await settled('inn')
    await takes.choose(file, 'inn', 1)
    await setImageWords(file, 'inn', 'a high inn')
    expect(await takes.accept(file, 'inn')).toEqual({ ok: true })
    writeFileSync(
      join(root, 'tts/act1/images.json'),
      JSON.stringify([
        { ...inn, text: 'a high inn', width: 160 },
        { ...inn, id: 'hall', title: 'Hall' },
      ]),
    )
    expect(await takes.addTake(file, 'inn', { ...made, from: 1 })).toEqual({ ok: true, n: 2 })
    expect(await takes.choose(file, 'inn', 2)).toEqual({ ok: true })
    expect((await row()).reasons).toEqual([])
  })
  it('is null for an image the game does not list', async () => {
    const { takes, file } = setup()
    expect(await takes.addTake(file, 'nowhere', { ...made, from: null })).toBeNull()
  })
})

describe('going back to an accepted take', () => {
  const BOARD = 'content-studio/cache/images/inn.json'
  const oil = { look: 'oil paint', keepOut: 'text', palette: ['#000000'], parts: {} }
  const made = {
    png: fakePng(1024, 640, 9),
    model: 'black-forest-labs/FLUX.2-klein-4B',
    seed: 9,
    words: 'Add a cat',
  }

  /** Two takes of Inn, Take 1 in the game and accepted for new words. */
  async function acceptedOne() {
    const s = setup()
    await s.takes.make(s.file, 'inn', { count: 2 })
    await s.settled('inn')
    await s.takes.choose(s.file, 'inn', 1)
    await setImageWords(s.file, 'inn', 'a high inn')
    expect(await s.takes.accept(s.file, 'inn')).toEqual({ ok: true })
    return s
  }

  it('is not marked earlier words once accepted, in the game or after it left, until undone', async () => {
    const { takes, file } = await acceptedOne()
    const earlier = async () => {
      const view = await takes.view(file, 'inn')
      if (!view || !('takes' in view)) throw new Error('no view')
      return view.takes.map((t) => [t.n, t.earlier])
    }
    expect(await earlier()).toEqual([
      [1, false],
      [2, true],
    ])
    await takes.choose(file, 'inn', 2)
    expect(await earlier()).toEqual([
      [1, false],
      [2, true],
    ])
    await takes.choose(file, 'inn', 1)
    expect(await earlier()).toEqual([
      [1, false],
      [2, true],
    ])
    expect(await takes.unaccept(file, 'inn')).toEqual({ ok: true })
    expect(await earlier()).toEqual([
      [1, true],
      [2, true],
    ])
  })

  it('is up to date again after a fine-tune of it was chosen in between', async () => {
    const { takes, file, row } = await acceptedOne()
    const tuned = await takes.addTake(file, 'inn', { ...made, from: 1 })
    expect(tuned).toEqual({ ok: true, n: 3 })
    await takes.choose(file, 'inn', 3)
    expect(await takes.choose(file, 'inn', 1)).toEqual({ ok: true })
    expect((await row()).reasons).toEqual([])
    expect((await row()).status).toBe('chosen')
  })

  it('names only what changed since the accept, which Accept can count again', async () => {
    const { takes, file, root, row } = await acceptedOne()
    await takes.choose(file, 'inn', 2)
    writeStyle(root, oil)
    await takes.choose(file, 'inn', 1)
    expect((await row()).reasons).toEqual(['the style'])
    expect(await takes.accept(file, 'inn')).toEqual({ ok: true })
    await takes.choose(file, 'inn', 2)
    await takes.choose(file, 'inn', 1)
    expect((await row()).reasons).toEqual([])
  })

  it('accepts a words change on a take brought to a new size, never refusing for the size', async () => {
    const { takes, file, root, row } = await acceptedOne()
    await takes.choose(file, 'inn', 2)
    writeFileSync(
      join(root, 'tts/act1/images.json'),
      JSON.stringify([
        { ...inn, text: 'a high inn', width: 160 },
        { ...inn, id: 'hall', title: 'Hall' },
      ]),
    )
    await takes.choose(file, 'inn', 1)
    await setImageWords(file, 'inn', 'a very high inn')
    const changes = (await row()).changes.map((c) => ('name' in c ? c.name : c.note))
    expect(changes).not.toContain('the size')
    expect(await takes.accept(file, 'inn')).toEqual({ ok: true })
    expect((await row()).reasons).toEqual([])
  })

  it('shows nothing changed after a resize once the take is chosen, brought to the size', async () => {
    const { takes, file, root, row } = await acceptedOne()
    await takes.choose(file, 'inn', 2)
    writeFileSync(
      join(root, 'tts/act1/images.json'),
      JSON.stringify([
        { ...inn, text: 'a high inn', width: 160 },
        { ...inn, id: 'hall', title: 'Hall' },
      ]),
    )
    await takes.choose(file, 'inn', 1)
    expect((await row()).reasons).toEqual([])
  })

  it('leaves a take never accepted out of date for everything', async () => {
    const { takes, file, root, row } = await acceptedOne()
    writeStyle(root, oil)
    await takes.choose(file, 'inn', 2)
    expect((await row()).reasons).toEqual(['the words', 'the style'])
  })

  it('does not remember an accept that was taken back', async () => {
    const { takes, file, read, row } = await acceptedOne()
    await takes.choose(file, 'inn', 2)
    await takes.choose(file, 'inn', 1)
    expect(await takes.unaccept(file, 'inn')).toEqual({ ok: true })
    await takes.choose(file, 'inn', 2)
    await takes.choose(file, 'inn', 1)
    expect((await row()).reasons).toEqual(['the words'])
    expect(JSON.parse(read(BOARD)).takes[0].accepted).toBeUndefined()
  })

  it('still has it after a restart of the studio', async () => {
    const { takes, file, row } = await acceptedOne()
    await takes.choose(file, 'inn', 2)
    const restarted = createImageTakes({
      upscaler: createFakeUpscaler(),
      generator: fakeGenerator().generator,
      queue: createSerial(),
      free: () => {},
    })
    await restarted.choose(file, 'inn', 1)
    expect((await row()).reasons).toEqual([])
  })

  it('keeps it when the take in the game is chosen again for a new look', async () => {
    const { takes, file, root, row } = await acceptedOne()
    writeStyle(root, { ...STYLE, palette: ['#ffffff'] })
    expect(await takes.choose(file, 'inn', 1)).toEqual({ ok: true })
    expect((await row()).reasons).toEqual([])
  })

  it('keeps it through Un-choose', async () => {
    const { takes, file, row } = await acceptedOne()
    expect(await takes.unchoose(file, 'inn')).toEqual({ ok: true })
    await takes.choose(file, 'inn', 1)
    expect((await row()).reasons).toEqual([])
  })

  it('un-chooses though the board cannot be read', async () => {
    const { takes, file, root, read } = await acceptedOne()
    writeFileSync(join(root, BOARD), '{ broken')
    expect(await takes.unchoose(file, 'inn')).toEqual({ ok: true })
    expect(JSON.parse(read(LOCK))).toEqual({})
  })

  it('makes a fine-tune finishing after it left the game from what was accepted', async () => {
    const { takes, file, row } = await acceptedOne()
    await takes.choose(file, 'inn', 2)
    expect(await takes.addTake(file, 'inn', { ...made, from: 1 })).toEqual({ ok: true, n: 3 })
    await takes.choose(file, 'inn', 3)
    expect((await row()).reasons).toEqual([])
  })

  it.skipIf(process.getuid?.() === 0)(
    'refuses a choose or an Un-choose when the accept cannot be saved, the game as it was',
    async () => {
      const { takes, file, root, read } = await acceptedOne()
      const lock = read(LOCK)
      const picture = read('web/images/inn.png')
      const refused = {
        ok: false as const,
        message: `${refusedSentence(BOARD)}.`,
      }
      const folder = join(root, 'content-studio/cache/images')
      chmodSync(folder, 0o555)
      try {
        expect(await takes.choose(file, 'inn', 2)).toEqual(refused)
        expect(await takes.unchoose(file, 'inn')).toEqual(refused)
      } finally {
        chmodSync(folder, 0o755)
      }
      expect(read(LOCK)).toBe(lock)
      expect(read('web/images/inn.png')).toBe(picture)
    },
  )

  it('cannot say what an image it does not find is behind by', async () => {
    const { takes, file } = await acceptedOne()
    expect(await takes.behind(file, 'inn')).toEqual([])
    expect(await takes.behind(file, 'nowhere')).toBeNull()
  })
})

describe('copying another image', () => {
  /** A project where Hall has a chosen take, ready to be copied into Inn. */
  async function withHallChosen() {
    const s = setup()
    await s.takes.make(s.file, 'hall', { count: 2 })
    await s.settled('hall')
    expect(await s.takes.choose(s.file, 'hall', 2)).toEqual({ ok: true })
    s.requests.length = 0
    return s
  }
  const boardOf = (read: (p: string) => string, id: string) =>
    JSON.parse(read(`content-studio/cache/images/${id}.json`))

  it('adds the source’s chosen picture as the next take, not chosen, with no model run', async () => {
    const { takes, file, read, requests, settled, root } = await withHallChosen()
    const lockBefore = read(LOCK)
    const sourceBoard = read('content-studio/cache/images/hall.json')
    const manifest = read('web/images/manifest.json')
    expect(await takes.copyFrom(file, 'inn', 'hall')).toEqual({ ok: true, n: 1 })
    expect(requests).toEqual([])
    const view = await settled('inn')
    if (!view || !('ok' in view) || !view.ok) throw new Error('view')
    expect(view.takes).toHaveLength(1)
    expect(view.takes[0]).toMatchObject({
      n: 1,
      isNew: true,
      earlier: false,
      look: 'ready',
      copiedFrom: { title: 'Hall', take: 2 },
      model: null,
    })
    const copied = readFileSync(join(root, 'content-studio/cache/image-takes/inn/1.png'))
    const source = readFileSync(join(root, 'content-studio/cache/image-takes/hall/2.png'))
    expect(copied.equals(source)).toBe(true)
    // Nothing of the source, the lock or the game's files changed.
    expect(read('content-studio/cache/images/hall.json')).toBe(sourceBoard)
    expect(read(LOCK)).toBe(lockBefore)
    expect(read('web/images/manifest.json')).toBe(manifest)
    expect(boardOf(read, 'inn').next).toBe(2)
    // The next copy is the next number.
    expect(await takes.copyFrom(file, 'inn', 'hall')).toEqual({ ok: true, n: 2 })
  })

  /** The pixels of a take's own picture. */
  const pictureAt = (root: string, id: string, n: number) =>
    decodePng(
      new Uint8Array(readFileSync(join(root, `content-studio/cache/image-takes/${id}/${n}.png`))),
    )
  const pixel = (p: { width: number; data: Uint8Array }, x: number, y: number) => [
    ...p.data.subarray((y * p.width + x) * 4, (y * p.width + x) * 4 + 3),
  ]
  /** Writes Hall's chosen picture: `wide` pixels wide and 200 high, red as its left half, blue as its right. */
  function paintHall(root: string, wide: number) {
    const data = new Uint8Array(wide * 200 * 4)
    for (let y = 0; y < 200; y++)
      for (let x = 0; x < wide; x++)
        data.set(x < wide / 2 ? [200, 0, 0, 255] : [0, 0, 200, 255], (y * wide + x) * 4)
    writeFileSync(
      join(root, 'content-studio/cache/image-takes/hall/2.png'),
      encodePng({ width: wide, height: 200, data }),
    )
  }

  it('crops another shape to fill, keeping the part asked for', async () => {
    const { takes, file, settled, root } = await withHallChosen()
    paintHall(root, 640)
    // Inn is 320 × 200, so 320 of the 640 are kept.
    expect(await takes.copyFrom(file, 'inn', 'hall')).toEqual({ ok: true, n: 1 })
    expect(await takes.copyFrom(file, 'inn', 'hall', { ...START_FIT, x: 1 })).toEqual({
      ok: true,
      n: 2,
    })
    expect(await takes.copyFrom(file, 'inn', 'hall', { ...START_FIT, x: 0, closer: 2 })).toEqual({
      ok: true,
      n: 3,
    })
    await settled('inn')
    const middle = pictureAt(root, 'inn', 1)
    expect([middle.width, middle.height]).toEqual([320, 200])
    expect(pixel(middle, 0, 0)).toEqual([200, 0, 0])
    expect(pixel(middle, 319, 0)).toEqual([0, 0, 200])
    expect(pixel(pictureAt(root, 'inn', 2), 0, 0)).toEqual([0, 0, 200])
    const closer = pictureAt(root, 'inn', 3)
    expect([closer.width, closer.height]).toEqual([160, 100])
    expect(pixel(closer, 159, 99)).toEqual([200, 0, 0])
  })

  it('shows the whole picture with borders of the colour asked for', async () => {
    const { takes, file, settled, root } = await withHallChosen()
    paintHall(root, 640)
    expect(
      await takes.copyFrom(file, 'inn', 'hall', { ...START_FIT, way: 'whole', colour: '#ffffff' }),
    ).toEqual({ ok: true, n: 1 })
    await settled('inn')
    const whole = pictureAt(root, 'inn', 1)
    expect([whole.width, whole.height]).toEqual([640, 400])
    expect(pixel(whole, 0, 0)).toEqual([255, 255, 255])
    expect(pixel(whole, 0, 100)).toEqual([200, 0, 0])
  })

  it('never cuts thin borders off as worn edges, in the copy or a take made from it', async () => {
    const { takes, file, settled, read, root } = await withHallChosen()
    // 350 × 200 into 320 × 200: borders thin enough to be taken for a worn rim.
    paintHall(root, 350)
    const fit = { ...START_FIT, way: 'whole' as const, colour: '#ffffff' }
    await takes.copyFrom(file, 'inn', 'hall', fit)
    await settled('inn')
    // The same bytes again, from another image that copies the bordered copy.
    await takes.choose(file, 'inn', 1)
    await takes.copyFrom(file, 'hall', 'inn')
    // And a fine-tune of the bordered take.
    const png = readFileSync(join(root, 'content-studio/cache/image-takes/inn/1.png'))
    const made = { png: new Uint8Array(png), model: 'm', seed: 9, words: 'Add a cat' }
    expect(await takes.addTake(file, 'inn', { ...made, from: 1 })).toEqual({ ok: true, n: 2 })
    takes.release(file, 'inn', 2)
    await takes.choose(file, 'inn', 2)
    const view = await settled('inn')
    if (!view || !('ok' in view) || !view.ok) throw new Error('view')
    expect(view.takes.map((t) => t.edges)).toEqual([undefined, undefined])
    const kept = { bordered: true, trim: null }
    expect(boardOf(read, 'inn').takes[0]).toMatchObject(kept)
    expect(boardOf(read, 'inn').takes[1]).toMatchObject(kept)
    expect(boardOf(read, 'hall').takes.at(-1)).toMatchObject(kept)
  })

  it('stretches the picture to this shape', async () => {
    const { takes, file, settled, root } = await withHallChosen()
    paintHall(root, 640)
    await takes.copyFrom(file, 'inn', 'hall', { ...START_FIT, way: 'stretch' })
    await settled('inn')
    const stretched = pictureAt(root, 'inn', 1)
    expect([stretched.width, stretched.height]).toEqual([320, 200])
    expect(pixel(stretched, 0, 0)).toEqual([200, 0, 0])
    expect(pixel(stretched, 319, 199)).toEqual([0, 0, 200])
  })

  it('measures a take’s picture: its size and the colour of its edges', async () => {
    const { takes, file, root } = await withHallChosen()
    paintHall(root, 640)
    expect(await takes.measureTake(file, 'hall', '2')).toEqual({
      width: 640,
      height: 200,
      edge: '#640064',
    })
    expect(await takes.measureTake(file, 'hall', '9')).toBeNull()
    expect(await takes.measureTake(file, 'hall', '../2')).toBeNull()
    writeFileSync(join(root, 'content-studio/cache/image-takes/hall/2.png'), 'not a picture')
    expect(await takes.measureTake(file, 'hall', '2')).toBeNull()
  })

  it('never goes out of date when the image’s words change, and choosing it records the words then', async () => {
    const { takes, file, settled, read, root, row } = await withHallChosen()
    await takes.copyFrom(file, 'inn', 'hall')
    await settled('inn')
    await setImageWords(file, 'inn', 'a different inn')
    const view = await settled('inn')
    if (!view || !('ok' in view) || !view.ok) throw new Error('view')
    expect(view.takes[0]!.earlier).toBe(false)
    expect(await takes.choose(file, 'inn', 1)).toEqual({ ok: true })
    expect(JSON.parse(read(LOCK)).inn.inputs.text).toBe('a different inn')
    expect((await row('inn')).status).not.toBe('out-of-date')
    expect(existsSync(join(root, 'web/images/inn.png'))).toBe(true)
  })

  it('chosen and then fine-tuned, passes on the words the game counts it from, at its own size', async () => {
    const { takes, file, settled, read, root } = await withHallChosen()
    await takes.copyFrom(file, 'inn', 'hall')
    await settled('inn')
    const own = boardOf(read, 'inn').takes[0].madeFrom
    await setImageWords(file, 'inn', 'a different inn')
    // The game resizes the image, so the entry records another size than the copy's own.
    writeFileSync(
      join(root, 'tts/act1/images.json'),
      JSON.stringify([
        { ...inn, width: 160 },
        { ...inn, id: 'hall', title: 'Hall' },
      ]),
    )
    expect(await takes.choose(file, 'inn', 1)).toEqual({ ok: true })
    expect(JSON.parse(read(LOCK)).inn.inputs.width).toBe(160)
    const made = { png: fakePng(1024, 640, 9), model: 'm', seed: 9, words: 'Add a cat' }
    expect(await takes.addTake(file, 'inn', { ...made, from: 1 })).toEqual({ ok: true, n: 2 })
    expect(boardOf(read, 'inn').takes[1].madeFrom).toEqual({ ...own, words: 'a different inn' })
  })

  it('refuses an unknown image, the image itself, and one with no chosen take, adding nothing', async () => {
    const { takes, file, read } = await withHallChosen()
    expect(await takes.copyFrom(file, 'nowhere', 'hall')).toBeNull()
    expect(await takes.copyFrom(file, 'inn', 'inn')).toEqual({
      ok: false,
      message: 'An image cannot be copied into itself.',
    })
    expect(await takes.copyFrom(file, 'hall', 'inn')).toMatchObject({
      ok: false,
      message: 'Inn has no picture in the game yet.',
    })
    expect(await takes.copyFrom(file, 'inn', 'gone')).toEqual({
      ok: false,
      message: 'gone is not an image of the game.',
    })
    expect(existsSync(join(dirname(file), 'content-studio/cache/images/inn.json'))).toBe(false)
    expect(read(LOCK)).toContain('hall')
  })

  it('does not name the game when refusing for pictures of a list of no act (as-agp5)', async () => {
    const { takes, file, settled } = setup(undefined, {
      'content-studio.json': projectJson({
        images: {
          ...images,
          from: { ...images.from, lists: [{ id: 'steam', title: 'Steam', file: 'steam.json' }] },
        },
      }),
      'tts/act1/images.json': [],
      'steam.json': [inn, { ...inn, id: 'hall', title: 'Hall' }],
    })
    expect(await takes.copyFrom(file, 'hall', 'inn')).toMatchObject({
      ok: false,
      message: 'Inn has no chosen picture yet.',
    })
    await takes.make(file, 'inn', { count: 1 })
    await settled('inn')
    expect(await takes.choose(file, 'inn', 1)).toEqual({ ok: true })
    expect(await takes.drop(file, 'inn', 1)).toEqual({
      ok: false,
      message: 'That take is the chosen one; choose another first.',
    })
  })

  it('takes only the part that fills this shape of a picture of another shape', async () => {
    const { takes, file, settled, root } = setup(undefined, {
      'tts/act1/images.json': [
        inn,
        { id: 'wide', title: 'Wide', text: 'a hall', width: 640, height: 200 },
      ],
    })
    await takes.make(file, 'wide', { count: 1 })
    await settled('wide')
    await takes.choose(file, 'wide', 1)
    writeFileSync(join(root, 'content-studio/cache/image-takes/wide/1.png'), fakePng(640, 200, 3))
    expect(await takes.copyFrom(file, 'inn', 'wide')).toEqual({ ok: true, n: 1 })
    const view = await settled('inn')
    if (!view || !('ok' in view) || !view.ok) throw new Error('view')
    // Inn (320 × 200) keeps the middle 320 of Wide's 640.
    expect(view.takes[0]).toMatchObject({ width: 320, height: 200, look: 'ready' })
  })

  it.skipIf(process.getuid?.() === 0)(
    'names the file when it cannot be written, and adds no take',
    async () => {
      const { takes, file, root, settled } = await withHallChosen()
      mkdirSync(join(root, 'content-studio/cache/image-takes/inn'), { recursive: true })
      chmodSync(join(root, 'content-studio/cache/image-takes/inn'), 0o555)
      const logged: unknown[][] = []
      const quiet = console.error
      console.error = (...args: unknown[]) => void logged.push(args)
      try {
        expect(await takes.copyFrom(file, 'inn', 'hall')).toEqual({
          ok: false,
          message: `${refusedSentence('content-studio/cache/image-takes/inn/1.png')}.`,
        })
        expect(logged).toEqual([['copying the picture failed', expect.any(WriteRefused)]])
      } finally {
        console.error = quiet
        chmodSync(join(root, 'content-studio/cache/image-takes/inn'), 0o755)
      }
      const view = await settled('inn')
      if (!view || !('ok' in view) || !view.ok) throw new Error('view')
      expect(view.takes).toEqual([])
    },
  )

  it('refuses when the source’s picture is gone', async () => {
    const { takes, file, root } = await withHallChosen()
    rmSync(join(root, 'content-studio/cache/image-takes/hall/2.png'))
    expect(await takes.copyFrom(file, 'inn', 'hall')).toEqual({
      ok: false,
      message: 'Hall’s picture is gone from this computer.',
    })
  })
})

describe('what a view shows while a take’s time is being kept', () => {
  it('shows the take only once its time is written', async () => {
    const held = heldTakeTime()
    try {
      const { takes, file, settled, root } = setup()
      await takes.make(file, 'inn', { count: 1 })
      await held.asked
      const view = takes.view(file, 'inn')
      expect(await stillWaiting(view)).toBe(true)
      held.release()
      expect(await view).toMatchObject({ takes: [{ n: 1 }], making: [] })
      expect(existsSync(join(root, 'content-studio/cache/take-times.json'))).toBe(true)
      await settled('inn')
    } finally {
      held.release()
      held.restore()
    }
  })
})

describe('a game version that cannot be written', () => {
  const GAME = 'content-studio/cache/image-takes/inn/1.game.png'
  const next = ['#00ff00', '#0000ff']

  /** A take of `inn`, then another palette, so choosing or bringing it makes its game version again. */
  async function oldLook() {
    const s = setup()
    await s.takes.make(s.file, 'inn', { count: 1 })
    await s.settled('inn')
    writeStyle(s.root, { ...STYLE, palette: next })
    return s
  }

  it.skipIf(!canRefuseWrites)(
    'does not name the game on choose for a picture of a list of no act (as-6v26)',
    async () => {
      const s = setup(undefined, {
        'content-studio.json': projectJson({
          images: {
            ...images,
            from: { ...images.from, lists: [{ id: 'steam', title: 'Steam', file: 'steam.json' }] },
          },
        }),
        'tts/act1/images.json': [],
        'steam.json': [inn],
      })
      await s.takes.make(s.file, 'inn', { count: 1 })
      await s.settled('inn')
      writeStyle(s.root, { ...STYLE, palette: next })
      const { answer } = await refusingWrites(join(s.root, dirname(GAME)), () =>
        s.takes.choose(s.file, 'inn', 1),
      )
      expect(answer).toEqual({
        ok: false,
        message: `Take 1 could not be finished: ${refusedSentence(GAME)}.`,
      })
    },
  )

  it.skipIf(!canRefuseWrites)('is answered by the one sentence and logged on choose', async () => {
    const s = await oldLook()
    const { answer, logged } = await refusingWrites(join(s.root, dirname(GAME)), () =>
      s.takes.choose(s.file, 'inn', 1),
    )
    expect(answer).toEqual({
      ok: false,
      message: `Take 1 could not be brought to the game's look: ${refusedSentence(GAME)}.`,
    })
    expect(logged).toEqual([['bringing the take to the look failed', expect.any(WriteRefused)]])
  })

  it.skipIf(!canRefuseWrites)(
    'is reported by the run that brings everything to the look, and logged',
    async () => {
      const s = await oldLook()
      const { answer, logged } = await refusingWrites(join(s.root, dirname(GAME)), () =>
        takes_bringAll(s, { palette: next }),
      )
      expect(answer!.failed).toEqual([
        { id: 'inn', title: 'Inn', reason: `${refusedSentence(GAME)}.` },
      ])
      expect(logged).toEqual([['bringing the take to the look failed', expect.any(WriteRefused)]])
    },
  )

  it.skipIf(!canRefuseWrites)(
    'and a board that cannot be written in that run is logged too',
    async () => {
      const s = await oldLook()
      const { answer, logged } = await refusingWrites(
        join(s.root, 'content-studio/cache/images'),
        () => takes_bringAll(s, { palette: next }),
      )
      expect(answer!.failed).toEqual([
        {
          id: 'inn',
          title: 'Inn',
          reason: `${refusedSentence('content-studio/cache/images/inn.json')}.`,
        },
      ])
      expect(logged).toEqual([
        ['bringing the image to the new look failed', expect.any(WriteRefused)],
      ])
    },
  )

  it('of a take just made leaves it as the model made it, and is logged', async () => {
    const s = setup()
    mkdirSync(join(s.root, GAME), { recursive: true })
    const logged = spyOn(console, 'error').mockImplementation(() => {})
    try {
      await s.takes.make(s.file, 'inn', { count: 1 })
      await s.settled('inn')
      expect(logged.mock.calls).toEqual([
        ['bringing the take to the look failed', expect.any(WriteRefused)],
      ])
      const board = JSON.parse(s.read('content-studio/cache/images/inn.json'))
      expect(board.takes).toHaveLength(1)
      expect(board.takes[0].look).toBeUndefined()
    } finally {
      logged.mockRestore()
    }
  })
})

describe('takes the upscaler could not bring', () => {
  /** A project whose inn is listed large, with one take made while the upscaler was not there. */
  async function waitingTake() {
    let there = false
    const fake = createFakeUpscaler()
    const s = setup(
      undefined,
      // Just past twice the take's 1024 × 640, so it needs the 4x upscaler, and little more to bring.
      { 'tts/act1/images.json': [{ ...inn, width: 2080, height: 1300 }] },
      undefined,
      {
        upscaler: {
          upscale: (...asked) =>
            there
              ? fake.upscale(...asked)
              : Promise.reject(new Error('The upscaler is not on this computer.')),
        },
      },
    )
    await s.takes.make(s.file, 'inn', { count: 1 })
    await s.settled('inn')
    const weights = join(s.root, 'upscaler')
    const summary = async () =>
      (await readImages(s.root, await openProjectOk(s.file), [], weights))!
    const download = () => {
      mkdirSync(weights, { recursive: true })
      writeFileSync(join(weights, UPSCALER_WEIGHTS[4].file), '')
      there = true
    }
    const bringAll = async () => {
      expect(await s.takes.bringAll(s.file)).toEqual({ ok: true })
      for (let i = 0; i < 400; i++) {
        const run = s.takes.lookRun(s.file)
        if (!run || !run.running) return run
        await new Promise((resolve) => setTimeout(resolve, 5))
      }
      throw new Error('the run never ended')
    }
    return { ...s, summary, download, bringAll }
  }

  it('are waiting for the upscaler, not an old look', async () => {
    const s = await waitingTake()
    const summary = await s.summary()
    expect(summary.acts[0]!.rows[0]!.looksOld).toBe(false)
    expect(summary.lookNotice).toBeNull()
    expect(summary.upscaleNotice).toEqual({ count: 1, download: [weightsCommand(4)] })
  })

  it('are read on their own for the notices, as the disk is now, with the run', async () => {
    const s = await waitingTake()
    expect(await s.takes.notices(s.file)).toEqual({
      lookNotice: null,
      upscaleNotice: { count: 1, download: [weightsCommand(4)] },
      run: null,
    })
    s.download()
    expect((await s.takes.notices(s.file))!.upscaleNotice).toEqual({ count: 1, download: [] })
  })

  it('has no notices to read for a project without images', async () => {
    const s = await waitingTake()
    writeFileSync(s.file, JSON.stringify(projectJson({})))
    expect(await s.takes.notices(s.file)).toBeNull()
  })

  /** A take of a large image made and held in the upscaler; `release` lets it through. */
  async function heldTake(weightsThere: boolean) {
    let release = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    const fake = createFakeUpscaler()
    const s = setup(
      undefined,
      // Just past twice the take's 1024 × 640, so it needs the 4x upscaler, and little more to bring.
      { 'tts/act1/images.json': [{ ...inn, width: 2080, height: 1300 }] },
      undefined,
      { upscaler: { upscale: async (...asked) => (await gate, fake.upscale(...asked)) } },
    )
    const weights = join(s.root, 'upscaler')
    if (weightsThere) {
      mkdirSync(weights, { recursive: true })
      writeFileSync(join(weights, UPSCALER_WEIGHTS[4].file), '')
    }
    await s.takes.make(s.file, 'inn', { count: 1 })
    let seen = false
    for (let i = 0; i < 400 && !seen; i++) {
      const view = await s.takes.view(s.file, 'inn')
      seen = Boolean(view && 'takes' in view && view.takes[0]?.look === 'bringing')
      if (!seen) await new Promise((resolve) => setTimeout(resolve, 5))
    }
    expect(seen).toBe(true)
    const summary = (await readImages(s.root, await openProjectOk(s.file), [], weights))!
    release()
    await s.settled('inn')
    return summary
  }

  it('do not include a take that is being upscaled now', async () => {
    const summary = await heldTake(true)
    expect(summary.upscaleNotice).toBeNull()
    expect(summary.lookNotice).toBeNull()
  })

  it('include a take on its way to an upscaler that has no weights', async () => {
    expect((await heldTake(false)).upscaleNotice?.count).toBe(1)
  })

  it('stay named when Bring all could not upscale them (as-78j5)', async () => {
    const s = await waitingTake()
    const weights = join(s.root, 'upscaler')
    mkdirSync(weights, { recursive: true })
    writeFileSync(join(weights, UPSCALER_WEIGHTS[4].file), '')
    expect((await s.bringAll())?.failed.map((failure) => failure.id)).toEqual(['inn'])
    const notices = await s.takes.notices(s.file)
    expect(notices!.run!.failed.map((failure) => failure.id)).toEqual(['inn'])
  })

  it('are brought by Bring all once the weights are there', async () => {
    const s = await waitingTake()
    s.download()
    expect((await s.summary()).upscaleNotice).toEqual({ count: 1, download: [] })
    expect(await s.bringAll()).toBeNull()
    expect((await s.summary()).upscaleNotice).toBeNull()
    expect((await s.summary()).lookNotice).toBeNull()
  })
})

describe('what a view says beyond the look of a take’s game version', () => {
  const GAME = 'content-studio/cache/image-takes/inn/1.game.png'
  const BOARD = 'content-studio/cache/images/inn.json'
  const marks = () =>
    (globalThis as unknown as Record<string, Map<string, Set<number>>>)
      .contentStudioImageTakesMarks!

  async function oneTake(listed: object = inn, upscaler?: Upscaler) {
    const s = setup(undefined, { 'tts/act1/images.json': [listed] }, undefined, {
      pictures: 'full',
      ...(upscaler && { upscaler }),
    })
    await s.takes.make(s.file, 'inn', { count: 1 })
    await s.settled('inn')
    const take = async () => {
      const view = await s.takes.view(s.file, 'inn')
      if (!view || !('takes' in view)) throw new Error('no view')
      return view.takes[0]!
    }
    return { ...s, take }
  }

  it('says nothing more of a take whose game version is there and settled', async () => {
    const s = await oneTake()
    const take = await s.take()
    expect([take.held, take.why]).toEqual([undefined, undefined])
  })

  it('says a take being brought already has its picture, and whether of an old look', async () => {
    const s = await oneTake()
    marks().set(`${s.file}\0inn`, new Set([1]))
    expect(await s.take()).toMatchObject({ look: 'bringing', held: 'current' })
    const board = JSON.parse(s.read(BOARD))
    board.takes[0].look = 'another'
    writeFileSync(join(s.root, BOARD), JSON.stringify(board))
    expect(await s.take()).toMatchObject({ look: 'bringing', held: 'old' })
    rmSync(join(s.root, GAME))
    expect((await s.take()).held).toBeUndefined()
    marks().delete(`${s.file}\0inn`)
  })

  it('says an old game picture was made for another shape, once the game lists one', async () => {
    const s = await oneTake()
    const list = (size: { width: number; height: number }) =>
      writeFileSync(join(s.root, 'tts/act1/images.json'), JSON.stringify([{ ...inn, ...size }]))
    // The same shape, written larger: the old picture still lines up.
    list({ width: inn.width * 2, height: inn.height * 2 })
    expect(await s.take()).toMatchObject({ look: 'old' })
    expect((await s.take()).reshaped).toBeUndefined()
    list({ width: inn.width, height: inn.height * 2 })
    expect(await s.take()).toMatchObject({ look: 'old', reshaped: true })
    marks().set(`${s.file}\0inn`, new Set([1]))
    expect(await s.take()).toMatchObject({ look: 'bringing', held: 'old', reshaped: true })
    marks().delete(`${s.file}\0inn`)
  })

  it('says a game version that was brought and is gone is lost, one never brought not', async () => {
    const s = await oneTake()
    rmSync(join(s.root, GAME))
    expect(await s.take()).toMatchObject({ look: 'missing', why: 'lost' })
    const board = JSON.parse(s.read(BOARD))
    delete board.takes[0].look
    writeFileSync(join(s.root, BOARD), JSON.stringify(board))
    expect(await s.take()).toMatchObject({ look: 'missing' })
    expect((await s.take()).why).toBeUndefined()
  })

  it('says a take never brought waits for the upscaler while its weights are missing', async () => {
    const s = await oneTake(
      { ...inn, width: 2080, height: 1300 },
      { upscale: () => Promise.reject(new Error('The upscaler is not on this computer.')) },
    )
    expect(await s.take()).toMatchObject({ look: 'missing', why: 'upscaler' })
    mkdirSync(join(s.root, 'upscaler'), { recursive: true })
    writeFileSync(join(s.root, 'upscaler', UPSCALER_WEIGHTS[4].file), '')
    expect((await s.take()).why).toBeUndefined()
  })

  it('makes a damaged game version again when its take is chosen again', async () => {
    const s = await oneTake()
    writeFileSync(join(s.root, GAME), 'not a picture')
    expect(await s.takes.choose(s.file, 'inn', 1)).toEqual({ ok: true })
    const png = new Uint8Array(readFileSync(join(s.root, GAME)))
    expect(decodePng(png).width).toBe(320)
  })
})

describe('an effect’s spot when another take is chosen', () => {
  const spot: [number, number][][] = [
    [
      [0.25, 0.75],
      [0.5, 0.75],
      [0.5, 0.875],
    ],
  ]
  const MANIFEST = 'web/images/manifest.json'

  /** Take 1 made for 320 × 200 and take 2 for 320 × 120, the image listed at 320 × 120. */
  async function twoShapes() {
    const s = setup()
    const list = (height: number) =>
      writeFileSync(join(s.root, 'tts/act1/images.json'), JSON.stringify([{ ...inn, height }]))
    await s.takes.make(s.file, 'inn', { count: 1 })
    await s.settled('inn')
    list(120)
    await s.takes.make(s.file, 'inn', { count: 1 })
    await s.settled('inn')
    const choose = async (n: number) => {
      expect(await s.takes.choose(s.file, 'inn', n)).toEqual({ ok: true })
      await s.settled('inn')
    }
    const inGame = () => JSON.parse(s.read(MANIFEST)).inn.effects
    const shown = async () => (await s.row()).effects.embers
    return { ...s, list, choose, inGame, shown }
  }

  it('stays where it was on the picture, in the studio and in the game', async () => {
    const s = await twoShapes()
    await s.choose(1)
    await setImageEffects(s.file, 'inn', { embers: { on: true, settings: {}, spot } })
    s.list(200)
    await s.choose(1)
    const before = s.inGame()[0].spot
    expect(before).not.toEqual(spot)
    await s.choose(2)
    expect(s.inGame()[0].spot).toEqual(before)
    expect((await s.shown())!.spot).toEqual(before)
    // A later change of the listed size carries it through take 2, the picture now in the game:
    // at 320 × 120 that one is whole, and at 320 × 200 it was cut at the sides.
    s.list(120)
    const carried = (await s.shown())!.spot![0]!
    carried.forEach(([, y], i) => expect(y).toBeCloseTo([0.65, 0.65, 0.725][i]!, 5))
    expect(carried[0]![0]).toBeCloseTo(0.35, 2)
  })

  it('stays where it was through Unchoose and a take of another shape', async () => {
    const s = await twoShapes()
    await s.choose(1)
    await setImageEffects(s.file, 'inn', { embers: { on: true, settings: {}, spot } })
    s.list(200)
    await s.choose(1)
    const before = s.inGame()[0].spot
    expect(await s.takes.unchoose(s.file, 'inn')).toEqual({ ok: true })
    await s.choose(2)
    expect(s.inGame()[0].spot).toEqual(before)
    expect((await s.shown())!.spot).toEqual(before)
  })

  it('is still asked for after another take is chosen, when it no longer fitted', async () => {
    const s = await twoShapes()
    await s.choose(1)
    const high: [number, number][][] = [
      [
        [0.25, 0.05],
        [0.5, 0.05],
        [0.5, 0.15],
      ],
    ]
    s.list(200)
    await s.choose(1)
    await setImageEffects(s.file, 'inn', { embers: { on: true, settings: {}, spot: high } })
    s.list(120)
    await s.choose(1)
    expect((await s.shown())!.lost).toBe(true)
    await s.choose(2)
    expect((await s.shown())!.lost).toBe(true)
    expect(s.inGame()[0].spot).toBeUndefined()
    // The size it was drawn at brings it back.
    s.list(200)
    expect((await s.shown())!.spot).toEqual(high)
  })

  it('stays put when it was saved without the size of its picture', async () => {
    const s = await twoShapes()
    await s.choose(1)
    writeFileSync(
      join(s.root, EDITS),
      JSON.stringify({
        style: STYLE,
        images: {
          inn: {
            effects: {
              embers: { on: true, settings: {}, spot, of: { width: 320, height: 120 } },
            },
          },
        },
      }),
    )
    s.list(200)
    await s.choose(1)
    const before = s.inGame()[0].spot
    await s.choose(2)
    expect(s.inGame()[0].spot).toEqual(before)
    expect((await s.shown())!.spot).toEqual(before)
  })

  it('has the game and the studio agree when the new take gets back a spot saved with no size', async () => {
    const s = await twoShapes()
    await s.choose(2)
    writeFileSync(
      join(s.root, EDITS),
      JSON.stringify({
        style: STYLE,
        images: { inn: { effects: { embers: { on: true, settings: {}, spot } } } },
      }),
    )
    // Take 1 was made for 320 × 200, so a spot with no size of its own is read as drawn on it.
    s.list(200)
    await s.choose(1)
    expect((await s.shown())!.spot).toEqual(spot)
    expect(s.inGame()[0].spot).toEqual(spot)
  })
})

describe('choosing for a picture the game names with a JPEG name (as-lnbi)', () => {
  const listed = [{ ...inn, file: 'steam/library/icon.JPG' }]
  async function made(list: unknown = listed, pictures: Pictures = 'small') {
    const s = setup(undefined, { 'tts/act1/images.json': list }, undefined, { pictures })
    await s.takes.make(s.file, 'inn', { count: 2 })
    await s.settled('inn')
    const at = (path: string) => join(s.root, path)
    const manifest = () => JSON.parse(s.read('web/images/manifest.json'))
    return { ...s, at, manifest }
  }
  const jpegOf = async (path: string) => gameJpeg(new Uint8Array(readFileSync(path)))

  it('writes <id>.jpg, the JPEG of the game’s version, and names it in the manifest', async () => {
    const { takes, file, at, manifest, row } = await made()
    expect(await takes.choose(file, 'inn', 2)).toEqual({ ok: true })
    const written = new Uint8Array(readFileSync(at('web/images/inn.jpg')))
    expect(written).toEqual(await jpegOf(at('content-studio/cache/image-takes/inn/2.game.png')))
    expect(await new Bun.Image(written).metadata()).toMatchObject({ width: 320, height: 200 })
    expect(existsSync(at('web/images/inn.png'))).toBe(false)
    expect(manifest()).toEqual({ inn: { file: 'inn.jpg', width: 320, height: 200 } })
    expect((await row()).status).toBe('chosen')
    expect(await takes.currentFile(file, 'inn')).toBe(at('web/images/inn.jpg'))
  })

  it('shows a take’s game version as the JPEG the game would get', async () => {
    const { takes, file, at } = await made()
    const shown = await takes.gameFile(file, 'inn', '1')
    if (!(shown instanceof Blob)) throw new Error('not a blob')
    expect(shown.type).toBe('image/jpeg')
    expect(new Uint8Array(await shown.arrayBuffer())).toEqual(
      await jpegOf(at('content-studio/cache/image-takes/inn/1.game.png')),
    )
  })

  it('takes the JPEG out on un-choose', async () => {
    const { takes, file, at, manifest } = await made()
    await takes.choose(file, 'inn', 1)
    expect(await takes.unchoose(file, 'inn')).toEqual({ ok: true })
    expect(existsSync(at('web/images/inn.jpg'))).toBe(false)
    expect(manifest()).toEqual({})
  })

  it('leaves a PNG chosen before the game renamed it where it is until it is chosen again', async () => {
    const s = await made([inn])
    await s.takes.choose(s.file, 'inn', 1)
    writeFileSync(s.at('tts/act1/images.json'), JSON.stringify(listed))
    expect(await s.takes.currentFile(s.file, 'inn')).toBe(s.at('web/images/inn.png'))
    await setImageEffects(s.file, 'inn', {})
    expect(s.manifest().inn.file).toBe('inn.png')
    expect(await s.takes.choose(s.file, 'inn', 2)).toEqual({ ok: true })
    expect(s.manifest().inn.file).toBe('inn.jpg')
    expect(await s.takes.currentFile(s.file, 'inn')).toBe(s.at('web/images/inn.jpg'))
    // The old clip is the person's to delete.
    expect(existsSync(s.at('web/images/inn.png'))).toBe(true)
  })

  it('takes out the picture the manifest names after a rename', async () => {
    const s = await made([inn])
    await s.takes.choose(s.file, 'inn', 1)
    writeFileSync(s.at('tts/act1/images.json'), JSON.stringify(listed))
    expect(await s.takes.unchoose(s.file, 'inn')).toEqual({ ok: true })
    expect(existsSync(s.at('web/images/inn.png'))).toBe(false)
  })

  it('does not show the old PNG as the game’s copy when the JPEG has been deleted', async () => {
    const s = await made([inn])
    await s.takes.choose(s.file, 'inn', 1)
    writeFileSync(s.at('tts/act1/images.json'), JSON.stringify(listed))
    await s.takes.choose(s.file, 'inn', 2)
    rmSync(s.at('web/images/inn.jpg'))
    expect(await s.takes.currentFile(s.file, 'inn')).toBeNull()
  })

  it('writes the JPEG when the take already chosen is chosen again after the rename', async () => {
    const s = await made([inn])
    await s.takes.choose(s.file, 'inn', 1)
    writeFileSync(s.at('tts/act1/images.json'), JSON.stringify(listed))
    expect(await s.takes.choose(s.file, 'inn', 1)).toEqual({ ok: true })
    expect(s.manifest().inn.file).toBe('inn.jpg')
    expect(await s.takes.currentFile(s.file, 'inn')).toBe(s.at('web/images/inn.jpg'))
    expect((await s.row()).status).toBe('chosen')
  })

  it('shows the picture the manifest names when the old format is still beside it', async () => {
    const s = await made([inn])
    await s.takes.choose(s.file, 'inn', 1)
    writeFileSync(s.at('tts/act1/images.json'), JSON.stringify(listed))
    await s.takes.choose(s.file, 'inn', 2)
    writeFileSync(s.at('tts/act1/images.json'), JSON.stringify([inn]))
    expect(await s.takes.currentFile(s.file, 'inn')).toBe(s.at('web/images/inn.jpg'))
  })

  it('writes the JPEG when the image is brought for another of its takes', async () => {
    const s = await made([inn])
    await s.takes.choose(s.file, 'inn', 1)
    writeFileSync(s.at('tts/act1/images.json'), JSON.stringify(listed))
    // Take 2 is not brought to the look here, so the image is; the chosen take's look is current.
    rmSync(s.at('content-studio/cache/image-takes/inn/2.game.png'))
    expect(await s.takes.bringAll(s.file)).toEqual({ ok: true })
    for (let i = 0; i < 400 && s.takes.lookRun(s.file)?.running; i++) await Bun.sleep(5)
    expect(s.takes.lookRun(s.file)).toBeNull()
    expect(existsSync(s.at('content-studio/cache/image-takes/inn/2.game.png'))).toBe(true)
    expect(s.manifest().inn.file).toBe('inn.jpg')
  })
})

describe('takes that are to look like another image (as-6qpr.2)', () => {
  const folder = 'content-studio/cache/image-takes'

  /** A project where Hall has a chosen take, to be looked like. */
  async function withHall(options: Parameters<typeof setup>[3] = {}, gate?: Promise<void>) {
    const made = setup(undefined, {}, gate, options)
    await made.takes.make(made.file, 'hall', { count: 1 })
    await made.settled('hall')
    await made.takes.choose(made.file, 'hall', 1)
    return made
  }
  const viewOf = async (made: Awaited<ReturnType<typeof withHall>>, id = 'inn') => {
    const view = await made.settled(id)
    if (!view || !('takes' in view)) throw new Error('no view')
    return view
  }

  it('paints from the prompt and the other take, with klein, and records it on the take', async () => {
    const made = await withHall({ model: 'z-image-turbo' })
    const picture = bytes(readFileSync(join(made.root, folder, 'hall/1.png')))
    expect(await made.takes.make(made.file, 'inn', { count: 1, like: 'hall' })).toEqual({
      ok: true,
    })
    const view = await viewOf(made)
    const request = made.requests.at(-1)!
    expect(request.model).toBe('klein')
    expect(request.prompt).toBe(
      `${(await made.row()).prompt.replace(/\.$/, '')}. It looks the same as in the picture.`,
    )
    expect(request.like).toBeUndefined()
    expect(made.given.at(-1)).toBe(picture)
    expect(existsSync(request.editing!)).toBe(false)
    expect(view.takes[0]!.like).toEqual({ image: 'hall', title: 'Hall', take: 1 })
    const board = JSON.parse(made.read('content-studio/cache/images/inn.json'))
    expect(board.takes[0].like).toEqual({ image: 'hall', title: 'Hall', take: 1 })
    expect(view.takes[0]!.earlier).toBe(false)
  })

  it('says nothing of another image for a take made from the words alone', async () => {
    const made = await withHall()
    await made.takes.make(made.file, 'inn', { count: 1 })
    expect((await viewOf(made)).takes[0]).not.toHaveProperty('like')
    expect(made.requests.at(-1)!.editing).toBeUndefined()
  })

  const timesFile = 'content-studio/cache/take-times.json'

  it('times each way of looking like an image apart, and leaves the time from words alone', async () => {
    const made = await withHall()
    let seconds = 0
    made.model.during = () => {
      made.clock.now += seconds * 1000
    }
    writeFileSync(join(made.root, timesFile), '{"klein":[8]}')
    const take = async (took: number, more: { like?: string; same?: 'layout' }) => {
      seconds = took
      await made.takes.make(made.file, 'inn', { count: 1, ...more })
      await made.settled('inn')
    }
    await take(30, { like: 'hall' })
    await take(12, { like: 'hall', same: 'layout' })
    expect(JSON.parse(made.read(timesFile))).toEqual({
      klein: [8],
      'klein-like': [30],
      'klein-layout': [12],
    })
  })

  it('expects a take to look like an image to take as long as its way does', async () => {
    const made = await withHall()
    writeFileSync(join(made.root, timesFile), '{"klein":[8],"klein-like":[30],"klein-layout":[12]}')
    let release = () => {}
    made.model.hold = new Promise<void>((resolve) => (release = resolve))
    await made.takes.make(made.file, 'inn', { count: 1, like: 'hall' })
    await made.takes.make(made.file, 'inn', { count: 1, like: 'hall', same: 'layout' })
    const view = await made.takes.view(made.file, 'inn')
    if (!view || !('making' in view)) throw new Error('no view')
    expect(view.making.map((m) => m.expected)).toEqual([30, 12])
    // The act's list counts down the same figures: the first take has started, the second waits.
    expect(await made.takes.making(made.file)).toMatchObject({ inn: { takes: 2, left: 42 } })
    release()
    await made.settled('inn')
  })

  it('keeps the picture it was asked with while it waits, and says the image meanwhile', async () => {
    const made = await withHall()
    await made.takes.make(made.file, 'hall', { count: 1 })
    await made.settled('hall')
    const first = bytes(readFileSync(join(made.root, folder, 'hall/1.png')))
    let release = () => {}
    made.model.hold = new Promise<void>((resolve) => (release = resolve))
    await made.takes.make(made.file, 'inn', { count: 2, like: 'hall' })
    const waiting = await made.takes.view(made.file, 'inn')
    if (!waiting || !('making' in waiting)) throw new Error('no view')
    expect(waiting.making.map((m) => m.like)).toEqual([{ title: 'Hall' }, { title: 'Hall' }])
    await made.takes.choose(made.file, 'hall', 2)
    release()
    const view = await viewOf(made)
    expect(view.takes.map((t) => t.like?.take)).toEqual([1, 1])
    expect(made.given.slice(-2)).toEqual([first, first])
  })

  it('starts from the other picture for the same layout, with the words alone, and says so on the take', async () => {
    const made = await withHall()
    const picture = bytes(readFileSync(join(made.root, folder, 'hall/1.png')))
    // Starting from a picture needs no edit command.
    made.model.canEdit = false
    expect(
      await made.takes.make(made.file, 'inn', { count: 1, like: 'hall', same: 'layout' }),
    ).toEqual({ ok: true })
    const view = await viewOf(made)
    const request = made.requests.at(-1)!
    expect(request.model).toBe('klein')
    expect(request.prompt).toBe((await made.row()).prompt)
    expect(request.editing).toBeUndefined()
    expect(made.given.at(-1)).toBe(picture)
    expect(existsSync(request.startFrom!)).toBe(false)
    const like = { image: 'hall', title: 'Hall', take: 1, layout: true as const }
    expect(view.takes[0]!.like).toEqual(like)
    const board = JSON.parse(made.read('content-studio/cache/images/inn.json'))
    expect(board.takes[0].like).toEqual(like)
    // Asked for by name, the first way is the take with nothing more said of it.
    made.model.canEdit = true
    await made.takes.make(made.file, 'inn', { count: 1, like: 'hall', same: 'character-or-thing' })
    expect((await viewOf(made)).takes[1]!.like).toEqual({ image: 'hall', title: 'Hall', take: 1 })
    expect(made.requests.at(-1)!.startFrom).toBeUndefined()
  })

  it('refuses the same layout with no image to look like', async () => {
    const made = await withHall()
    const before = made.requests.length
    expect(await made.takes.make(made.file, 'inn', { count: 1, same: 'layout' })).toEqual({
      ok: false,
      message: 'Same layout needs an image to look like. Name one.',
    })
    expect(made.requests.length).toBe(before)
  })

  it('keeps the same layout while a take waits and fails, and on Try again', async () => {
    const made = await withHall()
    await setImageWords(made.file, 'inn', 'fail here')
    let release = () => {}
    made.model.hold = new Promise<void>((resolve) => (release = resolve))
    await made.takes.make(made.file, 'inn', { count: 1, like: 'hall', same: 'layout' })
    const waiting = await made.takes.view(made.file, 'inn')
    if (!waiting || !('making' in waiting)) throw new Error('no view')
    expect(waiting.making[0]!.like).toEqual({ title: 'Hall', layout: true })
    release()
    const view = await viewOf(made)
    expect(view.failed[0]!.like).toMatchObject({ title: 'Hall', state: 'ready', layout: true })
    await setImageWords(made.file, 'inn', 'a low inn')
    await made.takes.make(made.file, 'inn', { retry: view.failed[0]!.n })
    expect((await viewOf(made)).takes[0]!.like?.layout).toBe(true)
    expect(made.requests.at(-1)!.startFrom).toBeDefined()
  })

  it('refuses with an mflux that has no command to take a picture', async () => {
    const made = await withHall()
    made.model.canEdit = false
    expect(await made.takes.make(made.file, 'inn', { count: 1, like: 'hall' })).toEqual({
      ok: false,
      message:
        'The installed mflux cannot make a take look like another image; update it with uv tool install --upgrade mflux, then try again.',
    })
  })

  it('paints from the words alone on Make all', async () => {
    const made = await withHall()
    await made.takes.make(made.file, 'inn', { count: 1, like: 'hall' })
    await viewOf(made)
    await made.takes.drop(made.file, 'inn', 1)
    const before = made.requests.length
    expect(await made.takes.makeAll(made.file, 'act1')).toMatchObject({ ok: true })
    await viewOf(made)
    const asked = made.requests.slice(before)
    expect(asked.length).toBeGreaterThan(0)
    expect(asked.every((r) => r.editing === undefined)).toBe(true)
  })

  it('marks a take once the other image has another take, and leaves the mark off the first', async () => {
    const made = await withHall()
    await made.takes.make(made.file, 'inn', { count: 1, like: 'hall' })
    await viewOf(made)
    await made.takes.make(made.file, 'hall', { count: 1 })
    await made.settled('hall')
    await made.takes.choose(made.file, 'hall', 2)
    expect((await viewOf(made)).takes[0]!.like).toEqual({
      image: 'hall',
      title: 'Hall',
      take: 1,
      earlier: true,
    })
  })

  it('refuses another model, a model not here, and an image with nothing to look like', async () => {
    const made = await withHall({ here: {} })
    expect(
      await made.takes.make(made.file, 'inn', { count: 1, like: 'hall', model: 'qwen-image' }),
    ).toEqual({
      ok: false,
      message:
        'Qwen-Image paints from words only, so it cannot make a take look like another image.',
    })
    await made.takes.unchoose(made.file, 'hall')
    expect(await made.takes.make(made.file, 'inn', { count: 1, like: 'hall' })).toEqual({
      ok: false,
      message:
        'Hall has no take in the game, so there is nothing to look like. Change the image, or remove it.',
    })
    expect(await made.takes.make(made.file, 'inn', { count: 1, like: 'barn' })).toEqual({
      ok: false,
      message:
        'The game no longer lists barn, so there is nothing to look like. Change the image, or remove it.',
    })
    expect(await made.takes.make(made.file, 'inn', { count: 1, like: 'inn' })).toBeNull()
    const without = setup(undefined, {}, undefined, { here: { klein: false } })
    expect(await without.takes.make(without.file, 'inn', { count: 1, like: 'hall' })).toEqual({
      ok: false,
      message: 'FLUX.2 klein is not on this computer. Setup says how to download it.',
    })
  })

  it('refuses when the picture of the other take is missing, and never paints from words instead', async () => {
    const made = await withHall()
    rmSync(join(made.root, folder, 'hall/1.png'))
    const before = made.requests.length
    expect(await made.takes.make(made.file, 'inn', { count: 1, like: 'hall' })).toEqual({
      ok: false,
      message:
        'The picture of Hall is missing, so there is nothing to look like. Change the image, or remove it.',
    })
    expect(made.requests.length).toBe(before)
  })

  it('shows the image on a waiting, making and failed take, and Try again reads it anew', async () => {
    const made = await withHall()
    await setImageWords(made.file, 'inn', 'fail here')
    await made.takes.make(made.file, 'inn', { count: 1, like: 'hall' })
    const view = await viewOf(made)
    expect(view.failed[0]!.like).toMatchObject({ image: 'hall', title: 'Hall', state: 'ready' })
    await setImageWords(made.file, 'inn', 'a low inn')
    await made.takes.make(made.file, 'hall', { count: 1 })
    await made.settled('hall')
    await made.takes.choose(made.file, 'hall', 2)
    expect(await made.takes.make(made.file, 'inn', { retry: view.failed[0]!.n })).toEqual({
      ok: true,
    })
    expect((await viewOf(made)).takes[0]!.like).toEqual({ image: 'hall', title: 'Hall', take: 2 })
  })

  it('refuses Try again while the image it was asked with has no picture', async () => {
    const made = await withHall()
    await setImageWords(made.file, 'inn', 'fail here')
    await made.takes.make(made.file, 'inn', { count: 1, like: 'hall' })
    const n = (await viewOf(made)).failed[0]!.n
    await made.takes.unchoose(made.file, 'hall')
    expect(await made.takes.make(made.file, 'inn', { retry: n })).toEqual({
      ok: false,
      message:
        'Hall has no take in the game, so there is nothing to look like. Change the image, or remove it.',
    })
    expect((await viewOf(made)).failed[0]!.like?.state).toBe('none')
  })

  it('says how the picked image stands, and names the lock when it cannot be read', async () => {
    const made = await withHall()
    const like = () => made.takes.likeNow(made.file, 'inn', { image: 'hall', title: 'Hall' })
    expect(await like()).toEqual({ image: 'hall', title: 'Hall', state: 'ready', take: 1 })
    writeFileSync(join(made.root, LOCK), 'not json')
    const unread = await like()
    expect(unread).toMatchObject({ ok: false, file: LOCK })
    expect(await made.takes.make(made.file, 'inn', { count: 1, like: 'hall' })).toEqual({
      ok: false,
      message:
        'Hall could not be read, so there is nothing to look like. Change the image, or remove it.',
    })
    expect(await made.takes.likeNow(made.file, 'inn', { image: 'inn', title: 'Inn' })).toBeNull()
  })
})
