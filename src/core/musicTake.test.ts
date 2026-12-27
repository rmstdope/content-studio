import { describe, expect, test } from 'bun:test'
import {
  BoardTakeSchema,
  MakeTakesBody,
  MusicBoardSchema,
  LOOP_EXTRA_SECONDS,
  LOOP_START_SECONDS,
  SEAM_SECONDS,
  generatedSeconds,
  loopFrames,
  peaks,
  seamWav,
  shapeLoop,
  shapeTake,
  shapeStinger,
  wavSeconds,
} from './musicTake'
import { readWav, writeWav, type Wav } from './wav'

const RATE = 100

/** A mono 16-bit WAV at 100 Hz whose sample i is `at(i / RATE)`. */
function make(seconds: number, at: (t: number) => number): Wav {
  const samples = new Int16Array(Math.round(seconds * RATE))
  samples.forEach((_, i) => (samples[i] = Math.round(at(i / RATE))))
  return {
    format: { channels: 1, sampleRate: RATE, bitsPerSample: 16 },
    data: new Uint8Array(samples.buffer),
  }
}

function samplesOf(wav: Wav): Int16Array {
  return new Int16Array(
    wav.data.buffer.slice(wav.data.byteOffset, wav.data.byteOffset + wav.data.length),
  )
}

describe('generatedSeconds', () => {
  test('a loop is made 35 seconds longer than it plays, a stinger at the shortest', () => {
    expect(generatedSeconds('loop', 80)).toBe(115)
    expect(generatedSeconds('stinger', 6)).toBe(10)
  })
})

describe('shapeLoop', () => {
  test('is exactly as long as asked', () => {
    const shaped = shapeLoop(
      make(40, () => 1000),
      20,
    )
    expect(wavSeconds(shaped)).toBe(20)
  })

  test('opens on the take’s own material, past the blend length, with nothing blended over it', () => {
    // Each sample is its own position in the take.
    const out = samplesOf(
      shapeLoop(
        make(30, (t) => t * RATE),
        20,
      ),
    )
    const blend = SEAM_SECONDS * RATE
    expect(Array.from(out.subarray(0, out.length - blend))).toEqual(
      Array.from({ length: out.length - blend }, (_, i) => blend + i),
    )
    // The end fades into what leads up to that first sample, so it runs on into it without a step.
    expect(Math.abs(out[out.length - 1]! - (blend - 1))).toBeLessThan(15)
  })

  test('crossfades its last 4 s into the 4 s before its start', () => {
    // The take runs at 10000 after the asked length and is silent before it.
    const source = make(30, (t) => (t < 20 ? 0 : 10000))
    const out = samplesOf(shapeLoop(source, 20))
    const blend = SEAM_SECONDS * RATE
    const from = out.length - blend
    expect(out[from - 1]).toBe(0)
    // Equal-power crossfade: the blend begins all of the take running on, and ends all of its start.
    expect(out[from]).toBe(10000)
    expect(out[out.length - 1]).toBeLessThan(500)
    const middle = out[from + blend / 2]!
    expect(middle).toBeGreaterThan(5000)
    expect(middle).toBeLessThan(9000)
  })

  test('keeps a loud blend in range instead of wrapping it round to the other sign', () => {
    // ACE-Step peaks its takes at -1 dBFS (about 29200). Where both sides are that loud, the
    // equal-power sum reaches about 1.4 times full scale, which a 16-bit sample cannot hold.
    const out = samplesOf(
      shapeLoop(
        make(30, () => 29000),
        20,
      ),
    )
    const middle = out.length - (SEAM_SECONDS * RATE) / 2
    expect(Math.min(...out)).toBeGreaterThanOrEqual(29000)
    expect(out[middle]).toBe(32767)
    const below = samplesOf(
      shapeLoop(
        make(30, () => -29000),
        20,
      ),
    )
    expect(Math.max(...below)).toBeLessThanOrEqual(-29000)
    expect(below[middle]).toBe(-32768)
  })

  test('blends at most half of a loop shorter than twice the blend, so it still opens unblended', () => {
    const out = samplesOf(
      shapeLoop(
        make(30, (t) => t * RATE),
        2,
      ),
    )
    expect(out.length).toBe(200)
    expect(Array.from(out.subarray(0, 100))).toEqual(Array.from({ length: 100 }, (_, i) => 100 + i))
  })

  test('starts where told, past the blend, with the end fading into what leads up to it', () => {
    const out = samplesOf(
      shapeLoop(
        make(60, (t) => t * RATE),
        20,
        SEAM_SECONDS,
        undefined,
        15,
      ),
    )
    const blend = SEAM_SECONDS * RATE
    expect(out.length).toBe(20 * RATE)
    expect(Array.from(out.subarray(0, out.length - blend))).toEqual(
      Array.from({ length: out.length - blend }, (_, i) => 15 * RATE + i),
    )
    expect(Math.abs(out[out.length - 1]! - (15 * RATE - 1))).toBeLessThan(15)
  })

  test('refuses a take too short for a later start', () => {
    expect(() =>
      shapeLoop(
        make(34, () => 1),
        20,
        SEAM_SECONDS,
        undefined,
        15,
      ),
    ).toThrow('too short')
  })

  test('refuses a take too short to close its loop', () => {
    expect(() =>
      shapeLoop(
        make(22, () => 1),
        20,
      ),
    ).toThrow('too short')
  })
})

