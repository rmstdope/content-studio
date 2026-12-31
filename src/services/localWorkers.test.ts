import { describe, expect, it } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { LOCAL_MODELS } from '../core/localModels'
import { MUSIC_WORKER, PC_MUSIC_WORKER } from './music'
import { PC_STABLE_AUDIO_WORKER, STABLE_AUDIO_WORKER } from './stableAudio'
import { CHECK_WORKER, PC_CHECK_WORKER } from './takeChecker'
import { EFFECTS_WORKER } from './effects'
import { MATCH_WORKER } from './effectMatcher'
import { MEASURE_WORKER } from './musicMeter'

const harness = join(import.meta.dir, '../../test/fixtures/worker-harness.py')

/**
 * What a worker imported and loaded while serving one request, its libraries stood in for;
 * `answers` hears the lines it answered with.
 */
function run(
  worker: string,
  request: Record<string, unknown>,
  answers: Record<string, unknown>[] = [],
  extra: Record<string, string> = {},
) {
  const dir = mkdtempSync(join(tmpdir(), 'cs-worker-'))
  try {
    const log = join(dir, 'log')
    // What a worker writes to the temporary folder, and the folder of models it is told of, go
    // with this one.
    const env: Record<string, string | undefined> = {
      ...process.env,
      TMPDIR: dir,
      ACESTEP_CHECKPOINTS: dir,
      ...extra,
    }
    delete env.HF_HUB_OFFLINE
    // What Stable Audio reads of its model's folder.
    writeFileSync(join(dir, 'model_config.json'), '{ "sample_rate": 100, "sample_size": 1000 }')
    const done = Bun.spawnSync(['python3', harness, worker, log], {
      env,
      stdin: new TextEncoder().encode(
        `${JSON.stringify({ id: '1', model_dir: dir, ...request })}\n`,
      ),
    })
    expect(done.exitCode).toBe(0)
    for (const line of done.stdout.toString().trim().split('\n')) {
      if (line) answers.push(JSON.parse(line) as Record<string, unknown>)
    }
    // A worker whose every load failed has logged its imports only.
    const lines = readFileSync(log, 'utf8').trim().split('\n')
    return lines.map((line) => JSON.parse(line) as Record<string, string | number | boolean | null>)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

const workers = [
  { name: 'meter', worker: MEASURE_WORKER, request: { path: 'take.wav' } },
  { name: 'matcher', worker: MATCH_WORKER, request: { path: 'take.wav', text: 'a door' } },
  { name: 'checker', worker: CHECK_WORKER, request: { image: 'x.png', prompt: 'well?' } },
  { name: 'checkerCuda', worker: PC_CHECK_WORKER, request: { image: 'x.png', prompt: 'well?' } },
  { name: 'effects', worker: EFFECTS_WORKER, request: { prompt: 'a', seconds: 1, seed: 1 } },
] as const

describe.each(workers)('the $name worker', ({ name, worker, request }) => {
  const log = () => run(worker, request)

  it('is offline before any model library is imported, so it only reads what is on disk', () => {
    const imports = log().filter((entry) => entry.import)
    expect(imports.length).toBeGreaterThan(0)
    expect(imports.filter((entry) => entry.offline !== '1')).toEqual([])
  })

  it('loads the model the table names', () => {
    const loads = log().filter((entry) => entry.load)
    expect(loads.length).toBeGreaterThan(0)
    // Stable Audio's library takes its own name for the repository, which the worker looks up.
    const what = name === 'effects' ? 'sfx-alias' : LOCAL_MODELS[name].repo
    expect(loads.map((entry) => entry.what)).toEqual(loads.map(() => what))
  })
})

describe("a Linux PC's checking worker", () => {
  it('writes its answer under no repetition penalty, as the Mac’s model does', () => {
    const log = run(PC_CHECK_WORKER, { image: 'x.png', prompt: 'well?' })
    expect(log.filter((entry) => entry.penalty !== undefined)).toEqual([{ penalty: 1 }])
  })
})

describe("a Linux PC's Stable Audio worker", () => {
  const request = { brief: 'a', seconds: 1, seed: 1, out: 'take.wav' }

  it('makes a take on the card, and a Mac on its own chip', () => {
    const devices = (worker: string) =>
      run(worker, request).filter((entry) => entry.device !== undefined)
    expect(devices(PC_STABLE_AUDIO_WORKER)).toEqual([{ device: 'cuda' }])
    expect(devices(STABLE_AUDIO_WORKER)).toEqual([{ device: 'mps' }])
  })

  it('names the error and says it is going, so the card gets its memory back', () => {
    const answers: Record<string, unknown>[] = []
    run(PC_STABLE_AUDIO_WORKER, request, answers, { FAIL_LOAD: '1' })
    expect(answers).toEqual([
      { id: '1', error: 'RuntimeError: the model could not be loaded', restart: true },
    ])
  })
})

describe('the music worker', () => {
  it('makes a take at the steps the request names', () => {
    const request = {
      brief: 'a',
      seconds: 1,
      seed: 1,
      dit: 'acestep-v15-xl-sft',
      lm: 'acestep-5Hz-lm-4B',
      steps: 50,
      out: 'take.wav',
    }
    const log = run(MUSIC_WORKER, request)
    expect(log.filter((entry) => entry.steps !== undefined)).toEqual([{ steps: 50 }])
  })
})

describe("a Linux PC's music worker", () => {
  const request = {
    brief: 'a',
    seconds: 1,
    seed: 1,
    dit: 'acestep-v15-xl-sft',
    lm: 'acestep-5Hz-lm-4B',
    steps: 50,
    out: 'take.wav',
  }
  const inits = (worker: string) => run(worker, request).filter((entry) => entry.init !== undefined)

  it('loads on the card, taking turns on it, and a Mac on its own chip', () => {
    expect(inits(PC_MUSIC_WORKER)).toEqual([
      {
        init: 'initialize_service',
        device: 'cuda',
        offload_to_cpu: true,
        offload_dit_to_cpu: true,
        use_mlx_dit: false,
      },
      { init: 'initialize', device: 'cuda', backend: 'pt', offload_to_cpu: true },
    ])
    expect(inits(MUSIC_WORKER)).toEqual([
      { init: 'initialize_service', device: 'mps' },
      { init: 'initialize', device: 'mps', backend: 'mlx' },
    ])
  })

  it('names a failed load’s error and says it is going, so the card gets its memory back', () => {
    const answers: Record<string, unknown>[] = []
    run(PC_MUSIC_WORKER, request, answers, { FAIL_INIT: '1' })
    expect(answers).toEqual([{ id: '1', error: 'RuntimeError: out of memory', restart: true }])
  })
})

describe.each([
  {
    name: 'ACE-Step',
    worker: MUSIC_WORKER,
    request: { brief: 'a', seconds: 1, seed: 1, dit: 'd', lm: 'l', steps: 8, out: 'take.wav' },
  },
  {
    name: 'Stable Audio',
    worker: STABLE_AUDIO_WORKER,
    request: { brief: 'a', seconds: 1, seed: 1, out: 'take.wav' },
  },
])('the $name worker', ({ worker, request }) => {
  it('says its model is loaded before it answers with the take', () => {
    const answers: Record<string, unknown>[] = []
    run(worker, request, answers)
    expect(answers[0]).toEqual({ id: '1', stage: 'making' })
    expect(answers).toHaveLength(2)
  })

  it('does not say it is loaded when the load fails', () => {
    const answers: Record<string, unknown>[] = []
    run(worker, request, answers, { FAIL_LOAD: '1' })
    expect(answers).toEqual([{ id: '1', error: 'the model could not be loaded' }])
  })
})
