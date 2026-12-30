import { randomUUID } from 'node:crypto'
import { readFile, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import {
  alignWords,
  heardWords,
  knownNames,
  pyRound,
  saidWords,
  type HeardSegment,
  type TimedWord,
} from '../core/align'
import { LEVEL, levelDb } from '../core/level'
import { CleanedSchema, type Cleaned } from '../core/cleanedLines'
import { clipInputs, fingerprint, madeFrom, type ClipInputs } from '../core/fingerprint'
import { languageName } from '../core/languages'
import { partPaces, planPart, type PlanInput } from '../core/planner'
import { resolveInRoot } from '../core/paths'
import type { Problem, Project } from '../core/project'
import { pythonJson } from '../core/pyjson'
import {
  LockSchema,
  ManifestSchema,
  ttsFor,
  type SpokenCast,
  type WrittenClip,
  type Character,
  type Line,
  type Lock,
  type Manifest,
} from '../core/resources'
import { FREE_MODELS } from '../core/project'
import { createBudget, type Budget } from '../core/spend'
import { sentPieces } from '../core/spoken'
import { joinWavs } from '../core/wav'
import type { FishFactory } from './auditions'
import { decodeClip, ffmpegEncoder, type Encoder } from './audio'
import { saveCleaned } from './cleanedRecord'
import {
  formatEntriesPerLine,
  formatLock,
  readResource,
  writeOrRefuse,
  refusalAnswer,
  WriteRefused,
} from './files'
import type { Limiter } from './limit'
import type { Transcriber } from './transcriber'
import type { LineChecking } from './lineChecking'
import { troubleWords, waitSentence } from '../core/lineChecking'
import type { VoiceCheck } from './voiceCheck'
import { weakReasons } from '../core/lineChecks'
import { paceCheck } from '../core/pace'
import { keepHeard } from './heard'
import { inPartTurn } from './partFiles'
import { readPart, type Ears, type ProjectFailure } from './workspace'
import { NO_KEY } from './fish'
import { NO_ELEVENLABS_KEY, type ElevenLabsFactory } from './elevenlabs'
import {
  DEFAULT_ELEVEN_MODEL,
  modelForStage,
  requestsAtOnce,
  speedProblem,
  takesContext,
  takesLanguage,
} from '../core/elevenSpeech'
import { providerId, providerOf } from '../core/voices'
import { errorText } from '../core/failure'

/** Seconds of silence between the pieces of a long line (as in RetroQuest's narrate.py). */
export const GAP_SECONDS = 0.25

/** A recorded line, or why it was not recorded. Null for an unknown part or line. */
export type RecordResult =
  /** Recorded; with how well the kept take was heard, and how many takes it took, when checked. */
  | {
      ok: true
      key: string
      duration: number
      heard?: number
      takes?: number
      /** On a PC: why the kept recording was not checked, and what to do about it. */
      unchecked?: string
      /** On a PC: the card was lost, so a run records nothing more. */
      cardLost?: true
    }
  /** Asked to record only if needed, and the line is up to date by now: nothing was done. */
  | { ok: true; key: string; skipped: true }
  | {
      ok: false
      reason:
        | 'uncast'
        | 'untranslated'
        | 'no-key'
        | 'speed'
        | 'spend'
        | 'fish'
        | 'audio'
        | 'transcribe'
        | 'encode'
        | 'write'
        /** On a PC with no card: nothing was asked of Fish or ElevenLabs. */
        | 'no-card'
      message: string
      cardLost?: true
    }
  | { ok: false; problems: Problem[] }
  | ProjectFailure
  | null

/** The budget of a recording given none: the free model only. */
const FREE_ONLY = createBudget({ model: FREE_MODELS[0], dollars: 0 })

/** The ElevenLabs budget of a recording given none: nothing may be spent. */
const NO_CREDITS = createBudget({ model: DEFAULT_ELEVEN_MODEL, dollars: 0 })

/** A request to Fish refused by the recording's budget. */
class SpendRefused extends Error {}

/** Recordings in progress, by project, part and line. */
const recordings = new Map<string, Promise<RecordResult>>()

/** How lines are recorded: the encoder (ffmpeg unless replaced, in tests) and the Fish limiter. */
export interface RecordOptions {
  encode?: Encoder
  limiter: Limiter
  /**
   * Record the line only if it still needs it when its turn comes: missing or stale, or weak with
   * `retakeWeak` (a job's lines may have been recorded or adopted meanwhile), so a job never pays
   * for a line twice, nor retakes a line that became weak meanwhile unless asked to.
   */
  onlyIfNeeded?: boolean
  /** With `onlyIfNeeded`: weak lines need recording too (the user chose to retake them). */
  retakeWeak?: boolean
  /**
   * Which model records: the `draft` one (default), or the `final` one. With `onlyIfNeeded`, a
   * final recording needs every line whose clip is not final yet.
   */
  stage?: 'draft' | 'final'
  /**
   * What the recording may spend on Fish: the confirmed model and dollars, charged before every
   * request to Fish at that moment's price. Without it only the free model can be used.
   */
  budget?: Budget
  /**
   * What the recording may spend on ElevenLabs: the confirmed model and credits, charged before
   * every request for a line with an ElevenLabs voice. Without it such a line is refused.
   */
  credits?: Budget
  /** The limiter ElevenLabs' requests wait in (the Fish one, `limiter`, when absent). */
  elevenLimiter?: Limiter
  /** Checks each take (unless the project's `generate.transcriber` is "none"); none: unchecked. */
  transcriber?: Transcriber | null
  /**
   * A Linux PC's card: asked before each take, and a paid take whose check fails is then kept,
   * unchecked. Absent (a Mac): a failed check records nothing.
   */
  pc?: LineChecking | null
  /** The language to record (the source language when absent or not declared). */
  language?: string
  /** Compares each take with the cast voice; none: the voice is not checked. */
  voiceCheck?: VoiceCheck | null
  /** The ElevenLabs client for a line with an ElevenLabs voice: none, and such a line is refused. */
  elevenlabs?: ElevenLabsFactory
}

/** The pieces of the same line spoken just before and after one, as they are sent. */
export interface Around {
  previous?: string | undefined
  next?: string | undefined
}

/** Speaks one piece of a line's text in its voice: its audio as WAV. */
export type Speak = (text: string, around?: Around) => Promise<Uint8Array>

/**
 * What speaks a line's pieces: its voice's provider, Fish with its temperature, top-p and speed,
 * or ElevenLabs with its voice settings, the speed, the language and, for a model that takes it,
 * the pieces around; or why it cannot (no key for
 * that provider, or a speed ElevenLabs does not take).
 */
export async function speakerFor({
  root,
  project,
  inputs,
  character,
  language,
  fishFor,
  elevenlabs = async () => null,
}: {
  root: string
  project: Project
  inputs: ClipInputs
  character: Character | undefined
  language: string
  fishFor: FishFactory
  elevenlabs?: ElevenLabsFactory
}): Promise<
  { ok: true; speak: Speak } | { ok: false; reason: 'no-key' | 'speed'; message: string }
> {
  const tts = ttsFor(project.narration.generate.fish, character)
  if (providerOf(inputs.voice) === 'elevenlabs') {
    const slow = speedProblem(tts.speed)
    if (slow) return { ok: false, reason: 'speed', message: slow }
    const client = await elevenlabs(root, project)
    if (!client) return { ok: false, reason: 'no-key', message: NO_ELEVENLABS_KEY }
    const settings = { ...project.narration.generate.elevenlabs, speed: tts.speed }
    return {
      ok: true,
      speak: (text, around) =>
        client.tts({
          text,
          voice: providerId(inputs.voice),
          model: inputs.model,
          settings,
          ...(takesLanguage(inputs.model) && { language }),
          ...(takesContext(inputs.model) && {
            ...(around?.previous && { previousText: around.previous }),
            ...(around?.next && { nextText: around.next }),
          }),
        }),
    }
  }
  const fish = await fishFor(root, project)
  if (!fish) return { ok: false, reason: 'no-key', message: NO_KEY }
  return {
    ok: true,
    speak: (text) =>
      fish.tts({ text, voice: inputs.voice, model: inputs.model, ...tts, format: 'wav' }),
  }
}

/**
 * One take of a line: its joined audio, its word timings, and the share of words heard. Made by
 * `speakLine` and `checkTake`, kept by a recording or as one of a line's extra takes.
 */
export interface Take {
  clip: { wav: Uint8Array; seconds: number }
  timed: TimedWord[]
  /** Null when takes are not checked. */
  heard: number | null
  /** What Whisper heard, and the shown words it missed (none when not checked). */
  words: string[]
  missed: number[]
  /** How alike the take sounds to the cast voice; absent or null when that was not checked. */
  alike?: number | null
}

/**
 * Records one line: its text in sentence-sized pieces, each spoken by Fish in the speaker's voice
 * with its cue (the draft model), joined with a short pause, encoded as the project's output; then
 * the clip's manifest entry (with Whisper's word timings, or spread evenly when takes are not checked) and its
 * lock entry are written. Nothing is written unless the clip was made and the manifest and lock
 * could be read; the clip, then the manifest, then the lock are written last of all, so a failure
 * part-way leaves the line stale or untracked, never passing as up to date. At most
 * `generate.parallel` lines are spoken by Fish at once, and a line already being recorded is not
 * recorded twice.
 */
export async function recordLine(
  projectFile: string,
  partId: string,
  key: string,
  fishFor: FishFactory,
  {
    encode = ffmpegEncoder,
    limiter,
    onlyIfNeeded = false,
    retakeWeak = false,
    transcriber = null,
    pc = null,
    voiceCheck = null,
    budget = FREE_ONLY,
    credits = NO_CREDITS,
    elevenLimiter = limiter,
    stage = 'draft',
    language,
    elevenlabs,
  }: RecordOptions,
): Promise<RecordResult> {
  const read = await readPart(projectFile, partId, language)
  if (!read || !read.ok) return read
  if (read.problems.length) return { ok: false, problems: read.problems }
  const line = read.input.lines.find((l) => l.key === key)
  if (!line || line.text.trim() === '') {
    return planPart(read.input).lines.some((l) => l.key === key && l.status === 'untranslated')
      ? {
          ok: false,
          reason: 'untranslated',
          message: `${key} has no ${languageName(read.language)} text yet; translate it first.`,
        }
      : null
  }
  const { cast, cues } = read.input
  const { narration } = read.project
  // With one model for both, there is no final step: a "final" recording is a draft one. The
  // stages are the voice's provider's.
  const voice = cast.speakers[line.speaker]?.voice ?? ''
  const draftModel = modelForStage(narration, voice, 'draft')
  const finalModel = modelForStage(narration, voice, 'final')
  const final = stage === 'final' && finalModel !== draftModel
  const model = final ? finalModel : draftModel
  // In a draft recording: the fingerprint the line would have as a final clip, so one that lands
  // meanwhile is never overwritten.
  const finalFp = final ? null : finalFingerprint(line, cast, cues, narration)
  const inputs = clipInputs(
    line,
    cast.speakers[line.speaker],
    cues,
    cast.pronounce,
    narration,
    model,
  )
  if (!inputs) {
    return {
      ok: false,
      reason: 'uncast',
      message: `${line.speaker} has no voice yet; cast one first.`,
    }
  }
  const root = dirname(projectFile)
  const speaker = await speakerFor({
    root,
    project: read.project,
    inputs,
    character: cast.speakers[line.speaker],
    language: read.language,
    fishFor,
    elevenlabs,
  })
  if (!speaker.ok) return speaker
  const { speak } = speaker

  // The same line asked for again while it is being recorded shares that recording.
  // Per model too: a final recording never takes a draft one's result as its own.
  const id = `${projectFile}\n${partId}\n${read.language}\n${key}\n${model}`
  const running = recordings.get(id)
  if (running) return running
  const recording = record()
  recordings.set(id, recording)
  const forget = () => recordings.delete(id)
  recording.then(forget, forget)
  return recording

  /** One take: the line spoken by its voice's provider (holding a slot only while speaking), joined. */
  async function makeTake(take: number): Promise<Spoken> {
    if (!inputs || !line) {
      return { ok: false, reason: 'fish', message: 'nothing to speak' }
    }
    const eleven = providerOf(inputs.voice) === 'elevenlabs'
    return speakLine({
      speak,
      line,
      inputs,
      cast,
      narration,
      budget: eleven ? credits : budget,
      limiter: eleven ? elevenLimiter : limiter,
      limiterKey: `line\n${id}\n${take}`,
    })
  }

  async function record(): Promise<RecordResult> {
    if (!inputs || !read || !read.ok || !line) return null
    if (onlyIfNeeded) {
      // Checked only now that this recording is registered: a recording of the same line that
      // finished meanwhile has written its files before leaving, so it is seen here.
      const fresh = await readPart(projectFile, partId, language)
      if (!fresh || !fresh.ok) return fresh
      const now = planPart(fresh.input).lines.find((l) => l.key === key)
      const status = now?.status
      if (status === 'uncast') {
        return {
          ok: false,
          reason: 'uncast',
          message: `${line.speaker} has no voice yet; cast one first.`,
        }
      }
      const weak = status === 'weak' && retakeWeak
      const needed = final
        ? !now?.final || weak
        : // A final clip is never taken back to the draft model by a retake.
          status === 'missing' || status === 'stale' || (weak && !now?.final)
      if (!needed) {
        return { ok: true, key, skipped: true }
      }
    }
    // Takes until one is heard well enough (up to generate.takes), keeping the best: as narrate.py.
    const checker = narration.generate.transcriber === 'none' ? null : transcriber
    let best: Take | null = null
    let bestReasons = 0
    let takes = 0
    const usual = partPaces(read.input)
    // On a PC: why the kept take was not checked, and whether the card went meanwhile.
    let unchecked: string | null = null
    let cardLost = false
    for (let take = 1; take <= (checker ? narration.generate.takes : 1); take++) {
      // Nothing is paid for that can't be checked.
      if (pc && checker && !(await pc.cardThere())) {
        cardLost = true
        if (best) break
        return { ok: false, reason: 'no-card', message: waitSentence('no-card'), cardLost: true }
      }
      const made = await makeTake(take)
      // A later take that cannot be made keeps the best one already paid for.
      if (!made.ok) {
        if (best) break
        return made
      }
      let attempt: Take
      try {
        attempt = await checkTake(checker, made.clip, line, cast, narration, read.ears)
      } catch (error) {
        const trouble = pc ? await pc.trouble(error) : null
        if (trouble?.kind === 'no-card') cardLost = true
        if (best) break
        if (!trouble) return { ok: false, reason: 'transcribe', message: errorText(error) }
        // Paid for already: kept as the line's clip, its words spread evenly, to be measured later.
        attempt = await checkTake(null, made.clip, line, cast, narration, read.ears)
        unchecked = troubleWords(trouble, 'recorded')
      }
      if (voiceCheck) {
        attempt.alike = await alikeOf(voiceCheck, line.speaker, read.language, made.clip.wav)
      }
      takes = take
      // Up to `takes` takes until one passes every check; the one failing the fewest, and
      // heard best of those, is kept.
      const reasons = weakReasons(
        {
          heard: attempt.heard ?? undefined,
          alike: attempt.alike,
          pace: paceCheck(
            { speaker: line.speaker, text: line.text, seconds: made.clip.seconds },
            usual,
            narration.generate.paceLimit,
          ),
        },
        narration.generate,
      ).length
      if (
        !best ||
        reasons < bestReasons ||
        (reasons === bestReasons &&
          (attempt.heard ?? 0) + (attempt.alike ?? 0) > (best.heard ?? 0) + (best.alike ?? 0))
      ) {
        best = attempt
        bestReasons = reasons
      }
      if (reasons === 0 || unchecked !== null) break
    }
    if (!best) return null
    const committed = await commitClip({
      projectFile,
      partId,
      line,
      inputs,
      paths: read.paths,
      cacheName: read.cacheName,
      narration,
      encode,
      clean: cast.speakers[line.speaker]?.clean === true,
      level: cast.speakers[line.speaker]?.level,
      take: best,
      takes,
      finalFp,
    })
    if (!committed?.ok || 'skipped' in committed) return committed
    return {
      ...committed,
      // The take kept may be an earlier one, checked.
      ...(unchecked !== null && best.heard === null && { unchecked }),
      ...(cardLost && { cardLost: true as const }),
    }
  }
}

/**
 * How alike a take sounds to its character's cast voice, rounded as the lock keeps it; null when
 * there is no cast take to compare with or the voice check cannot be made (a check that cannot be
 * made passes).
 */
export async function alikeOf(
  voice: VoiceCheck,
  speaker: string,
  language: string,
  wav: Uint8Array,
): Promise<number | null> {
  try {
    const alike = await voice.alikeWav(speaker, language, wav)
    return alike === null ? null : Math.round(alike * 1000) / 1000
  } catch {
    return null
  }
}

/**
 * A take's pace over its character's usual one in the part (1 is usual), rounded to two places; null
 * when its pace cannot be judged (too short a line, too few lines of the character).
 */
export function paceOfTake(
  input: PlanInput,
  line: Line,
  seconds: number,
  limit: number,
): number | null {
  const { ratio } = paceCheck(
    { speaker: line.speaker, text: line.text, seconds },
    partPaces(input),
    limit,
  )
  return ratio === null ? null : Math.round(ratio * 100) / 100
}

/** A clip's voice checked, or why not. Null for an unknown part or line. */
export type VoiceResult =
  | { ok: true; key: string; alike: number; unlike: boolean }
  | { ok: true; key: string; skipped: true }
  | { ok: false; reason: 'not-recorded' | 'no-take' | 'voice'; message: string }
  | { ok: false; problems: Problem[] }
  | ProjectFailure
  | null

/**
 * Checks the voice of a recorded clip without new audio: how alike it sounds to its character's
 * cast voice, written to the lock as `alike`. Only up-to-date clips (accepted ones too) whose
 * voice was never checked are; in a job, a line that no longer needs it is skipped. Nothing is
 * written if the clip was recorded again meanwhile.
 */
export async function voiceLine(
  projectFile: string,
  partId: string,
  key: string,
  {
    voiceCheck,
    onlyIfNeeded = false,
    language,
  }: { voiceCheck: VoiceCheck; onlyIfNeeded?: boolean; language?: string },
): Promise<VoiceResult> {
  const read = await readPart(projectFile, partId, language)
  if (!read || !read.ok) return read
  if (read.problems.length) return { ok: false, problems: read.problems }
  const line = read.input.lines.find((l) => l.key === key)
  if (!line) return null
  const state = planPart(read.input).lines.find((l) => l.key === key)
  const entry = read.input.manifest[key]
  const before = read.input.lock[key]
  const fits = (state?.status === 'ok' || state?.status === 'weak') && before?.alike === undefined
  if (!fits || !entry || !before) {
    if (onlyIfNeeded && state) return { ok: true, key, skipped: true }
    return {
      ok: false,
      reason: 'not-recorded',
      message: 'Only up-to-date clips whose voice was never checked can be checked.',
    }
  }
  const root = dirname(projectFile)
  let alike: number | null
  try {
    alike = await voiceOfClip(
      voiceCheck,
      line.speaker,
      read.language,
      resolveInRoot(root, join(read.paths.clipsPath, entry.file)),
    )
  } catch (error) {
    return { ok: false, reason: 'voice', message: errorText(error) }
  }
  if (alike === null) {
    return {
      ok: false,
      reason: 'no-take',
      message: `${line.speaker}'s cast voice has no take kept to compare with.`,
    }
  }
  return inPartTurn(projectFile, partId, async (): Promise<VoiceResult> => {
    const found: Problem[] = []
    const lock = await lockNow(root, read.paths.lockPath, found)
    if (!lock) return { ok: false, problems: found }
    const locked = lock[key]
    // Recorded again while it was being checked: the new clip is checked by its own recording.
    if (!locked || locked.at !== before.at) return { ok: true, key, skipped: true }
    lock[key] = { ...locked, alike }
    await writeOrRefuse(root, read.paths.lockPath, formatLock(lock))
    return { ok: true, key, alike, unlike: alike < read.project.narration.generate.minAlike }
  })
}

/** How alike a kept clip sounds to its character's cast voice, rounded as the lock keeps it; null with no cast take. */
async function voiceOfClip(
  voice: VoiceCheck,
  speaker: string,
  language: string,
  file: string,
): Promise<number | null> {
  const alike = await voice.alike(speaker, language, file)
  return alike === null ? null : Math.round(alike * 1000) / 1000
}

/** A line spoken by Fish: its joined audio, or why not. */
export type Spoken =
  | { ok: true; clip: { wav: Uint8Array; seconds: number } }
  | { ok: false; reason: 'spend' | 'fish' | 'audio'; message: string }

/**
 * The fingerprint a line's clip would have made with the final model, when that differs from the
 * draft one: a draft recording (or an extra take) must never write over such a clip. Null with
 * one model for both, or for an uncast line.
 */
export function finalFingerprint(
  line: Line,
  cast: SpokenCast,
  cues: Record<string, string>,
  narration: Project['narration'],
): string | null {
  const voice = cast.speakers[line.speaker]?.voice ?? ''
  const finalModel = modelForStage(narration, voice, 'final')
  if (finalModel === modelForStage(narration, voice, 'draft')) return null
  const inputs = clipInputs(
    line,
    cast.speakers[line.speaker],
    cues,
    cast.pronounce,
    narration,
    finalModel,
  )
  return inputs ? fingerprint(inputs).fp : null
}

/**
 * Has the voice's provider speak a line once: each sentence-sized piece in the speaker's voice,
 * with the cue when the model reads cues (`sentPieces`), at the
 * character's settings, charged to the budget before it is sent, holding a slot of its provider
 * (`limiter`, under `limiterKey`; ElevenLabs' at most two at once) only while speaking; the pieces
 * joined with a short pause.
 */
export async function speakLine({
  speak,
  line,
  inputs,
  cast,
  narration,
  budget,
  limiter,
  limiterKey,
}: {
  speak: Speak
  line: Line
  inputs: ClipInputs
  cast: SpokenCast
  narration: Project['narration']
  budget: Budget
  limiter: Limiter
  limiterKey: string
}): Promise<Spoken> {
  let pieces: Uint8Array[]
  try {
    const atOnce = requestsAtOnce(narration.generate.parallel, inputs.voice)
    pieces = await limiter.run(limiterKey, atOnce, async () => {
      const spoken: Uint8Array[] = []
      // As a plan prices it: with the cues the model reads, none for one that would speak them.
      const texts = sentPieces(
        { text: line.text, cue: inputs.cue, inside: inputs.inside },
        inputs.model,
        cast.pronounce,
        narration.generate.chunkLimit,
      )
      for (const [i, text] of texts.entries()) {
        // Charged before it is sent: nothing beyond what was confirmed reaches the provider.
        const refused = budget.spend(inputs.model, text, new Date())
        if (refused) throw new SpendRefused(refused)
        spoken.push(await speak(text, { previous: texts[i - 1], next: texts[i + 1] }))
      }
      return spoken
    })
  } catch (error) {
    const reason = error instanceof SpendRefused ? 'spend' : 'fish'
    return { ok: false, reason, message: errorText(error) }
  }
  try {
    return { ok: true, clip: joinWavs(pieces, GAP_SECONDS) }
  } catch (error) {
    const provider = providerOf(inputs.voice) === 'elevenlabs' ? 'ElevenLabs' : 'Fish'
    const message = `${provider} sent audio that could not be joined: ${errorText(error)}`
    return { ok: false, reason: 'audio', message }
  }
}

/**
 * A spoken line as a take: checked by Whisper (`checker`) and its words aligned to the text, with
 * the share heard rounded as the lock keeps it; or, without a checker, the words spread evenly over
 * the clip and no score. Throws what Whisper throws.
 */
export async function checkTake(
  checker: Transcriber | null,
  clip: { wav: Uint8Array; seconds: number },
  line: Line,
  cast: SpokenCast,
  narration: Project['narration'],
  ears: Ears,
): Promise<Take> {
  const tokens = line.text.split(' ')
  if (!checker) {
    const timed = alignWords(tokens, [], clip.seconds).timed
    return { clip, timed, heard: null, words: [], missed: [] }
  }
  const segments = await transcribeWav(
    checker,
    narration.generate.whisperModel,
    clip.wav,
    ears.language,
  )
  const words = heardWords(segments, clip.seconds)
  const said = saidWords(line.text, cast.pronounce)
  const aligned = alignWords(
    tokens,
    words,
    clip.seconds,
    said,
    knownNames(cast),
    ears.alike,
    ears.capitalNouns,
  )
  return {
    clip,
    timed: aligned.timed,
    heard: pyRound(aligned.ratio),
    words: words.map((w) => w.word.trim()),
    missed: aligned.missed,
  }
}

/**
 * Makes a take the line's clip: encoded beside the clip under a hidden name (never served, never a
 * stray clip) and moved into place only in the part's turn, once the manifest and lock could be
 * read, with the manifest entry (the take's word timings) and the lock entry (`takes` tried, the
 * share heard) written after it. The lock last: if anything fails before it, the line shows as
 * stale or untracked, never as up to date. With `finalFp`, a final clip of the line that landed
 * meanwhile is kept and the take dropped (`skipped`). With `clean`, the encoder lowers the
 * background noise first (§8.4); the take's own audio and timings are as recorded.
 */
export async function commitClip({
  projectFile,
  partId,
  line,
  inputs,
  paths,
  cacheName = partId,
  narration,
  encode,
  clean,
  level = LEVEL.default,
  take,
  takes,
  finalFp,
}: {
  projectFile: string
  partId: string
  line: Line
  inputs: ClipInputs
  paths: {
    clipsPath: string
    manifestPath: string
    lockPath: string
    cleanedPath: string
    originalsPath: string
  }
  /** What names the part's own files in the tool cache: the part's id, with the language besides the source. */
  cacheName?: string
  narration: Project['narration']
  encode: Encoder
  /** Whether the line's voice is switched on to be cleaned of background noise. */
  clean: boolean
  /** How loud the line's voice plays, in percent (as-ohm7); absent: 100. */
  level?: number
  take: Take
  takes: number
  finalFp: string | null
}): Promise<RecordResult> {
  const root = dirname(projectFile)
  const { key } = line
  const { clip } = take
  const file = `${key}.mp3`
  const target = resolveInRoot(root, join(paths.clipsPath, file))
  const temporary = resolveInRoot(root, join(paths.clipsPath, `.${key}.${randomUUID()}.mp3`))
  // A cleaned line keeps how it was recorded, encoded the same way, to put back (§8.4).
  const temporaryOriginal = resolveInRoot(
    root,
    join(paths.clipsPath, `.${key}.${randomUUID()}.original.mp3`),
  )
  try {
    await encode(clip.wav, temporary, { ...narration.output, clean, gainDb: levelDb(level) })
    if (clean) await encode(clip.wav, temporaryOriginal, { ...narration.output, clean: false })
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => {})
    await rm(temporaryOriginal, { force: true }).catch(() => {})
    return { ok: false, reason: 'encode', message: errorText(error) }
  }

  const duration = pyRound(clip.seconds)
  const { fp, hashes } = fingerprint(inputs)
  try {
    const problems = await inPartTurn(
      projectFile,
      partId,
      async (): Promise<Problem[] | 'final'> => {
        // Read again in the part's turn: other lines may have been written meanwhile.
        const found: Problem[] = []
        const manifest = await manifestNow(root, paths.manifestPath, found)
        const lock = await lockNow(root, paths.lockPath, found)
        if (!manifest || !lock) return found
        // A final clip of the line landed while this draft was made: it is kept, paid for.
        if (finalFp && lock[key]?.fp === finalFp) return 'final'
        manifest[key] = {
          file,
          speaker: line.speaker,
          duration,
          words: take.timed,
        } satisfies WrittenClip
        const at = new Date().toISOString()
        lock[key] = {
          fp,
          voice: inputs.voice,
          model: inputs.model,
          hashes,
          made: madeFrom(inputs),
          takes,
          ...(take.heard === null ? {} : { heard: take.heard }),
          ...(take.alike == null ? {} : { alike: take.alike }),
          ...(level === LEVEL.default ? {} : { level }),
          at,
        }
        // The original and its record first: a cleaned clip is never in the game without them.
        await keepOriginal(root, paths, key, clean ? temporaryOriginal : null, at)
        await rename(temporary, target)
        await writeOrRefuse(root, paths.manifestPath, `${pythonJson(sorted(manifest))}\n`)
        await writeOrRefuse(root, paths.lockPath, formatLock(lock))
        await keepWhatWasHeard(projectFile, cacheName, key, { ...take, at, text: line.text })
        return []
      },
    )
    if (problems === 'final') return { ok: true, key, skipped: true }
    if (problems.length) return { ok: false, problems }
    return take.heard === null
      ? { ok: true, key, duration }
      : { ok: true, key, duration, heard: take.heard, takes }
  } catch (error) {
    if (error instanceof WriteRefused) {
      const refused = refusalAnswer('recording the line failed', (sentence) => sentence)(error)
      return { ...refused, reason: 'write' }
    }
    return { ok: false, reason: 'write', message: errorText(error) }
  } finally {
    // Gone already once renamed; otherwise never left behind.
    await rm(temporary, { force: true }).catch(() => {})
    await rm(temporaryOriginal, { force: true }).catch(() => {})
  }
}