describe('shapeTake', () => {
  test('starts a loop past the take’s intro', () => {
    // Quiet for 8 s, then steady (rising too little to tell windows apart, enough to tell samples).
    const take = writeWav(make(20 + LOOP_EXTRA_SECONDS, (t) => (t < 8 ? 100 : 1000 + t)))
    const out = samplesOf(readWav(shapeTake(take, 'loop', 20)))
    expect(out[0]).toBe(1000 + LOOP_START_SECONDS)
  })
})

describe('shapeLoop on a beat', () => {
  const rate = 8000
  const beat = 60 / 118
  const clicks = (seconds: number): Wav => {
    const samples = new Int16Array(Math.round(seconds * rate))
    samples.forEach((_, i) => {
      const t = i / rate
      const n = Math.floor(t / beat)
      const into = t - n * beat
      samples[i] =
        into > 0.06
          ? 0
          : Math.round(
              (n % 4 === 0 ? 20000 : 9000) * Math.sin(2 * Math.PI * 800 * into) * (1 - into / 0.06),
            )
    })
    return {
      format: { channels: 1, sampleRate: rate, bitsPerSample: 16 },
      data: new Uint8Array(samples.buffer),
    }
  }

  test('is cut on a whole number of bars of its own beat when the brief tempo is given', () => {
    const bar = 4 * beat
    const seconds = wavSeconds(shapeLoop(clicks(40), 20, SEAM_SECONDS, 120))
    expect(Math.abs(seconds / bar - Math.round(seconds / bar))).toBeLessThan(0.08 / bar)
    expect(Math.abs(seconds - 20)).toBeLessThanOrEqual(bar / 2)
  })

  test('of equal bars opens on the one nearest the start asked for', () => {
    const bar = 4 * beat
    const out = shapeLoop(clicks(60), 20, SEAM_SECONDS, 120, 20)
    const seconds = wavSeconds(out)
    expect(Math.abs(seconds / bar - Math.round(seconds / bar))).toBeLessThan(0.08 / bar)
    // The bar line nearest 20 s is the tenth, at 20.3 s.
    const opening = samplesOf(out).findIndex((sample) => Math.abs(sample) > 10000) / rate
    expect(opening % beat).toBeLessThan(0.05)
    expect(wavSeconds(out)).toBeLessThan(21)
  })

  test('is cut exactly as asked without a tempo', () => {
    expect(wavSeconds(shapeLoop(clicks(40), 20))).toBe(20)
  })

  test('is cut as asked when the take has no beat', () => {
    const steady = make(40, () => 1000)
    expect(wavSeconds(shapeLoop(steady, 20, SEAM_SECONDS, 120))).toBe(20)
  })

  test('starts where the take has its best window, not at the blend', () => {
    // Quiet for 8 s, then steady: the loop begins with full-level sound before and after it.
    const stepped = make(48, (t) => (t < 8 ? 100 : 1000))
    expect(samplesOf(shapeLoop(stepped, 20, SEAM_SECONDS, null))[0]).toBe(1000)
    expect(samplesOf(shapeLoop(stepped, 20))[0]).toBe(100)
  })
})

