import { z } from 'zod'
import { readWav, type Wav } from './wav'
import { LOCAL_MODELS } from './localModels'

/** The classifier that hears a voice: the Audio Spectrogram Transformer on AudioSet (BSD-3-Clause). */
export const METER_REPO = LOCAL_MODELS.meter.repo

/** The command that downloads the classifier, once. */
export const METER_DOWNLOAD = `uvx --from huggingface_hub hf download ${METER_REPO}`

/** A tempo further than this share from the brief's, after folding, is a miss. */
export const TEMPO_TOLERANCE = 0.08

/**
 * The tempo finder lands on twice the tempo, or on 3:2 or 4:3 of it, far more often than on the
 * brief's (as-06a3.1): a measured tempo times any of these within the tolerance of the brief's fits.
 */
export const TEMPO_FOLDS = [1, 1 / 2, 2, 3 / 2, 2 / 3, 4 / 3, 3 / 4]

/** A loop that ends before this share of its asked length is a miss. */
export const LOOP_FULL_SHARE = 0.9

/** A stinger's sound is short by nature: it is a miss only when it ends before this share of the asked length. */
export const STINGER_FULL_SHARE = 0.4

/** Clipping: this share of the samples at full scale is a miss. */
export const CLIP_SHARE = 0.001

/** A seam whose two crossfaded parts differ by more than this many decibels is rough. */
export const SEAM_DB = 6

/** A loop whose last quarter differs from its first by more than this many decibels is marked. */
export const ARC_DB = 6

/** A sample at or beyond this (of 32768) counts as clipped. */
const FULL_SCALE = 32700

/** Samples below this (of 32768) count as silence when the end of the sound is looked for. */
const SILENCE = 300

/** What the take was made from, as far as measuring reads it. */
export const MeasureBriefSchema = z.object({
  bpm: z.number().nullable(),
  key: z.string().nullable(),
  seconds: z.number(),
  kind: z.enum(['loop', 'stinger']),
})

/** What a take was measured against. */
export type MeasureBrief = z.infer<typeof MeasureBriefSchema>

/**
 * What was measured of a take, kept with it. The raw figures are kept, not the verdicts, so where
 * "clearly misses" lies can move without measuring again. `bpm` and `key` are null when the tool
 * could not tell; `seamDb` is null for a stinger.
 */
export const MeasureSchema = z.object({
  bpm: z.number().nullable(),
  key: z.string().nullable(),
  voice: z.boolean(),
  /** Where the last sound ends, in seconds. */
  endsAt: z.number(),
  /** The share of samples at full scale, 0 to 1. */
  clipShare: z.number(),
  /** How much louder a loop's last seconds (the crossfade) are than those before them, in decibels. */
  seamDb: z.number().nullable(),
  /**
   * How much louder a loop's last quarter is than its first, in decibels (`arcDbOf`); null for a
   * stinger, absent on a take measured before this was.
   */
  arcDb: z.number().nullable().optional(),
  brief: MeasureBriefSchema,
})

/** What was measured of a take. */
export type Measure = z.infer<typeof MeasureSchema>

/** A kind of miss, in the order chips and the facts line list them. */
export type Miss = 'tempo' | 'key' | 'voice' | 'ends' | 'clips' | 'seam' | 'arc'

const NAMES: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }

