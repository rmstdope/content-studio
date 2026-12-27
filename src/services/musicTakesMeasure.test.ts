import { describe, expect, it } from 'bun:test'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { writeWav } from '../core/wav'
import { canRefuseWrites, projectJson, refusingWrites, tempRepo } from '../../test/helpers'
import { setTrackBrief } from './briefs'
import type { Encoder } from './audio'
import type { MusicGenerator } from './music'
import { createMusicTakes } from './musicTakes'
import type { Analysis, MusicMeter } from './musicMeter'
import { createSerial } from './serial'
import type { MusicTakesView } from '../core/musicTake'

const music = {
  from: { part: 'tts/{part}/music.json', shared: 'tts/stingers.json' },
  clips: 'audio/music',
  manifest: 'audio/music/manifest.json',
}

/** A generator whose takes are a tone of the length asked, as loud at each second as `loud` says. */
const generatorOf = (loud: (second: number) => number): MusicGenerator => ({
  ready: () => ({ ok: true }),
  installed: () => true,
  async generate(request) {
    const samples = new Int16Array(request.seconds * 1000)
    samples.forEach((_, i) => (samples[i] = Math.round(loud(i / 1000) * Math.sin(i / 20))))
    const format = { channels: 1, sampleRate: 1000, bitsPerSample: 16 }
    return { wav: writeWav({ format, data: new Uint8Array(samples.buffer) }), seed: request.seed }
  },
  close() {},
})

/** Takes that stay as loud all through, and ones that get much louder 11 seconds into their loop. */
const generator = generatorOf(() => 8000)
// Rises all the way, so that no window of it ends as loud as it starts.
const rising = generatorOf((second) => 1000 * 1.05 ** second)

const encode: Encoder = async (_wav, out) => {
  mkdirSync(dirname(out), { recursive: true })
  writeFileSync(out, 'mp3')
}

/** A meter answering `answers` in turn (the last one again), recording the paths it is given. */
function meterOf(answers: (Analysis | Error)[], ready = true) {
  const paths: string[] = []
  const meter: MusicMeter = {
    ready: () => (ready ? { ok: true } : { ok: false, message: 'The measuring tools are gone.' }),
    async analyse(path) {
      paths.push(path)
      const answer = answers[Math.min(paths.length - 1, answers.length - 1)]!
      if (answer instanceof Error) throw answer
      return answer
    },
  }
  return { meter, paths }
}

