import { afterAll, describe, expect, it } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MATCH_REPO, matchWord } from '../core/effectMatch'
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
  // The files of laion/clap-htsat-unfused as published: its weights are pytorch_model.bin only.
  for (const name of PUBLISHED) {
    writeFileSync(join(folder, 'blobs', name), 'x')
    symlinkSync(join(folder, 'blobs', name), join(snapshot, name))
  }
}

const PUBLISHED = [
  'config.json',
  'merges.txt',
  'preprocessor_config.json',
  'pytorch_model.bin',
  'special_tokens_map.json',
  'tokenizer.json',
  'tokenizer_config.json',
  'vocab.json',
]

const make = (hubDir: string, hasUv = true) =>
  createWorkerMatcher({ command: [process.execPath, fake], hubDir, hasUv: () => hasUv })

describe('createWorkerMatcher', () => {
  it('counts a download without its tokenizer as not downloaded', () => {
    const cut = mkdtempSync(join(tmpdir(), 'cs-matcher-cut-'))
    download(cut)
    const folder = join(cut, `models--${MATCH_REPO.replace('/', '--')}`)
    rmSync(join(folder, 'snapshots', 'abc', 'tokenizer.json'))
    expect(make(cut).downloaded()).toBe(false)
    rmSync(cut, { recursive: true, force: true })
  })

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
  it('calls an ordinary take fair', async () => {
    const matcher = createFakeMatcher()
    for (const n of [0, 13]) {
      expect(matchWord(await matcher.score(`/x/take.${n}.wav`, 'a door'))).toBe('fair')
    }
  })
})
