import { afterAll, describe, expect, it } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MATCH_REPO } from '../core/effectMatch'
import { createWorkerMatcher } from './effectMatcher'
import { createFakeMatcher } from './effectMatcherFake'

const fake = join(import.meta.dir, '../../test/fixtures/fake-matcher.ts')
const hub = mkdtempSync(join(tmpdir(), 'cs-matcher-'))
afterAll(() => rmSync(hub, { recursive: true, force: true }))

/** Puts a whole download of the matching model in `hubDir`. */
function download(hubDir: string): void {
  const folder = join(hubDir, `models--${MATCH_REPO.replace('/', '--')}`)
  const snapshot = join(folder, 'snapshots', 'abc')
  if (existsSync(snapshot)) return
  mkdirSync(snapshot, { recursive: true })
  mkdirSync(join(folder, 'refs'), { recursive: true })
  writeFileSync(join(folder, 'refs', 'main'), 'abc')
  mkdirSync(join(folder, 'blobs'), { recursive: true })
  writeFileSync(join(folder, 'blobs', 'w'), 'x')
  writeFileSync(join(folder, 'blobs', 'c'), '{}')
  symlinkSync(join(folder, 'blobs', 'w'), join(snapshot, 'model.safetensors'))
  symlinkSync(join(folder, 'blobs', 'c'), join(snapshot, 'config.json'))
}

const make = (hubDir: string, hasUv = true) =>
  createWorkerMatcher({ command: [process.execPath, fake], hubDir, hasUv: () => hasUv })

describe('createWorkerMatcher', () => {
  it('says the model is not on this computer, and how to download it', async () => {
    const empty = mkdtempSync(join(tmpdir(), 'cs-matcher-empty-'))
    const matcher = make(empty)
    const ready = matcher.ready()
    expect(!ready.ok && ready.message).toContain(`hf download ${MATCH_REPO}`)
    await expect(matcher.score('/x/take.wav', 'a door')).rejects.toThrow('not on this computer')
    rmSync(empty, { recursive: true, force: true })
  })

  it('says uv is missing, though the model is downloaded', () => {
    download(hub)
    expect(make(hub, false).downloaded()).toBe(true)
    const ready = make(hub, false).ready()
    expect(!ready.ok && ready.message).toContain('uv')
  })

  it('gives the worker the take’s path and the words and reads the score', async () => {
    download(hub)
    const matcher = make(hub)
    expect(matcher.ready()).toEqual({ ok: true })
    expect(await matcher.score('/x/take.wav', 'a door')).toBe(0.2)
    expect(await matcher.score('/x/close.wav', 'a door')).toBe(0.45)
    await matcher.close()
  })

  it('fails with the worker’s sentence', async () => {
    download(hub)
    const matcher = make(hub)
    await expect(matcher.score('/x/fail.wav', 'a door')).rejects.toThrow('RuntimeError: no memory')
    await matcher.close()
  })
})

describe('createFakeMatcher', () => {
  it('reads the take’s path', async () => {
    const matcher = createFakeMatcher()
    expect(await matcher.score('/x/close.1.wav', 'a door')).toBe(0.45)
    expect(await matcher.score('/x/far.1.wav', 'a door')).toBe(0.05)
    await expect(matcher.score('/x/fail.1.wav', 'a door')).rejects.toThrow('exit code 1')
  })
})