function setup(meter?: MusicMeter, existing?: string, sound = generator) {
  const root =
    existing ??
    tempRepo({
      'content-studio.json': projectJson({ music }),
      'tts/act1/music.json': [
        { id: 'hall', title: 'Hall', text: 'warm lute', seconds: 30, bpm: 84, key: 'D major' },
        { id: 'inn', title: 'Inn', text: 'tavern', seconds: 20 },
      ],
      'tts/stingers.json': [{ id: 'victory', title: 'Victory', text: 'fanfare', seconds: 6 }],
    })
  const file = join(root, 'content-studio.json')
  let seed = 1
  const takes = createMusicTakes({
    generator: sound,
    encode,
    queue: createSerial(),
    meter,
    measureQueue: createSerial(),
    now: () => 0,
    newSeed: () => seed++,
  })
  async function view(id: string): Promise<MusicTakesView> {
    const v = await takes.view(file, id)
    if (!v || !('ok' in v) || !v.ok) throw new Error('no view')
    return v
  }
  /** The view once nothing is being made and every measuring is done. */
  async function settled(id: string): Promise<MusicTakesView> {
    for (let i = 0; i < 300; i++) {
      const v = await view(id)
      const open = v.takes.some(
        (t) => t.measure && (t.measure.state === 'waiting' || t.measure.state === 'measuring'),
      )
      if (!v.making.length && !open) return v
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    throw new Error('never settled')
  }
  return { root, file, takes, view, settled }
}

const D_MAJOR: Analysis = { bpm: 85, key: 'D major', voice: false }

describe('measuring the takes of a track', () => {
  it('measures a take once it is made, against the brief it was made from', async () => {
    const { meter, paths } = meterOf([D_MAJOR])
    const { file, takes, settled } = setup(meter)
    await takes.make(file, 'hall', { count: 1 })
    const view = await settled('hall')
    expect(paths).toHaveLength(1)
    expect(view.takes[0]!.measure).toEqual({
      state: 'measured',
      chips: [],
      facts:
        '85 bpm · D major · no voice · full length · no clipping · smooth seam · even loudness',
      fit: 0,
      waved: false,
      marked: false,
    })
  })

  it('says the view is busy while a take is being made or measured, and not after', async () => {
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    const meter: MusicMeter = {
      ready: () => ({ ok: true }),
      async analyse() {
        await held
        return D_MAJOR
      },
    }
    const { file, takes, view, settled } = setup(meter)
    await takes.make(file, 'hall', { count: 1 })
    let v = await view('hall')
    expect(v.busy).toBe(true)
    for (let i = 0; i < 300 && (v.making.length || !v.takes.length); i++) {
      await new Promise((resolve) => setTimeout(resolve, 5))
      v = await view('hall')
    }
    expect(v.making).toEqual([])
    expect(v.busy).toBe(true)
    release()
    expect((await settled('hall')).busy).toBe(false)
  })

  it('marks what misses: tempo, key and a voice', async () => {
    const { meter } = meterOf([{ bpm: 100, key: 'F major', voice: true }])
    const { file, takes, settled } = setup(meter)
    await takes.make(file, 'hall', { count: 1 })
    const measure = (await settled('hall')).takes[0]!.measure
    expect(measure).toMatchObject({
      state: 'measured',
      chips: ['100 bpm', 'F major', 'voice'],
      fit: 3,
    })
    expect(measure && 'facts' in measure && measure.facts).toBe(
      '100 bpm, brief 84 · F major, brief D major · a voice · full length · no clipping · smooth seam · even loudness',
    )
  })

  it('measures a stinger with no seam', async () => {
    const { meter } = meterOf([D_MAJOR])
    const { file, takes, settled } = setup(meter)
    await takes.make(file, 'victory', { count: 1 })
    const measure = (await settled('victory')).takes[0]!.measure
    expect(measure && 'facts' in measure && measure.facts).toBe(
      '85 bpm · D major · no voice · full length · no clipping',
    )
  })

  it('says waiting for a take made before measuring existed, then measures them all', async () => {
    const first = setup()
    await first.takes.make(first.file, 'hall', { count: 3 })
    await first.settled('hall')
    expect((await first.view('hall')).takes.every((t) => t.measure === undefined)).toBe(true)
    const { meter, paths } = meterOf([D_MAJOR])
    const later = setup(meter, first.root)
    const view = await later.view('hall')
    expect(view.takes.map((t) => t.measure?.state)).toEqual(['waiting', 'waiting', 'waiting'])
    expect(view.busy).toBe(true)
    const done = await later.settled('hall')
    expect(done.takes.map((t) => t.measure?.state)).toEqual(['measured', 'measured', 'measured'])
    expect(paths).toHaveLength(3)
  })

  it('keeps the measure against the brief the take was made from when the brief changes', async () => {
    const { meter, paths } = meterOf([D_MAJOR])
    const { file, takes, settled } = setup(meter)
    await takes.make(file, 'hall', { count: 1 })
    await settled('hall')
    await setTrackBrief(file, 'hall', { bpm: 120 })
    const view = await settled('hall')
    expect(paths).toHaveLength(1)
    expect(view.takes[0]!.earlier).toBe(true)
    const measure = view.takes[0]!.measure
    expect(measure && 'facts' in measure && measure.facts).toStartWith('85 bpm · D major')
  })

  it('fails with a sentence, and measures again on request', async () => {
    const { meter } = meterOf([new Error('the measuring tool stopped with exit code 1'), D_MAJOR])
    const { file, takes, view } = setup(meter)
    await takes.make(file, 'hall', { count: 1 })
    let v = await view('hall')
    for (let i = 0; i < 300 && !(v.takes[0]?.measure?.state === 'failed'); i++) {
      await new Promise((resolve) => setTimeout(resolve, 5))
      v = await view('hall')
    }
    expect(v.takes[0]!.measure).toEqual({
      state: 'failed',
      message: 'the measuring tool stopped with exit code 1',
    })
    expect(await takes.measureAgain(file, 'hall', v.takes[0]!.file)).toEqual({ ok: true })
    for (let i = 0; i < 300 && v.takes[0]?.measure?.state !== 'measured'; i++) {
      await new Promise((resolve) => setTimeout(resolve, 5))
      v = await view('hall')
    }
    expect(v.takes[0]!.measure?.state).toBe('measured')
  })

  it('waves the marks away and takes that back, kept with the take', async () => {
    const { meter } = meterOf([{ bpm: 100, key: 'F major', voice: false }])
    const { file, takes, settled, view } = setup(meter)
    await takes.make(file, 'hall', { count: 1 })
    const name = (await settled('hall')).takes[0]!.file
    expect(await takes.wave(file, 'hall', name, true)).toEqual({ ok: true })
    expect((await view('hall')).takes[0]!.measure).toMatchObject({
      chips: [],
      fit: 0,
      waved: true,
      marked: true,
    })
    expect(await takes.wave(file, 'hall', name, false)).toEqual({ ok: true })
    expect((await view('hall')).takes[0]!.measure).toMatchObject({
      chips: ['100 bpm', 'F major'],
      waved: false,
    })
    expect(await takes.wave(file, 'hall', 'nope.1.wav', true)).toMatchObject({ ok: false })
  })

  it('leaves a take with only its tempo off unmarked, with the tempo against the brief', async () => {
    const { meter } = meterOf([{ bpm: 100, key: 'D major', voice: false }])
    const { file, takes, settled } = setup(meter)
    await takes.make(file, 'hall', { count: 1 })
    const measure = (await settled('hall')).takes[0]!.measure
    expect(measure).toMatchObject({ chips: [], fit: 0, marked: false })
    expect(measure && 'facts' in measure && measure.facts).toStartWith('100 bpm, brief 84 · ')
  })

  it('refuses to wave a take that is not measured', async () => {
    const { file, takes, settled } = setup(meterOf([D_MAJOR], false).meter)
    await takes.make(file, 'hall', { count: 1 })
    const name = (await settled('hall')).takes[0]!.file
    expect(await takes.wave(file, 'hall', name, true)).toMatchObject({ ok: false })
  })

  it('measures nothing and says so while the tools are not on this computer', async () => {
    const { meter, paths } = meterOf([D_MAJOR], false)
    const { file, takes, settled } = setup(meter)
    await takes.make(file, 'hall', { count: 1 })
    const view = await settled('hall')
    expect(view.meter).toEqual({ ok: false, message: 'The measuring tools are gone.' })
    expect(view.takes[0]!.measure).toBeUndefined()
    expect(paths).toEqual([])
  })

  it('forgets a dropped take, and a moved take keeps its measure and its waving', async () => {
    const { meter } = meterOf([{ bpm: 100, key: 'D major', voice: true }])
    const { file, takes, settled, view } = setup(meter)
    await takes.make(file, 'hall', { count: 2 })
    const done = await settled('hall')
    const [one, two] = done.takes.map((t) => t.file) as [string, string]
    await takes.wave(file, 'hall', one, true)
    expect(await takes.move(file, 'hall', one, 'inn')).toMatchObject({ ok: true })
    const moved = (await view('inn')).takes[0]!
    // Judged against the track it is on now: 100 bpm against the Inn's brief, which has no tempo.
    expect(moved.measure).toMatchObject({ state: 'measured', waved: true })
    expect(moved.measure && 'facts' in moved.measure && moved.measure.facts).toStartWith(
      '100 bpm ·',
    )
    expect(await takes.drop(file, 'hall', two)).toEqual({ ok: true })
    expect((await view('hall')).takes).toEqual([])
  })

  it.skipIf(!canRefuseWrites)(
    'fails the measuring, rather than starting over on every read, when the board cannot be written',
    async () => {
      let release = () => {}
      const held = new Promise<void>((resolve) => (release = resolve))
      const meter: MusicMeter = {
        ready: () => ({ ok: true }),
        analyse: async () => {
          await held
          return D_MAJOR
        },
      }
      const { root, file, takes, view } = setup(meter)
      await takes.make(file, 'hall', { count: 1 })
      for (let i = 0; i < 300 && (await view('hall')).takes.length === 0; i++) await Bun.sleep(5)
      const { answer } = await refusingWrites(
        join(root, 'content-studio/cache/music'),
        async () => {
          release()
          let v = await view('hall')
          for (let i = 0; i < 300 && v.takes[0]?.measure?.state !== 'failed'; i++) {
            await Bun.sleep(5)
            v = await view('hall')
          }
          return v.takes[0]!.measure
        },
      )
      expect(answer).toMatchObject({ state: 'failed' })
    },
  )
})

describe('a loop measured before its loudness was', () => {
  type Stored = { takes: { measure: { arcDb?: number | null }; waved?: true }[] }
  const boardPath = (root: string, id: string) =>
    join(root, `content-studio/cache/music/${id}.json`)
  const stored = (root: string, id: string) =>
    JSON.parse(readFileSync(boardPath(root, id), 'utf8')) as Stored

  /** A measured take of `id`, stored as it was before the loudness was measured. */
  async function older(sound: MusicGenerator, { id = 'hall', waved = false } = {}) {
    const made = setup(meterOf([D_MAJOR]).meter, undefined, sound)
    await made.takes.make(made.file, id, { count: 1 })
    const name = (await made.settled(id)).takes[0]!.file
    if (waved) await made.takes.wave(made.file, id, name, true)
    const board = stored(made.root, id)
    delete board.takes[0]!.measure.arcDb
    // Waved on other marks, which the studio only takes with a mark to wave: as stored.
    if (waved) board.takes[0]!.waved = true
    writeFileSync(boardPath(made.root, id), JSON.stringify(board))
    const meter = meterOf([D_MAJOR])
    return { ...setup(meter.meter, made.root), paths: meter.paths, name }
  }

  const facts = (view: MusicTakesView) => {
    const measure = view.takes[0]!.measure
    return measure?.state === 'measured' ? measure.facts : measure?.state
  }

  it('is measured for it when its track is opened, without the tools running again', async () => {
    const { root, view, paths } = await older(rising)
    const opened = await view('hall')
    expect(opened.takes[0]!.measure).toMatchObject({ chips: ['ends louder'], fit: 1 })
    expect(facts(opened)).toMatch(/· ends \d+ dB louder than it starts$/)
    expect(stored(root, 'hall').takes[0]!.measure.arcDb).toBeGreaterThan(6)
    expect(paths).toEqual([])
  })

  it('shows every mark of a take waved away before, once this one is found', async () => {
    const { root, view } = await older(rising, { waved: true })
    expect((await view('hall')).takes[0]!.measure).toMatchObject({
      chips: ['ends louder'],
      waved: false,
      marked: true,
    })
    expect(stored(root, 'hall').takes[0]!.waved).toBeUndefined()
  })

  it('can be waved away again, and stays so', async () => {
    const { file, takes, view, name } = await older(rising, { waved: true })
    await view('hall')
    expect(await takes.wave(file, 'hall', name, true)).toEqual({ ok: true })
    expect((await view('hall')).takes[0]!.measure).toMatchObject({ chips: [], waved: true })
  })

  it('leaves a waved take as it was when the loudness is even', async () => {
    const { root, view } = await older(generator, { waved: true })
    expect(facts(await view('hall'))).toEndWith('· even loudness')
    expect(stored(root, 'hall').takes[0]!.waved).toBe(true)
  })

  it('keeps what it showed before when its sound cannot be read, with no error', async () => {
    const { root, view, name } = await older(rising)
    writeFileSync(join(root, 'content-studio/cache/music-takes/hall', name), 'not a sound')
    const opened = await view('hall')
    expect(opened.takes[0]!.measure).toMatchObject({ state: 'measured', chips: [] })
    expect(facts(opened)).toEndWith('· smooth seam')
  })

  it.skipIf(!canRefuseWrites)('says it even when the board cannot be written', async () => {
    const { root, view } = await older(rising, { waved: true })
    const { answer } = await refusingWrites(join(root, 'content-studio/cache/music'), () =>
      view('hall'),
    )
    expect(answer.takes[0]!.measure).toMatchObject({ chips: ['ends louder'], waved: false })
  })

  it('leaves a stinger alone', async () => {
    const { root, view } = await older(rising, { id: 'victory' })
    expect(facts(await view('victory'))).toEndWith('no clipping')
    expect(stored(root, 'victory').takes[0]!.measure.arcDb).toBeUndefined()
  })
})
