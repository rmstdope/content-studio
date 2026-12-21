import { describe, expect, it } from 'bun:test'
import { cosine, weakReasons } from './lineChecks'
import type { PaceCheck } from './pace'

const pace = (state: PaceCheck['state']): PaceCheck => ({
  state,
  ratio: null,
  seconds: 1,
  usualSeconds: null,
  recorded: 0,
})
const limits = { minHeard: 0.9, minAlike: 0.75 }

describe('cosine', () => {
  it('is 1 for the same direction, 0 for a right angle, and 0 for no sound', () => {
    expect(cosine([1, 2], [2, 4])).toBeCloseTo(1)
    expect(cosine([1, 0], [0, 1])).toBe(0)
    expect(cosine([0, 0], [1, 1])).toBe(0)
  })
})

describe('weakReasons', () => {
  it('lists voice, pace, words, in that order, for what fails', () => {
    expect(weakReasons({ heard: 0.8, alike: 0.6, pace: pace('slow') }, limits)).toEqual([
      'voice',
      'pace',
      'words',
    ])
    expect(weakReasons({ heard: 0.95, alike: 0.6, pace: pace('ok') }, limits)).toEqual(['voice'])
    expect(weakReasons({ heard: 0.8, alike: 0.9, pace: pace('fast') }, limits)).toEqual([
      'pace',
      'words',
    ])
  })
  it('passes a check that was not made or cannot be', () => {
    expect(weakReasons({ heard: undefined, alike: undefined, pace: pace('few') }, limits)).toEqual(
      [],
    )
    expect(weakReasons({ heard: 0.9, alike: 0.75, pace: pace('short') }, limits)).toEqual([])
  })
})
