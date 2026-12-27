import { describe, expect, it } from 'bun:test'
import {
  arcDbOf,
  bestFitOrder,
  factsLine,
  judge,
  measureFailedLine,
  measureView,
  measureWav,
  parseKey,
  type Measure,
} from './musicMeasure'
import { writeWav, readWav } from './wav'

const FORMAT = { channels: 1, sampleRate: 8000, bitsPerSample: 16 } as const

/** A mono 16-bit WAV of `seconds`, each sample from `sample(second)`. */
function wav(seconds: number, sample: (t: number) => number) {
  const frames = Math.round(seconds * FORMAT.sampleRate)
  const data = new Int16Array(frames)
  for (let i = 0; i < frames; i++) data[i] = Math.round(sample(i / FORMAT.sampleRate))
  return readWav(writeWav({ format: FORMAT, data: new Uint8Array(data.buffer) }))
}

const fits: Measure = {
  bpm: 85,
  key: 'D major',
  voice: false,
  endsAt: 90,
  clipShare: 0,
  seamDb: 1,
  brief: { bpm: 84, key: 'D major', seconds: 90, kind: 'loop' },
}

describe('parseKey', () => {
  it('reads tonic and mode in the ways the game and the worker write them', () => {
    expect(parseKey('D major')).toEqual({ tonic: 2, mode: 'major' })
    expect(parseKey('a minor')).toEqual({ tonic: 9, mode: 'minor' })
    expect(parseKey('Bb major')).toEqual({ tonic: 10, mode: 'major' })
    expect(parseKey('F# minor')).toEqual({ tonic: 6, mode: 'minor' })
    expect(parseKey('Am')).toEqual({ tonic: 9, mode: 'minor' })
    expect(parseKey('C')).toEqual({ tonic: 0, mode: 'major' })
  })
  it('gives null for words that are no key', () => {
    expect(parseKey('dreamy')).toBeNull()
    expect(parseKey('')).toBeNull()
  })
})

describe('judge', () => {
  it('finds nothing wrong with a take that fits', () => {
    expect(judge(fits)).toEqual([])
  })

  it('marks a tempo no folding of the measured one brings within 8% of the brief', () => {
    expect(judge({ ...fits, bpm: 90 })).toEqual([])
    expect(judge({ ...fits, bpm: 100 })).toEqual(['tempo'])
    expect(judge({ ...fits, bpm: 75 })).toEqual(['tempo'])
  })

  it('lets a measured tempo that is half, double, 3:2, 2:3, 4:3 or 3:4 of the brief pass', () => {
    for (const bpm of [168, 42, 56, 126, 112.5, 63]) {
      expect(judge({ ...fits, bpm })).toEqual([])
    }
    expect(judge({ ...fits, bpm: 168 * 1.1 })).toEqual(['tempo'])
  })

  it('marks a key outside the brief and its neighbours', () => {
    expect(judge({ ...fits, key: 'C# major' })).toEqual(['key'])
    expect(judge({ ...fits, key: 'F major' })).toEqual(['key'])
    expect(judge({ ...fits, key: 'E major' })).toEqual(['key'])
  })

  it('passes the seven neighbours of a major brief', () => {
    for (const key of [
      'D major',
      'B minor',
      'A major',
      'F# minor',
      'G major',
      'E minor',
      'D minor',
    ]) {
      expect(judge({ ...fits, key })).toEqual([])
    }
  })

  it('passes the seven neighbours of a minor brief', () => {
    const brief = { ...fits.brief, key: 'A minor' }
    for (const key of [
      'A minor',
      'C major',
      'E minor',
      'G major',
      'D minor',
      'F major',
      'A major',
    ]) {
      expect(judge({ ...fits, key, brief })).toEqual([])
    }
    expect(judge({ ...fits, key: 'B major', brief })).toEqual(['key'])
  })

  it('takes the same key spelled another way as the same', () => {
    expect(judge({ ...fits, key: 'D major', brief: { ...fits.brief, key: 'd major' } })).toEqual([])
    expect(judge({ ...fits, key: 'A♯ major', brief: { ...fits.brief, key: 'Bb major' } })).toEqual(
      [],
    )
  })

  it('never marks tempo or key when the brief has none', () => {
    const open = { ...fits.brief, bpm: null, key: null }
    expect(judge({ ...fits, bpm: 200, key: 'F# minor', brief: open })).toEqual([])
  })

  it('marks a voice, an early end, clipping and a rough seam, in that order', () => {
    expect(
      judge({ ...fits, voice: true, endsAt: 52, clipShare: 0.01, seamDb: 12, bpm: 100 }),
    ).toEqual(['tempo', 'voice', 'ends', 'clips', 'seam'])
  })

  it('lets a loop end up to a tenth short, and a stinger up to 60% short', () => {
    expect(judge({ ...fits, endsAt: 82 })).toEqual([])
    expect(judge({ ...fits, endsAt: 80 })).toEqual(['ends'])
    const stinger = {
      ...fits,
      seamDb: null,
      brief: { ...fits.brief, kind: 'stinger' as const, seconds: 8 },
    }
    expect(judge({ ...stinger, endsAt: 4 })).toEqual([])
    expect(judge({ ...stinger, endsAt: 2 })).toEqual(['ends'])
  })

  it('has no seam for a stinger', () => {
    const stinger = { ...fits, seamDb: 20, brief: { ...fits.brief, kind: 'stinger' as const } }
    expect(judge({ ...stinger, endsAt: 90 })).toEqual([])
  })
})

