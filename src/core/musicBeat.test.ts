import { describe, expect, test } from 'bun:test'
import { loopWindow } from './musicBeat'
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

/** Tone bursts on every beat of `bpm`, every fourth one louder, scaled by `gain(t)`. */
function clicks(seconds: number, bpm: number, gain: (t: number) => number = () => 1): Wav {
  const beat = 60 / bpm
  return make(seconds, (t) => {
    const n = Math.floor(t / beat)
    const into = t - n * beat
    if (into > 0.06) return 0
    const accent = n % 4 === 0 ? 20000 : 9000
    return accent * gain(t) * Math.sin(2 * Math.PI * 800 * into) * (1 - into / 0.06)
  })
}

/** The same noise each time, at `level(t)`. */
function noise(seconds: number, level: (t: number) => number = () => 1): Wav {
  let seed = 7
  return make(
    seconds,
    (t) =>
      ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648 - 0.5) * 16000 * level(t),
  )
}

/** How far `seconds` is from a whole number of `bar`s, in seconds. */
const offBar = (seconds: number, bar: number) =>
  Math.abs(seconds / bar - Math.round(seconds / bar)) * bar

describe('loopWindow on a beat', () => {
  test('of equal windows takes the length nearest the one asked', () => {
    // A tone whose level ripples often enough to pass for a beat.
    const rate = 1000
    const samples = new Int16Array(65 * rate)
    samples.forEach((_, i) => (samples[i] = Math.round(8000 * Math.sin(i / 20))))
    const format = { channels: 1, sampleRate: rate, bitsPerSample: 16 }
    const take = { format, data: new Uint8Array(samples.buffer) }
    const window = loopWindow(take, 30, 4, 90, 20)!
    expect(Math.abs(window.length / rate - 30)).toBeLessThan(0.05)
  })

  test('is a whole number of bars of the take, not of the brief, and starts on a bar line', () => {
    const bar = (4 * 60) / 118
    const window = loopWindow(clicks(40, 118), 20, 4, 120)!
    expect(offBar(window.length / RATE, bar)).toBeLessThan(0.02)
    expect(Math.abs(window.length / RATE - 20)).toBeLessThanOrEqual(bar / 2)
    expect(offBar(window.start / RATE, bar)).toBeLessThan(0.04)
  })

  test('finds the beat without a hint', () => {
    const window = loopWindow(clicks(40, 100), 20, 4, null)!
    expect(offBar(window.length / RATE, (4 * 60) / 100)).toBeLessThan(0.02)
  })

  test('passes over a quiet opening for where the end and the beginning are as loud', () => {
    // Quiet until 8 s: the first start whose 4 s before it are all at full level is 12 s.
    const window = loopWindow(
      clicks(48, 120, (t) => (t < 8 ? 0.3 : 1)),
      20,
      4,
      120,
    )!
    expect(window.start / RATE).toBeCloseTo(12, 1)
  })

  test('keeps clear of a take that fades out at its end', () => {
    const window = loopWindow(
      clicks(40, 120, (t) => (t > 30 ? 0.1 : 1)),
      20,
      4,
      120,
    )!
    expect((window.start + window.length) / RATE).toBeLessThanOrEqual(30.1)
  })
})

describe('loopWindow without a beat', () => {
  test('chooses the start by loudness and keeps the length asked', () => {
    const window = loopWindow(
      noise(40, (t) => (t < 6 ? 0.2 : 1)),
      20,
      4,
      120,
    )!
    expect(window.length).toBe(20 * RATE)
    expect(window.start / RATE).toBeGreaterThanOrEqual(9.5)
  })

  test('does not open in a quiet intro to match a quiet close', () => {
    // Quiet for 8 s and again from 44 s: a start at 8 s would match the close exactly.
    const take = noise(60, (t) => (t < 8 || t > 44 ? 0.2 : 1))
    expect(loopWindow(take, 40, 4, null)!.start / RATE).toBeGreaterThan(10)
  })

  test('of equal windows takes the one starting nearest the second asked for', () => {
    const steady = make(60, () => 1000)
    expect(loopWindow(steady, 20, 4, null, 20)!.start).toBe(20 * RATE)
  })

  test('starts earliest in a steady sound', () => {
    expect(
      loopWindow(
        make(40, () => 1000),
        20,
        4,
        null,
      ),
    ).toEqual({ start: 4 * RATE, length: 20 * RATE })
  })

  test('gives the same window for the same take', () => {
    const take = noise(40, (t) => 0.5 + 0.4 * Math.sin(t / 3))
    expect(loopWindow(take, 20, 4, null)).toEqual(loopWindow(take, 20, 4, null))
  })

  test('has no window in a take too short for the loop and its blend', () => {
    expect(loopWindow(clicks(22, 120), 20, 4, 120)).toBeNull()
  })
})
