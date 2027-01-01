import { afterAll, describe, expect, it } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { wavSeconds } from '../core/musicTake'
import { readWav } from '../core/wav'
import {
  aceStepReady,
  createAceStepWorker,
  createMusicRouter,
  missingFolders,
  type MusicGenerator,
  type MusicReady,
} from './music'
import type { MusicFamily } from '../core/musicModels'
import { keptWorker } from './keptWorkers'

const dir0 = mkdtempSync(join(tmpdir(), 'content-studio-ace-log-'))
afterAll(() => rmSync(dir0, { recursive: true, force: true }))
const fake = join(import.meta.dir, '../../test/fixtures/fake-acestep.ts')
// Never read: the fake worker loads no model.
const checkpoints = '/no/such/checkpoints'
const worker = createAceStepWorker({ command: [process.execPath, fake], checkpoints })
afterAll(() => worker.close())

const request = {
  kind: 'loop',
  seconds: 3,
  bpm: null,
  key: null,
  seed: 42,
  model: 'balanced',
} as const

describe('createAceStepWorker', () => {
  it('makes no take when it is given no folder of models', async () => {
    const none = createAceStepWorker({ command: [process.execPath, fake] })
    try {
      await expect(none.generate({ ...request, brief: 'a' })).rejects.toThrow(
        'No folder of ACE-Step models is named.',
      )
    } finally {
      none.close()
    }
  })

  it('gives the WAV the worker made and the seed it was made from', async () => {
    const take = await worker.generate({ ...request, brief: 'gentle lute' })
    expect(take.seed).toBe(42)
    expect(wavSeconds(readWav(take.wav))).toBe(3)
  })

  it('hands the worker a starting sound as a file, with how much of it to keep', async () => {
    const log = join(dir0, 'like.json')
    process.env.FAKE_ACESTEP_LOG = log
    const logged = createAceStepWorker({ command: [process.execPath, fake], checkpoints })
    try {
      const wav = new Uint8Array([1, 2, 3])
      await logged.generate({ ...request, brief: 'a', like: { wav, strength: 0.6 } })
      const sent = JSON.parse(readFileSync(log, 'utf8')) as Record<string, unknown>
      expect(sent.init_strength).toBe(0.6)
      expect(sent.like).toBeUndefined()
      expect([...readFileSync(`${log}.init`)]).toEqual([1, 2, 3])
      expect(existsSync(sent.init_audio as string)).toBe(false)
    } finally {
      logged.close()
      delete process.env.FAKE_ACESTEP_LOG
    }
  })

  it('passes on the worker’s error, and keeps working', async () => {
    await expect(worker.generate({ ...request, brief: 'fail' })).rejects.toThrow(
      'The music generator: out of memory',
    )
    expect((await worker.generate({ ...request, brief: 'ok' })).seed).toBe(42)
  })

  it('reports a worker that dies, and starts a new one next time', async () => {
    await expect(worker.generate({ ...request, brief: 'crash' })).rejects.toThrow(
      'The music generator stopped (exit code 3)',
    )
    expect((await worker.generate({ ...request, brief: 'again' })).seed).toBe(42)
  })

  it('says plainly why, and what to do, when the system kills the worker', async () => {
    const take = worker.generate({ ...request, brief: 'killed' })
    await expect(take).rejects.toThrow(
      'The music generator was stopped by the computer, most likely because it ran out of memory. Close other music jobs, then Try again.',
    )
    await expect(take).rejects.not.toThrow('acestep')
    expect((await worker.generate({ ...request, brief: 'again' })).seed).toBe(42)
  })

  it('ends a take at once when it is stopped, and makes the next one', async () => {
    const stop = new AbortController()
    const take = worker.generate({ ...request, brief: 'hang' }, stop.signal)
    stop.abort()
    await expect(take).rejects.toThrow('The music generator stopped')
    await expect(
      worker.generate({ ...request, brief: 'never' }, AbortSignal.abort()),
    ).rejects.toThrow('The music generator was stopped.')
    expect((await worker.generate({ ...request, brief: 'again' })).seed).toBe(42)
  })

  it('says what is missing when the worker cannot start', async () => {
    const missing = createAceStepWorker({ command: ['no-such-command-xyz'], checkpoints })
    await expect(missing.generate({ ...request, brief: 'a' })).rejects.toThrow(
      'The music generator could not start',
    )
    missing.close()
  })
})