/**
 * Keeps the original of a line recorded cleaned (`original`, its unfiltered encoding) and records
 * the line as cleaned from the clip's lock time `at`; throws if it cannot, so the recording is not
 * committed with a cleaned clip nobody can put back. With no `original` (recorded without the
 * clean-up) it forgets any earlier record and original of the line, as far as it can.
 */
async function keepOriginal(
  root: string,
  paths: { cleanedPath: string; originalsPath: string },
  key: string,
  original: string | null,
  at: string,
): Promise<void> {
  const found: Problem[] = []
  const read = await readResource(root, paths.cleanedPath, CleanedSchema, found)
  if (read === 'invalid') {
    if (original) throw new Error(`${found[0]?.file}: ${found[0]?.message}`)
    return
  }
  const cleaned: Cleaned = read === 'missing' ? {} : read
  const kept = `${paths.originalsPath}/${key}.mp3`
  if (original) {
    await writeOrRefuse(root, kept, new Uint8Array(await readFile(original)))
    cleaned[key] = { at, original: `${key}.mp3` }
  } else if (cleaned[key]) {
    delete cleaned[key]
  } else {
    return
  }
  if (original) {
    await writeOrRefuse(root, paths.cleanedPath, formatEntriesPerLine(cleaned))
  } else {
    await saveCleaned(root, paths, cleaned, [key])
  }
}

