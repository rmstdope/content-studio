import { describe, expect, it } from 'bun:test'
import { actStyleName } from './title'

describe('actStyleName', () => {
  it('names an act by its short title, and no list of no act, which has no style of its own', () => {
    expect(actStyleName({ title: 'Act I: The Lantern' })).toBe('Act I')
    expect(actStyleName({ title: 'Steam: store art', ownList: true })).toBe('an act')
  })
})
