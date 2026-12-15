import { elevenModelName, modelForStage, readsCues } from './elevenSpeech'
import { providerOf } from './voices'
import { createHash } from 'node:crypto'
import type { Project } from './project'
import { composeCued, openingFor, parseCued, type InsideCue } from './cued'
import { cueFor, sceneKey, ttsFor, type Character, type LockEntry, type Made } from './resources'
import type { Change } from './whatChanged'
import { REPLACEMENT_MODEL, RETIRED_MODEL, sameModel } from './retirement'
import { saidText } from './spoken'

/** Everything that changes a clip's audio. Two clips with the same inputs sound the same. */
export interface ClipInputs {
  model: string
  voice: string
  /** The voice's name in the cast, kept with the clip; it changes no audio. */
  voiceName?: string
  /** The delivery cue: the line's own cue, else its scene's, else the character's style. */
  cue: string
  /** The cues placed inside the line's words; none for most lines. */
  inside: InsideCue[]
  /** The line as shown. */
  text: string
  /** The line as said: pronunciations and list reading applied. */
  said: string
  /** Generation and output settings, as one string. */
  settings: string
}

/** Short hashes of a clip's inputs, kept in the lock so a changed input can be named. */
export type InputHashes = LockEntry['hashes']

/** Why a clip no longer matches its inputs. */
export type StaleReason = 'voice' | 'model' | 'cue' | 'text' | 'pronunciation' | 'settings'

/** A line as the cue rules see it. */
export interface CueLine {
  key: string
  speaker?: string
  scene?: string | null
  /** The line's words, to read its own cue against. */
  text?: string
}

/**
 * The scene's cue a line follows: its scene's, when its speaker is one the project names and it
 * has no cue of its own; undefined otherwise.
 */
export function sceneCueFor(
  line: CueLine,
  cues: Record<string, string>,
  narration: { generate: Pick<Project['narration']['generate'], 'sceneCueSpeakers'> },
): string | undefined {
  if (!line.scene || !line.speaker || openingFor(cues, line.key, line.text ?? '') !== undefined)
    return undefined
  if (!narration.generate.sceneCueSpeakers.includes(line.speaker)) return undefined
  return cueFor(cues, sceneKey(line.scene))
}

const NONE = { opening: '', inside: [] as InsideCue[] }

/**
 * The cue a line is delivered with and the cues placed inside it, whatever model speaks it: its
 * own opening cue, else its scene's, else its character's style. What the page shows; a model
 * that would speak cues is sent none (`clipInputs`).
 */
export function cueInputs(
  line: CueLine & { text: string },
  character: Character,
  cues: Record<string, string>,
  narration: Project['narration'],
): { cue: string; inside: InsideCue[] } {
  const entry = cueFor(cues, line.key)
  const { opening, inside } = entry === undefined ? NONE : parseCued(entry, line.text)
  return { cue: opening || (sceneCueFor(line, cues, narration) ?? character.style ?? ''), inside }
}

/**
 * The inputs of a line's clip, or null when its speaker has no voice yet. The model is the draft
 * stage's of the voice's provider: everyday generation uses it. An ElevenLabs voice is spoken
 * with the project's ElevenLabs voice settings in place of Fish's temperature and top-p.
 */
export function clipInputs(
  line: CueLine & { text: string },
  character: Character | undefined,
  cues: Record<string, string>,
  pronounce: Record<string, string>,
  narration: Project['narration'],
  model?: string,
): ClipInputs | null {
  if (!character?.voice) return null
  const { output, generate } = narration
  const tts = ttsFor(narration.generate.fish, character)
  const voice = character.voice
  const eleven = narration.generate.elevenlabs
  const delivery =
    providerOf(voice) === 'elevenlabs'
      ? [eleven.stability, eleven.similarityBoost, eleven.style, tts.speed]
      : [tts.temperature, tts.topP, tts.speed]
  const made = model ?? modelForStage(narration, voice, 'draft')
  // A model that would speak a cue is sent none: editing one then changes nothing it makes.
  const { cue, inside } = readsCues(made)
    ? cueInputs(line, character, cues, narration)
    : { cue: '', inside: [] }
  return {
    model: made,
    voice,
    ...(character.voiceName === undefined ? {} : { voiceName: character.voiceName }),
    cue,
    inside,
    text: line.text,
    said: saidText(line.text, pronounce),
    settings: JSON.stringify([
      ...delivery,
      generate.chunkLimit,
      output.codec,
      output.bitrate,
      output.channels,
    ]),
  }
}

/** The clip's fingerprint, and the short hashes of the inputs that are not kept in the clear. */
export function fingerprint(inputs: ClipInputs): { fp: string; hashes: InputHashes } {
  return {
    fp: hash(
      JSON.stringify([
        inputs.model,
        inputs.voice,
        inputs.cue,
        inputs.said,
        inputs.settings,
        // Only when there are some: a clip made before cues inside stays up to date.
        ...(inputs.inside.length ? [inputs.inside] : []),
      ]),
      16,
    ),
    hashes: {
      cue: hash(inputs.inside.length ? JSON.stringify([inputs.cue, inputs.inside]) : inputs.cue, 8),
      text: hash(inputs.text, 8),
      said: hash(inputs.said, 8),
      settings: hash(inputs.settings, 8),
    },
  }
}

