import { describe, expect, it } from 'bun:test'
import { LineTakeSchema, takesView, type LineTake } from './lineTakes'
import { listPieces, piecesText } from './whatChanged'

const take = (id: string, at: string, fp: string): LineTake => ({
  version: 1,
  id,
  at,
  fp,
  model: 's2.1-pro-free',
  seconds: 1.5,
  heard: 0.9,
  timed: [{ word: 'Hi', start: 0, end: 1.5 }],
  words: ['Hi'],
  missed: [],
})

describe('takesView', () => {
  it('lists takes newest first, marking those made from today’s inputs', () => {
    const older = take('a'.repeat(16), '2026-10-25T10:00:00Z', 'old')
    const newer = take('b'.repeat(16), '2026-10-25T11:00:00Z', 'now')
    expect(takesView([older, newer], 'now')).toEqual([
      {
        id: 'b'.repeat(16),
        at: newer.at,
        seconds: 1.5,
        heard: 0.9,
        alike: null,
        pace: null,
        current: true,
      },
      {
        id: 'a'.repeat(16),
        at: older.at,
        seconds: 1.5,
        heard: 0.9,
        alike: null,
        pace: null,
        current: false,
        changes: null,
      },
    ])
  })

  it('says what changed since a stale take, when the take kept what it was made from', () => {
    const inputs = {
      model: 's2.1-pro-free',
      voice: 'v',
      cue: '',
      inside: [],
      text: 'Boats!',
      said: 'Boats!',
      settings: '[0.7,0.7,1,200,"mp3",128,1]',
    }
    const made = { cue: '', text: 'Boat!', said: 'Boat!', settings: inputs.settings }
    const kept = { ...take('a'.repeat(16), '2026-10-25T10:00:00Z', 'old'), voice: 'v', made }
    const bare = take('b'.repeat(16), '2026-10-25T09:00:00Z', 'old')
    const listed = takesView([kept, bare], 'now', { inputs })
    expect(piecesText(listPieces(listed[0]!.changes!))).toBe('the wording, “Boat!” → “Boats!”')
    expect(listed[1]!.changes).toBeNull()
  })

  it('refuses a file that is not a take', () => {
    expect(LineTakeSchema.safeParse({ version: 1, id: 'short' }).success).toBe(false)
    expect(LineTakeSchema.safeParse(take('c'.repeat(16), 'now', 'f')).success).toBe(true)
  })
})
