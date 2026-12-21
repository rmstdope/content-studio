import { describe, expect, it } from 'bun:test'
import { MIN_PACE_LINES, paceCheck, spokenLength, usualPaces } from './pace'

const text = 'This is a line of about thirty letters'

describe('spokenLength', () => {
  it('counts letters and digits only', () => {
    expect(spokenLength('Hi, Mira! 42…')).toBe(8)
  })
})

describe('usualPaces', () => {
  it('is the median seconds per character of each speaker, over lines long enough', () => {
    const lines = [
      ...[1, 2, 3].map((n) => ({ speaker: 'mira', text, seconds: n })),
      { speaker: 'mira', text: 'Hi', seconds: 99 },
      { speaker: 'aren', text, seconds: 2 },
    ]
    const usual = usualPaces(lines)
    expect(usual.mira?.recorded).toBe(3)
    expect(usual.mira?.perLetter).toBeCloseTo(2 / spokenLength(text))
    expect(usual.aren?.recorded).toBe(1)
  })
})

describe('paceCheck', () => {
  const lines = Array.from({ length: MIN_PACE_LINES }, () => ({
    speaker: 'mira',
    text,
    seconds: 2,
  }))
  const usual = usualPaces(lines)
  const check = (seconds: number, said = text) =>
    paceCheck({ speaker: 'mira', text: said, seconds }, usual, 1.5)

  it('passes a take within the limit either way, and says how long the usual pace takes', () => {
    expect(check(2.9)).toMatchObject({ state: 'ok', usualSeconds: 2 })
    expect(check(1.4).state).toBe('ok')
  })
  it('is slow or fast beyond the limit, with the ratio', () => {
    expect(check(4.9)).toMatchObject({ state: 'slow', ratio: 2.45 })
    expect(check(1)).toMatchObject({ state: 'fast', ratio: 0.5 })
  })
  it('does not judge a line too short, or a character with too few lines, and never weakens', () => {
    expect(check(9, 'Hi')).toMatchObject({ state: 'short' })
    const few = paceCheck({ speaker: 'mira', text, seconds: 9 }, usualPaces(lines.slice(1)), 1.5)
    expect(few).toMatchObject({ state: 'few', recorded: MIN_PACE_LINES - 1 })
    expect(paceCheck({ speaker: 'zed', text, seconds: 9 }, usual, 1.5).state).toBe('few')
  })
})