describe('shapeStinger', () => {
  const tone = (t: number) => 8000 * Math.sin(t * 40)

  test('cuts the silence after the sound and fades it out', () => {
    const source = make(10, (t) => (t < 4 ? tone(t) : 0))
    const shaped = shapeStinger(source, 10)
    const seconds = wavSeconds(shaped)
    expect(seconds).toBeGreaterThan(4)
    expect(seconds).toBeLessThan(5)
    const out = samplesOf(shaped)
    expect(Math.abs(out[out.length - 1]!)).toBeLessThan(200)
    expect(Math.abs(out[100]!)).toBeGreaterThan(1000)
  })

  test('is cut at the length asked when the sound runs on', () => {
    const shaped = shapeStinger(make(10, tone), 6)
    expect(wavSeconds(shaped)).toBe(6)
    const out = samplesOf(shaped)
    expect(Math.abs(out[out.length - 1]!)).toBeLessThan(200)
  })

  test('survives a take that is all silence', () => {
    expect(
      wavSeconds(
        shapeStinger(
          make(10, () => 0),
          6,
        ),
      ),
    ).toBeGreaterThan(0)
  })
})

describe('peaks', () => {
  test('gives the loudest sample of each stretch, scaled to the loudest of all', () => {
    const wav = make(4, (t) => (t < 2 ? 1000 : 4000))
    expect(peaks(wav, 4)).toEqual([0.25, 0.25, 1, 1])
  })

  test('is flat for silence', () => {
    expect(
      peaks(
        make(1, () => 0),
        3,
      ),
    ).toEqual([0, 0, 0])
  })

  test('round-trips through a WAV file', () => {
    const wav = make(1, () => 100)
    expect(wavSeconds(readWav(writeWav(wav)))).toBe(1)
  })
})

describe('seamWav', () => {
  test('is a run-in, the blend and, round the wrap, the loop’s first seconds', () => {
    const wav = make(20, (t) => t * RATE)
    const out = seamWav(wav)
    expect(wavSeconds(out)).toBe(3 * SEAM_SECONDS)
    const samples = samplesOf(out)
    const edge = SEAM_SECONDS * RATE
    expect(samples[0]).toBe(2000 - 2 * edge)
    expect(samples[2 * edge - 1]).toBe(1999)
    expect(samples[2 * edge]).toBe(0)
    expect(samples[3 * edge - 1]).toBe(edge - 1)
  })

  test('takes the whole of a loop shorter than the seam, twice', () => {
    expect(wavSeconds(seamWav(make(3, () => 1)))).toBe(6)
  })
})

describe('MusicBoardSchema', () => {
  const take = {
    n: 1,
    hash: 'abcdef0123456789',
    seed: 5,
    seconds: 30,
    peaks: [0.5],
    inputs: { brief: 'b', kind: 'loop', seconds: 30, bpm: null, key: null },
  }
  test('accepts a board with takes', () => {
    expect(MusicBoardSchema.safeParse({ next: 2, takes: [take] }).success).toBe(true)
  })
  test('refuses a take number of 0, a hash that is not 16 hex digits, and an unknown kind', () => {
    for (const bad of [
      { ...take, n: 0 },
      { ...take, hash: 'xyz' },
      { ...take, inputs: { ...take.inputs, kind: 'jingle' } },
    ]) {
      expect(MusicBoardSchema.safeParse({ next: 2, takes: [bad] }).success).toBe(false)
    }
    expect(MusicBoardSchema.safeParse({ next: 0, takes: [] }).success).toBe(false)
  })
})