/** The part's manifest as it is now: empty if there is none, null (with the problem added) if broken. */
async function manifestNow(
  root: string,
  path: string,
  problems: Problem[],
): Promise<Manifest | null> {
  const read = await readResource(root, path, ManifestSchema, problems)
  return read === 'invalid' ? null : read === 'missing' ? {} : read
}

/** The part's lock as it is now: empty if there is none, null (with the problem added) if broken. */
async function lockNow(root: string, path: string, problems: Problem[]): Promise<Lock | null> {
  const read = await readResource(root, path, LockSchema, problems)
  return read === 'invalid' ? null : read === 'missing' ? {} : read
}

function sorted<T>(record: Record<string, T>): Record<string, T> {
  return Object.fromEntries(
    Object.keys(record)
      .sort()
      .map((k) => [k, record[k]!]),
  )
}

/**
 * Keeps what Whisper heard of a take heard below full, for the page to show beside the text, or
 * forgets what was kept (heard in full); nothing for an unchecked take. The studio's own state, not
 * the game's: failing to keep it fails nothing, the clip and its lock entry are written already.
 */
async function keepWhatWasHeard(
  projectFile: string,
  name: string,
  key: string,
  take: { heard: number | null; at: string; text: string; words: string[]; missed: number[] },
): Promise<void> {
  const { heard, at, text, words, missed } = take
  if (heard === null) return
  const line = heard < 1 ? { at, text, words, missed } : null
  await keepHeard(projectFile, name, key, line).catch(() => {})
}

