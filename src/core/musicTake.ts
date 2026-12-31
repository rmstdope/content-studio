import { z } from 'zod'
import {
  LOOP_EXTRA_SECONDS,
  LOOP_START_SECONDS,
  MUSIC_MODEL_IDS,
  STINGER_GENERATED_SECONDS,
  generatedSeconds,
  musicModel,
  type MusicModelId,
  type TakeTime,
} from './musicModels'
import { FadesSchema, type Fades } from './fades'
import { StyleWordsSchema } from './musicStyle'
import { CLOSENESS, LikeSchema, type LikeView } from './moreLike'
import { loopFrames } from './loopFrames'
import { loopWindow } from './musicBeat'
import { MeasureSchema, type MeasureView } from './musicMeasure'
import { TrimSchema } from './musicTrim'
import { readWav, writeWav, type Wav } from './wav'
import type { Chosen } from './lockRead'

/** What a take made before models were chosen records, and what the take fingerprint begins with. */
export const MUSIC_MODEL = musicModel('balanced').recipe

export {
  loopFrames,
  LOOP_EXTRA_SECONDS,
  LOOP_START_SECONDS,
  STINGER_GENERATED_SECONDS,
  generatedSeconds,
}

/** The seconds at the end of a loop that are crossfaded into what leads up to its start. */
export const SEAM_SECONDS = 4

/** How long a stinger's ending fades out. */
export const STINGER_FADE_SECONDS = 0.3

/** What is kept after a stinger's last sound before it is cut, in seconds. */
const STINGER_TAIL_SECONDS = 0.15

/** Samples below this (of 32768) count as silence when a stinger's end is looked for. */
const SILENCE = 300

/** The samples of a 16-bit WAV, channels interleaved. */
function samplesOf(wav: Wav): Int16Array {
  if (wav.format.bitsPerSample !== 16) throw new Error('only 16-bit audio can be shaped')
  const { data } = wav
  return new Int16Array(
    data.buffer.slice(data.byteOffset, data.byteOffset + data.length - (data.length % 2)),
  )
}

function wavOf(format: Wav['format'], samples: Int16Array): Wav {
  return { format, data: new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength) }
}

/** A WAV's length in seconds. */
export function wavSeconds(wav: Wav): number {
  const frame = (wav.format.bitsPerSample / 8) * wav.format.channels
  return wav.data.length / frame / wav.format.sampleRate
}

/**
 * A loop of `seconds` from a take generated `LOOP_EXTRA_SECONDS` longer. Its last `blendSeconds`
 * (`SEAM_SECONDS`, at most half a short loop) crossfade (equal power) from the take running on into
 * the stretch just before its start, so the end runs into the beginning without a seam, and it
 * opens on the take's own material: nothing of a later part is blended over its opening, which a
 * cold start would play first. Where the two sum past full scale the blend is held at it. Given the
 * brief's tempo `bpm` (a hint, not the truth), or null for none (music), the start and length are
 * chosen from the take's spare (`loopWindow`, §8.5): where the end and the beginning match best,
 * and of equals the one starting nearest `startSeconds` (a music loop's is `LOOP_START_SECONDS`).
 * Without `bpm` (a sound effect) it starts `startSeconds` into the take and is as long as asked.
 */