describe('a take at another sample rate and in stereo', () => {
  /** A 44.1 kHz stereo tone, as Stable Audio makes. */
  function stereo(seconds: number) {
    const rate = 44100
    const frames = Math.round(seconds * rate)
    const samples = new Int16Array(frames * 2)
    for (let i = 0; i < frames; i++) {
      samples[2 * i] = Math.round(8000 * Math.sin(i / 20))
      samples[2 * i + 1] = Math.round(6000 * Math.sin(i / 25))
    }
    return {
      format: { channels: 2, sampleRate: rate, bitsPerSample: 16 },
      data: new Uint8Array(samples.buffer),
    }
  }
  test('cuts a loop at its length', () => {
    const wav = shapeLoop(stereo(27 + 20), 27)
    expect(wavSeconds(wav)).toBe(27)
    expect(wav.format).toMatchObject({ channels: 2, sampleRate: 44100 })
  })
  test('cuts a stinger at its length', () => {
    expect(wavSeconds(shapeStinger(stereo(10), 6))).toBe(6)
  })
})

describe('a take on the board', () => {
  const take = {
    n: 2,
    hash: 'aaaaaaaaaaaaaaaa',
    seed: 1,
    seconds: 10,
    peaks: [0.5],
    inputs: { brief: 'b', kind: 'loop', seconds: 10, bpm: null, key: null },
  }
  test('may say where it was moved from, and a board kept before that still parses', () => {
    expect(BoardTakeSchema.safeParse(take).success).toBe(true)
    const moved = BoardTakeSchema.parse({ ...take, movedFrom: { title: 'Hall', n: 3 } })
    expect(moved.movedFrom).toEqual({ title: 'Hall', n: 3 })
    expect(BoardTakeSchema.safeParse({ ...take, movedFrom: { title: 'Hall' } }).success).toBe(false)
  })
})

describe('a request for takes', () => {
  test('asks for 1 to 6 at once', () => {
    for (const count of [1, 6]) expect(MakeTakesBody.safeParse({ count }).success).toBe(true)
    for (const count of [0, 7, 1.5]) expect(MakeTakesBody.safeParse({ count }).success).toBe(false)
  })
})

describe('loopFrames (as-9k96: Safari drops the audio of an MP3 whose end padding is a whole frame)', () => {
  test('keeps a count that is a whole number of frames or leaves more than half a frame over', () => {
    expect(loopFrames(1152 * 40)).toBe(1152 * 40)
    expect(loopFrames(1152 * 40 + 577)).toBe(1152 * 40 + 577)
    expect(loopFrames(1152 * 40 + 1151)).toBe(1152 * 40 + 1151)
  })

  test('shortens a count with 1 to 576 samples over a frame to the whole frames', () => {
    expect(loopFrames(1152 * 40 + 1)).toBe(1152 * 40)
    expect(loopFrames(1152 * 40 + 576)).toBe(1152 * 40)
  })

  test('leaves a loop shorter than a frame as it is', () => {
    expect(loopFrames(500)).toBe(500)
  })
})

describe('shapeLoop at a real sample rate', () => {
  test('is shortened so that its count never leaves 1 to 576 samples over a frame', () => {
    const rate = 44100
    const frames = 1152 * 40 + 100
    const samples = new Int16Array(frames + rate)
    const source: Wav = {
      format: { channels: 1, sampleRate: rate, bitsPerSample: 16 },
      data: new Uint8Array(samples.buffer),
    }
    const shaped = shapeLoop(source, frames / rate, 0.1)
    expect(samplesOf(shaped).length).toBe(1152 * 40)
  })
})

describe('a take’s measure on the board', () => {
  const take = {
    n: 1,
    hash: '0123456789abcdef',
    seconds: 90,
    peaks: [],
    inputs: { brief: 'b', kind: 'loop', seconds: 90, bpm: 84, key: 'D major' },
  }
  test('is kept with the take, with whether it was waved away', () => {
    const measure = {
      bpm: 85,
      key: 'D major',
      voice: false,
      endsAt: 90,
      clipShare: 0,
      seamDb: 1,
      brief: { bpm: 84, key: 'D major', seconds: 90, kind: 'loop' as const },
    }
    const read = BoardTakeSchema.parse({ ...take, measure, waved: true })
    expect(read.measure).toEqual(measure)
    expect(read.waved).toBe(true)
    expect(BoardTakeSchema.parse(take).measure).toBeUndefined()
    expect(BoardTakeSchema.safeParse({ ...take, measure: { bpm: 1 } }).success).toBe(false)
  })
})
