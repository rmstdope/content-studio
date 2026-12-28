import { describe, expect, it } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { LOCAL_MODELS } from '../core/localModels'
import { MUSIC_WORKER } from './music'
import { CHECK_WORKER } from './takeChecker'
import { EFFECTS_WORKER } from './effects'
import { MATCH_WORKER } from './effectMatcher'
import { MEASURE_WORKER } from './musicMeter'

const harness = join(import.meta.dir, '../../test/fixtures/worker-harness.py')

/** What a worker imported and loaded while serving one request, its libraries stood in for. */
function run(worker: string, request: Record<string, unknown>, extra: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'cs-worker-'))
  try {
    const log = join(dir, 'log')
    const env: Record<string, string | undefined> = { ...process.env, ...extra }
    delete env.HF_HUB_OFFLINE
    const done = Bun.spawnSync(['python3', harness, worker, log], {
      env,
      stdin: new TextEncoder().encode(`${JSON.stringify({ id: '1', ...request })}\n`),
    })
    expect(done.exitCode).toBe(0)
    const lines = readFileSync(log, 'utf8').trim().split('\n')
    return lines.map((line) => JSON.parse(line) as Record<string, string | number | null>)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

const workers = [
  { name: 'meter', worker: MEASURE_WORKER, request: { path: 'take.wav' } },
  { name: 'matcher', worker: MATCH_WORKER, request: { path: 'take.wav', text: 'a door' } },
  { name: 'checker', worker: CHECK_WORKER, request: { image: 'x.png', prompt: 'well?' } },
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

describe('the music worker', () => {
  const made = () => {
    const request = {
      brief: 'a',
      seconds: 1,
      seed: 1,
      dit: 'acestep-v15-xl-sft',
      lm: 'acestep-5Hz-lm-4B',
      steps: 50,
      out: 'take.wav',
    }
    return run(MUSIC_WORKER, request, { ACESTEP_CHECKPOINTS: tmpdir() })
  }

  it('makes a take at the steps the request names', () => {
    expect(made().filter((entry) => entry.steps !== undefined)).toEqual([{ steps: 50 }])
  })

  it('gives ACE-Step as long for a take as the studio gives the worker, not its 600 s', () => {
    expect(made().find((entry) => entry.import === 'acestep')?.limit).toBe('1800')
  })
})