/** What Whisper heard in a WAV: written to a temporary file outside the game, then removed. */
export async function transcribeWav(
  transcriber: Transcriber,
  model: string,
  wav: Uint8Array,
  language?: string,
): Promise<HeardSegment[]> {
  const file = join(tmpdir(), `content-studio-heard-${randomUUID()}.wav`)
  await writeFile(file, wav)
  try {
    return await transcriber.transcribe(model, file, language)
  } finally {
    await rm(file, { force: true }).catch(() => {})
  }
}

/** A clip file name that stays inside the clips folder. */
const SAFE_CLIP = /^[\w-][\w.-]*$/

/**
 * Removes orphaned clips (their line left the dialog): the clip file, its manifest entry and its
 * lock entry. Only keys that are orphans now, read afresh in the part's turn, are removed, and a
 * clip file is deleted only if its name stays inside the clips folder. Returns how many orphans
 * were removed.
 */
export async function removeOrphans(
  projectFile: string,
  partId: string,
  keys: string[],
  language?: string,
): Promise<number> {
  return inPartTurn(projectFile, partId, async () => {
    const read = await readPart(projectFile, partId, language)
    if (!read || !read.ok) return 0
    if (read.problems.length) {
      throw new Error(read.problems.map((p) => `${p.file}: ${p.message}`).join('; '))
    }
    // Without a readable dialog nothing is known to be orphaned: the last check before deleting.
    if (read.input.held) return 0
    const root = dirname(projectFile)
    const lines = new Set(read.input.lines.map((line) => line.key))
    const manifest = { ...read.input.manifest }
    const lock = { ...read.input.lock }
    let removed = 0
    for (const key of keys) {
      const entry = manifest[key]
      if (!entry || lines.has(key)) continue
      // Only clips (`.mp3` files inside the clips folder); anything else is left as it is.
      if (!SAFE_CLIP.test(entry.file) || !entry.file.endsWith('.mp3')) continue
      delete manifest[key]
      // The file goes only if no other line still uses it.
      const stillUsed = Object.values(manifest).some((other) => other.file === entry.file)
      if (!stillUsed) {
        await rm(resolveInRoot(root, join(read.paths.clipsPath, entry.file)), { force: true })
      }
      delete lock[key]
      // What was kept of a cleaned line goes with it.
      await keepOriginal(root, read.paths, key, null, '').catch(() => {})
      removed++
    }
    if (removed) {
      await writeOrRefuse(root, read.paths.manifestPath, `${pythonJson(sorted(manifest))}\n`)
      await writeOrRefuse(root, read.paths.lockPath, formatLock(lock))
    }
    return removed
  })
}