/** Whether the lock entry's fingerprint is the one these inputs give, `s1` clips counting as `s2.1-pro`. */
export function fingerprintMatches(entry: LockEntry, inputs: ClipInputs): boolean {
  if (entry.fp === fingerprint(inputs).fp) return true
  return (
    inputs.model === REPLACEMENT_MODEL &&
    entry.fp === fingerprint({ ...inputs, model: RETIRED_MODEL }).fp
  )
}

/**
 * Which inputs differ between the clip in the lock and the line now. A changed pronunciation shows
 * only when the words themselves are the same, since new words change how they are said too.
 */
export function staleReasons(
  entry: Pick<LockEntry, 'voice' | 'model' | 'hashes'>,
  inputs: ClipInputs,
): StaleReason[] {
  const { hashes } = fingerprint(inputs)
  const reasons: StaleReason[] = []
  if (entry.voice !== inputs.voice) reasons.push('voice')
  if (!sameModel(entry.model, inputs.model)) reasons.push('model')
  if (entry.hashes.cue !== hashes.cue) reasons.push('cue')
  if (entry.hashes.text !== hashes.text) reasons.push('text')
  else if (entry.hashes.said !== hashes.said) reasons.push('pronunciation')
  if (entry.hashes.settings !== hashes.settings) reasons.push('settings')
  return reasons
}

/** The values of a clip's inputs as the lock keeps them. */
export function madeFrom(inputs: ClipInputs): Made {
  return {
    ...(inputs.voiceName === undefined ? {} : { voiceName: inputs.voiceName }),
    cue: inputs.cue,
    ...(inputs.inside.length ? { inside: inputs.inside } : {}),
    text: inputs.text,
    said: inputs.said,
    settings: inputs.settings,
  }
}

/** What a clip was made with, as far as the studio kept it. */
export interface MadeClip {
  voice: string
  model: string
  made?: Made | undefined
}

/** What the studio calls a model in a sentence. */
function modelName(model: string): string {
  const fish: Record<string, string> = {
    s1: 'S1',
    's2.1-pro': 'S2.1 Pro',
    's2.1-pro-free': 'S2.1 Pro free',
  }
  return Object.hasOwn(fish, model) ? fish[model]! : elevenModelName(model)
}

/** A cue as a sentence shows it: without its brackets, or the cued line when cues are inside. */
function cueWords(cue: string, inside: InsideCue[], text: string): string {
  return inside.length ? composeCued(cue, inside, text) : cue.replace(/[[\]]/g, '').trim()
}

/** The names of the voice settings in the order `clipInputs` writes them, by provider. */
function settingNames(voice: string): { names: string[]; delivery: number } {
  const delivery =
    providerOf(voice) === 'elevenlabs'
      ? ['stability', 'similarity boost', 'style', 'speed']
      : ['temperature', 'top-p', 'speed']
  return {
    names: [...delivery, 'chunk limit', 'codec', 'bitrate', 'channels'],
    delivery: delivery.length,
  }
}

/** The settings string as names and values, in order. */
function settingValues(voice: string, settings: string): [string, string][] {
  const { names, delivery } = settingNames(voice)
  let values: unknown
  try {
    values = JSON.parse(settings)
  } catch {
    return []
  }
  if (!Array.isArray(values)) return []
  return values.map((value, i): [string, string] => [
    names[i] ?? `setting ${i + 1}`,
    i < delivery && typeof value === 'number' && Number.isInteger(value)
      ? value.toFixed(1)
      : String(value),
  ])
}

/** The settings that differ; when the old ones are not known, the voice's delivery settings now. */
function settingChange(was: MadeClip, now: ClipInputs): Change {
  const name = 'the settings'
  const next = settingValues(now.voice, now.settings)
  if (!was.made) {
    const delivery = next.slice(0, settingNames(now.voice).delivery)
    return { name, was: null, now: delivery.map(([n, v]) => `${n} ${v}`).join(', ') }
  }
  const before = new Map(settingValues(was.voice, was.made.settings))
  const after = new Map(next)
  const parts = [...new Set([...before.keys(), ...after.keys()])]
    .map((n) => ({ name: n, was: before.get(n) ?? 'none', now: after.get(n) ?? 'none' }))
    .filter((part) => part.was !== part.now)
  return { name, parts }
}

/**
 * What changed between a clip and its line now, one change for each of `reasons`, old and new.
 * `names` gives voices their names by id, for a clip that did not keep its voice's.
 */
export function staleChanges(
  reasons: StaleReason[],
  was: MadeClip,
  now: ClipInputs,
  names: Record<string, string> = {},
): Change[] {
  const old = was.made
  const nameOf = (voice: string) => (Object.hasOwn(names, voice) ? names[voice]! : null)
  return reasons.map((reason): Change => {
    switch (reason) {
      case 'voice':
        return {
          name: 'the voice',
          was: old?.voiceName ?? nameOf(was.voice),
          now: now.voiceName ?? nameOf(now.voice) ?? now.voice,
        }
      case 'model':
        return { name: 'the model', was: modelName(was.model), now: modelName(now.model) }
      case 'cue':
        return {
          name: 'the delivery cue',
          was: old ? cueWords(old.cue, old.inside ?? [], old.text) : null,
          now: cueWords(now.cue, now.inside, now.text),
          wording: true,
        }
      case 'text':
        return { name: 'the wording', was: old?.text ?? null, now: now.text, wording: true }
      case 'pronunciation':
        return { name: 'the pronunciation', was: old?.said ?? null, now: now.said, wording: true }
      case 'settings':
        return settingChange(was, now)
    }
  })
}

function hash(value: string, length: number): string {
  return createHash('sha256').update(value).digest('hex').slice(0, length)
}
