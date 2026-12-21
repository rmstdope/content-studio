import { describe, expect, it } from 'bun:test'
import { join } from 'node:path'
import { projectJson, tempRepo } from '../../test/helpers'
import { createLimiter } from './limit'
import type { FishClient } from './fish'
import { recordTake } from './takes'
import { createVoiceCheck } from './voiceCheck'
import type { VoicePrinter } from './voicePrint'

const files = {
  'content-studio.json': projectJson(),
  'content-studio/narration/cast.json': {
    speakers: { mira: { voice: 'cur', style: '[warm]', audition: { phrase: 'Hello, child.' } } },
    pronounce: {},
  },
  'tts/act1/script.json': [{ id: 'a', speaker: 'mira', text: 'Hello.' }],
}

const fish: FishClient = {
  async listOwnVoices() {
    return []
  },
  createVoice: () => Promise.reject(new Error('not used')),
  designVoice: () => Promise.reject(new Error('not used')),
  async credit() {
    return 25
  },
  listVoices: () => Promise.reject(new Error('not used')),
  getVoice: () => Promise.reject(new Error('not used')),
  async tts() {
    return new Uint8Array([7, 7, 7])
  },
}

/** A printer that gives a print by the file's name: "a.wav" is [1, 0], anything else [0, 1]. */
function printer(): VoicePrinter & { asked: string[] } {
  const asked: string[] = []
  return {
    asked,
    async print(path) {
      asked.push(path)
      return path.endsWith('a.wav') || path.endsWith('.mp3') ? [1, 0] : [0, 1]
    },
    close() {},
  }
}

describe('createVoiceCheck', () => {
  it('has no cast take to compare with until the character page took one', async () => {
    const projectFile = join(tempRepo(files), 'content-studio.json')
    const check = createVoiceCheck(projectFile, printer())
    expect(await check.castTake('mira')).toBeNull()
    expect(await check.alike('mira', undefined, '/x/a.wav')).toBeNull()
  })

  it('says how alike a clip sounds to the cast voice’s take, printing the take once', async () => {
    const projectFile = join(tempRepo(files), 'content-studio.json')
    await recordTake(projectFile, 'mira', 'cur', async () => fish, createLimiter())
    const prints = printer()
    const check = createVoiceCheck(projectFile, prints)
    expect(await check.castTake('mira')).toEndWith('.mp3')
    expect(await check.alike('mira', undefined, '/x/a.wav')).toBe(1)
    expect(await check.alike('mira', undefined, '/x/b.wav')).toBe(0)
    expect(prints.asked.filter((p) => p.endsWith('.mp3'))).toHaveLength(1)
  })
})