/** An accepted line, or why it was not. Null for an unknown part or line. */
export type AcceptResult =
  | { ok: true; key: string }
  | { ok: false; reason: 'not-weak' | 'write'; message: string }
  | { ok: false; problems: Problem[] }
  | ProjectFailure
  | null

/**
 * Accepts a weak line's clip as it is: its lock entry is marked `accepted`, so the line no longer
 * shows as weak, until it is recorded again (recording writes a new entry). Only a line weak now,
 * read afresh in the part's turn, is accepted.
 */
export async function acceptLine(
  projectFile: string,
  partId: string,
  key: string,
  language?: string,
): Promise<AcceptResult> {
  return inPartTurn(projectFile, partId, async (): Promise<AcceptResult> => {
    const read = await readPart(projectFile, partId, language)
    if (!read || !read.ok) return read
    if (read.problems.length) return { ok: false, problems: read.problems }
    const state = planPart(read.input).lines.find((l) => l.key === key)
    if (!state) return null
    const entry = read.input.lock[key]
    if (state.status !== 'weak' || !entry) {
      return { ok: false, reason: 'not-weak', message: 'Only a weak line can be accepted.' }
    }
    const lock = { ...read.input.lock, [key]: { ...entry, accepted: true } }
    return writeOrRefuse(dirname(projectFile), read.paths.lockPath, formatLock(lock)).then(
      () => ({ ok: true as const, key }),
      (error: unknown) => ({
        ...refusalAnswer('accepting the line failed', (sentence) => `${sentence}.`)(error),
        reason: 'write' as const,
      }),
    )
  })
}