describe('aceStepReady', () => {
  const mac = { which: () => true, platform: 'darwin', arch: 'arm64' }
  const dir = mkdtempSync(join(tmpdir(), 'content-studio-ace-'))
  afterAll(() => rmSync(dir, { recursive: true, force: true }))

  it('says what is missing, in the order it can be fixed', () => {
    const none = { ...mac, platform: 'win32' }
    expect(aceStepReady(none, dir)).toMatchObject({
      ok: false,
      message: 'ACE-Step runs on macOS with Apple silicon only.',
      fix: expect.stringContaining('Apple silicon'),
    })
    expect(aceStepReady({ ...mac, which: () => false }, dir)).toMatchObject({
      ok: false,
      message: 'uv is not on the PATH; it runs the music worker.',
      fix: expect.stringContaining('brew install uv'),
    })
    expect(aceStepReady(mac, dir)).toMatchObject({
      ok: false,
      message: expect.stringContaining('acestep-v15-xl-turbo'),
      fix: expect.stringContaining('acestep-5Hz-lm-4B'),
    })
  })

  it('is ready with both model folders in place', () => {
    mkdirSync(join(dir, 'acestep-v15-xl-turbo'))
    mkdirSync(join(dir, 'acestep-5Hz-lm-4B'))
    expect(aceStepReady(mac, dir)).toEqual({ ok: true })
  })

  it('asks for the folders of the model it is asked about, and names it', () => {
    const careful = aceStepReady(mac, dir, 'careful')
    expect(careful).toMatchObject({
      ok: false,
      message: `The project's music model, Careful, is not on this computer: acestep-v15-xl-sft is missing from ${dir}.`,
      fix: expect.stringContaining('acestep-v15-xl-sft and acestep-5Hz-lm-4B'),
    })
    expect(aceStepReady(mac, dir, 'quick')).toMatchObject({
      message: expect.stringContaining('acestep-5Hz-lm-1.7B'),
    })
  })

  it('writes the home folder as ~ in what is missing', () => {
    const checkpoints = join(homedir(), '.content-studio-no-such-checkpoints')
    expect(aceStepReady(mac, checkpoints)).toMatchObject({
      message: expect.stringContaining('missing from ~/.content-studio-no-such-checkpoints.'),
    })
  })

  it('does not ask for ACE-Step’s folders when the project’s model is a Stable Audio one', () => {
    expect(aceStepReady(mac, join(dir, 'nothing-here'), 'short')).toEqual({ ok: true })
  })

  it('lists the folders of a model that are missing', () => {
    expect(missingFolders(dir, 'balanced')).toEqual([])
    expect(missingFolders(dir, 'quickest')).toEqual(['acestep-v15-turbo', 'acestep-5Hz-lm-1.7B'])
  })
})

