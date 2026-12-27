import { TEMPO_FOLDS, TEMPO_TOLERANCE } from './musicMeasure'
import { loopFrames, nearestUntrimmed } from './loopFrames'
import type { Wav } from './wav'

/** The envelope's step in seconds: the finest the cut can be placed by. */
const HOP_SECONDS = 0.005

/** The slowest and fastest beat looked for, in beats a minute. */
const MIN_BPM = 60
const MAX_BPM = 200

/** Beats in a bar: music is taken to be in 4/4. */
const BEATS_PER_BAR = 4

/** How much of the beat's best match another peak must have to be preferred by the brief's tempo. */
const NEAR_BEST = 0.9

/** The share of the beat's best match a peak at the brief's own tempo needs to be the beat. */
const BRIEF_SHARE = 0.6

/** The share of the onsets' energy the beat's autocorrelation must hold for the beat to count as steady. */
const STEADY = 0.3

/** Steps either side a rise is smeared over. */
const SMEAR = 3

/** The least a take's rises must be, as a share of its level, for it to have a beat. */
const MIN_RISE = 0.05

/** The seconds between the starts looked at in a take with no steady beat. */
const FREE_START_SECONDS = 0.1

/** The decibels a whole mismatch of the two blended stretches' onsets counts as. */
const ONSET_DB = 9

/** Windows whose scores are this many decibels apart or less are as good as each other. */
const TIE_DB = 0.1

/** How far below the take's own level, in decibels, a loop's opening still counts as at it. */
const BODY_SLACK_DB = 2

/** What a decibel the blend is off what runs into it counts for against one between the stretches. */
const SEAM_WEIGHT = 2

/** The windows, best by their step levels, whose blend is then worked out sample by sample. */
const EXACT_WINDOWS = 100

/** The mean absolute sample of all channels, per step: how loud each step is. */
function envelope(wav: Wav, hop: number): Float64Array {
  const { channels } = wav.format
  const data = wav.data
  const samples = new Int16Array(
    data.buffer.slice(data.byteOffset, data.byteOffset + data.length - (data.length % 2)),
  )
  const steps = Math.floor(samples.length / channels / hop)
  const out = new Float64Array(steps)
  for (let step = 0; step < steps; step++) {
    let sum = 0
    for (let at = step * hop * channels; at < (step + 1) * hop * channels; at++)
      sum += Math.abs(samples[at]!)
    out[step] = sum / (hop * channels)
  }
  return out
}

/** Where the sound rises, step by step, with its mean taken off. */
function onsets(envelope: Float64Array): Float64Array {
  const flux = new Float64Array(envelope.length)
  for (let i = 1; i < envelope.length; i++) flux[i] = Math.max(0, envelope[i]! - envelope[i - 1]!)
  // A rise is one step wide and a beat rarely falls on the same step twice: smeared over a few.
  const smooth = new Float64Array(flux.length)
  for (let i = 0; i < flux.length; i++) {
    for (let k = -SMEAR; k <= SMEAR; k++) {
      smooth[i] = smooth[i]! + (flux[i + k] ?? 0) * (SMEAR + 1 - Math.abs(k))
    }
  }
  const mean = smooth.reduce((a, b) => a + b, 0) / Math.max(1, smooth.length)
  const rise = Math.sqrt(
    smooth.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, smooth.length),
  )
  const level = envelope.reduce((a, b) => a + b, 0) / Math.max(1, envelope.length)
  // Sound that does not rise and fall by much of its own level has no beat to find.
  if (rise < level * MIN_RISE * (SMEAR + 1) ** 2) return new Float64Array(flux.length)
  return smooth.map((value) => value - mean)
}

/** How alike `a[from..from+length)` and `a[to..to+length)` are, -1 to 1. */
function match(a: Float64Array, from: number, to: number, length: number): number {
  let both = 0
  let head = 0
  let tail = 0
  for (let i = 0; i < length; i++) {
    const x = a[from + i]!
    const y = a[to + i]!
    both += x * y
    head += x * x
    tail += y * y
  }
  return head > 0 && tail > 0 ? both / Math.sqrt(head * tail) : 0
}

/** The mean product of the onsets with themselves `lag` steps on: how well the take repeats there. */
function selfMatch(flux: Float64Array, lag: number): number {
  let sum = 0
  for (let i = 0; i + lag < flux.length; i++) sum += flux[i]! * flux[i + lag]!
  return sum / (flux.length - lag)
}

/** The lag within a few steps of `bar` that the take repeats best at. */
function barPeak(flux: Float64Array, bar: number): number {
  let best = bar
  for (let lag = bar - BEATS_PER_BAR; lag <= bar + BEATS_PER_BAR; lag++)
    if (selfMatch(flux, lag) > selfMatch(flux, best)) best = lag
  return best
}