/** A measured clip, or why it was not measured. Null for an unknown part or line. */
export type MeasureResult =
  | { ok: true; key: string; heard: number; duration: number }
  | { ok: true; key: string; skipped: true }
  | {
      ok: false
      reason: 'not-recorded' | 'unchecked' | 'decode' | 'transcribe' | 'voice' | 'no-card'
      message: string
      /** On a PC: the card was lost, so a run measures nothing more. */
      cardLost?: true
    }
  | { ok: false; problems: Problem[] }
  | ProjectFailure
  | null

/** How clips are measured: Whisper, and how a clip is decoded to WAV (ffmpeg unless replaced). */
export interface MeasureOptions {
  transcriber: Transcriber | null
  /** A Linux PC's card, as in `RecordOptions`. */
  pc?: LineChecking | null
  /** Check a clip Whisper already checked again (Check again), with the rules of today. */
  again?: boolean
  /** With `again`: the voice is checked too, against the cast voice's take; none: it is not. */
  voiceCheck?: VoiceCheck | null
  /** In a job: a line that no longer needs it when its turn comes is skipped, not refused. */
  onlyIfNeeded?: boolean
  /** The language of the clip (the source language when absent or not declared). */
  language?: string
  decode?: (file: string) => Promise<{ wav: Uint8Array; seconds: number }>
}