describe('the worker’s request', () => {
  it('asks for 50 steps from Careful and 8 from the turbo models', async () => {
    const seen = join(dir0, 'steps.json')
    process.env.FAKE_ACESTEP_LOG = seen
    const spy = createAceStepWorker({ command: [process.execPath, fake], checkpoints })
    const steps: Record<string, number> = {}
    try {
      for (const model of ['balanced', 'quick', 'quickest', 'careful'] as const) {
        await spy.generate({ ...request, brief: 'a', model })
        steps[model] = (JSON.parse(readFileSync(seen, 'utf8')) as { steps: number }).steps
      }
    } finally {
      spy.close()
      delete process.env.FAKE_ACESTEP_LOG
    }
    expect(steps).toEqual({ balanced: 8, quick: 8, quickest: 8, careful: 50 })
  })

  it('gives ACE-Step as long for a take as the studio waits for the worker', async () => {
    const seen = join(dir0, 'limit.json')
    process.env.FAKE_ACESTEP_LOG = seen
    const spy = createAceStepWorker({
      command: [process.execPath, fake],
      checkpoints,
      timeoutMs: 90_000,
    })
    try {
      await spy.generate({ ...request, brief: 'a', model: 'careful' })
    } finally {
      spy.close()
      delete process.env.FAKE_ACESTEP_LOG
    }
    expect(readFileSync(`${seen}.limit`, 'utf8')).toBe('90')
  })

  it('names the model’s two folders', async () => {
    const seen = join(dir0, 'request.json')
    process.env.FAKE_ACESTEP_LOG = seen
    const spy = createAceStepWorker({ command: [process.execPath, fake], checkpoints })
    try {
      await spy.generate({ ...request, brief: 'a', model: 'careful' })
    } finally {
      spy.close()
      delete process.env.FAKE_ACESTEP_LOG
    }
    expect(JSON.parse(readFileSync(seen, 'utf8'))).toMatchObject({
      dit: 'acestep-v15-xl-sft',
      lm: 'acestep-5Hz-lm-4B',
      brief: 'instrumental video game soundtrack, a',
    })
  })
})

describe('a take that has to load its model', () => {
  const loading = createAceStepWorker({ command: [process.execPath, fake], checkpoints })
  afterAll(() => loading.close())
  /** What a take of the model said about loading. */
  const said = async (model: 'balanced' | 'quick', brief = 'a') => {
    const heard: boolean[] = []
    await loading
      .generate({ ...request, brief, model }, undefined, (now) => heard.push(now))
      .catch(() => {})
    return heard
  }

  it('says so on the first take, another model, and after the worker was stopped', async () => {
    expect(await said('balanced')).toEqual([true, false])
    expect(await said('balanced')).toEqual([])
    expect(await said('quick')).toEqual([true, false])
    await loading.close()
    expect(await said('quick')).toEqual([true, false])
  })

  it('says so again after a load that failed, of any model', async () => {
    await said('balanced')
    expect(await said('quick', 'unloadable')).toEqual([true])
    expect(await said('balanced')).toEqual([true, false])
  })

  it('keeps a loaded model through a take that failed while being made', async () => {
    await said('balanced')
    await said('balanced', 'fail')
    // "fail" errors after the model is loaded; only "unloadable" errors before it.
    expect(await said('balanced')).toEqual([])
  })
})

describe('a wrapper built anew over the same worker, as after a reload', () => {
  const keep = keptWorker('test-acestep-rebuilt')
  const build = () => createAceStepWorker({ command: [process.execPath, fake], checkpoints, keep })
  afterAll(() => build().close())

  it('says no model loads for one the process already has, and stops nothing', async () => {
    const heard: boolean[] = []
    const take = (worker: MusicGenerator) =>
      worker.generate({ ...request, brief: 'a' }, undefined, (now) => heard.push(now))
    const held: { last: MusicFamily | null } = { last: null }
    const router = () => {
      const other = createAceStepWorker({ command: ['no-such-command-xyz'], checkpoints })
      return createMusicRouter({ acestep: build(), 'stable-audio': other, elevenlabs: other }, held)
    }
    await take(router())
    await take(router())
    expect(heard).toEqual([true, false])
  })
})

