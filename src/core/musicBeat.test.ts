import { describe, expect, test } from 'bun:test'
import { alignedLoopCut } from './musicBeat'
import type { Wav } from './wav'

const RATE = 8000

/** A mono WAV of `seconds` whose sample i is `at(i / RATE)`. */
function make(seconds: number, at: (t: number) => number): Wav {
  const samples = new Int16Array(Math.round(seconds * RATE))
  samples.forEach((_, i) => (samples[i] = Math.round(at(i / RATE))))
  return {
    format: { channels: 1, sampleRate: RATE, bitsPerSample: 16 },
    data: new Uint8Array(samples.buffer),
  }
}

/** Tone bursts on every beat of `bpm`, every fourth one louder. */
function clicks(seconds: number, bpm: number): Wav {
  const beat = 60 / bpm
  return make(seconds, (t) => {
    const n = Math.floor(t / beat)
    const into = t - n * beat
    if (into > 0.06) return 0
    const gain = n % 4 === 0 ? 20000 : 9000
    return gain * Math.sin(2 * Math.PI * 800 * into) * (1 - into / 0.06)
  })
}

describe('alignedLoopCut', () => {
  test('cuts on a whole number of bars of the take, not of the brief', () => {
    const bar = (4 * 60) / 118
    const cut = alignedLoopCut(clicks(40, 118), 20, 4, 120)
    expect(cut).not.toBeNull()
    const seconds = cut! / RATE
    expect(Math.abs(seconds / bar - Math.round(seconds / bar))).toBeLessThan(0.02 / bar)
    expect(Math.abs(seconds - 20)).toBeLessThanOrEqual(bar / 2)
  })

  test('finds the beat without a hint', () => {
    const bar = (4 * 60) / 100
    const cut = alignedLoopCut(clicks(40, 100), 20, 4, null)
    expect(cut).not.toBeNull()
    const seconds = cut! / RATE
    expect(Math.abs(seconds / bar - Math.round(seconds / bar))).toBeLessThan(0.02 / bar)
  })

  test('finds no beat in a steady tone', () => {
    expect(
      alignedLoopCut(
        make(40, (t) => 8000 * Math.sin(t * 2000)),
        20,
        4,
        120,
      ),
    ).toBeNull()
  })

  test('finds no beat in noise', () => {
    let seed = 7
    const noise = () =>
      ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648 - 0.5) * 16000
    expect(alignedLoopCut(make(40, noise), 20, 4, 120)).toBeNull()
  })

  test('finds no beat in a take too short for the cut and its blend', () => {
    expect(alignedLoopCut(clicks(22, 120), 20, 4, 120)).toBeNull()
  })
})