/**
 * The lag, in steps, of the take's beat; null when none is steady. A steady peak at the brief's own
 * tempo `bpm`, also outside the range looked at, is the beat though another matches better (beats
 * and a half line up often, and a loop cut to their bars stumbles, as-0898), when it matches well
 * enough and either it and that other beat are whole beats of one another or the take repeats at
 * least as well a bar of it on as a bar of the other. Else `bpm` only chooses among near-equal peaks, folded.
 */
function beatLag(flux: Float64Array, bpm: number | null): number | null {
  const minLag = Math.max(1, Math.floor(60 / MAX_BPM / HOP_SECONDS))
  const maxLag = Math.ceil(60 / MIN_BPM / HOP_SECONDS)
  if (flux.length < maxLag * 4) return null
  const energy = flux.reduce((sum, v) => sum + v * v, 0) / flux.length
  if (energy <= 0) return null
  const asked = bpm !== null && bpm > 0 ? 60 / bpm / HOP_SECONDS : null
  const ownFrom = asked === null ? 1 : Math.ceil(asked / (1 + TEMPO_TOLERANCE))
  const ownTo = asked === null ? 0 : Math.floor(asked / (1 - TEMPO_TOLERANCE))
  const score: number[] = []
  for (let lag = 0; lag <= Math.max(maxLag, ownTo) + 1; lag++) {
    score[lag] = selfMatch(flux, lag) / energy
  }
  const peaksIn = (from: number, to: number) => {
    const peaks: number[] = []
    for (let lag = from; lag <= to; lag++) {
      if (score[lag]! >= score[lag - 1]! && score[lag]! >= score[lag + 1]!) peaks.push(lag)
    }
    return peaks
  }
  const strongest = (lags: number[]) => Math.max(...lags.map((lag) => score[lag]!), 0)
  const near = (lags: number[]) => lags.filter((lag) => score[lag]! >= strongest(lags) * NEAR_BEST)
  const peaks = peaksIn(minLag, maxLag)
  const own = peaksIn(ownFrom, ownTo)
  const best = Math.max(strongest(peaks), strongest(own))
  if (best < STEADY) return null
  if (asked === null) return near(peaks)[0]!
  const nearest = (lags: number[], folds: number[]) => {
    const off = (lag: number) =>
      Math.min(...folds.map((fold) => Math.abs((asked / lag) * fold - 1)))
    return lags.reduce((a, b) => (off(b) < off(a) ? b : a))
  }
  const other = peaks.length ? nearest(near(peaks), TEMPO_FOLDS) : null
  if (!own.length || strongest(own) < Math.max(STEADY, best * BRIEF_SHARE)) return other
  const lag = nearest(near(own), [1])
  if (other === null) return lag
  // Whole beats of one another: the bar cannot tell which is the beat, so the brief does.
  const ratio = Math.max(lag, other) / Math.min(lag, other)
  const whole = Math.abs(ratio - Math.round(ratio)) <= TEMPO_TOLERANCE * Math.round(ratio)
  const bar = (beat: number) => selfMatch(flux, barPeak(flux, beat * BEATS_PER_BAR))
  return whole || bar(lag) >= bar(other) ? lag : other
}

/** The mean square of all channels in each step, summed from the start: `sums[b] - sums[a]` is steps a to b. */
function powerSums(
  samples: Int16Array,
  channels: number,
  hop: number,
  steps: number,
): Float64Array {
  const sums = new Float64Array(steps + 1)
  for (let step = 0; step < steps; step++) {
    let sum = 0
    for (let at = step * hop * channels; at < (step + 1) * hop * channels; at++)
      sum += samples[at]! * samples[at]!
    sums[step + 1] = sums[step]! + sum / (hop * channels)
  }
  return sums
}

/** A mean square in decibels; silence is held at a floor. */
const decibelsOf = (power: number) => 10 * Math.log10(Math.max(power, 1))

/**
 * How far, in decibels, the end of the loop is from running into its beginning, told from the step
 * levels, for a loop of `length` steps starting at step `start`: the level difference of the two
 * stretches blended (the `blend` steps before the start and the `blend` steps ending the loop,
 * running on), and, weighted, how much louder or quieter their blend is than what runs into it.
 * A quick guess, which takes the two stretches to add as unrelated sounds do: `blendGap` knows.
 */