describe('createMusicRouter', () => {
  const make = (name: string, log: string[]): MusicGenerator => ({
    ready: (model) => ({ ok: model !== 'careful', message: name, fix: '' }) as MusicReady,
    installed: (model) => model !== 'quick',
    generate: async (r) => {
      log.push(`${name}:generate:${r.model}`)
      return { wav: new Uint8Array(), seed: 1 }
    },
    close: () => void log.push(`${name}:close`),
  })

  it('sends each model to its own generator, and closes the other when the family changes', async () => {
    const log: string[] = []
    const router = createMusicRouter({
      acestep: make('ace', log),
      'stable-audio': make('sa', log),
      elevenlabs: make('el', log),
    })
    const base = { brief: 'a', kind: 'loop', seconds: 3, bpm: null, key: null, seed: 1 } as const
    await router.generate({ ...base, model: 'balanced' })
    await router.generate({ ...base, model: 'quick' })
    await router.generate({ ...base, model: 'short' })
    await router.generate({ ...base, model: 'shortest' })
    await router.generate({ ...base, model: 'balanced' })
    expect(log).toEqual([
      'ace:generate:balanced',
      'ace:generate:quick',
      'ace:close',
      'sa:generate:short',
      'sa:generate:shortest',
      'sa:close',
      'ace:generate:balanced',
    ])
  })

  it('says a model loads already while the other family’s worker is stopped', async () => {
    const heard: string[] = []
    const router = createMusicRouter({
      acestep: {
        ...make('ace', heard),
        close: async () => void heard.push('ace:closed'),
      },
      'stable-audio': make('sa', heard),
      elevenlabs: make('el', heard),
    })
    const base = { brief: 'a', kind: 'loop', seconds: 3, bpm: null, key: null, seed: 1 } as const
    const onLoading = (now: boolean) => void heard.push(`loading:${now}`)
    await router.generate({ ...base, model: 'balanced' }, undefined, onLoading)
    await router.generate({ ...base, model: 'short' }, undefined, onLoading)
    expect(heard).toEqual([
      'ace:generate:balanced',
      'loading:true',
      'ace:closed',
      'sa:generate:short',
    ])
  })

  it('closes the other family’s worker for one started by a router before it', async () => {
    const log: string[] = []
    const generators = {
      acestep: make('ace', log),
      'stable-audio': make('sa', log),
      elevenlabs: make('el', log),
    }
    const held: { last: MusicFamily | null } = { last: null }
    const base = { brief: 'a', kind: 'loop', seconds: 3, bpm: null, key: null, seed: 1 } as const
    await createMusicRouter(generators, held).generate({ ...base, model: 'balanced' })
    await createMusicRouter(generators, held).generate({ ...base, model: 'short' })
    expect(log).toEqual(['ace:generate:balanced', 'ace:close', 'sa:generate:short'])
  })

  it('stops no local worker for a take made in the cloud', async () => {
    const log: string[] = []
    const router = createMusicRouter({
      acestep: make('ace', log),
      'stable-audio': make('sa', log),
      elevenlabs: make('el', log),
    })
    const base = { brief: 'a', kind: 'loop', seconds: 3, bpm: null, key: null, seed: 1 } as const
    await router.generate({ ...base, model: 'balanced' })
    await router.generate({ ...base, model: 'eleven' })
    await router.generate({ ...base, model: 'balanced' })
    await router.generate({ ...base, model: 'short' })
    expect(log).toEqual([
      'ace:generate:balanced',
      'el:generate:eleven',
      'ace:generate:balanced',
      'ace:close',
      'sa:generate:short',
    ])
  })

  it('asks the generator of the model’s family whether it is ready and installed', async () => {
    const router = createMusicRouter({
      acestep: make('ace', []),
      'stable-audio': make('sa', []),
      elevenlabs: make('el', []),
    })
    expect(router.installed('quick')).toBe(false)
    expect(router.installed('short')).toBe(true)
    expect((await router.ready('careful')).ok).toBe(false)
    expect(router.ready('short')).toMatchObject({ ok: true })
  })

  it('stops every family', () => {
    const log: string[] = []
    createMusicRouter({
      acestep: make('ace', log),
      'stable-audio': make('sa', log),
      elevenlabs: make('el', log),
    }).close()
    expect(log.sort()).toEqual(['ace:close', 'el:close', 'sa:close'])
  })
})