export function shapeLoop(
  wav: Wav,
  seconds: number,
  blendSeconds = SEAM_SECONDS,
  bpm?: number | null,
  startSeconds = blendSeconds,
): Wav {
  const { channels, sampleRate } = wav.format
  const samples = samplesOf(wav)
  const window =
    bpm === undefined ? null : loopWindow(wav, seconds, blendSeconds, bpm, startSeconds)
  const cut = loopFrames(window?.length ?? Math.round(seconds * sampleRate))
  // At most half the loop: a longer blend would cover its opening.
  const blend = Math.min(Math.round(blendSeconds * sampleRate), Math.floor(cut / 2))
  const lead = Math.max(0, Math.round((startSeconds - blendSeconds) * sampleRate))
  const start = window?.start ?? lead + blend
  if (samples.length / channels < start + cut) {
    throw new Error(`the take is too short to make a loop of ${seconds} seconds`)
  }
  const out = samples.slice(start * channels, (start + cut) * channels)
  for (let frame = 0; frame < blend; frame++) {
    const angle = (frame / blend) * (Math.PI / 2)
    for (let channel = 0; channel < channels; channel++) {
      const leaving = samples[(start + cut - blend + frame) * channels + channel]!
      const coming = samples[(start - blend + frame) * channels + channel]!
      // Equal power sums to up to 1.4 times either side: held at full scale, since a 16-bit
      // sample past it wraps round to the other sign, a loud crackle.
      const blended = Math.round(leaving * Math.cos(angle) + coming * Math.sin(angle))
      out[(cut - blend + frame) * channels + channel] = Math.max(-32768, Math.min(32767, blended))
    }
  }
  return wavOf(wav.format, out)
}

/**
 * A stinger from a take: cut a moment after its last sound, or at `seconds` if that comes first,
 * with a short fade-out.
 */
export function shapeStinger(wav: Wav, seconds: number): Wav {
  const { channels, sampleRate } = wav.format
  const samples = samplesOf(wav)
  const frames = samples.length / channels
  let last = -1
  for (let frame = frames - 1; frame >= 0 && last < 0; frame--) {
    for (let channel = 0; channel < channels; channel++) {
      if (Math.abs(samples[frame * channels + channel]!) > SILENCE) {
        last = frame
        break
      }
    }
  }
  const sounded = last < 0 ? 0 : last + 1 + Math.round(STINGER_TAIL_SECONDS * sampleRate)
  const length = Math.max(1, Math.min(frames, sounded, Math.round(seconds * sampleRate)))
  const out = samples.slice(0, length * channels)
  const fade = Math.min(length, Math.round(STINGER_FADE_SECONDS * sampleRate))
  for (let k = 0; k < fade; k++) {
    const gain = 1 - (k + 1) / fade
    for (let channel = 0; channel < channels; channel++) {
      const at = (length - fade + k) * channels + channel
      out[at] = Math.round(out[at]! * gain)
    }
  }
  return wavOf(wav.format, out)
}

/**
 * `count` bars for a waveform: the loudest sample of each stretch, 0 to 1, relative to the
 * loudest of the whole take.
 */
export function peaks(wav: Wav, count: number): number[] {
  const samples = samplesOf(wav)
  const bucket = Math.max(1, Math.ceil(samples.length / count))
  const loud: number[] = []
  for (let i = 0; i < count; i++) {
    let max = 0
    for (let at = i * bucket; at < Math.min(samples.length, (i + 1) * bucket); at++) {
      max = Math.max(max, Math.abs(samples[at]!))
    }
    loud.push(max)
  }
  const top = Math.max(...loud)
  return loud.map((value) => (top ? Math.round((value / top) * 1000) / 1000 : 0))
}

/**
 * A loop's seam to listen to, as the game plays it when the loop comes round: its last two
 * `SEAM_SECONDS` (a run-in, then the blend) followed by its first `SEAM_SECONDS`.
 */
export function seamWav(wav: Wav): Wav {
  const { channels, sampleRate, bitsPerSample } = wav.format
  const frame = (bitsPerSample / 8) * channels
  const frames = wav.data.length / frame
  const before = Math.min(frames, 2 * SEAM_SECONDS * sampleRate) * frame
  const after = Math.min(frames, SEAM_SECONDS * sampleRate) * frame
  const data = new Uint8Array(before + after)
  data.set(wav.data.subarray(wav.data.length - before), 0)
  data.set(wav.data.subarray(0, after), before)
  return { format: wav.format, data }
}

/** Shapes a take's WAV file by the kind of track it is for. */
export function shapeTake(
  bytes: Uint8Array,
  kind: 'loop' | 'stinger',
  seconds: number,
  bpm: number | null = null,
): Uint8Array {
  const wav = readWav(bytes)
  return writeWav(
    kind === 'loop'
      ? shapeLoop(wav, seconds, SEAM_SECONDS, bpm, LOOP_START_SECONDS)
      : shapeStinger(wav, seconds),
  )
}

