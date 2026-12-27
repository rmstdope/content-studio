import { TEMPO_FOLDS } from './musicMeasure'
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

/** The share of the onsets' energy the beat's autocorrelation must hold for the beat to count as steady. */
const STEADY = 0.3

/** How alike the blend's onsets and the start's must be for a cut to count as aligned. */
const SEAM_MATCH = 0.3

/** Steps either side a rise is smeared over. */
const SMEAR = 3

/** The least a take's rises must be, as a share of its level, for it to have a beat. */
const MIN_RISE = 0.05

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

/** How alike `a[0..length)` and `a[lag..lag+length)` are, -1 to 1. */
function match(a: Float64Array, lag: number, length: number): number {
  let both = 0
  let head = 0
  let tail = 0
  for (let i = 0; i < length; i++) {
    const x = a[i]!
    const y = a[lag + i]!
    both += x * y
    head += x * x
    tail += y * y
  }
  return head > 0 && tail > 0 ? both / Math.sqrt(head * tail) : 0
}

/** The lag, in steps, of the take's beat; null when none is steady. `bpm` only chooses among near-equal peaks. */
function beatLag(flux: Float64Array, bpm: number | null): number | null {
  const minLag = Math.max(1, Math.floor(60 / MAX_BPM / HOP_SECONDS))
  const maxLag = Math.ceil(60 / MIN_BPM / HOP_SECONDS)
  if (flux.length < maxLag * 4) return null
  const energy = flux.reduce((sum, v) => sum + v * v, 0) / flux.length
  if (energy <= 0) return null
  const score: number[] = []
  for (let lag = 0; lag <= maxLag + 1; lag++) {
    let sum = 0
    for (let i = 0; i + lag < flux.length; i++) sum += flux[i]! * flux[i + lag]!
    score[lag] = sum / (flux.length - lag) / energy
  }
  const peaks: number[] = []
  for (let lag = minLag; lag <= maxLag; lag++) {
    if (score[lag]! >= score[lag - 1]! && score[lag]! >= score[lag + 1]!) peaks.push(lag)
  }
  const best = Math.max(...peaks.map((lag) => score[lag]!), 0)
  if (best < STEADY) return null
  const near = peaks.filter((lag) => score[lag]! >= best * NEAR_BEST)
  if (bpm === null || bpm <= 0) return near[0]!
  const off = (lag: number) =>
    Math.min(...TEMPO_FOLDS.map((fold) => Math.abs(((60 / (lag * HOP_SECONDS)) * fold) / bpm - 1)))
  return near.reduce((a, b) => (off(b) < off(a) ? b : a))
}

/**
 * The length, in frames, to make a loop of `seconds` so that the `blendSeconds` of the take after
 * it line up bar for bar with the first ones of the audio given, which `shapeLoop` crossfades them into:
 * found from the take's own beat (`bpm`, the brief's, only helps choose between a beat and its
 * doubles), within half a bar of the asked length. Null when the take has no steady beat, or is
 * too short for the cut and its blend: it is cut as asked then.
 */
export function alignedLoopCut(
  wav: Wav,
  seconds: number,
  blendSeconds: number,
  bpm: number | null,
): number | null {
  const { sampleRate } = wav.format
  const hop = Math.max(1, Math.round(sampleRate * HOP_SECONDS))
  const flux = onsets(envelope(wav, hop))
  const lag = beatLag(flux, bpm)
  if (lag === null) return null
  const bar = lag * BEATS_PER_BAR
  const asked = Math.round((seconds * sampleRate) / hop)
  const blend = Math.round((blendSeconds * sampleRate) / hop)
  let bestCut = -1
  let bestScore = SEAM_MATCH
  for (
    let cut = Math.max(1, asked - Math.floor(bar / 2));
    cut <= asked + Math.floor(bar / 2);
    cut++
  ) {
    if (cut + blend > flux.length) break
    const score = match(flux, cut, blend)
    if (score > bestScore + 1e-9) {
      bestScore = score
      bestCut = cut
    }
  }
  return bestCut < 0 ? null : bestCut * hop
}
