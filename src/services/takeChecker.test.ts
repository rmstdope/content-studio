import { afterAll, describe, expect, it } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CHECKER_REPO } from '../core/takeChecks'
import { createMlxChecker } from './takeChecker'
import { createFakeChecker } from './takeCheckerFake'

const fake = join(import.meta.dir, '../../test/fixtures/fake-checker.ts')
const hub = mkdtempSync(join(tmpdir(), 'cs-checker-'))
afterAll(() => rmSync(hub, { recursive: true, force: true }))

/** Puts a whole download of the checking model in `hubDir`. */
function download(hubDir: string): void {
  const folder = join(hubDir, `models--${CHECKER_REPO.replace('/', '--')}`)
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

describe('createMlxChecker', () => {
  it('says the model is not on this computer, and how to download it', async () => {
    const empty = mkdtempSync(join(tmpdir(), 'cs-checker-empty-'))
    const checker = createMlxChecker({
      command: [process.execPath, fake],
      hubDir: empty,
      hasUv: () => true,
    })
    const ready = checker.ready()
    expect(ready.ok).toBe(false)
    expect(!ready.ok && ready.message).toContain(`hf download ${CHECKER_REPO}`)
    await expect(checker.check(new Uint8Array([1]), 'an inn')).rejects.toThrow(
      'not on this computer',
    )
    rmSync(empty, { recursive: true, force: true })
  })

  it('gives the worker the picture and the question and reads the answer', async () => {
    download(hub)
    const checker = createMlxChecker({
      command: [process.execPath, fake],
      hubDir: hub,
      hasUv: () => true,
    })
    expect(checker.ready()).toEqual({ ok: true })
    expect(await checker.check(new Uint8Array([1, 2]), 'An inn with an egg')).toEqual({
      lettering: 'THE INN',
      missing: ['the egg'],
    })
    await checker.close()
  })

  it('marks lettering only when the second question, about the writing alone, finds it', async () => {
    download(hub)
    const checker = createMlxChecker({
      command: [process.execPath, fake],
      hubDir: hub,
      hasUv: () => true,
    })
    expect(await checker.check(new Uint8Array([1]), 'A blank wall')).toEqual({})
    await expect(checker.check(new Uint8Array([1]), 'A smudge')).rejects.toThrow(
      'answer could not be read',
    )
    await checker.close()
  })

  it('leaves out a thing the model sees when asked about it on its own', async () => {
    download(hub)
    const checker = createMlxChecker({
      command: [process.execPath, fake],
      hubDir: hub,
      hasUv: () => true,
    })
    expect(await checker.check(new Uint8Array([1]), 'A hall with lanterns and an egg')).toEqual({
      lettering: 'THE INN',
      missing: ['the egg'],
    })
    expect(await checker.check(new Uint8Array([1]), 'A hall with lanterns')).toEqual({
      lettering: 'THE INN',
    })
    await checker.close()
  })

  it('asks about a thing named twice once, and lists it once', async () => {
    download(hub)
    const checker = createMlxChecker({
      command: [process.execPath, fake],
      hubDir: hub,
      hasUv: () => true,
    })
    expect(await checker.check(new Uint8Array([1]), 'Named twice')).toEqual({
      lettering: 'THE INN',
      missing: ['the egg'],
    })
    await checker.close()
  })

  it('fails the whole check when a follow-up question cannot be answered', async () => {
    download(hub)
    const checker = createMlxChecker({
      command: [process.execPath, fake],
      hubDir: hub,
      hasUv: () => true,
    })
    await expect(checker.check(new Uint8Array([1]), 'A hall with a ghost')).rejects.toThrow(
      'no memory',
    )
    await checker.close()
  })

  it('rejects with the worker’s error, and with a sentence for an answer it cannot read', async () => {
    download(hub)
    const checker = createMlxChecker({
      command: [process.execPath, fake],
      hubDir: hub,
      hasUv: () => true,
    })
    await expect(checker.check(new Uint8Array([1]), 'fail')).rejects.toThrow('no memory')
    await expect(checker.check(new Uint8Array([1]), 'garbage')).rejects.toThrow(
      'answer could not be read',
    )
    await checker.close()
  })

  it('marks the lettering of an answer cut off after it was read', async () => {
    download(hub)
    const checker = createMlxChecker({
      command: [process.execPath, fake],
      hubDir: hub,
      hasUv: () => true,
    })
    expect(await checker.check(new Uint8Array([1]), 'A dense shop front')).toEqual({
      lettering: 'APOTHECHIURIS',
    })
    await checker.close()
  })

  it('keeps the lettering of a cut-off first answer when the second look sees none', async () => {
    download(hub)
    const checker = createMlxChecker({
      command: [process.execPath, fake],
      hubDir: hub,
      hasUv: () => true,
    })
    expect(await checker.check(new Uint8Array([1]), 'A crowded shop front')).toEqual({
      lettering: 'APOTHECA',
    })
    await checker.close()
  })

  it('needs uv', async () => {
    download(hub)
    const checker = createMlxChecker({
      command: [process.execPath, fake],
      hubDir: hub,
      hasUv: () => false,
    })
    expect(checker.ready().ok).toBe(false)
  })
})

describe('createFakeChecker', () => {
  it('finds what the words say', async () => {
    const checker = createFakeChecker()
    expect(await checker.check(new Uint8Array(), 'a plain inn')).toEqual({})
    expect(
      await checker.check(new Uint8Array(), 'lettering, a frame; missing: the egg, the feather'),
    ).toEqual({
      lettering: 'THE INN',
      frame: true,
      missing: ['the egg', 'the feather'],
    })
    await expect(checker.check(new Uint8Array(), 'this will fail')).rejects.toThrow('exit code 1')
  })
})
