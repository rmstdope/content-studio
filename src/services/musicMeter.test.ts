import { afterAll, describe, expect, it } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { METER_REPO } from '../core/musicMeasure'
import { createWorkerMeter } from './musicMeter'
import { createFakeMeter } from './musicMeterFake'

const fake = join(import.meta.dir, '../../test/fixtures/fake-meter.ts')
const hub = mkdtempSync(join(tmpdir(), 'cs-meter-'))
afterAll(() => rmSync(hub, { recursive: true, force: true }))

/** Puts a whole download of the classifier in `hubDir`. */
function download(hubDir: string): void {
  const folder = join(hubDir, `models--${METER_REPO.replace('/', '--')}`)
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

describe('createWorkerMeter', () => {
  it('says the classifier is not on this computer, and how to download it', async () => {
    const empty = mkdtempSync(join(tmpdir(), 'cs-meter-empty-'))
    const meter = createWorkerMeter({
      command: [process.execPath, fake],
      hubDir: empty,
      hasUv: () => true,
    })
    const ready = meter.ready()
    expect(ready.ok).toBe(false)
    expect(!ready.ok && ready.message).toContain(`hf download ${METER_REPO}`)
    await expect(meter.analyse('/x/take.wav')).rejects.toThrow('not on this computer')
    rmSync(empty, { recursive: true, force: true })
  })

  it('says uv is missing', () => {
    download(hub)
    const meter = createWorkerMeter({
      command: [process.execPath, fake],
      hubDir: hub,
      hasUv: () => false,
    })
    const ready = meter.ready()
    expect(!ready.ok && ready.message).toContain('uv')
  })

  it('gives the worker the take’s path and reads its answer', async () => {
    download(hub)
    const meter = createWorkerMeter({
      command: [process.execPath, fake],
      hubDir: hub,
      hasUv: () => true,
    })
    expect(meter.ready()).toEqual({ ok: true })
    expect(await meter.analyse('/x/take.wav')).toEqual({ bpm: 85, key: 'D major', voice: false })
    expect(await meter.analyse('/x/slow-voice.wav')).toEqual({
      bpm: 100,
      key: 'F major',
      voice: true,
    })
    await meter.close()
  })

  it('fails with the worker’s sentence', async () => {
    download(hub)
    const meter = createWorkerMeter({
      command: [process.execPath, fake],
      hubDir: hub,
      hasUv: () => true,
    })
    await expect(meter.analyse('/x/fail.wav')).rejects.toThrow('RuntimeError: no memory')
    await meter.close()
  })
})

describe('createFakeMeter', () => {
  it('reads the take’s path like the stand-in worker', async () => {
    const meter = createFakeMeter()
    expect(await meter.analyse('/x/slow.wav')).toEqual({ bpm: 100, key: 'F major', voice: false })
    await expect(meter.analyse('/x/fail.wav')).rejects.toThrow('exit code 1')
  })
})