function levelGap(sums: Float64Array, start: number, length: number, blend: number): number {
  const coming = start - blend
  const leaving = start + length - blend
  const mean = (from: number) => (sums[from + blend]! - sums[from]!) / blend
  const apart = Math.abs(decibelsOf(mean(coming)) - decibelsOf(mean(leaving)))
  if (length < 2 * blend) return apart
  let mixed = 0
  for (let i = 0; i < blend; i++) {
    const angle = (i / blend) * (Math.PI / 2)
    const out = sums[leaving + i + 1]! - sums[leaving + i]!
    const back = sums[coming + i + 1]! - sums[coming + i]!
    mixed += out * Math.cos(angle) ** 2 + back * Math.sin(angle) ** 2
  }
  const seam = Math.abs(decibelsOf(mixed / blend) - decibelsOf(mean(leaving - blend)))
  return apart + SEAM_WEIGHT * seam
}

/**
 * `levelGap` from the samples, in frames: the blend is mixed as `shapeLoop` mixes it (equal power,
 * held at full scale), so stretches that add up or cancel are told as they will sound.
 */
function blendGap(
  samples: Int16Array,
  channels: number,
  window: LoopWindow,
  blend: number,
): number {
  const coming = (window.start - blend) * channels
  const leaving = (window.start + window.length - blend) * channels
  const size = blend * channels
  const power = (from: number) => {
    let sum = 0
    for (let i = from; i < from + size; i++) sum += samples[i]! * samples[i]!
    return sum / size
  }
  const apart = Math.abs(decibelsOf(power(coming)) - decibelsOf(power(leaving)))
  if (window.length < 2 * blend) return apart
  let mixed = 0
  for (let frame = 0; frame < blend; frame++) {
    const angle = (frame / blend) * (Math.PI / 2)
    const out = Math.cos(angle)
    const back = Math.sin(angle)
    for (let at = frame * channels; at < (frame + 1) * channels; at++) {
      const sample = samples[leaving + at]! * out + samples[coming + at]! * back
      const held = Math.max(-32768, Math.min(32767, sample))
      mixed += held * held
    }
  }
  const seam = Math.abs(decibelsOf(mixed / size) - decibelsOf(power(leaving - size)))
  return apart + SEAM_WEIGHT * seam
}

/** The take's own level in decibels: the median of its stretches of `length` steps. */
function bodyLevel(sums: Float64Array, length: number): number {
  const means: number[] = []
  for (let from = 0; from + length < sums.length; from += Math.max(1, Math.floor(length / 4)))
    means.push((sums[from + length]! - sums[from]!) / length)
  means.sort((a, b) => a - b)
  return decibelsOf(means[Math.floor(means.length / 2)] ?? 0)
}

/** The take's bar in steps, to a fraction of a step: the peak of the onsets' autocorrelation by `bar`. */
function exactBar(flux: Float64Array, bar: number): number {
  const best = barPeak(flux, bar)
  const before = selfMatch(flux, best - 1)
  const at = selfMatch(flux, best)
  const after = selfMatch(flux, best + 1)
  const curve = before - 2 * at + after
  return curve < 0 ? best + Math.max(-0.5, Math.min(0.5, (before - after) / (2 * curve))) : best
}

/** The steps, from `from` to `to`, that the take's bar lines fall on: where its strongest rises are. */
function barLines(flux: Float64Array, bar: number, from: number, to: number): number[] {
  let phase = 0
  let most = -Infinity
  for (let offset = 0; offset < Math.round(bar); offset++) {
    let sum = 0
    for (let at = offset; at < flux.length - 0.5; at += bar) sum += flux[Math.round(at)]!
    if (sum > most + 1e-9) {
      most = sum
      phase = offset
    }
  }
  const lines: number[] = []
  for (let at = phase; Math.round(at) <= to; at += bar) {
    // A line a smear short of the first place is that place's.
    if (Math.round(at) >= from - SMEAR) lines.push(Math.max(from, Math.round(at)))
  }
  return lines
}

/**
 * The lengths in steps, from `from` to `to`, that are a whole number of bars, give or take the
 * smear: a loop a beat off its bars stumbles each time round, though its beats still line up.
 */
function barLengths(bar: number, from: number, to: number): number[] {
  const lengths: number[] = []
  for (let cut = from; cut <= to; cut++)
    if (Math.abs(cut - Math.round(cut / bar) * bar) <= SMEAR) lengths.push(cut)
  return lengths
}

/** A loop's place in its take, in frames. */
export interface LoopWindow {
  start: number
  length: number
}