/** Where a moved take came from: the track's title as it was, and the take's number there. */
export const MovedFromSchema = z.object({ title: z.string(), n: z.number().int().positive() })

/** Where a moved take came from. */
export type MovedFrom = z.infer<typeof MovedFromSchema>

/** One take on a track's page. */
export interface TakeView {
  n: number
  /** The file name to ask for under the track's takes. */
  file: string
  seconds: number
  /** The seed the take was made from; absent when its model takes none. */
  seed?: number
  /** The waveform's bars, 0 to 1. */
  peaks: number[]
  /** Made from a brief, length, tempo, key or style the track no longer has. */
  earlier: boolean
  /** With `earlier`: the style changed, alone or with the rest; absent when only the rest did. */
  earlierOf?: 'style' | 'both'
  /** The music model that made it, as a line: "Balanced · XL turbo · 4B". */
  model: string
  /** That model's id; absent for one the studio does not know. */
  modelId?: MusicModelId
  /** The track it was moved from and its number there; absent on a take made for this track. */
  movedFrom?: MovedFrom
  /** The take it was made from, for one made by More like this. */
  like?: LikeView
  /** The fades saved with a stinger take; absent when it has none. */
  fades?: Fades
  /** A stinger take trimmed: what is cut from each end, and the length that is left. */
  trim?: { start: number; end: number; seconds: number }
  /**
   * A stinger take not trimmed: whether it has near-silence to cut, starts and ends on its sound
   * (`nothing`) or has no sound (`silent`). Absent on a loop's take and on a trimmed one.
   */
  trimmable?: 'cut' | 'nothing' | 'silent'
  /** How the take measures against its brief; absent while the measuring tools are not on this computer. */
  measure?: MeasureView
}

/** A take being made or waiting its turn. */
export interface MakingView {
  n: number
  state: 'waiting' | 'making'
  /** Seconds since it began, or since its model was loaded; 0 while it waits or loads. */
  elapsed: number
  /** Being made, but its model has to load first; absent otherwise. */
  loading?: true
  /** The music model it is made with, as a line. */
  model: string
  /** About how long that model takes, in seconds. */
  expected: number
  /** Made with a paid model, which may bill a take stopped while it is being made. */
  paid: boolean
  like?: LikeView
}

/** A take that could not be made, and why. */
export interface FailedView {
  n: number
  message: string
  /** The music model it was asked with, as a line. */
  model: string
  /** That model's id, which Try again makes the take with again. */
  modelId: MusicModelId
  /** Try again waits for the card, which is not found. */
  needsCard?: true
  /** Try again waits for git, which is not found. */
  needsGit?: true
  like?: LikeView
}

/** A track's takes as its page shows them. */
export interface MusicTakesView {
  ok: true
  kind: 'loop' | 'stinger'
  /** Whether takes can be made on this computer, and what is missing if not. */
  generator: { ok: true } | { ok: false; message: string; fix?: string }
  /** The music model the project makes takes with unless a track asks for another. */
  defaultModel: MusicModelId
  /** The project's model when this computer can't run it, and `defaultModel` stands in for it. */
  standsFor?: MusicModelId
  /**
   * Every music model, and whether this computer has its files; on a PC also whether it can't
   * run it, its card waits, and the time of a take there.
   */
  models: {
    id: MusicModelId
    installed: boolean
    cannotRun?: true
    noCard?: true
    noGit?: true
    time?: TakeTime
  }[]
  /** Set while the measuring tools are not on this computer: why takes are not measured. */
  meter?: { ok: false; message: string }
  takes: TakeView[]
  making: MakingView[]
  failed: FailedView[]
  /**
   * Whether anything is still running for these takes (takes being made or measured): the
   * page asks for them again while it is (`takesPoll`). A new background job on takes adds itself here.
   */
  busy: boolean
  /**
   * The number of the chosen take among those listed here (its file is there and its fingerprint
   * matches); not known while the music lock cannot be read, when none can be chosen or dropped.
   * A null take is not by itself "none chosen": the lock may name a take that is not listed.
   */
  chosen: Chosen
}

