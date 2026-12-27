import { describe, expect, test } from 'bun:test'
import { loopWindow } from './musicBeat'
import { loopFrames } from './musicTake'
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

/** Tone bursts `period` seconds apart for every `[period, accent]` hit, added together. */
function pulses(seconds: number, hits: [period: number, accent: number][]): Wav {
  return make(seconds, (t) =>
    hits.reduce((sum, [period, accent]) => {
      const into = (Math.round(t * RATE) % Math.round(period * RATE)) / RATE
      const at = into > 0.06 ? 0 : accent * Math.sin(2 * Math.PI * 800 * into) * (1 - into / 0.06)
      return sum + at
    }, 0),
  )
}

/** How far `seconds` is from a whole number of `bar`s, in seconds. */
const offBar = (seconds: number, bar: number) =>
  Math.abs(seconds / bar - Math.round(seconds / bar)) * bar

describe('loopWindow on a beat', () => {
  test('prefers a level seam off the beat to a lurching one on it', () => {
    // Clicks, quiet until 12 s, then from 30 s noise as loud with no beat: the only windows on the
    // beat are the ones inside the clicks, which open in the quiet.
    let seed = 7
    const take = make(48, (t) => {
      seed = (seed * 1103515245 + 12345) % 2147483648
      if (t >= 30) return (seed / 2147483648 - 0.5) * 6200
      const into = t % 0.5
      if (into > 0.06) return 0
      const accent = Math.floor(t / 0.5) % 4 === 0 ? 20000 : 9000
      return (t < 12 ? 0.3 : 1) * accent * Math.sin(2 * Math.PI * 800 * into) * (1 - into / 0.06)
    })
    expect(loopWindow(take, 20, 4, 120)!.start / RATE).toBeGreaterThanOrEqual(14)
  })

  test('judges, on a beat too, the length the loop is cut to', () => {
    const rate = 44100
    const format = { channels: 1, sampleRate: rate, bitsPerSample: 16 }
    for (const bpm of [97, 113, 118, 131]) {
      const samples = new Int16Array(30 * rate)
      samples.forEach((_, i) => {
        const into = (i / rate) % (60 / bpm)
        samples[i] = into > 0.06 ? 0 : Math.round(12000 * Math.sin(2 * Math.PI * 800 * into))
      })
      const take = { format, data: new Uint8Array(samples.buffer) }
      const window = loopWindow(take, 10, 4, bpm)!
      expect(loopFrames(window.length)).toBe(window.length)
    }
  })

  test('of equal windows takes the length nearest the one asked', () => {
    // Every beat alike, so any whole number of beats runs into the start as well as any other.
    const take = make(48, (t) => {
      const into = (Math.round(t * RATE) % (RATE / 2)) / RATE
      return into > 0.06 ? 0 : 12000 * Math.sin(2 * Math.PI * 800 * into) * (1 - into / 0.06)
    })
    expect(loopWindow(take, 20, 4, 120)!.length / RATE).toBeCloseTo(20, 2)
  })

  test('is a whole number of bars of the take, not of the brief, and starts on a bar line', () => {
    const bar = (4 * 60) / 118
    const window = loopWindow(clicks(40, 118), 20, 4, 120)!
    expect(offBar(window.length / RATE, bar)).toBeLessThan(0.04) // the trim moves a length by up to 36 ms at 8 kHz
    expect(Math.abs(window.length / RATE - 20)).toBeLessThanOrEqual(bar / 2)
    expect(offBar(window.start / RATE, bar)).toBeLessThan(0.04)
  })

  test('is whole bars of the brief’s tempo under a stronger pulse every beat and a half', () => {
    // A beat at 100 bpm, and over it three louder hits in each bar, a beat and a half apart (3+3+2).
    const take = make(48, (t) => {
      const at = Math.round(t * RATE)
      const burst = (since: number, accent: number) => {
        const into = since / RATE
        return into > 0.06 ? 0 : accent * Math.sin(2 * Math.PI * 800 * into) * (1 - into / 0.06)
      }
      const inBar = at % (2.4 * RATE)
      const syncopated = inBar < 1.8 * RATE ? inBar % (0.9 * RATE) : inBar - 1.8 * RATE
      return burst(at % (0.6 * RATE), 2000) + burst(syncopated, 15000) + burst(inBar, 8000)
    })
    const bar = (4 * 60) / 100
    const window = loopWindow(take, 20, 4, 100)!
    expect(offBar(window.length / RATE, bar)).toBeLessThan(0.04)
    expect(Math.abs(window.length / RATE - 20)).toBeLessThanOrEqual(bar / 2)
  })

  test('is whole bars of a brief’s tempo slower than any beat looked for', () => {
    // 50 bpm, with a hit between every two beats as strong as a 100 bpm beat.
    const take = pulses(60, [
      [0.6, 9000],
      [1.2, 9000],
    ])
    const bar = (4 * 60) / 50
    const window = loopWindow(take, 22, 4, 50)!
    expect(offBar(window.length / RATE, bar)).toBeLessThan(0.04)
    expect(Math.abs(window.length / RATE - 22)).toBeLessThanOrEqual(bar / 2)
  })

  test('keeps a take’s own beat when the brief’s tempo is only a weak echo of it', () => {
    // 150 bpm in eighths, briefed at 100: three eighths match half as well as a beat does.
    const take = pulses(48, [
      [0.4, 9000],
      [0.2, 4000],
    ])
    const window = loopWindow(take, 22, 4, 100)!
    expect(offBar(window.length / RATE, (4 * 60) / 150)).toBeLessThan(0.04)
  })

  test.each([
    { own: 150, brief: 100, asked: 22 },
    { own: 150, brief: 100, asked: 26 },
  ])(
    'keeps a take at $own bpm on its own bars, briefed at $brief, $asked s asked',
    ({ own, brief, asked }) => {
      // Eighths nearly as loud as the beat, so the brief's tempo matches well too: only the bar tells.
      const take = pulses(60, [
        [60 / own, 9000],
        [30 / own, 7000],
        [240 / own, 6000],
      ])
      const window = loopWindow(take, asked, 4, brief)!
      expect(offBar(window.length / RATE, 240 / own)).toBeLessThan(0.04)
    },
  )

  test.each([130, 140, 170, 180])(
    'is within half a bar of the length asked at the brief’s %i bpm, a fill every other bar',
    (bpm) => {
      // Eighths, over two bars: every two beats match better than one, and two bars than one.
      const bars = [14000, 3000, 8000, 3000]
      const hits = [...bars, ...bars, ...bars, 9000, 9000, 8000, 6000]
      const eighth = 30 / bpm
      const take = make(60, (t) => {
        const n = Math.floor(t / eighth)
        const into = t - n * eighth
        if (into > 0.06) return 0
        return hits[n % hits.length]! * Math.sin(2 * Math.PI * 800 * into) * (1 - into / 0.06)
      })
      const bar = 240 / bpm
      for (let asked = 20; asked <= 26; asked++) {
        const seconds = loopWindow(take, asked, 4, bpm)!.length / RATE
        expect(offBar(seconds, bar)).toBeLessThan(0.04)
        expect(Math.abs(seconds - asked)).toBeLessThanOrEqual(bar / 2 + 0.045)
      }
    },
  )

  test('finds the beat without a hint', () => {
    const window = loopWindow(clicks(40, 100), 20, 4, null)!
    expect(offBar(window.length / RATE, (4 * 60) / 100)).toBeLessThan(0.04) // the trim moves a length by up to 36 ms at 8 kHz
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
  test('passes over a window whose two blended stretches cancel', () => {
    const take = noise(60)
    const samples = new Int16Array(take.data.slice().buffer)
    // What is blended at the end of the loop from 20 s is what comes before 20 s, upside down.
    for (let i = 0; i < 4 * RATE; i++) samples[36 * RATE + i] = -samples[16 * RATE + i]!
    const cancelling = { ...take, data: new Uint8Array(samples.buffer) }
    expect(loopWindow(cancelling, 20, 4, null, 20)!.start).not.toBe(20 * RATE)
  })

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

  test('does not open in a long quiet intro that leaves many windows like the close', () => {
    // Quiet for 15 s and again from 62 s: far more quiet starts match than are judged exactly.
    const take = noise(90, (t) => (t < 15 || t > 62 ? 0.2 : 1))
    expect(loopWindow(take, 55, 4, null)!.start / RATE).toBeGreaterThan(17)
  })

  test('does not open in a breakdown, however full what leads up to it', () => {
    const take = noise(100, (t) => (t > 20 && t < 30 ? 0.2 : 1))
    const window = loopWindow(take, 60, 4, null, 20)!
    const start = window.start / RATE
    expect(start <= 18 || start >= 28).toBe(true)
  })

  test('judges the length the loop is cut to, not one an MP3 frame would trim', () => {
    const rate = 44100
    const samples = new Int16Array(65 * rate)
    samples.forEach(
      (_, i) => (samples[i] = Math.round(8000 * Math.sin((2 * Math.PI * 220.5 * i) / rate))),
    )
    const format = { channels: 1, sampleRate: rate, bitsPerSample: 16 }
    const take = { format, data: new Uint8Array(samples.buffer) }
    const window = loopWindow(take, 30, 4, null, 20)!
    expect(loopFrames(window.length)).toBe(window.length)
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

  test('has no window in a take too short for the loop and its blend', () => {
    expect(loopWindow(clicks(22, 120), 20, 4, 120)).toBeNull()
  })
})