describe('factsLine', () => {
  it('says everything measured for a take that fits', () => {
    expect(factsLine(fits)).toBe(
      '85 bpm · D major · no voice · full length · no clipping · smooth seam',
    )
  })

  it('writes each miss against the brief', () => {
    expect(
      factsLine({
        ...fits,
        bpm: 100,
        key: 'F major',
        voice: true,
        endsAt: 52,
        clipShare: 0.01,
        seamDb: 12,
        brief: { ...fits.brief, bpm: 84 },
      }),
    ).toBe(
      '100 bpm, brief 84 · F major, brief D major · a voice · ends at 0:52 of 1:30 · clips · rough seam',
    )
  })

  it('shows tempo and key without a brief against them, and no seam for a stinger', () => {
    const open = { ...fits.brief, bpm: null, key: null, kind: 'stinger' as const, seconds: 8 }
    expect(factsLine({ ...fits, endsAt: 7, seamDb: null, brief: open })).toBe(
      '85 bpm · D major · no voice · full length · no clipping',
    )
  })

  it('leaves out a tempo or key that could not be told', () => {
    expect(factsLine({ ...fits, bpm: null, key: null })).toBe(
      'no voice · full length · no clipping · smooth seam',
    )
  })
})

describe('measureView', () => {
  it('has a chip per mark, with the measured value, and none once waved', () => {
    const bad = {
      ...fits,
      bpm: 100,
      key: 'F major',
      voice: true,
      endsAt: 52,
      clipShare: 0.01,
      seamDb: 12,
    }
    const view = measureView({ measure: bad, waved: false })
    expect(view).toMatchObject({
      state: 'measured',
      chips: ['100 bpm', 'F major', 'voice', 'ends 0:52', 'clips', 'rough seam'],
      fit: 6,
      waved: false,
    })
    expect(measureView({ measure: bad, waved: true })).toMatchObject({
      chips: [],
      fit: 0,
      waved: true,
    })
  })

  it('marks the tempo only when the key misses too', () => {
    const slow = { ...fits, bpm: 100, brief: { ...fits.brief, bpm: 84 } }
    const view = (change: Partial<typeof slow>) =>
      measureView({ measure: { ...slow, ...change }, waved: false })
    expect(view({})).toMatchObject({ chips: [], fit: 0, marked: false })
    expect(view({ key: null })).toMatchObject({ chips: [], fit: 0, marked: false })
    expect(view({ brief: { ...slow.brief, key: null } })).toMatchObject({ chips: [], fit: 0 })
    expect(view({ voice: true })).toMatchObject({ chips: ['voice'], fit: 1, marked: true })
    expect(view({ key: 'F major' })).toMatchObject({ chips: ['100 bpm', 'F major'], fit: 2 })
    expect(view({})).toHaveProperty('facts', expect.stringContaining('100 bpm, brief 84 · '))
  })

  it('reads a waved take with nothing marked as not waved', () => {
    const slow = { ...fits, bpm: 100, brief: { ...fits.brief, bpm: 84 } }
    expect(measureView({ measure: slow, waved: true })).toMatchObject({
      waved: false,
      marked: false,
    })
  })

  it('shows the standing of a take with no result', () => {
    expect(measureView({ standing: 'waiting' })).toEqual({ state: 'waiting' })
    expect(measureView({ standing: 'measuring' })).toEqual({ state: 'measuring' })
    expect(measureView({ standing: { failed: 'it broke.' } })).toEqual({
      state: 'failed',
      message: 'it broke.',
    })
  })
})