/** A key as a tonic (0 to 11) and a mode, or null for words that are no key. */
export function parseKey(text: string): { tonic: number; mode: 'major' | 'minor' } | null {
  const m = /^\s*([A-Ga-g])([#♯b♭]?)\s*(major|minor|maj|min|m)?\s*$/.exec(text)
  if (!m) return null
  const shift = m[2] === '#' || m[2] === '♯' ? 1 : m[2] === 'b' || m[2] === '♭' ? -1 : 0
  const tonic = (NAMES[m[1]!.toUpperCase()]! + shift + 12) % 12
  const word = (m[3] ?? '').toLowerCase()
  const minor = word === 'minor' || word === 'min' || word === 'm'
  // A lower-case bare letter is no mode word: "a" alone stays major.
  return { tonic, mode: minor ? 'minor' : 'major' }
}

const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']

/** A key as the facts line writes it: "D major". */
export function keyName(tonic: number, mode: 'major' | 'minor'): string {
  return `${SHARP_NAMES[tonic]} ${mode}`
}

/** Seconds as the page writes them: 0:52, 1:30. */
export function clock(seconds: number): string {
  const total = Math.round(seconds)
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

/** Whether a measured tempo, folded by any of `TEMPO_FOLDS`, is within the tolerance of the brief's. */
function tempoFits(measured: number, asked: number): boolean {
  return TEMPO_FOLDS.some((fold) => Math.abs(measured * fold - asked) / asked <= TEMPO_TOLERANCE)
}

/**
 * Whether a heard key is the asked one or a neighbour of it: the same tonic in the other mode, and
 * the key a fifth up and a fifth down, each with its relative key (7 of 24 keys). The finder's
 * guess from a whole mix is often off in mode or by a fifth (as-06a3.1).
 */
function keyFits(
  heard: { tonic: number; mode: 'major' | 'minor' },
  asked: { tonic: number; mode: 'major' | 'minor' },
): boolean {
  // In major terms: a minor key counts as its relative major (three semitones up).
  const major = (k: { tonic: number; mode: 'major' | 'minor' }) =>
    k.mode === 'major' ? k.tonic : (k.tonic + 3) % 12
  if (heard.mode !== asked.mode && heard.tonic === asked.tonic) return true
  return [0, 7, 5].includes((major(heard) - major(asked) + 12) % 12)
}

/**
 * What differs from its own brief in a measure, in the order tempo, key, voice, ends, clips, seam, arc:
 * what the facts line writes against the brief. `marksOf` says which of them mark the take.
 */
export function judge(measure: Measure): Miss[] {
  const { brief } = measure
  const misses: Miss[] = []
  if (
    measure.bpm !== null &&
    brief.bpm !== null &&
    brief.bpm > 0 &&
    !tempoFits(measure.bpm, brief.bpm)
  ) {
    misses.push('tempo')
  }
  const heard = measure.key === null ? null : parseKey(measure.key)
  const asked = brief.key === null ? null : parseKey(brief.key)
  if (heard && asked && !keyFits(heard, asked)) {
    misses.push('key')
  }
  if (measure.voice) misses.push('voice')
  const share = brief.kind === 'loop' ? LOOP_FULL_SHARE : STINGER_FULL_SHARE
  if (measure.endsAt < brief.seconds * share) misses.push('ends')
  if (measure.clipShare >= CLIP_SHARE) misses.push('clips')
  if (brief.kind === 'loop' && measure.seamDb !== null && Math.abs(measure.seamDb) > SEAM_DB) {
    misses.push('seam')
  }
  if (brief.kind === 'loop' && Math.abs(measure.arcDb ?? 0) > ARC_DB) misses.push('arc')
  return misses
}

/**
 * The misses that mark a take: those of `judge`, but the tempo only when the key misses too. A
 * tempo miss on its own did not tell a bad take from a good one (as-lr5r).
 */
function marksOf(measure: Measure): Miss[] {
  const misses = judge(measure)
  return misses.includes('key') ? misses : misses.filter((miss) => miss !== 'tempo')
}

/** The measured tempo as a page writes it. */
const bpmWords = (measure: Measure) => `${Math.round(measure.bpm!)} bpm`

/** The measured key as a page writes it (normalised, so "Bb" and "A#" read alike). */
function keyWords(measure: Measure): string {
  const key = measure.key === null ? null : parseKey(measure.key)
  return key ? keyName(key.tonic, key.mode) : measure.key!
}

/** The faint line saying everything measured, every miss of `judge` written against the brief. */
export function factsLine(measure: Measure): string {
  const misses = new Set(judge(measure))
  const { brief } = measure
  const parts: string[] = []
  if (measure.bpm !== null) {
    parts.push(misses.has('tempo') ? `${bpmWords(measure)}, brief ${brief.bpm}` : bpmWords(measure))
  }
  if (measure.key !== null) {
    parts.push(misses.has('key') ? `${keyWords(measure)}, brief ${brief.key}` : keyWords(measure))
  }
  parts.push(misses.has('voice') ? 'a voice' : 'no voice')
  parts.push(
    misses.has('ends')
      ? `ends at ${clock(measure.endsAt)} of ${clock(brief.seconds)}`
      : 'full length',
  )
  parts.push(misses.has('clips') ? 'clips' : 'no clipping')
  if (brief.kind === 'loop' && measure.seamDb !== null) {
    parts.push(misses.has('seam') ? 'rough seam' : 'smooth seam')
  }
  if (brief.kind === 'loop' && typeof measure.arcDb === 'number') {
    const change = `${Math.round(Math.abs(measure.arcDb))} dB ${howItEnds(measure.arcDb)}`
    parts.push(misses.has('arc') ? `ends ${change} than it starts` : 'even loudness')
  }
  return parts.join(' · ')
}

/** Which way a loop's last quarter differs from its first. */
const howItEnds = (arcDb: number) => (arcDb > 0 ? 'louder' : 'quieter')

/** The chip for a miss: the measured value where there is one. */
function chipOf(miss: Miss, measure: Measure): string {
  switch (miss) {
    case 'tempo':
      return bpmWords(measure)
    case 'key':
      return keyWords(measure)
    case 'voice':
      return 'voice'
    case 'ends':
      return `ends ${clock(measure.endsAt)}`
    case 'clips':
      return 'clips'
    case 'seam':
      return 'rough seam'
    case 'arc':
      return `ends ${howItEnds(measure.arcDb!)}`
  }
}

/** Where a take's measuring stands while it has no result stored. */
export type MeasureStanding = 'waiting' | 'measuring' | { failed: string }

/** A take's measuring as its view says it. */
export type MeasureView =
  | { state: 'waiting' }
  | { state: 'measuring' }
  | { state: 'failed'; message: string }
  | {
      state: 'measured'
      /** One per mark, none once waved away. */
      chips: string[]
      /** The facts line. */
      facts: string
      /** The marks that count for ordering: none once waved away. */
      fit: number
      /** Whether marks were waved away: false when there is none left to bring back. */
      waved: boolean
      /** Whether there is anything to wave away. */
      marked: boolean
    }

/** A take's measuring from what is stored (`measure`, `waved`) or, with none, where it stands. */
export function measureView(
  take: { measure: Measure; waved: boolean } | { measure?: undefined; standing: MeasureStanding },
): MeasureView {
  if (take.measure) {
    const marks = marksOf(take.measure)
    const chips = take.waved ? [] : marks.map((miss) => chipOf(miss, take.measure))
    return {
      state: 'measured',
      chips,
      facts: factsLine(take.measure),
      fit: chips.length,
      waved: take.waved && marks.length > 0,
      marked: marks.length > 0,
    }
  }
  const { standing } = take
  if (standing === 'waiting') return { state: 'waiting' }
  if (standing === 'measuring') return { state: 'measuring' }
  return { state: 'failed', message: standing.failed }
}

/** The red sentence for a measuring that failed for `reason`. */
export function measureFailedLine(reason: string): string {
  return `This take couldn’t be measured: ${reason.trim().replace(/\.+$/, '')}.`
}

/** The amber line at the top of Takes while the measuring tools are not on this computer. */
export const MEASURE_TOOLS_MISSING_LINE =
  'Takes aren’t measured against the brief: the measuring tools aren’t on this computer. Setup says how to get them.'

/**
 * Takes with the fewest marks first, ties by number; takes not yet measured or that could not be
 * come after the measured ones, by number.
 */
export function bestFitOrder<T extends { n: number; measure?: MeasureView }>(takes: T[]): T[] {
  const fit = (t: T) => (t.measure?.state === 'measured' ? t.measure.fit : null)
  return [...takes].sort((a, b) => {
    const fa = fit(a)
    const fb = fit(b)
    if (fa === null && fb === null) return a.n - b.n
    if (fa === null) return 1
    if (fb === null) return -1
    return fa - fb || a.n - b.n
  })
}

/** The samples of a 16-bit WAV, channels interleaved. */
function samplesOf(wav: Wav): Int16Array {
  const { data } = wav
  return new Int16Array(
    data.buffer.slice(data.byteOffset, data.byteOffset + data.length - (data.length % 2)),
  )
}

/** The root-mean-square of `samples` from `from` to `to`. */
function rms(samples: Int16Array, from: number, to: number): number {
  let sum = 0
  for (let i = from; i < to; i++) sum += samples[i]! * samples[i]!
  return Math.sqrt(sum / Math.max(1, to - from))
}

/** How much louder `loud` is than `quiet`, both RMS, in decibels within ±60; 0 for two silences. */
function decibels(loud: number, quiet: number): number {
  if (loud === 0 && quiet === 0) return 0
  return Math.max(-60, Math.min(60, 20 * Math.log10(Math.max(loud, 1) / Math.max(quiet, 1))))
}

/**
 * How much louder the last quarter of a loop as shaped is than its first quarter, all channels
 * together, in decibels: the jump heard each time it comes round after building or falling. Null
 * for a sound too short to have quarters.
 */
export function arcDbOf(wav: Wav): number | null {
  if (wav.format.bitsPerSample !== 16) throw new Error('only 16-bit audio can be measured')
  const samples = samplesOf(wav)
  const { channels } = wav.format
  const quarter = Math.floor(samples.length / channels / 4) * channels
  if (!quarter) return null
  return decibels(rms(samples, samples.length - quarter, samples.length), rms(samples, 0, quarter))
}

/**
 * What can be told of a take from its sound alone, with no library: where the last sound ends, the
 * share of clipped samples and, for a loop, how it ends against how it starts (`arcDbOf`) and how
 * much louder its last `blendSeconds` are than the `blendSeconds` before them. The stored loop ends
 * with the take running on crossfaded into what
 * leads up to its start, so a blend that is far louder or quieter than what runs into it (a tail
 * that faded out, or went quiet) is a seam the ear catches as the loop comes round. A loop shorter
 * than twice that has no seam figure.
 */
export function measureWav(
  wav: Wav,
  { kind, blendSeconds }: { kind: 'loop' | 'stinger'; blendSeconds: number },
): { endsAt: number; clipShare: number; seamDb: number | null; arcDb: number | null } {
  if (wav.format.bitsPerSample !== 16) throw new Error('only 16-bit audio can be measured')
  const { channels, sampleRate } = wav.format
  const samples = samplesOf(wav)
  let last = -1
  let clipped = 0
  for (let i = 0; i < samples.length; i++) {
    const v = Math.abs(samples[i]!)
    if (v >= FULL_SCALE) clipped++
    if (v > SILENCE) last = i
  }
  const endsAt = last < 0 ? 0 : (Math.floor(last / channels) + 1) / sampleRate
  let seamDb: number | null = null
  const blend = Math.round(blendSeconds * sampleRate) * channels
  if (kind === 'loop' && samples.length >= 2 * blend) {
    const mixed = rms(samples, samples.length - blend, samples.length)
    const runIn = rms(samples, samples.length - 2 * blend, samples.length - blend)
    seamDb = decibels(mixed, runIn)
  }
  return {
    endsAt,
    clipShare: samples.length ? clipped / samples.length : 0,
    seamDb,
    arcDb: kind === 'loop' ? arcDbOf(wav) : null,
  }
}

/** `measureWav` on the bytes of a WAV file. */
export function measureWavBytes(
  bytes: Uint8Array,
  asked: { kind: 'loop' | 'stinger'; blendSeconds: number },
): ReturnType<typeof measureWav> {
  return measureWav(readWav(bytes), asked)
}
