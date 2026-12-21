import { afterAll, describe, expect, it } from 'bun:test'
import { join } from 'node:path'
import { createVoiceWorker } from './voicePrint'

const fake = join(import.meta.dir, '../../test/fixtures/fake-voice.ts')
const worker = createVoiceWorker({ command: [process.execPath, fake] })
afterAll(() => worker.close())

describe('createVoiceWorker', () => {
  it('gives the voice print the worker made of a clip', async () => {
    expect(await worker.print('/clips/3.mp3')).toEqual([3, 1])
  })
  it('passes on the worker’s error, and keeps working', async () => {
    await expect(worker.print('/clips/fail.mp3')).rejects.toThrow('RuntimeError: bad audio')
    expect(await worker.print('/clips/2.mp3')).toEqual([2, 1])
  })
})
