import { afterAll, describe, expect, it } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { wavSeconds } from '../core/musicTake'
import { readWav } from '../core/wav'
import { createStableAudioWorker, missingStableAudio, stableAudioReady } from './stableAudio'

const mac = { which: () => true, platform: 'darwin', arch: 'arm64' }
const dir = mkdtempSync(join(tmpdir(), 'content-studio-stable-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))
const fake = join(import.meta.dir, '../../test/fixtures/fake-acestep.ts')

describe('stableAudioReady', () => {
  it('says what is missing, in the order it can be fixed', () => {
    expect(stableAudioReady({ ...mac, platform: 'linux' }, dir, 'short')).toMatchObject({
      notYet: true,
      message: "Music can't be made on this computer yet.",
    })
    expect(stableAudioReady({ ...mac, platform: 'win32' }, dir, 'short')).toMatchObject({
      ok: false,
      message: 'Stable Audio Open runs on macOS with Apple silicon only.',
    })
    expect(stableAudioReady({ ...mac, which: () => false }, dir, 'short')).toMatchObject({
      ok: false,
      message: 'uv is not on the PATH; it runs the music worker.',
      fix: expect.stringContaining('brew install uv'),
    })
    expect(stableAudioReady(mac, dir, 'short')).toMatchObject({
      ok: false,
      message: `Short is not on this computer: stable-audio-open-1.0 is missing from ${dir}.`,
      fix: expect.stringContaining('Setup'),
    })
  })

  it('is ready when the model’s own folder is there', () => {
    mkdirSync(join(dir, 'stable-audio-open-1.0'))
    expect(stableAudioReady(mac, dir, 'short')).toEqual({ ok: true })
    expect(stableAudioReady(mac, dir, 'shortest').ok).toBe(false)
  })

  it('lists the folders missing', () => {
    expect(missingStableAudio(dir, 'short')).toEqual([])
    expect(missingStableAudio(dir, 'shortest')).toEqual(['stable-audio-open-small'])
  })
})

describe('createStableAudioWorker', () => {
  it('says what it needs, in a Mac’s words unless told otherwise', async () => {
    const failed = async (options: { needs?: string }) => {
      const worker = createStableAudioWorker({ command: ['/nonexistent/uv'], dir, ...options })
      const error = await worker
        .generate({
          kind: 'stinger',
          seconds: 1,
          bpm: null,
          key: null,
          seed: 1,
          brief: 'a',
          model: 'short',
        })
        .catch((e: unknown) => String(e))
      worker.close()
      return error
    }
    expect(await failed({})).toContain('It needs uv and Apple silicon.')
    expect(await failed({ needs: 'uv' })).toContain('It needs uv.')
  })

  const request = { kind: 'stinger', seconds: 3, bpm: null, key: null, seed: 5 } as const

  it('makes a take with the model’s folder named, and says which models are here', async () => {
    const seen = join(dir, 'request.json')
    process.env.FAKE_ACESTEP_LOG = seen
    const worker = createStableAudioWorker({ command: [process.execPath, fake], dir })
    try {
      const take = await worker.generate({ ...request, brief: 'a bell', model: 'short' })
      expect(take.seed).toBe(5)
      expect(wavSeconds(readWav(take.wav))).toBe(3)
      expect(worker.installed('short')).toBe(true)
      expect(worker.installed('shortest')).toBe(false)
    } finally {
      worker.close()
      delete process.env.FAKE_ACESTEP_LOG
    }
    expect(JSON.parse(readFileSync(seen, 'utf8'))).toMatchObject({
      model_dir: join(dir, 'stable-audio-open-1.0'),
      brief: 'Soundtrack, instrumental video game stinger, a bell',
    })
  })

  it('says when a take has to load its model: the first, and another model’s', async () => {
    mkdirSync(join(dir, 'stable-audio-open-small'), { recursive: true })
    const worker = createStableAudioWorker({ command: [process.execPath, fake], dir })
    const said = async (model: 'short' | 'shortest') => {
      const heard: boolean[] = []
      await worker.generate({ ...request, brief: 'a', model }, undefined, (now) => heard.push(now))
      return heard
    }
    try {
      expect(await said('short')).toEqual([true, false])
      expect(await said('short')).toEqual([])
      expect(await said('shortest')).toEqual([true, false])
    } finally {
      worker.close()
    }
  })

  it('hands the worker a starting sound as a file, with the noise to add to it', async () => {
    const seen = join(dir, 'like.json')
    process.env.FAKE_ACESTEP_LOG = seen
    const worker = createStableAudioWorker({ command: [process.execPath, fake], dir })
    try {
      const like = { wav: new Uint8Array([4, 5]), strength: 0.35 }
      await worker.generate({ ...request, brief: 'a bell', model: 'short', like })
    } finally {
      worker.close()
      delete process.env.FAKE_ACESTEP_LOG
    }
    expect(JSON.parse(readFileSync(seen, 'utf8'))).toMatchObject({ init_strength: 0.35 })
    expect([...readFileSync(`${seen}.init`)]).toEqual([4, 5])
  })

  it('sends a plain request on to the worker as it is', async () => {
    const seen = join(dir, 'plain.json')
    process.env.FAKE_ACESTEP_LOG = seen
    const worker = createStableAudioWorker({ command: [process.execPath, fake], dir })
    try {
      await worker.generate({ ...request, brief: 'a door creak', model: 'short', plain: true })
    } finally {
      worker.close()
      delete process.env.FAKE_ACESTEP_LOG
    }
    const sent = JSON.parse(readFileSync(seen, 'utf8'))
    expect(sent.brief).toBe('a door creak')
    expect(sent).not.toHaveProperty('plain')
  })

  it('says what is missing when the worker cannot start', async () => {
    const missing = createStableAudioWorker({ command: ['no-such-command-xyz'], dir })
    await expect(missing.generate({ ...request, brief: 'a', model: 'short' })).rejects.toThrow(
      'The music generator could not start',
    )
    missing.close()
  })
})