/**
 * Measures a recorded clip without new audio (narrate.py `--retime`): its length from the decoded
 * audio, what Whisper hears in it, the words aligned. The manifest gets the word timings and
 * length, the lock how well the clip is heard, so a clip heard poorly shows as weak. Only
 * up-to-date clips never measured are, or, `again`, weak lines, scored with the rules of today;
 * nothing is written if the clip was recorded again meanwhile (its lock entry's time changed).
 */
export async function measureLine(
  projectFile: string,
  partId: string,
  key: string,
  {
    transcriber,
    pc = null,
    decode = decodeClip,
    again = false,
    voiceCheck = null,
    onlyIfNeeded = false,
    language,
  }: MeasureOptions,
): Promise<MeasureResult> {
  const read = await readPart(projectFile, partId, language)
  if (!read || !read.ok) return read
  if (read.problems.length) return { ok: false, problems: read.problems }
  const line = read.input.lines.find((l) => l.key === key)
  if (!line) return null
  const { narration } = read.project
  if (narration.generate.transcriber === 'none' || !transcriber) {
    return {
      ok: false,
      reason: 'unchecked',
      message: 'Clips are not checked (generate.transcriber is "none").',
    }
  }
  const state = planPart(read.input).lines.find((l) => l.key === key)
  const entry = read.input.manifest[key]
  const before = read.input.lock[key]
  // What plans offer: up-to-date clips never measured (adopted, or recorded unchecked); asked
  // again, weak lines (an accepted one is ok as it is).
  const checked = before?.heard !== undefined
  // On a PC a clip kept unchecked may be weak by its voice or pace, and is measured all the same.
  const unmeasured = state?.status === 'ok' || (pc !== null && state?.status === 'weak')
  const fits = again ? state?.status === 'weak' : unmeasured && !checked
  if (!fits || !entry || !before) {
    // Accepted, checked or recorded again since the job began: nothing left to do for it.
    if (onlyIfNeeded && state) return { ok: true, key, skipped: true }
    return {
      ok: false,
      reason: 'not-recorded',
      message: again
        ? 'Only a weak line can be checked again.'
        : 'Only up-to-date clips never checked by Whisper can be measured.',
    }
  }
  const root = dirname(projectFile)
  const clip = resolveInRoot(root, join(read.paths.clipsPath, entry.file))
  if (pc && !(await pc.cardThere())) {
    return { ok: false, reason: 'no-card', message: waitSentence('no-card'), cardLost: true }
  }

  let decoded: { wav: Uint8Array; seconds: number }
  try {
    decoded = await decode(clip)
  } catch (error) {
    return { ok: false, reason: 'decode', message: errorText(error) }
  }
  const { seconds } = decoded
  let aligned: { timed: TimedWord[]; ratio: number; missed: number[] }
  let words: string[]
  try {
    // The decoded WAV, as narrate.py --retime transcribes it, so the timings come out the same.
    const segments = await transcribeWav(
      transcriber,
      narration.generate.whisperModel,
      decoded.wav,
      read.ears.language,
    )
    const said = saidWords(line.text, read.input.cast.pronounce)
    const heardNow = heardWords(segments, seconds)
    const names = knownNames(read.input.cast)
    const alike = read.ears.alike
    aligned = alignWords(
      line.text.split(' '),
      heardNow,
      seconds,
      said,
      names,
      alike,
      read.ears.capitalNouns,
    )
    words = heardNow.map((w) => w.word.trim())
  } catch (error) {
    if (!pc) return { ok: false, reason: 'transcribe', message: errorText(error) }
    const trouble = await pc.trouble(error)
    return {
      ok: false,
      reason: 'transcribe',
      message: `not measured. ${troubleWords(trouble, 'measuring')}`,
      ...(trouble.kind === 'no-card' && { cardLost: true as const }),
    }
  }
  const duration = pyRound(seconds)
  const heard = pyRound(aligned.ratio)
  // Checked again, the voice is heard too; a voice that cannot be made is not guessed at.
  let alike: number | null = null
  if (again && voiceCheck) {
    try {
      alike = await voiceOfClip(voiceCheck, line.speaker, read.language, clip)
    } catch (error) {
      return { ok: false, reason: 'voice', message: errorText(error) }
    }
  }

  const result = await inPartTurn(projectFile, partId, async (): Promise<MeasureResult> => {
    const found: Problem[] = []
    const manifest = await manifestNow(root, read.paths.manifestPath, found)
    const lock = await lockNow(root, read.paths.lockPath, found)
    if (!manifest || !lock) return { ok: false, problems: found }
    const now = manifest[key]
    const locked = lock[key]
    // Recorded again while it was being measured: the new clip is measured by its own recording.
    if (!now || !locked || now.file !== entry.file || locked.at !== before.at) {
      return { ok: true, key, skipped: true }
    }
    manifest[key] = { ...now, duration, words: aligned.timed }
    lock[key] = { ...locked, heard, ...(alike === null ? {} : { alike }) }
    await writeOrRefuse(root, read.paths.manifestPath, `${pythonJson(sorted(manifest))}\n`)
    await writeOrRefuse(root, read.paths.lockPath, formatLock(lock))
    await keepWhatWasHeard(projectFile, read.cacheName, key, {
      heard,
      at: locked.at,
      text: line.text,
      words,
      missed: aligned.missed,
    })
    return { ok: true, key, heard, duration }
  })
  return result
}
