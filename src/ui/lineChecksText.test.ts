import { describe, expect, it } from 'bun:test'
import type { LineState } from '../core/planner'
import type { PaceCheck } from '../core/pace'
import { paceRow, voiceRow, wordsRow } from './lineChecksText'

const line = (overrides: Partial<LineState> = {}) =>
  ({ speaker: 'mira', heard: null, alike: null, pace: null, ...overrides }) as LineState
const pace = (overrides: Partial<PaceCheck>): PaceCheck => ({
  state: 'ok',
  ratio: 1,
  seconds: 2.7,
  usualSeconds: 2.7,
  recorded: 20,
  ...overrides,
})

describe('voiceRow', () => {
  it('says a voice that does not pass, with the number against what passes', () => {
    expect(voiceRow(line({ alike: 0.61 }), 0.75, true)).toEqual({
      tone: 'weak',
      sentence: "Doesn't sound like Mira's cast voice.",
      detail: '61% alike; 75% or more passes.',
    })
  })
  it('says a voice that passes', () => {
    expect(voiceRow(line({ alike: 0.88 }), 0.75, true)).toEqual({
      tone: 'ok',
      sentence: "Sounds like Mira's cast voice.",
      detail: '88% alike.',
    })
  })
  it('says when the voice was not checked yet, and when it cannot be compared', () => {
    expect(voiceRow(line(), 0.75, true)).toEqual({
      tone: 'muted',
      sentence: 'Not checked yet. Check the voices from the Generate panel above.',
      detail: null,
    })
    expect(voiceRow(line(), 0.75, false)).toEqual({
      tone: 'muted',
      sentence:
        "Can't compare: Mira's cast voice has no take kept to compare with. Audition Mira again to have one.",
      detail: null,
    })
  })
})

describe('paceRow', () => {
  it('says slower or faster, with the take against the usual length and the limit', () => {
    expect(
      paceRow(line({ pace: pace({ state: 'slow', seconds: 4.9, usualSeconds: 2.7 }) }), 1.5),
    ).toEqual({
      tone: 'weak',
      sentence: 'Slower than Mira usually speaks.',
      detail:
        "4.9 s, where Mira's usual pace takes 2.7 s; up to 1.5 times slower or faster passes.",
    })
    expect(paceRow(line({ pace: pace({ state: 'fast' }) }), 1.5).sentence).toBe(
      'Faster than Mira usually speaks.',
    )
  })
  it('says a pace that passes, and the lines it cannot judge, in the muted tone', () => {
    expect(paceRow(line({ pace: pace({}) }), 1.5)).toMatchObject({
      tone: 'ok',
      sentence: 'As Mira usually speaks.',
    })
    expect(paceRow(line({ pace: pace({ state: 'short' }) }), 1.5)).toEqual({
      tone: 'muted',
      sentence: 'Too short to judge its pace.',
      detail: null,
    })
    expect(paceRow(line({ pace: pace({ state: 'few', recorded: 7 }) }), 1.5)).toEqual({
      tone: 'muted',
      sentence: "Too few of Mira's lines to know Mira's usual pace: 7 recorded, 8 needed.",
      detail: null,
    })
  })
})

describe('paceRow, without a length', () => {
  it('says the length is not known', () => {
    expect(paceRow(line({ pace: null }), 1.5).sentence).toBe(
      "Its length is not known, so its pace can't be judged.",
    )
  })
})

describe('wordsRow', () => {
  it('says all heard, or the share and what passes', () => {
    expect(wordsRow(line({ heard: 1 }), 0.9)).toMatchObject({ tone: 'ok', sentence: 'All heard.' })
    expect(wordsRow(line({ heard: 0.8 }), 0.9)).toEqual({
      tone: 'weak',
      sentence: 'Whisper heard 80% of the words.',
      detail: '90% or more passes.',
    })
  })
})
