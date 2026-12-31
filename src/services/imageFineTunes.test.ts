import { describe, expect, it } from 'bun:test'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import {
  projectJson,
  brokenForOneRead,
  tempRepo,
  refusedSentence,
  heldTakeTime,
  stillWaiting,
} from '../../test/helpers'
import type { EditModelId } from '../core/imageModels'
import { PICTURE_CHANGED, type FineTunesView } from '../core/imageFineTunes'
import { GPU } from './gpu'
import { createImageFineTunes } from './imageFineTunes'
import { readImages, readStyleLook } from './imageLists'
import { patchGameOf, renderPatchGame } from './imagePatchGame'
import { createImagePatches } from './imagePatches'
import { createImageTakes } from './imageTakes'
import type { ImagePatchesView } from '../core/imagePatches'
import { CardError, type ImageGenerator, type ImageReady, type ImageRequest } from './images'
import { fakePng } from './imagesFake'
import { decodePng, encodePng, encodeTransparentPng } from './png'
import { createSerial, type Serial } from './serial'
import { createFakeUpscaler } from './upscalerFake'
import { UPSCALER_WEIGHTS } from '../core/upscale'
import { openProject } from './workspace'

const images = {
  from: { part: 'tts/{part}/images.json' },
  clips: 'web/images',
  manifest: 'web/images/manifest.json',
}
const inn = {
  id: 'inn',
  title: 'Inn',
  text: 'a low inn',
  width: 320,
  height: 200,
  file: 'web/images/inn-own.png',
  patches: [{ id: 'door', title: 'The door', text: 'the door is gone' }],
}
const EDITS = 'content-studio/images/edits.json'
const LOCK = 'content-studio/images/lock.json'
const MANIFEST = 'web/images/manifest.json'
const FOLDER = 'content-studio/cache/image-fine-tunes/inn'
const area = { x: 64, y: 64, width: 128, height: 128 }
/** A mark far from the picture's top left corner. */
const farArea = { x: 160, y: 160, width: 64, height: 64 }
const madeFrom = { words: 'a low inn', style: 'x', width: 320, height: 200 }
const board = {
  next: 4,
  takes: [
    {
      n: 3,
      seed: 7,
      // As the lock records it: an entry with another model is not of this take.
      model: 'flux2-klein-4b',
      width: 256,
      height: 256,
      madeFrom,
    },
  ],
}
const lock = {
  inn: {
    model: 'flux2-klein-4b',
    seed: 7,
    take: 3,
    inputs: { text: 'a low inn', width: 320, height: 200 },
  },
}