/**
 * Where in the take to cut a loop of `seconds` whose first `blendSeconds` before its start
 * `shapeLoop` crossfades its end into: the window whose end runs into its beginning with the
 * smallest difference in loudness and beat (`blendGap`, and what the two stretches' onsets are
 * off by). Of windows as good as each other it is the one starting nearest `preferSeconds`, then
 * the one nearest the asked length, then the earliest, so the same take always gives the same loop.
 * A window where the take is at its own level both after the start and before it comes before one
 * where it is not, as in a quiet intro or a breakdown, however well that one matches. With a steady
 * beat (`beatLag`, which the brief's `bpm` guides) the start is on a bar line of the take and the
 * length whole bars within half a bar of the asked one. Without one the length is as asked. Either
 * is a length `loopFrames` keeps. Null when no window fits.
 */
export function loopWindow(
  wav: Wav,
  seconds: number,
  blendSeconds: number,
  bpm: number | null,
  preferSeconds = blendSeconds,
): LoopWindow | null {
  const { sampleRate } = wav.format
  const hop = Math.max(1, Math.round(sampleRate * HOP_SECONDS))
  const levels = envelope(wav, hop)
  const flux = onsets(levels)
  const { channels } = wav.format
  const { data } = wav
  const samples = new Int16Array(
    data.buffer.slice(data.byteOffset, data.byteOffset + data.length - (data.length % 2)),
  )
  const sums = powerSums(samples, channels, hop, levels.length)
  const frames = Math.floor(samples.length / channels)
  const length = Math.round(seconds * sampleRate)
  const blendFrames = Math.min(Math.round(blendSeconds * sampleRate), Math.floor(length / 2))
  const asked = Math.floor(length / hop)
  const blend = Math.max(1, Math.floor(blendFrames / hop))
  const first = Math.ceil(blendFrames / hop)
  const startFrame = (step: number) => Math.max(blendFrames, step * hop)

  const body = bodyLevel(sums, blend) - BODY_SLACK_DB
  /** Whether the take is at its own level both where the loop opens and in what leads up to it. */
  const full = (step: number) =>
    [step - blend, step].every(
      (from) => decibelsOf((sums[from + blend]! - sums[from]!) / blend) >= body,
    )
  /** A place for the loop: `miss` is what its beats are off by, `score` what it is judged by. */
  const windows: (LoopWindow & { miss: number; score: number; full: boolean })[] = []
  const offer = (window: LoopWindow, step: number, cut: number, miss: number) =>
    windows.push({
      ...window,
      miss,
      score: levelGap(sums, step, cut, blend) + miss,
      full: full(step),
    })

  const lag = beatLag(flux, bpm)
  if (lag !== null) {
    const bar = lag * BEATS_PER_BAR
    const half = Math.floor(bar / 2)
    const last = levels.length - (asked - half)
    const exact = exactBar(flux, bar)
    const cuts = barLengths(exact, Math.max(blend, asked - half), asked + half)
    for (const step of barLines(flux, exact, first, last)) {
      for (const cut of cuts) {
        if (startFrame(step) + cut * hop > frames || step + cut > levels.length) break
        const aligned = match(flux, step - blend, step + cut - blend, blend)
        const window = { start: startFrame(step), length: nearestUntrimmed(cut * hop) }
        if (window.start + window.length > frames) break
        offer(window, step, cut, ONSET_DB * (1 - aligned))
      }
    }
  }
  if (!windows.length) {
    const every = Math.max(1, Math.round(FREE_START_SECONDS / HOP_SECONDS))
    for (let step = first; startFrame(step) + length <= frames; step += every) {
      if (step + asked > levels.length) break
      offer({ start: startFrame(step), length: loopFrames(length) }, step, asked, 0)
    }
  }

  const prefer = preferSeconds * sampleRate
  const off = (w: LoopWindow) => Math.abs(w.start - prefer)
  const stretched = (w: LoopWindow) => Math.abs(w.length - length)
  const rough = (score: number) => Math.round(score / TIE_DB)
  // Only the likeliest are judged sample by sample: that is too slow to do for them all.
  const opening = (windows.some((w) => w.full) ? windows.filter((w) => w.full) : windows)
    .sort((x, y) => rough(x.score) - rough(y.score) || off(x) - off(y))
    .slice(0, EXACT_WINDOWS)
    .sort((x, y) => x.start - y.start || x.length - y.length)
  for (const window of opening)
    window.score = blendGap(samples, channels, window, blendFrames) + window.miss
  const least = opening.reduce((low, w) => Math.min(low, w.score), Infinity)
  // Sorting is stable: of equals in both, the earliest and shortest stays first.
  const best = opening
    .filter((w) => w.score <= least + TIE_DB)
    .sort((x, y) => off(x) - off(y) || stretched(x) - stretched(y))[0]
  return best ? { start: best.start, length: best.length } : null
}
