import { afterAll, describe, expect, it } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { thisComputersFolders } from './modelFolders'
import { createWorkerMatcher } from './effectMatcher'

const folders = thisComputersFolders(process.env, homedir())

// Live: compares two sounds with words using the real matching model on the CPU. Opt in with
// CONTENT_STUDIO_LIVE_MATCH=1, with uv and the model downloaded (see Setup's Sound-effect models row).
const probe = createWorkerMatcher({ hubDir: folders.hub })
const live = process.env.CONTENT_STUDIO_LIVE_MATCH === '1' && probe.ready().ok

/** Three seconds of a 16-bit mono 48 kHz WAV, sample by sample. */
function wavOf(sample: (i: number) => number): Buffer {
  const frames = 3 * 48_000
  const out = Buffer.alloc(44 + frames * 2)
  out.write('RIFF', 0)
  out.writeUInt32LE(36 + frames * 2, 4)
  out.write('WAVEfmt ', 8)
  out.writeUInt32LE(16, 16)
  out.writeUInt16LE(1, 20)
  out.writeUInt16LE(1, 22)
  out.writeUInt32LE(48_000, 24)
  out.writeUInt32LE(96_000, 28)
  out.writeUInt16LE(2, 32)
  out.writeUInt16LE(16, 34)
  out.write('data', 36)
  out.writeUInt32LE(frames * 2, 40)
  for (let i = 0; i < frames; i++) out.writeInt16LE(Math.round(sample(i) * 12_000), 44 + i * 2)
  return out
}

describe.skipIf(!live)('createWorkerMatcher, with the real model', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cs-match-live-'))
  afterAll(() => rmSync(dir, { recursive: true, force: true }))

  it(
    'scores a tone closer to words for it than noise',
    async () => {
      const matcher = createWorkerMatcher({ hubDir: folders.hub })
      const tone = join(dir, 'tone.wav')
      const noise = join(dir, 'noise.wav')
      writeFileSync(
        tone,
        wavOf((i) => Math.sin((2 * Math.PI * 440 * i) / 48_000)),
      )
      writeFileSync(
        noise,
        wavOf(() => Math.random() * 2 - 1),
      )
      try {
        const words = 'a pure sine tone beeping'
        expect(await matcher.score(tone, words)).toBeGreaterThan(await matcher.score(noise, words))
      } finally {
        await matcher.close()
      }
    },
    20 * 60_000,
  )
})