/** A project whose image `inn` has take 3 chosen (256 pixels square), or none and the game's own file. */
function setup({
  chosen = true,
  here = {},
  queue = createSerial(),
  makes = (request: ImageRequest) => fakePng(request.width, request.height, 1),
  extra = {},
  takeSize,
  hold,
  patches: listed = inn.patches,
  ready,
  pc = false,
  unready,
}: {
  /** A Linux PC, which runs klein alone. */
  pc?: boolean
  /** What stops the computer from making anything. */
  unready?: ImageReady
  /** Holds the fake generator's readiness check. */
  ready?: () => Promise<void>
  chosen?: boolean
  here?: Partial<Record<EditModelId, boolean>>
  queue?: Serial
  makes?: (request: ImageRequest) => Uint8Array
  extra?: Record<string, unknown>
  takeSize?: { longSide: number }
  /** Holds each request of the fake generator until it resolves. */
  hold?: (request: ImageRequest) => Promise<void>
  /** The patches the game asks for on the image. */
  patches?: { id: string; title: string; text: string; over?: string }[]
} = {}) {
  const root = tempRepo({
    'content-studio.json': projectJson({
      images: { ...images, ...(takeSize && { takeSize }) },
    }),
    'tts/act1/images.json': [{ ...inn, patches: listed }],
    [EDITS]: { style: { look: 'pixel art', keepOut: 'text', palette: ['#000000'] }, images: {} },
    [MANIFEST]: { inn: { file: 'inn.png', width: 320, height: 200 } },
    ...(chosen ? { [LOCK]: lock, 'content-studio/cache/images/inn.json': board } : {}),
    ...extra,
  })
  if (chosen) {
    mkdirSync(join(root, 'content-studio/cache/image-takes/inn'), { recursive: true })
    writeFileSync(join(root, 'content-studio/cache/image-takes/inn/3.png'), fakePng(256, 256, 9))
  } else {
    writeFileSync(join(root, 'web/images/inn-own.png'), fakePng(320, 200, 5))
  }
  const file = join(root, 'content-studio.json')
  const requests: ImageRequest[] = []
  const generator: ImageGenerator = {
    ready: async () => (await ready?.(), unready ?? { ok: true }),
    installed: (model) => here[model as EditModelId] ?? true,
    ...(pc && { runs: (m: string) => m === 'klein' }),
    async generate(request) {
      requests.push(request)
      await hold?.(request)
      return { png: makes(request), seed: request.seed }
    },
  }
  let seed = 10
  const deps = { generator, queue, free: () => {}, newSeed: () => seed++ }
  const takes = createImageTakes({ ...deps, upscaler: createFakeUpscaler() })
  const patches = createImagePatches({ ...deps, upscaler: createFakeUpscaler() })
  const tunes = createImageFineTunes({ ...deps, takes, upscaler: createFakeUpscaler() })
  async function settled(): Promise<FineTunesView> {
    for (let i = 0; i < 400; i++) {
      const view = await tunes.view(file, 'inn')
      if (!view || !('picture' in view)) throw new Error('no view')
      if (!view.making.length) return view
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    throw new Error('never finished')
  }
  const read = (path: string) => readFileSync(join(root, path), 'utf8')
  return { root, file, tunes, takes, patches, requests, settled, read, deps }
}

describe('a fine-tune the model made but the studio cannot save', () => {
  /** A project whose model, once it has made the picture, spoils the folder as `spoil` says. */
  function spoiled() {
    let spoil = () => {}
    const made = setup({
      makes: (request) => {
        spoil()
        return fakePng(request.width, request.height, 1)
      },
    })
    return { ...made, onMade: (what: () => void) => (spoil = what) }
  }
  const pictures = (root: string) =>
    readdirSync(join(root, FOLDER)).filter((f) => f.endsWith('.png'))

  it('still warns about the model when the model itself fails', async () => {
    const { file, tunes, settled } = setup({
      makes: () => {
        throw new Error('out of memory')
      },
    })
    await tunes.make(file, 'inn', { count: 1, words: 'Add a cat', area })
    const view = await settled()
    expect(view.failed[0]!.message).toContain('out of memory')
    expect(view.failedModels).toEqual(['klein'])
  })

  it('names the picture’s file and does not warn about the model, when the picture cannot be written', async () => {
    const { root, file, tunes, settled, onMade } = spoiled()
    // A folder where the picture belongs: the rename onto it is refused.
    onMade(() => mkdirSync(join(root, FOLDER, '1.png')))
    const quiet = console.error
    console.error = () => {}
    try {
      await tunes.make(file, 'inn', { count: 1, words: 'Add a cat', area })
      const view = await settled()
      expect(view.failed[0]!.message).toBe(
        `${refusedSentence(`${FOLDER}/1.png`, 'a file or folder is in the way')}.`,
      )
      expect(view.failedModels).toEqual([])
    } finally {
      console.error = quiet
    }
  })

  it('names the board file, removes the picture and does not warn about the model, when the board cannot be read', async () => {
    const { root, file, tunes, settled, onMade } = spoiled()
    const board = join(root, FOLDER, 'board.json')
    let broken: ReturnType<typeof brokenForOneRead> | undefined
    let done = () => {}
    const made = new Promise<void>((resolve) => (done = resolve))
    onMade(() => {
      broken = brokenForOneRead(board, JSON.stringify({ next: 2 }))
      done()
    })
    try {
      await tunes.make(file, 'inn', { count: 1, words: 'Add a cat', area })
      await made
      await broken!.read
    } finally {
      broken?.restore()
    }
    const view = await settled()
    expect(view.failed[0]!.message).toBe(`${FOLDER}/board.json cannot be used.`)
    expect(view.failedModels).toEqual([])
    expect(pictures(root)).toEqual([])
  })
})

describe('making fine-tunes', () => {
  it.skipIf(process.getuid?.() === 0)(
    'names the board file, and starts nothing, when the board cannot be written for new fine-tunes',
    async () => {
      const { root, file, tunes, requests, settled } = setup()
      await tunes.make(file, 'inn', { count: 1, words: 'Add a cat', area: null })
      await settled()
      const board = readFileSync(join(root, FOLDER, 'board.json'), 'utf8')
      chmodSync(join(root, FOLDER), 0o555)
      const quiet = console.error
      console.error = () => {}
      try {
        expect(await tunes.make(file, 'inn', { count: 2, words: 'Add a dog', area: null })).toEqual(
          {
            ok: false,
            message: `No fine-tunes were made: ${refusedSentence(`${FOLDER}/board.json`)}.`,
          },
        )
      } finally {
        console.error = quiet
        chmodSync(join(root, FOLDER), 0o755)
      }
      expect(readFileSync(join(root, FOLDER, 'board.json'), 'utf8')).toBe(board)
      expect((await settled()).making).toEqual([])
      expect(requests).toHaveLength(1)
    },
  )

  it('edits the whole picture of the chosen take when nothing is marked, and keeps it whole', async () => {
    const { root, file, tunes, requests, settled } = setup()
    expect(await tunes.make(file, 'inn', { count: 2, words: 'Add a cat', area: null })).toEqual({
      ok: true,
    })
    const view = await settled()
    expect(view.picture).toEqual({ kind: 'take', n: 3, width: 256, height: 256 })
    expect(view.tunes).toMatchObject([
      { n: 1, words: 'Add a cat', area: null, model: 'klein', isNew: true },
      { n: 2 },
    ])
    // Each is queued with its own seed, in the order of the press.
    expect([...requests].sort((a, b) => a.seed - b.seed)).toMatchObject([
      { prompt: 'Add a cat', width: 256, height: 256, seed: 10, model: 'klein' },
      { seed: 11 },
    ])
    expect(decodePng(new Uint8Array(readFileSync(join(root, FOLDER, '1.png'))))).toEqual(
      decodePng(fakePng(256, 256, 1)),
    )
    expect(JSON.parse(readFileSync(join(root, FOLDER, 'board.json'), 'utf8'))).toMatchObject({
      next: 3,
      tunes: [
        { n: 1, base: 3 },
        { n: 2, base: 3 },
      ],
    })
  })

  it('gives the model a window round a marked area and keeps only what changed there', async () => {
    const { root, file, tunes, requests, settled } = setup({
      makes: (request) => {
        // The model paints the marked area, whatever its window, white.
        const sent = decodePng(new Uint8Array(readFileSync(request.editing!)))
        for (let i = 0; i < sent.data.length; i += 4) sent.data.set([255, 255, 255, 255], i)
        return encodePng(sent)
      },
    })
    await tunes.make(file, 'inn', { count: 1, words: 'Make it white', area: farArea })
    await settled()
    expect(requests[0]!.editing).toBe(join(root, FOLDER, 'editing-1.png'))
    const kept = decodePng(new Uint8Array(readFileSync(join(root, FOLDER, '1.png'))))
    expect(kept.width).toBe(256)
    // Far from the mark nothing is kept.
    expect(kept.data[3]).toBe(0)
  })

  it('flags a marked fine-tune whose model left the picture as it was, and never a whole-picture one', async () => {
    const { file, tunes, settled } = setup({
      makes: (request) => new Uint8Array(readFileSync(request.editing!)),
    })
    await tunes.make(file, 'inn', { count: 1, words: 'Make it white', area: farArea })
    expect((await settled()).tunes[0]!.changed).toBe('nothing')
    await tunes.drop(file, 'inn', 1)
    await tunes.make(file, 'inn', { count: 1, words: 'Make it white', area: null })
    expect((await settled()).tunes[0]!.changed).toBeUndefined()
  })

  it('warns of a mark under 50 × 50, and of no other mark, when asked for fine-tunes', async () => {
    const { file, tunes, settled } = setup()
    expect(
      await tunes.make(file, 'inn', {
        count: 1,
        words: 'Add a cat',
        area: { x: 10, y: 10, width: 36, height: 30 },
      }),
    ).toEqual({
      ok: true,
      warning: 'Too small: 36 × 30. Make it at least 50 × 50, or the model may change nothing.',
    })
    await settled()
    expect(await tunes.make(file, 'inn', { count: 1, words: 'Add a cat', area: farArea })).toEqual({
      ok: true,
    })
    await settled()
    expect(await tunes.make(file, 'inn', { count: 1, words: 'Add a cat', area: null })).toEqual({
      ok: true,
    })
  })

  it('gives no warning for a mark over the whole of a narrow picture (as-bt1m.2)', async () => {
    const { root, file, tunes, settled } = setup()
    writeFileSync(join(root, 'content-studio/cache/image-takes/inn/3.png'), fakePng(40, 256, 9))
    expect(
      await tunes.make(file, 'inn', {
        count: 1,
        words: 'Add a cat',
        area: { x: 0, y: 0, width: 40, height: 256 },
      }),
    ).toEqual({ ok: true })
    await settled()
  })

  it('fine-tunes the game’s own image when no take is chosen, at the take size', async () => {
    const { file, tunes, requests, settled } = setup({ chosen: false })
    await tunes.make(file, 'inn', { count: 1, words: 'Add a cat', area: null })
    const view = await settled()
    expect(view.picture).toEqual({ kind: 'game', width: 1024, height: 640 })
    expect(requests[0]).toMatchObject({ width: 1024, height: 640 })
    expect(view.tunes).toHaveLength(1)
  })

  it('has nothing to fine-tune with no take chosen and no game image', async () => {
    const { file, tunes, root } = setup({ chosen: false })
    rmGame(root)
    const view = await tunes.view(file, 'inn')
    expect(view).toMatchObject({ picture: { kind: 'none' } })
    expect(await tunes.make(file, 'inn', { count: 1, words: 'x', area: null })).toMatchObject({
      ok: false,
    })
  })

  it('says the chosen take’s picture is lost when it is gone (as-wg6u)', async () => {
    const { file, tunes, root } = setup()
    rmSync(join(root, 'content-studio/cache/image-takes/inn/3.png'))
    const lost =
      'The studio has lost the picture of take 3, so it can’t be fine-tuned. In Make, choose another take or make new ones.'
    expect(await tunes.view(file, 'inn')).toMatchObject({
      picture: { kind: 'none', chosenLost: { take: 3, why: 'gone' } },
    })
    expect(await tunes.make(file, 'inn', { count: 1, words: 'x', area: null })).toEqual({
      ok: false,
      message: lost,
    })
  })

  it('says the same of a picture that is there but cannot be read (as-wg6u)', async () => {
    const { file, tunes, root } = setup()
    writeFileSync(join(root, 'content-studio/cache/image-takes/inn/3.png'), 'not a picture')
    expect(await tunes.view(file, 'inn')).toMatchObject({
      picture: { kind: 'none', chosenLost: { take: 3, why: 'gone' } },
    })
  })

  it('refuses a mark outside the picture and a model that is not here', async () => {
    const { file, tunes } = setup({ here: { 'qwen-edit': false } })
    expect(
      await tunes.make(file, 'inn', {
        count: 1,
        words: 'x',
        area: { x: 250, y: 0, width: 50, height: 50 },
      }),
    ).toMatchObject({ ok: false })
    expect(
      await tunes.make(file, 'inn', { count: 1, words: 'x', area: null, model: 'qwen-edit' }),
    ).toMatchObject({ ok: false, message: expect.stringContaining('not on this computer') })
  })

  it('refuses a second press while one is being made, and Stop clears them', async () => {
    let release = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    const { file, tunes, settled } = setup({
      makes: (request) => fakePng(request.width, request.height, 1),
      queue: gatedQueue(gate),
    })
    await tunes.make(file, 'inn', { count: 2, words: 'x', area: null })
    expect(await tunes.make(file, 'inn', { count: 1, words: 'y', area: null })).toMatchObject({
      ok: false,
    })
    const view = await tunes.view(file, 'inn')
    if (!view || !('making' in view)) throw new Error('no view')
    expect(view.making.map((m) => m.state)).toEqual(['waiting', 'waiting'])
    expect(await tunes.stop(file, 'inn')).toEqual({ ok: true, stopped: 2 })
    release()
    expect((await settled()).tunes).toEqual([])
  })

  it('drops one that is waiting or being made: only it stops, nothing of it lands, the rest go on', async () => {
    let release = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    const { file, tunes, settled, root } = setup({
      makes: (request) => fakePng(request.width, request.height, 1),
      queue: gatedQueue(gate),
    })
    await tunes.make(file, 'inn', { count: 2, words: 'x', area: null })
    expect(await tunes.drop(file, 'inn', 1)).toEqual({ ok: true })
    const view = (await tunes.view(file, 'inn')) as FineTunesView
    expect(view.making.map((m) => m.n)).toEqual([2])
    release()
    const done = await settled()
    expect(done.tunes.map((t) => t.n)).toEqual([2])
    expect(existsSync(join(root, FOLDER, '1.png'))).toBe(false)
  })

  it('drops one being made: it is stopped and nothing of it lands, and the next one still does', async () => {
    let release = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    const { file, tunes, settled, root } = setup({ hold: () => gate })
    await tunes.make(file, 'inn', { count: 2, words: 'x', area: null })
    for (let i = 0; i < 200; i++) {
      const view = (await tunes.view(file, 'inn')) as FineTunesView
      if (view.making.some((m) => m.state === 'making')) break
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    const before = (await tunes.view(file, 'inn')) as FineTunesView
    // Which of the two the queue reaches first is not promised (as-cv5f is open for that).
    const going = before.making.find((m) => m.state === 'making')!.n
    const other = going === 1 ? 2 : 1
    expect(await tunes.drop(file, 'inn', going)).toEqual({ ok: true })
    release()
    const done = await settled()
    expect(done.tunes.map((t) => t.n)).toEqual([other])
    expect(existsSync(join(root, FOLDER, `${going}.png`))).toBe(false)
  })

  it('keeps a failed fine-tune for Try again with its words, mark and model', async () => {
    let fail = true
    const { file, tunes, settled } = setup({
      makes: (request) => {
        if (fail) throw new Error('out of memory')
        return fakePng(request.width, request.height, 1)
      },
    })
    await tunes.make(file, 'inn', { count: 1, words: 'Add a cat', area })
    const failed = await settled()
    expect(failed.failed).toMatchObject([{ n: 1, words: 'Add a cat', area, model: 'klein' }])
    expect(failed.failed[0]!.message).toContain('out of memory')
    fail = false
    expect(await tunes.make(file, 'inn', { retry: 1 })).toEqual({ ok: true })
    const made = await settled()
    expect(made.failed).toEqual([])
    expect(made.tunes).toMatchObject([{ n: 1, words: 'Add a cat', area }])
  })

  it('belongs to the picture it was made from', async () => {
    const { file, tunes, settled, root } = setup()
    await tunes.make(file, 'inn', { count: 1, words: 'x', area: null })
    await settled()
    // The game now shows another take: this one's fine-tunes are not shown, and come back with it.
    const lockPath = join(root, LOCK)
    const original = readFileSync(lockPath, 'utf8')
    writeFileSync(lockPath, original.replace('"take": 3', '"take": 4'))
    mkdirSync(join(root, 'content-studio/cache/image-takes/inn'), { recursive: true })
    writeFileSync(join(root, 'content-studio/cache/image-takes/inn/4.png'), fakePng(256, 256, 2))
    expect(((await tunes.view(file, 'inn')) as FineTunesView).tunes).toEqual([])
    writeFileSync(lockPath, original)
    expect(((await tunes.view(file, 'inn')) as FineTunesView).tunes).toHaveLength(1)
  })
})

describe('looking at and dropping fine-tunes', () => {
  it('marks one seen, serves its picture, and drops it with its file', async () => {
    const { file, tunes, settled, root } = setup()
    await tunes.make(file, 'inn', { count: 2, words: 'x', area: null })
    await settled()
    expect(await tunes.markSeen(file, 'inn', 1)).toEqual({ ok: true })
    expect((await settled()).tunes.map((t) => t.isNew)).toEqual([false, true])
    expect(await tunes.file(file, 'inn', '1')).toBe(join(root, FOLDER, '1.png'))
    expect(await tunes.file(file, 'inn', '../1')).toBeNull()
    expect(await tunes.drop(file, 'inn', 2)).toEqual({ ok: true })
    expect(existsSync(join(root, FOLDER, '2.png'))).toBe(false)
    expect((await settled()).tunes.map((t) => t.n)).toEqual([1])
    expect(await tunes.drop(file, 'inn', 2)).toMatchObject({ ok: false })
  })

  it('stays across a reload of the service', async () => {
    const one = setup()
    await one.tunes.make(one.file, 'inn', { count: 1, words: 'x', area: null })
    await one.settled()
    const again = createImageFineTunes({
      upscaler: createFakeUpscaler(),
      generator: {
        ready: () => ({ ok: true }),
        installed: () => true,
        generate: async () => {
          throw new Error('no')
        },
      },
      queue: createSerial(),
      free: () => {},
      takes: one.takes,
    })
    expect(((await again.view(one.file, 'inn')) as FineTunesView).tunes).toHaveLength(1)
  })
})

describe('using a fine-tune', () => {
  it('makes it a new chosen take, keeps the old one, drops the other fine-tunes, and carries what the old one had', async () => {
    const like = { image: 'cat', title: 'Patches', take: 5 }
    const { file, tunes, takes, patches, settled, read, root } = setup({
      extra: {
        [EDITS]: {
          style: { look: 'pixel art', keepOut: 'text', palette: ['#000000'] },
          images: {
            inn: { takeAreas: { '3': { fountain: { x: 1, y: 2, width: 30, height: 40 } } } },
          },
        },
        'content-studio/cache/image-patches/inn/door/board.json': {
          next: 2,
          takes: [{ n: 1, base: 3, seed: 1, words: 'the door is gone', area, seen: true, like }],
          chosen: { '3': 1 },
          inGame: { '3': 1 },
        },
      },
    })
    writeFileSync(
      join(root, 'content-studio/cache/image-patches/inn/door/1.png'),
      patchPicture([200, 10, 10]),
    )
    await tunes.make(file, 'inn', { count: 3, words: 'Add a cat', area: null })
    await settled()
    const answer = await tunes.use(file, 'inn', 2)
    expect(answer).toMatchObject({ ok: true, take: 4, from: 3, carried: { areas: 1, patches: 1 } })
    const taken = await takes.view(file, 'inn')
    if (!taken || !('takes' in taken)) throw new Error('no view')
    expect(taken.chosen).toEqual({ known: true, take: 4 })
    expect(taken.takes.find((t) => t.n === 4)).toMatchObject({
      fineTunedFrom: { take: 3, words: 'Add a cat' },
    })
    expect(JSON.parse(read(LOCK)).inn.take).toBe(4)
    expect(
      decodePng(
        new Uint8Array(readFileSync(join(root, 'content-studio/cache/image-takes/inn/4.png'))),
      ),
    ).toEqual(decodePng(fakePng(256, 256, 1)))
    // A carried patch take keeps saying what it was made to look like.
    const carried = JSON.parse(read('content-studio/cache/image-patches/inn/door/board.json'))
    expect(carried.takes[1].like).toEqual(like)
    expect(JSON.parse(read(EDITS)).images.inn.takeAreas['4']).toEqual({
      fountain: { x: 1, y: 2, width: 30, height: 40 },
    })
    const patchBoard = JSON.parse(read('content-studio/cache/image-patches/inn/door/board.json'))
    // The patch's take is copied as one painted on the new take, so the patch can show and choose it there.
    expect(patchBoard.chosen).toEqual({ '3': 1, '4': 2 })
    expect(patchBoard.inGame).toEqual({ '3': 1, '4': 2 })
    expect(patchBoard.takes.map((t: { n: number; base: number }) => [t.n, t.base])).toEqual([
      [1, 3],
      [2, 4],
    ])
    expect(existsSync(join(root, 'content-studio/cache/image-patches/inn/door/2.game.png'))).toBe(
      true,
    )
    const door = ((await patches.view(file, 'inn')) as ImagePatchesView).patches[0]!
    expect(door).toMatchObject({ takes: [{ n: 2 }], chosen: { known: true, take: 2 } })
    expect(JSON.parse(read(MANIFEST)).inn.patches.door).toBeDefined()
    // The others are gone, with their files.
    const after = (await tunes.view(file, 'inn')) as FineTunesView
    expect(after.picture).toMatchObject({ kind: 'take', n: 4 })
    expect(after.tunes).toEqual([])
    expect(existsSync(join(root, FOLDER, '1.png'))).toBe(false)
    expect(existsSync(join(root, FOLDER, '3.png'))).toBe(false)
  })

  it('counts the new take as up to date when only the style was behind, unless asked not to', async () => {
    for (const accept of [true, false]) {
      const { file, tunes, settled, read } = setup()
      await tunes.make(file, 'inn', { count: 1, words: 'Add a cat', area: null })
      await settled()
      const answer = await tunes.use(file, 'inn', 1, { accept })
      expect(answer).toMatchObject({ ok: true, take: 4, accepted: accept })
      if (!answer || !answer.ok) throw new Error('no answer')
      expect(answer.behind).toEqual(['the style'])
      expect(JSON.parse(read(LOCK)).inn.inputs.style !== undefined).toBe(accept)
    }
  })

  it('finds nothing behind on the next fine-tune once the take it came from was accepted', async () => {
    const { file, tunes, settled, takes } = setup()
    expect(await takes.accept(file, 'inn')).toEqual({ ok: true })
    await tunes.make(file, 'inn', { count: 1, words: 'Add a cat', area: null })
    await settled()
    const answer = await tunes.use(file, 'inn', 1)
    expect(answer).toMatchObject({ ok: true, take: 4, behind: [], accepted: false })
    expect(await takes.unaccept(file, 'inn')).toEqual({
      ok: false,
      message: 'Nothing was accepted for this take.',
    })
  })

  it.skipIf(process.getuid?.() === 0)(
    'refuses a fine-tune whose lock cannot be written, naming it, the game and the lock as they were',
    async () => {
      const { file, root, settled, read, tunes } = setup()
      await tunes.make(file, 'inn', { count: 1, words: 'Add a cat', area: null })
      await settled()
      const files = ['web/images/inn.png', MANIFEST, LOCK]
      const was = files.map((f) => (existsSync(join(root, f)) ? read(f) : null))
      const folder = join(root, 'content-studio/images')
      chmodSync(folder, 0o555)
      try {
        expect(await tunes.use(file, 'inn', 1)).toEqual({
          ok: false,
          message: `${refusedSentence(LOCK)}.`,
        })
      } finally {
        chmodSync(folder, 0o755)
      }
      expect(files.map((f) => (existsSync(join(root, f)) ? read(f) : null))).toEqual(was)
      // The take it added is dropped and the fine-tune stays, so pressing again is the retry.
      const takesBoard = JSON.parse(read('content-studio/cache/images/inn.json'))
      expect(takesBoard.takes.map((t: { n: number }) => t.n)).toEqual([3])
      expect(JSON.parse(read(`${FOLDER}/board.json`)).tunes.map((t: { n: number }) => t.n)).toEqual(
        [1],
      )
    },
  )

  it('keeps the take in the game and says why when counting it as up to date fails', async () => {
    const { file, settled, read, deps, takes, tunes } = setup()
    await tunes.make(file, 'inn', { count: 1, words: 'Add a cat', area: null })
    await settled()
    const refusing = createImageFineTunes({
      upscaler: createFakeUpscaler(),
      ...deps,
      takes: {
        addTake: takes.addTake,
        release: takes.release,
        choose: takes.choose,
        drop: takes.drop,
        accept: async () => ({ ok: false, message: 'The images lock could not be read.' }),
      },
    })
    const answer = await refusing.use(file, 'inn', 1)
    expect(answer).toMatchObject({
      ok: true,
      take: 4,
      accepted: false,
      behind: ['the style'],
      acceptFailed: 'The images lock could not be read.',
    })
    expect(JSON.parse(read(LOCK)).inn.take).toBe(4)
  })

  it('does not count a changed size as behind: choosing brings the new take to it', async () => {
    const { file, tunes, settled, read } = setup({
      extra: { 'tts/act1/images.json': [{ ...inn, width: 160 }] },
    })
    await tunes.make(file, 'inn', { count: 1, words: 'Add a cat', area: null })
    await settled()
    const before = read(LOCK)
    const answer = await tunes.use(file, 'inn', 1)
    expect(answer).toMatchObject({ ok: true })
    if (!answer || !answer.ok) throw new Error('no answer')
    expect(answer.behind).not.toContain('the size')
    expect(JSON.parse(read(LOCK)).inn.inputs.width).toBe(JSON.parse(before).inn.inputs.width)
  })

  it('says nothing was behind when the picture is current, and leaves the lock as it is', async () => {
    const style = { look: 'pixel art', keepOut: 'text', part: null }
    const { file, tunes, settled, read } = setup({
      extra: {
        [LOCK]: { inn: { ...lock.inn, inputs: { ...lock.inn.inputs, style } } },
        'content-studio/cache/images/inn.json': {
          ...board,
          takes: [
            {
              ...board.takes[0],
              madeFrom: { ...madeFrom, style: JSON.stringify(['pixel art', 'text', null]) },
            },
          ],
        },
      },
    })
    await tunes.make(file, 'inn', { count: 1, words: 'Add a cat', area: null })
    await settled()
    const answer = await tunes.use(file, 'inn', 1)
    expect(answer).toMatchObject({ ok: true, behind: [], accepted: false })
    expect(JSON.parse(read(LOCK)).inn.take).toBe(4)
  })

  it('stops what is still waiting or being made, and nothing of it lands afterwards', async () => {
    let release = () => {}
    let gated = false
    const gate = new Promise<void>((resolve) => (release = resolve))
    const inner = createSerial()
    const queue: Serial = {
      run: (key, job) => inner.run(key, async () => (gated && (await gate), job())),
    }
    const { file, tunes, settled, root } = setup({ queue })
    await tunes.make(file, 'inn', { count: 1, words: 'x', area: null })
    await settled()
    gated = true
    await tunes.make(file, 'inn', { count: 2, words: 'y', area: null })
    expect(((await tunes.view(file, 'inn')) as FineTunesView).making).toHaveLength(2)
    expect(await tunes.use(file, 'inn', 1)).toMatchObject({ ok: true })
    expect(((await tunes.view(file, 'inn')) as FineTunesView).making).toEqual([])
    release()
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(((await tunes.view(file, 'inn')) as FineTunesView).tunes).toEqual([])
    expect(existsSync(join(root, FOLDER, '2.png'))).toBe(false)
    expect(existsSync(join(root, FOLDER, '3.png'))).toBe(false)
  })

  it('makes one take when two uses come at once', async () => {
    const { file, tunes, settled, takes } = setup()
    await tunes.make(file, 'inn', { count: 2, words: 'x', area: null })
    await settled()
    const [one, two] = await Promise.all([tunes.use(file, 'inn', 1), tunes.use(file, 'inn', 2)])
    expect([one, two].filter((a) => a && a.ok)).toHaveLength(1)
    const view = await takes.view(file, 'inn')
    if (!view || !('takes' in view)) throw new Error('no view')
    expect(view.takes.map((t) => t.n)).toEqual([3, 4])
  })

  it('lays a marked fine-tune over the picture, so the new take is whole', async () => {
    const { file, tunes, settled, root } = setup({
      makes: (request) => {
        const sent = decodePng(new Uint8Array(readFileSync(request.editing!)))
        for (let i = 0; i < sent.data.length; i += 4) sent.data.set([255, 255, 255, 255], i)
        return encodePng(sent)
      },
    })
    await tunes.make(file, 'inn', { count: 1, words: 'white', area: farArea })
    await settled()
    expect(await tunes.use(file, 'inn', 1)).toMatchObject({ ok: true, take: 4 })
    const take = decodePng(
      new Uint8Array(readFileSync(join(root, 'content-studio/cache/image-takes/inn/4.png'))),
    )
    const old = decodePng(
      new Uint8Array(readFileSync(join(root, 'content-studio/cache/image-takes/inn/3.png'))),
    )
    expect(take.data[3]).toBe(255)
    // Outside the mark the old picture is as it was.
    expect(Array.from(take.data.slice(0, 4))).toEqual(Array.from(old.data.slice(0, 4)))
  })

  it('from the game’s own image makes Take 1, chosen, and never changes the game’s file', async () => {
    const { file, tunes, takes, settled, root } = setup({ chosen: false })
    const own = readFileSync(join(root, 'web/images/inn-own.png'))
    await tunes.make(file, 'inn', { count: 1, words: 'Add a cat', area: null })
    await settled()
    expect(await tunes.use(file, 'inn', 1)).toMatchObject({
      ok: true,
      take: 1,
      from: null,
      carried: { areas: 0, patches: 0 },
    })
    const view = await takes.view(file, 'inn')
    if (!view || !('takes' in view)) throw new Error('no view')
    expect(view.chosen).toEqual({ known: true, take: 1 })
    expect(view.takes).toMatchObject([{ n: 1, fineTunedFrom: { take: null, words: 'Add a cat' } }])
    expect(readFileSync(join(root, 'web/images/inn-own.png'))).toEqual(own)
  })

  it('leaves the fine-tunes when the take cannot be chosen', async () => {
    const { file, tunes, settled, root } = setup({
      extra: { [MANIFEST]: '{ not json' },
    })
    await tunes.make(file, 'inn', { count: 2, words: 'x', area: null })
    await settled()
    expect(await tunes.use(file, 'inn', 1)).toMatchObject({ ok: false })
    expect(((await tunes.view(file, 'inn')) as FineTunesView).tunes).toHaveLength(2)
    // The take that was added is not left behind.
    expect(existsSync(join(root, 'content-studio/cache/image-takes/inn/4.png'))).toBe(false)
  })

  it('takes the patch copies away again when the take cannot be chosen', async () => {
    const { file, tunes, settled, read, root } = setup({
      extra: {
        [MANIFEST]: '{ not json',
        'content-studio/cache/image-patches/inn/door/board.json': {
          next: 2,
          takes: [{ n: 1, base: 3, seed: 1, words: 'the door is gone', area, seen: true }],
          chosen: { '3': 1 },
          inGame: { '3': 1 },
        },
      },
    })
    await tunes.make(file, 'inn', { count: 1, words: 'x', area: null })
    await settled()
    expect(await tunes.use(file, 'inn', 1)).toMatchObject({ ok: false })
    const board = JSON.parse(read('content-studio/cache/image-patches/inn/door/board.json'))
    expect(board.takes.map((t: { n: number }) => t.n)).toEqual([1])
    expect(board.chosen).toEqual({ '3': 1 })
    expect(board.inGame).toEqual({ '3': 1 })
    expect(existsSync(join(root, 'content-studio/cache/image-patches/inn/door/2.png'))).toBe(false)
  })

  it('refuses a fine-tune that is not on the board', async () => {
    const { file, tunes } = setup()
    expect(await tunes.use(file, 'inn', 9)).toMatchObject({ ok: false })
    expect(await tunes.use(file, 'nowhere', 1)).toBeNull()
  })
})

/** A queue that holds every job back until `gate` opens, one at a time. */
function gatedQueue(gate: Promise<void>): Serial {
  const inner = createSerial()
  return { run: (key, job) => inner.run(key, async () => (await gate, job())) }
}

function rmGame(root: string) {
  rmSync(join(root, 'web/images/inn-own.png'))
}

/** A patch take's picture as the model keeps it: opaque inside `area` with a half clear rim, clear elsewhere. */
function patchPicture(colour: [number, number, number]): Uint8Array {
  const data = new Uint8Array(256 * 256 * 4)
  for (let y = area.y; y < area.y + area.height; y++) {
    for (let x = area.x; x < area.x + area.width; x++) {
      const rim = Math.min(x - area.x, y - area.y) < 16
      data.set([...colour, rim ? 128 : 255], (y * 256 + x) * 4)
    }
  }
  return encodeTransparentPng({ width: 256, height: 256, data })
}

describe('the patches carried onto a fine-tuned take (as-s5yq)', () => {
  /** Full colour: a palette of one colour would make every render the same. */
  const style = { [EDITS]: { style: { look: 'pixel art', palette: [] }, images: {} } }
  const folderOfPatch = (patch: string) => `content-studio/cache/image-patches/inn/${patch}`
  const boardOf = (under?: { patch: string; n: number }) => ({
    next: 2,
    takes: [{ n: 1, base: 3, seed: 1, words: 'gone', area, seen: true, ...(under && { under }) }],
    chosen: { '3': 1 },
    inGame: { '3': 1 },
  })

  /** Writes a patch take's picture and, as its old game version, something no render makes. */
  function give(root: string, patch: string, colour: [number, number, number]) {
    writeFileSync(join(root, folderOfPatch(patch), '1.png'), patchPicture(colour))
    writeFileSync(join(root, folderOfPatch(patch), '1.game.png'), fakePng(320, 200, 4))
  }

  /** What the game version of patch take `n` is when made from take `base` of the image. */
  async function rendered(
    root: string,
    patch: string,
    base: number,
    n: number,
    under?: { patch: string; n: number },
  ) {
    const { look } = await readStyleLook(root)
    const made = await renderPatchGame(
      { root, image: 'inn', patch, base, n, under },
      look!,
      inn,
      createFakeUpscaler(),
    )
    if ('error' in made) throw new Error(made.error)
    return new Uint8Array(made)
  }

  it('makes the patch’s game version from the fine-tuned take, not from the old one', async () => {
    const { file, tunes, settled, root, read } = setup({
      extra: { ...style, [`${folderOfPatch('door')}/board.json`]: boardOf() },
    })
    give(root, 'door', [200, 10, 10])
    await tunes.make(file, 'inn', { count: 1, words: 'Add a cat', area: null })
    await settled()
    expect(await tunes.use(file, 'inn', 1)).toMatchObject({ ok: true, carried: { patches: 1 } })
    const inGame = new Uint8Array(readFileSync(join(root, 'web/images/inn.door.png')))
    const stored = new Uint8Array(readFileSync(join(root, patchGameOf('inn', 'door', 2))))
    const expected = await rendered(root, 'door', 4, 2)
    expect(inGame).toEqual(expected)
    expect(stored).toEqual(expected)
    // Made from the old take it would be another picture: the rim holds the take underneath.
    expect(await rendered(root, 'door', 3, 2)).not.toEqual(expected)
    const board = JSON.parse(read(`${folderOfPatch('door')}/board.json`))
    // Noted as brought to the same look as the image's own new take, so it is not made again.
    const images = JSON.parse(read('content-studio/cache/images/inn.json'))
    expect(board.takes[1].look).toBe(images.takes.find((t: { n: number }) => t.n === 4).look)
  })

  it('carries a patch lying on another onto the copy underneath it, made from the new take', async () => {
    const { file, tunes, settled, root, read } = setup({
      // Listed before the one it lies on.
      patches: [{ id: 'sign', title: 'The sign', text: 'a sign', over: 'door' }, ...inn.patches],
      extra: {
        ...style,
        [`${folderOfPatch('door')}/board.json`]: boardOf(),
        [`${folderOfPatch('sign')}/board.json`]: boardOf({ patch: 'door', n: 1 }),
      },
    })
    give(root, 'door', [200, 10, 10])
    give(root, 'sign', [10, 200, 10])
    await tunes.make(file, 'inn', { count: 1, words: 'Add a cat', area: null })
    await settled()
    expect(await tunes.use(file, 'inn', 1)).toMatchObject({ ok: true, carried: { patches: 2 } })
    const board = JSON.parse(read(`${folderOfPatch('sign')}/board.json`))
    expect(board.takes[1].under).toEqual({ patch: 'door', n: 2 })
    expect(Object.keys(JSON.parse(read(MANIFEST)).inn.patches)).toEqual(['door', 'sign'])
    expect(new Uint8Array(readFileSync(join(root, 'web/images/inn.sign.png')))).toEqual(
      await rendered(root, 'sign', 4, 2, { patch: 'door', n: 2 }),
    )
  })

  it('names the patch underneath when it is that one’s picture that is missing', async () => {
    const { file, tunes, settled, root } = setup({
      patches: [...inn.patches, { id: 'sign', title: 'The sign', text: 'a sign', over: 'door' }],
      extra: {
        // Chosen but never put in the game, so only the sign's copy would be shown.
        [`${folderOfPatch('door')}/board.json`]: { ...boardOf(), inGame: {} },
        [`${folderOfPatch('sign')}/board.json`]: boardOf({ patch: 'door', n: 1 }),
      },
    })
    give(root, 'sign', [10, 200, 10])
    await tunes.make(file, 'inn', { count: 1, words: 'Add a cat', area: null })
    await settled()
    expect(await tunes.use(file, 'inn', 1)).toMatchObject({
      ok: false,
      message: expect.stringContaining('The patch "The door" could not be made'),
    })
  })

  it('ends the refusal with one full stop when the upscaler’s reason has its own', async () => {
    const { file, settled, tunes, takes, root, deps } = setup({
      extra: { [`${folderOfPatch('door')}/board.json`]: boardOf() },
    })
    give(root, 'door', [200, 10, 10])
    await tunes.make(file, 'inn', { count: 1, words: 'Add a cat', area: null })
    await settled()
    const without = createImageFineTunes({
      ...deps,
      takes,
      upscaler: {
        async upscale() {
          throw new Error('uv is not on the PATH.')
        },
      },
    })
    expect(await without.use(file, 'inn', 1)).toEqual({
      ok: false,
      message:
        'The patch "The door" could not be made on the fine-tuned picture: uv is not on the PATH.',
    })
  })

  it('refuses, and leaves no copy, when a patch in the game cannot be made on the new take', async () => {
    const { file, tunes, settled, root, read } = setup({
      extra: { ...style, [`${folderOfPatch('door')}/board.json`]: boardOf() },
    })
    // The old game version is there, but not the model's picture to make a new one from.
    writeFileSync(join(root, folderOfPatch('door'), '1.game.png'), fakePng(320, 200, 4))
    await tunes.make(file, 'inn', { count: 1, words: 'Add a cat', area: null })
    await settled()
    expect(await tunes.use(file, 'inn', 1)).toEqual({
      ok: false,
      message:
        'The patch "The door" could not be made on the fine-tuned picture: the model’s picture of it is missing.',
    })
    const board = JSON.parse(read(`${folderOfPatch('door')}/board.json`))
    expect(board.takes.map((t: { n: number }) => t.n)).toEqual([1])
    expect(board.chosen).toEqual({ '3': 1 })
    expect(existsSync(join(root, 'content-studio/cache/image-takes/inn/4.png'))).toBe(false)
    expect(existsSync(join(root, FOLDER, '1.png'))).toBe(true)
  })
})

describe('which take a carried patch was really painted on (as-v0bh)', () => {
  const DOOR = 'content-studio/cache/image-patches/inn/door/board.json'
  /** Nowhere near the door's area (64 to 192 each way). */
  const away = { x: 200, y: 200, width: 40, height: 40 }
  const crossing = { x: 160, y: 160, width: 40, height: 40 }

  async function chooses(...marks: (typeof area | null)[]) {
    const { file, tunes, settled, root, read } = setup({
      extra: {
        [EDITS]: { style: { look: 'pixel art', palette: [] }, images: {} },
        [DOOR]: {
          next: 2,
          takes: [{ n: 1, base: 3, seed: 1, words: 'gone', area, seen: true }],
          chosen: { '3': 1 },
          inGame: { '3': 1 },
        },
      },
    })
    writeFileSync(
      join(root, 'content-studio/cache/image-patches/inn/door/1.png'),
      patchPicture([200, 10, 10]),
    )
    for (const mark of marks) {
      await tunes.make(file, 'inn', { count: 1, words: 'Add a cat', area: mark })
      const [ready] = (await settled()).tunes
      expect(await tunes.use(file, 'inn', ready!.n)).toMatchObject({ ok: true })
    }
    return (JSON.parse(read(DOOR)).takes as { carried?: unknown }[]).map((t) => t.carried)
  }

  it('is unanswered after a whole-picture fine-tune, and the take it came from is left as it was', async () => {
    expect(await chooses(null)).toEqual([undefined, { from: 3, unanswered: true }])
  })

  it('is unanswered after a marked fine-tune whose mark crosses the patch', async () => {
    expect(await chooses(crossing)).toEqual([undefined, { from: 3, unanswered: true }])
  })

  it('has nothing to answer after a fine-tune marked away from the patch', async () => {
    expect(await chooses(away)).toEqual([undefined, { from: 3, unanswered: false }])
  })

  it('stays unanswered through later fine-tunes, still naming the take it was painted on', async () => {
    expect(await chooses(null, away)).toEqual([
      undefined,
      { from: 3, unanswered: true },
      { from: 3, unanswered: true },
    ])
  })
})

describe('the picture fine-tunes are made from', () => {
  it('is the chosen take, or the game’s own image fitted to the take size', async () => {
    const take = setup()
    expect(decodePng((await take.tunes.base(take.file, 'inn'))!)).toMatchObject({
      width: 256,
      height: 256,
    })
    const own = setup({ chosen: false })
    expect(decodePng((await own.tunes.base(own.file, 'inn'))!)).toMatchObject({
      width: 1024,
      height: 640,
    })
    rmGame(own.root)
    expect(await own.tunes.base(own.file, 'inn')).toBeNull()
  })

  it('fits the game’s own image to the longer side the project file sets', async () => {
    const own = setup({ chosen: false, takeSize: { longSide: 1920 } })
    expect(decodePng((await own.tunes.base(own.file, 'inn'))!)).toMatchObject({
      width: 1920,
      height: 1200,
    })
    await own.tunes.make(own.file, 'inn', { count: 1, words: 'snow', area: null })
    const view = await own.settled()
    expect(view.picture).toMatchObject({ width: 1920, height: 1200 })
  })

  it('times only marked fine-tunes, whose window is a patch’s', async () => {
    const { file, tunes, settled, root } = setup()
    await tunes.make(file, 'inn', { count: 1, words: 'x', area: null })
    await settled()
    expect(existsSync(join(root, 'content-studio/cache/take-times.json'))).toBe(false)
  })
})

describe('what a view shows while a fine-tune’s time is being kept', () => {
  it('shows the fine-tune only once its time is written', async () => {
    const held = heldTakeTime()
    try {
      const { file, tunes, settled } = setup()
      await tunes.make(file, 'inn', { count: 1, words: 'Add a cat', area })
      await held.asked
      const view = tunes.view(file, 'inn')
      expect(await stillWaiting(view)).toBe(true)
      held.release()
      expect(await view).toMatchObject({ tunes: [{ n: 1 }], making: [] })
      await settled()
    } finally {
      held.release()
      held.restore()
    }
  })
})

describe('while a fine-tune is put in the game (as-bypv)', () => {
  const door = {
    [EDITS]: { style: { look: 'pixel art', palette: [] }, images: {} },
    'content-studio/cache/image-patches/inn/door/board.json': {
      next: 2,
      takes: [{ n: 1, base: 3, seed: 1, words: 'gone', area, seen: true }],
      chosen: { '3': 1 },
      inGame: { '3': 1 },
    },
  }

  /** A use that stops at each step until `next`, with what the view said there. */
  function stepped(options: Parameters<typeof setup>[0] = {}) {
    const made = setup(options)
    const seen: FineTunesView[] = []
    const look = async () =>
      void seen.push((await made.tunes.view(made.file, 'inn')) as FineTunesView)
    const upscaler = createFakeUpscaler()
    const tunes = createImageFineTunes({
      ...made.deps,
      takes: {
        ...made.takes,
        addTake: async (...args) => (await look(), made.takes.addTake(...args)),
        choose: async (...args) => (await look(), made.takes.choose(...args)),
      },
      upscaler: {
        upscale: async (...args) => (await look(), upscaler.upscale(...args)),
      },
    })
    return { ...made, tunes, seen }
  }

  async function withTwo<T extends ReturnType<typeof setup>>(made: T) {
    await made.tunes.make(made.file, 'inn', { count: 2, words: 'x', area: null })
    await made.settled()
    return made
  }

  it('says which step it is on, and then what was put in the game', async () => {
    const made = stepped({ extra: door })
    writeFileSync(
      join(made.root, 'content-studio/cache/image-patches/inn/door/1.png'),
      patchPicture([200, 10, 10]),
    )
    await made.tunes.make(made.file, 'inn', { count: 1, words: 'x', area: null })
    for (let i = 0; i < 400; i++) {
      const view = (await made.tunes.view(made.file, 'inn')) as FineTunesView
      if (!view.making.length) break
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    expect(made.tunes.putting(made.file, 'inn')).toBeNull()
    const answer = await made.tunes.use(made.file, 'inn', 1)
    expect(answer).toMatchObject({ ok: true })
    const steps = made.seen.map((v) => v.using?.step)
    expect(steps[0]).toEqual({ kind: 'saving' })
    expect(steps).toContainEqual({ kind: 'patch', patch: 1, of: 1 })
    expect(steps.at(-1)).toEqual({ kind: 'size' })
    expect(made.seen[0]!.using).toMatchObject({ n: 1 })
    const after = (await made.tunes.view(made.file, 'inn')) as FineTunesView
    expect(after.using).toBeUndefined()
    expect(after.used).toMatchObject({ id: made.seen[0]!.using!.id, from: 'take-3', answer })
    expect(made.tunes.putting(made.file, 'inn')).toBeNull()
  })

  it.each([
    ['nothing else waits', true, null],
    ['an older take and patch take really wait', false, { count: 1, download: [] }],
  ])(
    'counts no take of its own as waiting for the upscaler meanwhile, when %s (as-ts0c)',
    async (_, brought, notice) => {
      // The image is larger than its takes, so a take that has not reached the game waits for it.
      const folder = 'content-studio/cache/image-patches/inn/door'
      const doorBoard = door[`${folder}/board.json`]
      const made = setup({
        extra: {
          ...door,
          'content-studio/cache/images/inn.json': {
            ...board,
            takes: [{ ...board.takes[0], look: 'x' }],
          },
          [`${folder}/board.json`]: {
            ...doorBoard,
            takes: [{ ...doorBoard.takes[0], look: 'x' }],
          },
        },
      })
      writeFileSync(join(made.root, folder, '1.png'), patchPicture([200, 10, 10]))
      if (brought) {
        writeFileSync(join(made.root, folder, '1.game.png'), fakePng(320, 200, 4))
        writeFileSync(
          join(made.root, 'content-studio/cache/image-takes/inn/3.game.png'),
          fakePng(320, 200, 4),
        )
      }
      const weights = tempRepo(
        Object.fromEntries(Object.values(UPSCALER_WEIGHTS).map(({ file }) => [file, 'x'])),
      )
      const noticeNow = async () => {
        const opened = await openProject(made.file)
        if (!opened.ok) throw new Error('not opened')
        const summary = await readImages(made.root, opened.project, [], weights)
        return summary!.upscaleNotice
      }
      const seen: Awaited<ReturnType<typeof noticeNow>>[] = []
      const look = async () => void seen.push(await noticeNow())
      const upscaler = createFakeUpscaler()
      const watched = {
        upscale: async (...args: Parameters<typeof upscaler.upscale>) => (
          await look(),
          upscaler.upscale(...args)
        ),
      }
      const takes = createImageTakes({ ...made.deps, upscaler: watched })
      const tunes = createImageFineTunes({
        ...made.deps,
        takes: { ...takes, choose: async (...args) => (await look(), takes.choose(...args)) },
        upscaler: watched,
      })
      await made.tunes.make(made.file, 'inn', { count: 1, words: 'x', area: null })
      await made.settled()
      expect(await noticeNow()).toEqual(notice)
      expect(await tunes.use(made.file, 'inn', 1)).toMatchObject({ ok: true })
      expect(seen.length).toBeGreaterThan(2)
      expect(seen).toEqual(seen.map(() => notice))
      expect(await noticeNow()).toEqual(notice)
      // Nothing stays shown as being brought once it is over.
      const after = [
        await made.takes.view(made.file, 'inn'),
        await made.patches.view(made.file, 'inn'),
      ]
      expect(JSON.stringify(after)).not.toContain('"bringing":true')
      expect(JSON.stringify(after)).not.toContain('"look":"bringing"')
    },
  )

  it('refuses new fine-tunes and another use meanwhile, naming the one being put in', async () => {
    const made = await withTwo(setup())
    const going = made.tunes.use(made.file, 'inn', 1)
    expect(made.tunes.putting(made.file, 'inn')).toBe(1)
    const refused = {
      ok: false as const,
      message: 'Fine-tune 1 is being put in the game. Wait for it to finish.',
    }
    expect(await made.tunes.use(made.file, 'inn', 2)).toEqual(refused)
    expect(await made.tunes.make(made.file, 'inn', { count: 1, words: 'y', area: null })).toEqual(
      refused,
    )
    expect(await going).toMatchObject({ ok: true })
  })

  it('refuses without naming the game, for a picture of a list of no act (as-6v26)', async () => {
    const made = await withTwo(
      setup({
        extra: {
          'content-studio.json': projectJson({
            images: {
              ...images,
              from: {
                ...images.from,
                lists: [{ id: 'steam', title: 'Steam', file: 'steam.json' }],
              },
            },
          }),
          'tts/act1/images.json': [],
          'steam.json': [{ ...inn, patches: undefined }],
        },
      }),
    )
    const going = made.tunes.use(made.file, 'inn', 1)
    const message = 'Fine-tune 1 is being chosen. Wait for it to finish.'
    expect(made.tunes.puttingAny(made.file)).toEqual({ id: 'inn', n: 1 })
    expect(await made.tunes.use(made.file, 'inn', 2)).toEqual({ ok: false, message })
    expect(await made.tunes.make(made.file, 'inn', { count: 1, words: 'y', area: null })).toEqual({
      ok: false,
      message,
    })
    expect(await made.tunes.refusal(made.file, 'inn', 1)).toBe(message)
    expect(await going).toMatchObject({ ok: true })
  })

  it('queues nothing from a press made just before the use', async () => {
    const made = await withTwo(setup())
    const [pressed, used] = await Promise.all([
      made.tunes.make(made.file, 'inn', { count: 2, words: 'y', area: null }),
      made.tunes.use(made.file, 'inn', 1),
    ])
    expect(used).toMatchObject({ ok: true })
    expect(pressed).toMatchObject({ ok: false })
    expect(((await made.tunes.view(made.file, 'inn')) as FineTunesView).making).toEqual([])
    expect(made.requests).toHaveLength(2)
  })

  it('keeps why it failed, with the picture still there, until closed or another is chosen', async () => {
    const made = await withTwo(setup({ extra: { [MANIFEST]: '{ not json' } }))
    const answer = await made.tunes.use(made.file, 'inn', 2)
    if (!answer || answer.ok || !('message' in answer)) throw new Error('not refused')
    const view = async () => (await made.tunes.view(made.file, 'inn')) as FineTunesView
    expect((await view()).useFailed).toEqual({ n: 2, reason: answer.message, base: 3 })
    expect((await view()).using).toBeUndefined()
    made.tunes.closeNotPut(made.file, 'inn')
    expect((await view()).useFailed).toBeUndefined()
    await made.tunes.use(made.file, 'inn', 2)
    const next = made.tunes.use(made.file, 'inn', 1)
    expect((await view()).useFailed).toBeUndefined()
    await next
  })

  it('counts the fine-tunes of an earlier picture still being made', async () => {
    let release = () => {}
    let gated = false
    const gate = new Promise<void>((resolve) => (release = resolve))
    const made = setup({ hold: async () => void (gated && (await gate)) })
    await withTwo(made)
    gated = true
    await made.tunes.make(made.file, 'inn', { count: 1, words: 'y', area: null })
    // Another picture in the game: the one being made is no longer of it.
    expect(await made.takes.unchoose(made.file, 'inn')).toMatchObject({ ok: true })
    writeFileSync(join(made.root, 'web/images/inn-own.png'), fakePng(320, 200, 5))
    const view = (await made.tunes.view(made.file, 'inn')) as FineTunesView
    expect(view.making).toEqual([])
    expect(view.elsewhere).toEqual([3])
    release()
  })

  /** A project whose fine-tunes 1 and 2 are ready and whose 3 is being made until `release`. */
  async function withOneBeingMade(made: (hold: () => Promise<void>) => ReturnType<typeof stepped>) {
    let release = () => {}
    let gated = false
    const gate = new Promise<void>((resolve) => (release = resolve))
    const one = made(async () => void (gated && (await gate)))
    await withTwo(one)
    gated = true
    await one.tunes.make(one.file, 'inn', { count: 1, words: 'y', area: null })
    const view = async () => (await one.tunes.view(one.file, 'inn')) as FineTunesView
    expect((await view()).making.map((m) => m.n)).toEqual([3])
    return { ...one, release, view }
  }

  it('stops the others as the use goes ahead, and none lands afterwards', async () => {
    const made = await withOneBeingMade((hold) => stepped({ hold }))
    expect(await made.tunes.use(made.file, 'inn', 1)).toMatchObject({ ok: true })
    expect(made.seen[0]!.making).toEqual([])
    made.release()
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect((await made.view()).tunes).toEqual([])
  })

  it('does not bring back the others when the use then fails', async () => {
    const made = await withOneBeingMade((hold) =>
      stepped({ hold, extra: { [MANIFEST]: '{ not json' } }),
    )
    expect(await made.tunes.use(made.file, 'inn', 1)).toMatchObject({ ok: false })
    made.release()
    await new Promise((resolve) => setTimeout(resolve, 30))
    const view = await made.view()
    expect(view.making).toEqual([])
    expect(view.tunes.map((t) => t.n)).toEqual([1, 2])
  })

  it('keeps a failed card whose Try again is overtaken by a use', async () => {
    let fail = false
    const made = setup({
      extra: { [MANIFEST]: '{ not json' },
      hold: async () => {
        if (fail) throw new Error('no memory')
      },
    })
    await withTwo(made)
    fail = true
    await made.tunes.make(made.file, 'inn', { count: 1, words: 'y', area: null })
    await made.settled()
    const [again, used] = await Promise.all([
      made.tunes.make(made.file, 'inn', { retry: 3 }),
      made.tunes.use(made.file, 'inn', 1),
    ])
    expect([again?.ok, used?.ok]).toEqual([false, false])
    const view = (await made.tunes.view(made.file, 'inn')) as FineTunesView
    expect(view.failed.map((f) => f.n)).toEqual([3])
  })

  it('says the picture changed when a use came and went while a press was checked', async () => {
    let release = () => {}
    let gated = false
    const gate = new Promise<void>((resolve) => (release = resolve))
    const made = setup({ ready: async () => void (gated && (await gate)) })
    await withTwo(made)
    gated = true
    const pressed = made.tunes.make(made.file, 'inn', { count: 1, words: 'y', area: null })
    expect(await made.tunes.use(made.file, 'inn', 1)).toMatchObject({ ok: true })
    release()
    expect(await pressed).toEqual({ ok: false, message: PICTURE_CHANGED })
  })
})

describe('using a fine-tune where a file is in the way (as-rr9a)', () => {
  it('refuses before anything is made or stopped', async () => {
    const { file, tunes, settled, read } = setup({
      extra: {
        'content-studio.json': projectJson({
          images: {
            ...images,
            from: {
              ...images.from,
              lists: [{ id: 'steam', title: 'Steam', file: 'tts/steam.json' }],
            },
          },
        }),
        'tts/act1/images.json': [],
        'tts/steam.json': [{ ...inn, patches: [], areas: [], saveTo: 'steam/inn.png' }],
        'steam/inn.png': 'by hand',
      },
    })
    await tunes.make(file, 'inn', { count: 2, words: 'Add a cat', area: null })
    await settled()
    const before = [read(LOCK), read('content-studio/cache/images/inn.json')]
    expect(await tunes.use(file, 'inn', 1)).toEqual({
      ok: false,
      message:
        'steam/inn.png was not saved by the studio. Choose a take on Make to replace it first. Nothing was changed.',
    })
    expect([read(LOCK), read('content-studio/cache/images/inn.json')]).toEqual(before)
    const view = await tunes.view(file, 'inn')
    expect(view && 'tunes' in view && view.tunes).toHaveLength(2)
  })
})

describe('a fine-tune that is to look like another image', () => {
  const CAT = 'content-studio/cache/image-takes/cat/5.png'
  const cat = { id: 'cat', title: 'Patches', text: 'a black cat', width: 64, height: 64 }
  const catEntry = (take: number) => ({
    model: 'flux2-klein-4b',
    seed: 1,
    take,
    inputs: { text: 'a black cat', width: 64, height: 64 },
  })
  const NO_TAKE =
    'Patches has no take in the game, so there is nothing to look like. Change the image, or remove it.'

  /** `setup` with the image `cat` and its take 5 in the game. */
  function looking(options: Parameters<typeof setup>[0] = {}) {
    const seen: Uint8Array[] = []
    const made = setup({
      makes: (request) => {
        if (request.like) seen.push(new Uint8Array(readFileSync(request.like)))
        return fakePng(request.width, request.height, 1)
      },
      ...options,
    })
    const write = (path: string, value: unknown) => {
      mkdirSync(dirname(join(made.root, path)), { recursive: true })
      writeFileSync(join(made.root, path), JSON.stringify(value))
    }
    write('tts/act1/images.json', [inn, cat])
    write(LOCK, { ...lock, cat: catEntry(5) })
    mkdirSync(dirname(join(made.root, CAT)), { recursive: true })
    writeFileSync(join(made.root, CAT), fakePng(64, 64, 7))
    const catBytes = () => new Uint8Array(readFileSync(join(made.root, CAT)))
    return { ...made, write, seen, catBytes }
  }
  const words = 'Change the cat.'
  const like = 'cat'

  for (const [what, mark] of [
    ['with nothing marked', null],
    ['with a marked area', farArea],
  ] as const) {
    it(`paints from the words and that image’s take, ${what}`, async () => {
      const { file, tunes, requests, settled, seen, catBytes, root } = looking()
      expect(await tunes.make(file, 'inn', { count: 1, words, area: mark, like })).toEqual({
        ok: true,
      })
      const view = await settled()
      expect(requests[0]!.prompt).toBe(
        'Change the cat. It looks the same as in the second picture.',
      )
      expect(requests[0]!.model).toBe('klein')
      expect(seen).toEqual([catBytes()])
      expect(view.tunes[0]).toMatchObject({
        words,
        like: { image: 'cat', title: 'Patches', take: 5 },
      })
      expect(view.tunes[0]!.like!.earlier).toBeUndefined()
      expect(
        JSON.parse(readFileSync(join(root, FOLDER, 'board.json'), 'utf8')).tunes[0].like,
      ).toEqual({ image: 'cat', title: 'Patches', take: 5 })
      // Neither working file stays.
      expect(readdirSync(join(root, FOLDER)).sort()).toEqual(['1.png', 'board.json'])
    })
  }

  it('says nothing of a likeness on one made from words alone', async () => {
    const { file, tunes, requests, settled } = looking()
    await tunes.make(file, 'inn', { count: 1, words, area: null })
    expect((await settled()).tunes[0]!.like).toBeUndefined()
    expect(requests[0]!.prompt).toBe(words)
  })

  it('refuses Qwen Image Edit, which paints from words only', async () => {
    const { file, tunes, requests } = looking()
    expect(
      await tunes.make(file, 'inn', { count: 1, words, area: null, like, model: 'qwen-edit' }),
    ).toEqual({
      ok: false,
      message:
        'Qwen Image Edit paints from words only, so it cannot make a fine-tune look like another image.',
    })
    expect(requests).toEqual([])
  })

  it('never paints from words alone when the image has no picture', async () => {
    const cases = [
      { spoil: (m: ReturnType<typeof looking>) => m.write(LOCK, lock), why: NO_TAKE },
      {
        spoil: (m: ReturnType<typeof looking>) => rmSync(join(m.root, CAT)),
        why: 'The picture of Patches is missing, so there is nothing to look like. Change the image, or remove it.',
      },
      {
        spoil: (m: ReturnType<typeof looking>) => m.write('tts/act1/images.json', [inn]),
        why: 'The game no longer lists cat, so there is nothing to look like. Change the image, or remove it.',
      },
    ]
    for (const { spoil, why } of cases) {
      const made = looking()
      spoil(made)
      expect(
        await made.tunes.make(made.file, 'inn', { count: 1, words, area: null, like }),
      ).toEqual({
        ok: false,
        message: why,
      })
      expect(made.requests).toEqual([])
    }
  })

  it('cannot look like itself', async () => {
    const { file, tunes, requests } = looking()
    expect(await tunes.make(file, 'inn', { count: 1, words, area: null, like: 'inn' })).toBeNull()
    expect(requests).toEqual([])
  })

  it('tells the page how the picked image stands', async () => {
    const { file, tunes, write } = looking()
    const ref = { image: 'cat', title: 'Old name' }
    expect(await tunes.likeNow(file, 'inn', ref)).toEqual({
      image: 'cat',
      title: 'Patches',
      state: 'ready',
      take: 5,
    })
    write(LOCK, lock)
    expect(await tunes.likeNow(file, 'inn', ref)).toMatchObject({ state: 'none', take: null })
    write('tts/act1/images.json', [inn])
    expect(await tunes.likeNow(file, 'inn', ref)).toMatchObject({
      state: 'gone',
      title: 'Old name',
    })
    expect(await tunes.likeNow(file, 'inn', { image: 'inn', title: 'Inn' })).toBeNull()
  })

  it('marks fine-tunes made from an earlier take of the image', async () => {
    const { file, tunes, settled, write, root } = looking()
    await tunes.make(file, 'inn', { count: 1, words, area: null, like })
    await settled()
    write(LOCK, { ...lock, cat: catEntry(8) })
    writeFileSync(join(root, 'content-studio/cache/image-takes/cat/8.png'), fakePng(64, 64, 8))
    expect((await settled()).tunes[0]!.like).toEqual({
      image: 'cat',
      title: 'Patches',
      take: 5,
      earlier: true,
    })
  })

  it('keeps the picture it was asked with while it waits, and says so', async () => {
    const queue = createSerial()
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    void queue.run(GPU, () => held)
    const made = looking({ queue })
    const was = made.catBytes()
    await made.tunes.make(made.file, 'inn', { count: 1, words, area: null, like })
    const view = (await made.tunes.view(made.file, 'inn')) as FineTunesView
    expect(view.making[0]!.like).toEqual({ title: 'Patches' })
    writeFileSync(join(made.root, CAT), fakePng(64, 64, 33))
    release()
    await made.settled()
    expect(made.seen).toEqual([was])
  })

  it('tries a failed one again with the image it was asked with, at its take now', async () => {
    let fail = true
    const made = looking({
      makes: (request) => {
        if (fail) throw new Error('boom')
        return fakePng(request.width, request.height, 1)
      },
    })
    await made.tunes.make(made.file, 'inn', { count: 1, words, area: null, like })
    expect((await made.settled()).failed[0]!.like).toMatchObject({
      title: 'Patches',
      state: 'ready',
    })
    made.write(LOCK, lock)
    expect((await made.settled()).failed[0]!.like).toMatchObject({ state: 'none' })
    expect(await made.tunes.make(made.file, 'inn', { retry: 1 })).toEqual({
      ok: false,
      message: NO_TAKE,
    })
    made.write(LOCK, { ...lock, cat: catEntry(5) })
    fail = false
    expect(await made.tunes.make(made.file, 'inn', { retry: 1 })).toEqual({ ok: true })
    expect((await made.settled()).tunes[0]!.like).toMatchObject({ image: 'cat', take: 5 })
    expect(made.requests.at(-1)!.like).toBeDefined()
  })

  it('leaves the chosen take saying what it was made to look like', async () => {
    const { file, tunes, takes, settled } = looking()
    await tunes.make(file, 'inn', { count: 1, words, area: null, like })
    await settled()
    expect(await tunes.use(file, 'inn', 1)).toMatchObject({ ok: true, take: 4 })
    const view = await takes.view(file, 'inn')
    if (!view || !('takes' in view)) throw new Error('no view')
    expect(view.takes.find((t) => t.n === 4)!.fineTunedFrom).toEqual({
      take: 3,
      words,
      like: { image: 'cat', title: 'Patches', take: 5 },
    })
  })
})

describe('fine-tunes on a Linux PC', () => {
  const why = 'uv is not on the PATH. Setup says what is missing.'

  it('says in its own box why none can be made, and lists no model it cannot run', async () => {
    const { file, tunes, requests } = setup({
      pc: true,
      unready: {
        ok: false,
        reason: 'uv',
        message: `Images can't be made yet. ${why}`,
        why,
        fix: '',
      },
    })
    const message = `Fine-tunes can't be made yet. ${why}`
    expect(await tunes.view(file, 'inn')).toMatchObject({
      maker: { ok: false, message, box: { heading: "Fine-tunes can't be made yet.", why } },
      hidden: ['qwen-edit'],
    })
    expect(await tunes.make(file, 'inn', { count: 1, words: 'a cat', area: null })).toEqual({
      ok: false,
      message,
    })
    expect(requests).toEqual([])
  })

  it('leaves the others to carry on, and the model unmarked, when the card runs out of memory', async () => {
    let calls = 0
    const { file, tunes, settled } = setup({
      pc: true,
      makes: (request) => {
        if (calls++ === 1) throw new CardError('The NVIDIA card ran out of memory.', 'memory')
        return fakePng(request.width, request.height, 1)
      },
    })
    await tunes.make(file, 'inn', { count: 2, words: 'a cat', area: null })
    const view = await settled()
    expect(view.failed).toMatchObject([{ n: 2, message: 'The NVIDIA card ran out of memory.' }])
    expect(view.tunes.map((t) => t.n)).toEqual([1])
    expect(view.failedModels).toEqual([])
  })

  it('stops making when the card is lost, on every image', async () => {
    let release = () => {}
    const queue = createSerial()
    void queue.run(GPU, () => new Promise<void>((resolve) => (release = resolve)))
    const cat = { ...inn, id: 'cat', title: 'Cat', file: 'web/images/cat-own.png', patches: [] }
    const { root, file, tunes, requests, settled } = setup({
      pc: true,
      queue,
      extra: { 'tts/act1/images.json': [inn, cat] },
      makes: () => {
        throw new CardError('No NVIDIA card was found. Setup says what is missing.', 'lost')
      },
    })
    writeFileSync(join(root, 'web/images/cat-own.png'), fakePng(320, 200, 5))
    await tunes.make(file, 'inn', { count: 2, words: 'a cat', area: null })
    expect(await tunes.make(file, 'cat', { count: 2, words: 'a dog', area: null })).toEqual({
      ok: true,
    })
    release()
    const view = await settled()
    expect(requests).toHaveLength(1)
    expect(view.failed.map((f) => f.n)).toEqual([1])
    expect(view.making).toEqual([])
    expect(view.failedModels).toEqual([])
    expect(await tunes.view(file, 'cat')).toMatchObject({ making: [], failed: [] })
  })
})
