import { describe, expect, it } from 'bun:test'
import { areaSpace } from './areaSpace'

describe('the pixels named areas are measured in', () => {
  it('is the picture’s own size up to 1920 × 1080', () => {
    for (const size of [
      { width: 1920, height: 1080 },
      { width: 320, height: 200 },
      { width: 480, height: 640 },
    ]) {
      expect(areaSpace(size)).toEqual(size)
    }
  })

  it('is the shape fitted inside 1920 × 1080 for a larger picture, in whole pixels', () => {
    expect(areaSpace({ width: 3840, height: 2160 })).toEqual({ width: 1920, height: 1080 })
    expect(areaSpace({ width: 2560, height: 1440 })).toEqual({ width: 1920, height: 1080 })
    expect(areaSpace({ width: 2160, height: 3840 })).toEqual({ width: 608, height: 1080 })
  })
})