describe('measureFailedLine', () => {
  it('is one plain sentence', () => {
    expect(measureFailedLine('the measuring tool stopped with exit code 1')).toBe(
      'This take couldn’t be measured: the measuring tool stopped with exit code 1.',
    )
    expect(measureFailedLine('it broke.')).toBe('This take couldn’t be measured: it broke.')
  })
})

describe('bestFitOrder', () => {
  const m = (n: number, fit: number) => ({ n, measure: { state: 'measured' as const, fit } })
  it('puts the fewest marks first, ties by number, unmeasured after', () => {
    const takes = [
      { n: 1, measure: { state: 'waiting' as const } },
      m(2, 2),
      m(3, 0),
      { n: 4, measure: { state: 'failed' as const } },
      m(5, 0),
      { n: 6 },
    ]
    expect(bestFitOrder(takes as never).map((t) => t.n)).toEqual([3, 5, 2, 1, 4, 6])
  })
})

describe('measureWav', () => {
  const tone = (t: number) => 8000 * Math.sin(2 * Math.PI * 220 * t)

  it('finds where the last sound ends', () => {
    const w = wav(10, (t) => (t < 6 ? tone(t) : 0))
    expect(measureWav(w, { kind: 'stinger', blendSeconds: 4 }).endsAt).toBeCloseTo(6, 1)
  })

  it('counts the samples at full scale', () => {
    const w = wav(2, (t) => (t < 0.1 ? 32767 : 1000 * Math.sin(t * 100)))
    expect(measureWav(w, { kind: 'stinger', blendSeconds: 4 }).clipShare).toBeCloseTo(0.05, 2)
  })

  it('measures no seam for a stinger, and a smooth one for steady music', () => {
    const w = wav(12, tone)
    expect(measureWav(w, { kind: 'stinger', blendSeconds: 4 }).seamDb).toBeNull()
    expect(Math.abs(measureWav(w, { kind: 'loop', blendSeconds: 4 }).seamDb!)).toBeLessThan(3)
  })

  it('finds a rough seam whose blend is far quieter than what leads into it', () => {
    const w = wav(12, (t) => tone(t) * (t < 8 ? 1 : 0.05))
    expect(measureWav(w, { kind: 'loop', blendSeconds: 4 }).seamDb!).toBeLessThan(-6)
  })

  it('takes a quiet opening for no seam: the blend is at the end', () => {
    const w = wav(12, (t) => tone(t) * (t < 4 ? 0.05 : 1))
    expect(Math.abs(measureWav(w, { kind: 'loop', blendSeconds: 4 }).seamDb!)).toBeLessThan(3)
  })
})

