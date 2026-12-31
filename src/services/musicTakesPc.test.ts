import { describe, expect, it } from 'bun:test'
import { join } from 'node:path'
import { writeWav } from '../core/wav'
import type { MusicModelId } from '../core/musicModels'
import { projectJson, tempRepo } from '../../test/helpers'
import { CardError } from './images'
import type { MusicGenerator, MusicRequest } from './music'
import { createMusicTakes } from './musicTakes'
import { createSerial } from './serial'

const music = {
  from: { part: 'tts/{part}/music.json', shared: 'tts/stingers.json' },
  clips: 'audio/music',
  manifest: 'audio/music/manifest.json',
}
const tone = writeWav({
  format: { channels: 1, sampleRate: 1000, bitsPerSample: 16 },
  data: new Uint8Array(new Int16Array(70_000).fill(1000).buffer),
})

/** The card as a test turns it off, and what each take throws. */
interface Pc {
  card: boolean
  /** git is missing. */
  noGit?: boolean
  throws?: Error
  /** Holds each take until released, so others wait behind it. */
  gate?: Promise<void>
}

function setup({
  model = 'careful',
  missing = [],
  pc = { card: true },
}: {
  model?: MusicModelId
  missing?: MusicModelId[]
  pc?: Pc
} = {}) {
  const requests: MusicRequest[] = []
  const runs = (id: MusicModelId) => ['balanced', 'careful', 'eleven'].includes(id)
  const asked: MusicModelId[] = []
  const generator: MusicGenerator = {
    ready: (id) =>
      !runs(id)
        ? { ok: false, message: "Quick can't run on this computer.", fix: '' }
        : id !== 'eleven' && !pc.card
          ? { ok: false, why: 'card', message: 'No NVIDIA card was found.', fix: '' }
          : id !== 'eleven' && pc.noGit
            ? { ok: false, why: 'git', message: 'git was not found.', fix: '' }
            : missing.includes(id)
              ? { ok: false, why: 'absent', message: `${id} is not on this computer.`, fix: '' }
              : { ok: true },
    installed: (id) => runs(id) && !missing.includes(id),
    about: (id) => (
      asked.push(id),
      !runs(id)
        ? { cannotRun: true }
        : id === 'eleven'
          ? {}
          : {
              ...(!pc.card && { noCard: true as const }),
              ...(pc.noGit && { noGit: true as const }),
              time: { seconds: 77, perSecond: 0 },
            }
    ),
    async generate(request) {
      requests.push(request)
      await pc.gate
      if (pc.throws) throw pc.throws
      return { wav: tone, seed: 1 }
    },
    close() {},
  }
  const root = tempRepo({
    'content-studio.json': projectJson({ music: { ...music, model } }),
    'tts/act1/music.json': [
      { id: 'hall', title: 'Hall', text: 'warm lute', seconds: 30 },
      { id: 'cave', title: 'Cave', text: 'drips', seconds: 30 },
    ],
    'tts/stingers.json': [],
  })
  const file = join(root, 'content-studio.json')
  const takes = createMusicTakes({
    generator,
    queue: createSerial(),
    now: () => 0,
    newSeed: () => 1,
  })
  async function settled(id: string) {
    for (let i = 0; i < 200; i++) {
      const view = await takes.view(file, id)
      if (!view || !('making' in view)) throw new Error('no view')
      if (!view.making.length) return view
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    throw new Error('takes never finished')
  }
  async function viewOf(id: string) {
    const view = await takes.view(file, id)
    if (!view || !('making' in view)) throw new Error('no view')
    return view
  }
  return { file, takes, requests, settled, viewOf, asked }
}

/** A promise a test resolves when it is ready. */
function held() {
  let release = () => {}
  const gate = new Promise<void>((resolve) => (release = resolve))
  return { gate, release }
}

const lost = () => new CardError('No NVIDIA card was found. Setup says what is missing.', 'lost')

describe('music takes on a Linux PC', () => {
  it('starts on Balanced when the project names a model the PC can’t run', async () => {
    const { file, takes, requests, settled, viewOf } = setup({ model: 'quick' })
    expect(await viewOf('hall')).toMatchObject({ defaultModel: 'balanced', standsFor: 'quick' })
    expect(await takes.modelState(file)).toMatchObject({
      model: 'balanced',
      standsFor: 'quick',
      ready: true,
    })
    await takes.make(file, 'hall', { count: 1 })
    await settled('hall')
    expect(requests.map((r) => r.model)).toEqual(['balanced'])
    expect(await takes.make(file, 'hall', { count: 1, model: 'quick' })).toEqual({
      ok: false,
      message: "Quick can't run on this computer.",
    })
  })

  it('stands in with Careful when only that one is downloaded', async () => {
    const { viewOf } = setup({ model: 'quick', missing: ['balanced'] })
    expect(await viewOf('hall')).toMatchObject({ defaultModel: 'careful' })
  })

  it('tells the page which models wait for the card, and the PC’s times', async () => {
    const { viewOf } = setup({ pc: { card: false } })
    const view = await viewOf('hall')
    expect(view.models.find((m) => m.id === 'careful')).toMatchObject({
      noCard: true,
      time: { seconds: 77 },
    })
    expect(view.models.find((m) => m.id === 'quick')).toMatchObject({ cannotRun: true })
    // Eleven Music can still make takes, so no red box stands.
    expect(view.generator).toEqual({ ok: true })
  })

  it('says the card is why nothing can be made, without an ElevenLabs key', async () => {
    const { file, takes, viewOf } = setup({ pc: { card: false }, missing: ['eleven'] })
    expect((await viewOf('hall')).generator).toMatchObject({
      message: 'No NVIDIA card was found.',
    })
    expect(await takes.modelState(file)).toMatchObject({
      ready: false,
      message: 'No NVIDIA card was found.',
    })
    expect(await takes.modelState(file)).not.toHaveProperty('line')
  })

  it('tells the act’s page of the card, with a key', async () => {
    const { file, takes } = setup({ pc: { card: false } })
    expect(await takes.modelState(file)).toMatchObject({
      ready: false,
      line: 'Careful needs the NVIDIA card, and none was found. Setup says what is missing.',
    })
  })

  it('keeps the red box away while Eleven Music can make takes without git', async () => {
    const { viewOf } = setup({ pc: { card: true, noGit: true } })
    const view = await viewOf('hall')
    expect(view.generator).toEqual({ ok: true })
    expect(view.models.find((m) => m.id === 'careful')).toMatchObject({ noGit: true })
  })

  it('says git is why nothing can be made, before any download, without a key', async () => {
    const { file, takes, viewOf } = setup({
      pc: { card: true, noGit: true },
      missing: ['careful', 'balanced', 'eleven'],
    })
    expect((await viewOf('hall')).generator).toMatchObject({ message: 'git was not found.' })
    const state = await takes.modelState(file)
    expect(state).toMatchObject({ ready: false, message: 'git was not found.' })
    expect(state).not.toHaveProperty('line')
  })

  it('leaves Make all to today’s words while git is missing, with a key', async () => {
    const { file, takes } = setup({ pc: { card: true, noGit: true } })
    const state = await takes.modelState(file)
    expect(state).toMatchObject({ ready: false })
    expect(state).not.toHaveProperty('line')
  })

  it('says a failed take’s model waits for git', async () => {
    const pc: Pc = { card: true, throws: new Error('broke') }
    const { file, takes, settled, viewOf } = setup({ pc })
    await takes.make(file, 'hall', { count: 1 })
    await settled('hall')
    pc.noGit = true
    expect((await viewOf('hall')).failed[0]).toMatchObject({ needsGit: true })
  })

  it('names the project’s model when it is not downloaded and nothing else is', async () => {
    const { viewOf } = setup({ missing: ['careful', 'balanced', 'eleven'] })
    expect((await viewOf('hall')).generator).toMatchObject({
      message: "Careful, the project's music model, is not on this computer.",
    })
  })

  it('takes away the takes waiting for the card when it is lost, on every track', async () => {
    const pc: Pc = { card: true, throws: lost() }
    const block = held()
    pc.gate = block.gate
    const { file, takes, requests, settled } = setup({ pc })
    await takes.make(file, 'hall', { count: 2 })
    await takes.make(file, 'cave', { count: 2 })
    await takes.make(file, 'cave', { count: 1, model: 'eleven' })
    pc.card = false
    block.release()
    const hall = await settled('hall')
    const cave = await settled('cave')
    expect(hall.failed.map((f) => [f.n, f.message, f.needsCard])).toEqual([
      [1, 'No NVIDIA card was found. Setup says what is missing.', true],
    ])
    // Eleven Music's take went on: it was the only other one asked of the generator.
    expect(requests.map((r) => r.model)).toEqual(['careful', 'eleven'])
    expect(cave.making).toEqual([])
  })

  it('leaves the other takes waiting when the card ran out of memory', async () => {
    const { file, takes, requests, settled } = setup({
      pc: { card: true, throws: new CardError('The NVIDIA card ran out of memory.', 'memory') },
    })
    await takes.make(file, 'hall', { count: 2 })
    const hall = await settled('hall')
    expect(requests).toHaveLength(2)
    expect(hall.failed.map((f) => f.n)).toEqual([1, 2])
  })

  it('counts a waiting take that left as stopped in its press', async () => {
    const block = held()
    const pc: Pc = { card: true, throws: lost(), gate: block.gate }
    const { file, takes, settled } = setup({ pc })
    await takes.makeAll(file, 'act1')
    block.release()
    await settled('hall')
    await settled('cave')
    expect(await takes.batch(file, 'act1')).toMatchObject({ total: 8, stopped: 7, running: false })
  })

  it('asks nothing of the card to stop or to drop', async () => {
    const { file, takes, settled, asked } = setup()
    await takes.make(file, 'hall', { count: 1 })
    const [take] = (await settled('hall')).takes
    asked.length = 0
    await takes.stop(file, 'hall')
    await takes.drop(file, 'hall', take!.file)
    expect(asked).toEqual([])
  })

  it('makes a failed take again on the same model once the card is back', async () => {
    const pc: Pc = { card: true, throws: lost() }
    const { file, takes, requests, settled, viewOf } = setup({ pc })
    await takes.make(file, 'hall', { count: 1 })
    await settled('hall')
    pc.card = false
    expect((await viewOf('hall')).failed[0]).toMatchObject({ needsCard: true })
    pc.card = true
    pc.throws = undefined
    expect((await viewOf('hall')).failed[0]).not.toHaveProperty('needsCard')
    await takes.make(file, 'hall', { retry: 1 })
    const view = await settled('hall')
    expect(requests.map((r) => r.model)).toEqual(['careful', 'careful'])
    expect(view.failed).toEqual([])
  })

  it('times a take with the PC’s times', async () => {
    const block = held()
    const { file, takes, viewOf } = setup({ pc: { card: true, gate: block.gate } })
    await takes.make(file, 'hall', { count: 1 })
    expect((await viewOf('hall')).making[0]).toMatchObject({ expected: 77 })
    block.release()
  })
})
