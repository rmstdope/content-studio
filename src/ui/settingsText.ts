/** The words of a setting opened on the Settings page: what it affects, and what a save did. */
import type { ClipWording, SettingData } from '../core/settingsEdit'
import type { ClipTally, SettingEffect } from '../services/settingsEdit'
import { plural } from './format'

/**
 * What the effect box says, its first words in bold: warm when something made goes out of date (or
 * is otherwise affected), good when clips only come back up to date.
 */
export interface EffectWords {
  tone: 'warm' | 'calm' | 'good'
  strong?: string
  rest: string
  /** The clips that come back, told in the same box after the ones that go out of date. */
  more?: { strong: string; rest: string }
}

const NOTHING = 'Nothing already made is affected. '

/** What changes from now on, for a setting that affects nothing made. */
function later(key: string): string {
  if (key === 'narration.generate.takes') return 'Lines recorded from now on get this many takes.'
  if (key === 'narration.generate.parallel') {
    return 'Work started from now on runs this many requests at once.'
  }
  if (key === 'narration.generate.transcriber' || key === 'narration.generate.whisperModel') {
    return 'Takes made from now on are checked with it.'
  }
  if (key.startsWith('narration.audition.')) return 'Auditions from now on use it.'
  if (key.startsWith('images.')) return 'Image takes made from now on are this size.'
  return 'Only the words the studio shows change.'
}

/** Parts by their place in play order, as the game names them: "Act 1, Act 2 and Act 3". */
function partsText(label: string, parts: number[]): string {
  const names = parts.map((part) => `${label} ${part}`)
  const last = names.pop()!
  return names.length ? `${names.join(', ')} and ${last}` : last
}

/** Whose clips a tally holds, and where. */
function which(wording: ClipWording, tally: ClipTally, partLabel: string): string {
  const { count, voices } = tally
  const where = partsText(partLabel, tally.parts)
  if (wording === 'all') {
    const every = voices === 1 ? 'one voice' : voices === 2 ? 'both voices' : `all ${voices} voices`
    return `every clip in ${where}, in ${every}`
  }
  const theClips = count === 1 ? 'the clip of' : 'the clips of'
  if (wording === 'fish') {
    return `${theClips} ${voices === 1 ? 'the Fish voice' : `the ${voices} Fish voices`}, in ${where}`
  }
  const own =
    voices === 1
      ? "the voice that doesn't set its own speed"
      : `the ${voices} voices that don't set their own speed`
  return `${theClips} ${own}, in ${where}`
}

/** "3 scenes will show as off their loudness" and its singular. */
const offScenes = (count: number) => `${count === 1 ? 'its' : 'their'} loudness`

/** What lines are said to be, by the check that would turn them weak. */
const LINES_WHY = {
  words: 'not heard well',
  voice: 'not like their cast voice',
  pace: 'too slow or too fast',
}

/** What the effect box says of the clips a setting puts out of date and brings back. */
function clipWords(
  { wording, back, ...out }: Extract<SettingEffect, { kind: 'clips' }>,
  partLabel: string,
): EffectWords {
  const theyAre = (tally: ClipTally) =>
    ` ${tally.count === 1 ? "It's" : "They're"} ${which(wording, tally, partLabel)}`
  const goes: EffectWords | null = out.count
    ? {
        tone: 'warm',
        strong: `${plural(out.count, 'narration clip')} will be out of date.`,
        rest: `${theyAre(out)}. ${out.count === 1 ? 'It' : 'Each'} will show as needing a new take; nothing is made again until you make it.`,
      }
    : null
  if (!back.count) {
    return goes ?? { tone: 'calm', rest: `${NOTHING}Clips made from now on use it.` }
  }
  const rest = `${theyAre(back)}, made with this value.`
  if (goes) {
    const others = plural(back.count, 'other')
    return { ...goes, more: { strong: `${others} will be up to date again.`, rest } }
  }
  return {
    tone: 'good',
    strong: `${plural(back.count, 'narration clip')} will be up to date again.`,
    rest: `${rest} Nothing is made again.`,
  }
}

/** What the effect box says of an effect of the setting at `key`. */
export function effectWords(effect: SettingEffect, key: string, partLabel: string): EffectWords {
  if (effect.kind === 'none') return { tone: 'calm', rest: `${NOTHING}${later(key)}` }
  if (effect.kind === 'clips') return clipWords(effect, partLabel)
  if (effect.kind === 'lines') {
    return {
      tone: 'warm',
      strong: `${plural(effect.after, 'line')} will show as ${LINES_WHY[effect.why ?? 'words']}`,
      rest: `, instead of ${effect.now} now. Nothing is made again; you choose what to record again.`,
    }
  }
  return {
    tone: 'warm',
    strong: `${plural(effect.after, 'scene')} will show as off ${offScenes(effect.after)}`,
    rest: `, instead of ${effect.now} now. Nothing is mixed again.`,
  }
}

/** The line under a row after its save. */
export function savedWords(effect: SettingEffect): string {
  if (effect.kind === 'clips') {
    const { count, back } = effect
    const said = ['Saved']
    if (count) said.push(`${plural(count, 'clip')} now out of date`)
    // The noun is named once: after the out-of-date count, only the number.
    if (back.count) said.push(`${count ? back.count : plural(back.count, 'clip')} up to date again`)
    return said.join(' · ')
  }
  if (effect.kind === 'lines' && effect.after) {
    return `Saved · ${plural(effect.after, 'line')} now ${LINES_WHY[effect.why ?? 'words']}`
  }
  if (effect.kind === 'scenes' && effect.after) {
    return `Saved · ${plural(effect.after, 'scene')} now off ${offScenes(effect.after)}`
  }
  return 'Saved'
}

/** The title of an opened row: the setting's name with its first letter lowered. */
export function newName(name: string): string {
  return `New ${name.startsWith('Whisper') ? name : name.charAt(0).toLowerCase() + name.slice(1)}`
}

/** A setting's value in words. */
export function valueWords(value: SettingData): string {
  if (typeof value !== 'object') return value === '' ? 'none' : String(value)
  const phrases = Object.entries(value).map(([code, phrase]) => `${code}: ${phrase}`)
  return phrases.length ? phrases.join(' · ') : 'none'
}
