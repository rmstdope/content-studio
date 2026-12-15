import { describe, expect, it } from 'bun:test'
import { fingerprint, madeFrom, staleChanges, staleReasons, type ClipInputs } from './fingerprint'
import type { LockEntry } from './resources'
import { piecesText, rowPieces } from './whatChanged'

const fishSettings = JSON.stringify([0.7, 0.7, 1, 200, 'mp3', 128, 1])
const before: ClipInputs = {
  model: 's1',
  voice: 'old-tom-id',
  voiceName: 'Old Tom',
  cue: '[weary]',
  inside: [],
  text: 'Back to the boat!',
  said: 'Back to the boat!',
  settings: fishSettings,
}

const entry = (inputs: ClipInputs, over: Partial<LockEntry> = {}): LockEntry => ({
  ...fingerprint(inputs),
  voice: inputs.voice,
  model: inputs.model,
  made: madeFrom(inputs),
  at: '2026-11-04T00:00:00.000Z',
  ...over,
})

/** What a row says of a clip made from `was`, for a line that would now be made from `now`. */
const said = (was: LockEntry, now: ClipInputs, names: Record<string, string> = {}) =>
  piecesText(rowPieces(staleChanges(staleReasons(was, now), was, now, names)))

describe('what a stale clip says changed', () => {
  it('gives the old and new voice, by name, and the model', () => {
    const now = {
      ...before,
      voice: 'harbour-id',
      voiceName: 'Harbourmaster',
      model: 'eleven_v3',
      settings: before.settings,
    }
    expect(said(entry(before), now)).toContain('the voice, Old Tom → Harbourmaster')
    expect(said(entry(before), now)).toContain('the model, S1 → Eleven v3')
  })

  it('gives the old and new wording, cue and pronunciation', () => {
    expect(
      said(entry(before), { ...before, text: 'Back to the boats!', said: 'Back to the boats!' }),
    ).toBe('the wording, “Back to the boat!” → “Back to the boats!”')
    expect(said(entry(before), { ...before, cue: '[whispered, tense]' })).toBe(
      'the delivery cue, “weary” → “whispered, tense”',
    )
    expect(said(entry(before), { ...before, said: 'Back to the bow-oat!' })).toBe(
      'the pronunciation, “Back to the boat!” → “Back to the bow-oat!”',
    )
  })

  it('shows a line with cues inside as the cued line', () => {
    const now = { ...before, inside: [{ at: 1, cue: '[sighs]' }] }
    expect(said(entry(before), now)).toBe(
      'the delivery cue, “weary” → “[weary] Back [sighs] to the boat!”',
    )
  })

  it('names only the settings that changed', () => {
    const now = { ...before, settings: JSON.stringify([0.7, 0.7, 1.1, 200, 'mp3', 192, 1]) }
    expect(said(entry(before), now)).toBe('the settings, speed 1.0 → 1.1, bitrate 128 → 192')
  })

  it('says not known for a clip made before the values were kept', () => {
    const { made: _made, ...old } = entry(before)
    const now = {
      ...before,
      voice: 'harbour-id',
      voiceName: 'Harbourmaster',
      text: 'Back to the boats!',
      said: 'Back to the boats!',
      settings: JSON.stringify([0.7, 0.7, 1.1, 200, 'mp3', 128, 1]),
    }
    expect(said(old, now, { 'old-tom-id': 'Old Tom' })).toBe(
      'the voice, Old Tom → Harbourmaster; the wording, not known → “Back to the boats!”; the settings, not known → temperature 0.7, top-p 0.7, speed 1.1',
    )
    // A voice nothing names is not known either.
    expect(said(old, now)).toStartWith('the voice, not known → Harbourmaster')
  })

  it('says none for a cue that was not there', () => {
    const now = { ...before, cue: '' }
    expect(said(entry(before), now)).toBe('the delivery cue, “weary” → none')
  })
})
