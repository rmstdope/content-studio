import { describe, expect, it } from 'bun:test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { projectJson, tempRepo } from '../../test/helpers'
import type { ImageTakesView } from '../core/imageTakes'
import type { Finding } from '../core/takeChecks'
import type { ImageGenerator } from './images'
import { fakePng } from './imagesFake'
import { createImageTakes } from './imageTakes'
import { GPU } from './gpu'
import { createSerial } from './serial'
import { createFakeChecker } from './takeCheckerFake'
import type { TakeChecker } from './takeChecker'
import { createFakeUpscaler } from './upscalerFake'
import { UPSCALER_WEIGHTS } from '../core/upscale'

const images = {
  from: { part: 'tts/{part}/images.json' },
  clips: 'web/images',
  manifest: 'web/images/manifest.json',
}
const STYLE = { look: 'pixel art', keepOut: 'text', palette: ['#000000'] }
const generator: ImageGenerator = {
  ready: () => ({ ok: true }),
  installed: () => true,
  async generate(request) {
    return {
      png: fakePng(request.width / 16, request.height / 16, request.seed),
      seed: request.seed,
    }
  },
}

/** A studio with one image whose words are `text`, taking checks from `checker`. */
function setup(
  text: string,
  checker: TakeChecker | null = createFakeChecker(),
  { width = 320, height = 200 } = {},
) {
  const root = tempRepo({
    'content-studio.json': projectJson({ images }),
    'tts/act1/images.json': [{ id: 'inn', title: 'Inn', text, width, height }],
    'content-studio/images/edits.json': { style: STYLE, images: {} },
  })
  const file = join(root, 'content-studio.json')
  let seed = 1
  // The upscaler waits its turn on the same GPU queue as the checks, as the real one does.
  const queue = createSerial()
  const fake = createFakeUpscaler()
  const upscaled: number[] = []
  const takes = createImageTakes({
    generator,
    upscaler: {
      upscale: (...asked) => {
        // Noted when asked, before its turn on the GPU comes.
        upscaled.push(asked[1])
        return queue.run(GPU, () => fake.upscale(...asked), { ahead: true })
      },
    },
    upscalerDir: join(root, 'upscaler'),
    queue,
    free: () => {},
    newSeed: () => seed++,
    ...(checker && { checker }),
  })
  /** The view once nothing is being made, brought or checked. */
  async function settled(): Promise<ImageTakesView> {
    for (let i = 0; i < 300; i++) {
      const view = await takes.view(file, 'inn')
      if (!view || !('ok' in view) || !view.ok) throw new Error('no view')
      const busy =
        view.making.length > 0 ||
        view.takes.some(
          (t) =>
            t.look === 'bringing' || t.check?.state === 'waiting' || t.check?.state === 'checking',
        )
      if (!busy) return view
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    throw new Error('never settled')
  }
  return { root, file, takes, settled, upscaled }
}

describe('checking takes', () => {
  it('marks a take made with what the check found, against the words it was made from', async () => {
    const { takes, file, settled } = setup('a low inn with lettering and a frame; missing: the egg')
    await takes.make(file, 'inn', { count: 1 })
    const view = await settled()
    expect(view.takes[0]!.check).toEqual({
      state: 'found',
      finds: [
        { kind: 'lettering', text: 'THE INN' },
        { kind: 'frame' },
        { kind: 'missing', things: ['the egg'] },
      ],
      waved: false,
    })
  })

  it('says nothing found for a take with no finds', async () => {
    const { takes, file, settled } = setup('a low inn')
    await takes.make(file, 'inn', { count: 1 })
    expect((await settled()).takes[0]!.check).toEqual({ state: 'found', finds: [], waved: false })
  })

  it('shows a take as waiting and then checking before the result', async () => {
    const seen: string[] = []
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    const checker: TakeChecker = {
      ready: () => ({ ok: true }),
      async check() {
        await held
        return {}
      },
    }
    const { takes, file } = setup('a low inn', checker)
    await takes.make(file, 'inn', { count: 1 })
    for (let i = 0; i < 300 && !seen.includes('checking'); i++) {
      const view = await takes.view(file, 'inn')
      const state = view && 'takes' in view ? view.takes[0]?.check?.state : undefined
      if (state && seen.at(-1) !== state) seen.push(state)
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    release()
    expect(seen.at(-1)).toBe('checking')
  })

  it('says the view is busy while a take is being made or checked, and not after', async () => {
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    const checker: TakeChecker = {
      ready: () => ({ ok: true }),
      async check() {
        await held
        return {}
      },
    }
    const { takes, file, settled } = setup('a low inn', checker)
    await takes.make(file, 'inn', { count: 1 })
    const read = async () => {
      const view = await takes.view(file, 'inn')
      if (!view || !('takes' in view)) throw new Error('no view')
      return view
    }
    let view = await read()
    expect(view.busy).toBe(true)
    for (let i = 0; i < 300 && view.takes[0]?.check?.state !== 'checking'; i++) {
      await new Promise((resolve) => setTimeout(resolve, 5))
      view = await read()
    }
    expect(view.making).toEqual([])
    expect(view.busy).toBe(true)
    release()
    expect((await settled()).busy).toBe(false)
  })

  it('shows a failed check with its reason, and checks again on asking', async () => {
    let fail = true
    const checker: TakeChecker = {
      ready: () => ({ ok: true }),
      async check() {
        if (fail) throw new Error('the checking model stopped with exit code 1')
        return { fold: true } satisfies Finding
      },
    }
    const { takes, file, settled } = setup('a low inn', checker)
    await takes.make(file, 'inn', { count: 1 })
    const failed = await settled()
    expect(failed.takes[0]!.check).toEqual({
      state: 'failed',
      message: 'the checking model stopped with exit code 1',
    })
    fail = false
    expect(await takes.checkAgain(file, 'inn', 1)).toEqual({ ok: true })
    expect((await settled()).takes[0]!.check).toEqual({
      state: 'found',
      finds: [{ kind: 'fold' }],
      waved: false,
    })
  })

  it('keeps Not a problem across reads, and Undo brings the marks back', async () => {
    const { takes, file, settled } = setup('a low inn with a frame')
    await takes.make(file, 'inn', { count: 1 })
    await settled()
    expect(await takes.wave(file, 'inn', 1, true)).toEqual({ ok: true })
    const waved = (await settled()).takes[0]!.check
    expect(waved).toEqual({ state: 'found', finds: [{ kind: 'frame' }], waved: true })
    expect(await takes.wave(file, 'inn', 1, false)).toEqual({ ok: true })
    expect((await settled()).takes[0]!.check).toMatchObject({ waved: false })
  })

  it('refuses to wave away a take that is not checked or not there', async () => {
    const { takes, file } = setup('a low inn')
    expect(await takes.wave(file, 'inn', 4, true)).toEqual({
      ok: false,
      message: 'That take is not on the board.',
    })
  })

  it('does not look again when the words change later, and a dropped take takes its marks with it', async () => {
    const { takes, file, settled } = setup('a low inn with a frame')
    await takes.make(file, 'inn', { count: 2 })
    await settled()
    const { setImageWords } = await import('./imageEdits')
    expect((await setImageWords(file, 'inn', 'a quiet field'))?.ok).toBe(true)
    const view = await settled()
    expect(view.takes.map((t) => t.check)).toEqual([
      { state: 'found', finds: [{ kind: 'frame' }], waved: false },
      { state: 'found', finds: [{ kind: 'frame' }], waved: false },
    ])
    expect(await takes.drop(file, 'inn', 2)).toEqual({ ok: true })
    expect((await settled()).takes.map((t) => t.n)).toEqual([1])
  })

  it('checks the takes made before the check existed when the board is opened, once', async () => {
    const { takes, file, settled, root } = setup('a low inn with a fold')
    await takes.make(file, 'inn', { count: 1 })
    await settled()
    // Take it back to a take made before: no result on the board.
    const board = join(root, 'content-studio/cache/images/inn.json')
    const text = JSON.parse(await Bun.file(board).text())
    delete text.takes[0].check
    await Bun.write(board, JSON.stringify(text))
    const asked: string[] = []
    const inner = createFakeChecker()
    const counting: TakeChecker = {
      ready: inner.ready,
      check: (png, words) => (asked.push(words), inner.check(png, words)),
    }
    const reopened = createImageTakes({
      generator,
      upscaler: createFakeUpscaler(),
      upscalerDir: join(root, 'upscaler'),
      queue: createSerial(),
      free: () => {},
      checker: counting,
    })
    const first = await reopened.view(file, 'inn')
    expect(first && 'takes' in first && first.takes[0]!.check).toEqual({ state: 'waiting' })
    expect(first && 'takes' in first && first.busy).toBe(true)
    for (let i = 0; i < 200; i++) {
      const view = await reopened.view(file, 'inn')
      if (view && 'takes' in view && view.takes[0]!.check?.state === 'found') break
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    await reopened.view(file, 'inn')
    expect(asked).toEqual(['a low inn with a fold'])
  })

  it('marks nothing and says so when the checking model is not on this computer', async () => {
    const missing: TakeChecker = {
      ready: () => ({ ok: false, message: 'The checking model is not on this computer.' }),
      check: async () => ({}),
    }
    const { takes, file, settled } = setup('a low inn', missing)
    await takes.make(file, 'inn', { count: 1 })
    const view = await settled()
    expect(view.takes[0]!.check).toBeUndefined()
    expect(view.checker).toEqual({
      ok: false,
      message: 'The checking model is not on this computer.',
    })
  })

  it('checks a fine-tuned take as a new one, before the takes waiting', async () => {
    const { takes, file, settled } = setup('a low inn')
    await takes.make(file, 'inn', { count: 1 })
    await settled()
    const added = await takes.addTake(file, 'inn', {
      png: fakePng(32, 20, 9),
      model: 'flux2-klein-4b',
      seed: 9,
      words: 'Add a lamp',
      from: 1,
    })
    expect(added).toMatchObject({ ok: true })
    takes.release(file, 'inn', 2)
    const view = await settled()
    expect(view.takes.find((t) => t.n === 2)!.check).toMatchObject({ state: 'found' })
  })

  it('checks nothing without a checker', async () => {
    const { takes, file, settled } = setup('a low inn', null)
    await takes.make(file, 'inn', { count: 1 })
    const view = await settled()
    expect(view.takes[0]!.check).toBeUndefined()
    expect(view.checker).toBeUndefined()
  })

  it('brings an image to a new look while its take is being checked', async () => {
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    let ready = false
    let checking = false
    const checker: TakeChecker = {
      ready: () => (ready ? { ok: true } : { ok: false, message: 'not here' }),
      async check() {
        checking = true
        await held
        return { frame: true }
      },
    }
    // Past twice the take's own size, so bringing it needs the upscaler.
    const { root, file, takes, settled, upscaled } = setup('a low inn', checker, {
      width: 2080,
      height: 1300,
    })
    mkdirSync(join(root, 'upscaler'))
    writeFileSync(join(root, 'upscaler', UPSCALER_WEIGHTS[4].file), '')
    await takes.make(file, 'inn', { count: 1 })
    await settled()
    // A take made before the check, and a new look it has to be brought to.
    writeFileSync(
      join(root, 'content-studio/images/edits.json'),
      JSON.stringify({ style: { ...STYLE, palette: ['#ff0000'] }, images: {} }),
    )
    ready = true
    for (let i = 0; i < 300 && !checking; i++) {
      await takes.view(file, 'inn')
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    const before = upscaled.length
    expect(await takes.bringAll(file)).toEqual({ ok: true })
    // The run holds the board's turn and asks the upscaler, which waits for the check's turn.
    for (let i = 0; i < 300 && upscaled.length === before; i++) {
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    expect(upscaled.slice(before)).toEqual([4])
    release()
    for (let i = 0; i < 300 && takes.lookRun(file)?.running; i++) {
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    expect(takes.lookRun(file)?.running ?? false).toBe(false)
    expect((await settled()).takes[0]!.check).toMatchObject({
      state: 'found',
      finds: [{ kind: 'frame' }],
    })
  })
})