/** What a take was made from: the track's inputs at the time. */
export const TakeInputsSchema = z.object({
  brief: z.string(),
  kind: z.enum(['loop', 'stinger']),
  seconds: z.number(),
  bpm: z.number().nullable(),
  key: z.string().nullable(),
  /** The style words it was made from; absent for a take made without a style. */
  style: StyleWordsSchema.optional(),
})

/** What a take was made from. */
export type TakeInputs = z.infer<typeof TakeInputsSchema>

/** A take on a track's board, saved in `content-studio/cache/music/<track>.json`. */
export const BoardTakeSchema = z.object({
  n: z.number().int().positive(),
  /** The hash of its inputs, which with `n` names its WAV. */
  hash: z.string().regex(/^[0-9a-f]{16}$/),
  /** The seed it was made from; absent when its model takes none. */
  seed: z.number().optional(),
  /** The music model that made it; absent on a take made before this was kept (the current one). */
  model: z.string().optional(),
  seconds: z.number(),
  peaks: z.array(z.number()),
  inputs: TakeInputsSchema,
  /** Set when the take was moved here from another track, for good. */
  movedFrom: MovedFromSchema.optional(),
  /** The fades of a stinger take, applied when it is chosen; absent when it has none. */
  fades: FadesSchema.optional(),
  /** Set when a stinger take was trimmed: what is cut from each end. Its WAV stays as generated. */
  trim: TrimSchema.optional(),
  /** Its identity, given once a take is made from it: it stays with the take when it moves. */
  uid: z.string().optional(),
  /** The take it was made from (More like this). */
  like: LikeSchema.optional(),
  /** What was measured of it against the brief it was made from; absent until measured. */
  measure: MeasureSchema.optional(),
  /** Set once the person said the marks of the measuring are not a problem for this take. */
  waved: z.literal(true).optional(),
})

/** A track's board: the takes kept, and the number the next take gets (numbers are never reused). */
export const MusicBoardSchema = z.object({
  next: z.number().int().positive(),
  takes: z.array(BoardTakeSchema),
})

/** A track's saved board. */
export type MusicBoard = z.infer<typeof MusicBoardSchema>

/** A take on the board. */
export type BoardTake = z.infer<typeof BoardTakeSchema>

/** What is being made for a track: how many takes wait or are made, and about how many seconds are left. */
export interface MakingSummary {
  takes: number
  left: number
}

/** A music track's `MakingSummary`, with how many of its takes failed (kept in memory for Try again). */
export interface MusicMakingSummary extends MakingSummary {
  failed: number
  /** One of its takes is loading the model; its time is counted whole until that is over. */
  loading?: true
}

/** The most takes one click asks for. */
export const MAX_TAKES_AT_ONCE = 6

/** Which take new ones are like, by its file on the board, and how close. */
export const LikeTakeBody = z
  .object({ file: z.string().min(1), closeness: z.enum(CLOSENESS) })
  .strict()

/** The body of a request for takes: this many new ones (with a model, else the project's), or a failed one again. */
export const MakeTakesBody = z.union([
  z
    .object({
      count: z.number().int().min(1).max(MAX_TAKES_AT_ONCE),
      model: z.enum(MUSIC_MODEL_IDS).optional(),
      /** Start them from this take's sound, this close (More like this). */
      like: LikeTakeBody.optional(),
    })
    .strict(),
  z.object({ retry: z.number().int().positive() }).strict(),
])

/** The body of a choice: the file name of the take on the track's board. */
export const ChooseTakeBody = z.object({ file: z.string().min(1) }).strict()

/** The body of a move: the take's file on this track's board, and the id of the track it moves to. */
export const MoveTakeBody = z.object({ file: z.string().min(1), to: z.string().min(1) }).strict()

/** The body of a save of fades: both lengths in seconds and the shape of both. */
export const SetFadesBody = FadesSchema.strict()
/** The body of a trim: the take's file on this track's board, and whether to undo its trim. */
export const TrimTakeBody = z
  .object({ file: z.string().min(1), undo: z.boolean().optional() })
  .strict()
