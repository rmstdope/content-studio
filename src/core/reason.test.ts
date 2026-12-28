import { describe, expect, it } from 'bun:test'
import { quotedReason } from './reason'
import { trimFailure } from './musicTrim'

describe('a reason quoted inside a sentence', () => {
  it('opens a sentence of the studio’s own in lower case, without its full stop', () => {
    expect(quotedReason('The music lock could not be read.')).toBe(
      'the music lock could not be read',
    )
  })

  it.each([
    'Assets/music/lock.json could not be written: permission denied',
    'Assets/My Music/a.mp3: permission denied',
    'Music: permission denied',
  ])('keeps %s as written', (reason) => {
    expect(quotedReason(reason)).toBe(reason)
    expect(trimFailure(3, reason, { inGame: false, undo: false })).toContain(reason)
  })
})