describe('arcDbOf', () => {
  /** A tone whose amplitude at second `t` is `amplitude(t)`. */
  const tone = (amplitude: (t: number) => number) =>
    wav(40, (t) => amplitude(t) * Math.sin(2 * Math.PI * 440 * t))

  it('says how much louder the last quarter of a rising take is than the first', () => {
    const rising = tone((t) => (t < 10 ? 2000 : t < 30 ? 4000 : 8000))
    expect(arcDbOf(rising)).toBeCloseTo(12.04, 1)
    expect(measureWav(rising, { kind: 'loop', blendSeconds: 4 }).arcDb).toBeCloseTo(12.04, 1)
  })

  it('is negative for a take that ends quieter', () => {
    expect(arcDbOf(tone((t) => (t < 10 ? 8000 : 2000)))).toBeCloseTo(-12.04, 1)
  })

  it('is nothing to speak of for a flat take, or a silent one', () => {
    expect(arcDbOf(tone(() => 8000))).toBeCloseTo(0, 1)
    expect(arcDbOf(tone(() => 0))).toBe(0)
  })

  it('compares the ends only, however the middle goes', () => {
    expect(arcDbOf(tone((t) => (t >= 10 && t < 30 ? 30000 : 8000)))).toBeCloseTo(0, 1)
  })

  it('reads all channels together, in whole frames', () => {
    // Five stereo frames: a quarter is one whole frame, both channels of it.
    const data = new Int16Array([1000, 0, 0, 0, 0, 0, 0, 0, 0, 2000])
    const stereo = { format: { ...FORMAT, channels: 2 }, data: new Uint8Array(data.buffer) }
    expect(arcDbOf(stereo)).toBeCloseTo(6.02, 1)
  })

  it('has no figure for a stinger, or a take too short to have quarters', () => {
    const flat = tone(() => 8000)
    expect(measureWav(flat, { kind: 'stinger', blendSeconds: 4 }).arcDb).toBeNull()
    expect(arcDbOf(wav(3 / 8000, () => 8000))).toBeNull()
  })
})

describe('a loop that ends louder or quieter than it starts', () => {
  const louder: Measure = { ...fits, arcDb: 12.4 }

  it('is marked beyond 6 dB either way, and not at 6', () => {
    expect(judge({ ...fits, arcDb: 6 })).toEqual([])
    expect(judge({ ...fits, arcDb: -6 })).toEqual([])
    expect(judge({ ...fits, arcDb: 6.1 })).toEqual(['arc'])
    expect(judge({ ...fits, arcDb: -6.1 })).toEqual(['arc'])
  })

  it('comes last, after the seam, and counts as one mark', () => {
    expect(judge({ ...louder, seamDb: 9 })).toEqual(['seam', 'arc'])
    expect(measureView({ measure: { ...louder, seamDb: 9 }, waved: false })).toMatchObject({
      chips: ['rough seam', 'ends louder'],
      fit: 2,
    })
  })

  it('says which way, and by how many whole decibels, on the facts line', () => {
    const lead = '85 bpm · D major · no voice · full length · no clipping · smooth seam · '
    expect(factsLine(louder)).toBe(`${lead}ends 12 dB louder than it starts`)
    expect(factsLine({ ...fits, arcDb: -10.6 })).toBe(`${lead}ends 11 dB quieter than it starts`)
    expect(factsLine({ ...fits, arcDb: 1.8 })).toBe(`${lead}even loudness`)
    expect(measureView({ measure: { ...fits, arcDb: -10.6 }, waved: false })).toMatchObject({
      chips: ['ends quieter'],
    })
  })

  it('keeps its line when waved away', () => {
    expect(measureView({ measure: louder, waved: true })).toMatchObject({
      chips: [],
      fit: 0,
      waved: true,
      facts: expect.stringContaining('ends 12 dB louder than it starts'),
    })
  })

  it('says nothing for a stinger, or a loop with no figure yet', () => {
    const stinger: Measure = {
      ...fits,
      seamDb: null,
      arcDb: null,
      brief: { ...fits.brief, kind: 'stinger' },
    }
    expect(factsLine(stinger)).not.toContain('loudness')
    expect(factsLine(fits)).toEndWith('smooth seam')
  })
})
