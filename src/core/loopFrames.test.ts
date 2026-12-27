import { describe, expect, test } from 'bun:test'
import { loopFrames, nearestUntrimmed } from './loopFrames'

describe('nearestUntrimmed', () => {
  const whole = 100 * 1152

  test('keeps a count that is not trimmed', () => {
    for (const over of [0, 577, 1151]) expect(nearestUntrimmed(whole + over)).toBe(whole + over)
  })

  test('moves a trimmed count to the nearest one that is kept', () => {
    expect(nearestUntrimmed(whole + 1)).toBe(whole)
    expect(nearestUntrimmed(whole + 288)).toBe(whole)
    expect(nearestUntrimmed(whole + 289)).toBe(whole + 577)
    expect(nearestUntrimmed(whole + 576)).toBe(whole + 577)
  })

  test('keeps a count under one frame', () => {
    expect(nearestUntrimmed(100)).toBe(100)
  })

  test('only ever gives a count that loopFrames keeps', () => {
    for (let frames = whole; frames < whole + 1152; frames++)
      expect(loopFrames(nearestUntrimmed(frames))).toBe(nearestUntrimmed(frames))
  })
})
