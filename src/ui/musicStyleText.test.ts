import { describe, expect, it } from 'bun:test'
import type { MusicListSummary } from '../core/music'
import {
  acceptLabel,
  acceptQuestion,
  acceptedLine,
  confirmLabel,
  earlierTag,
  olderAdvice,
  olderByList,
  olderLine,
  stillLine,
} from './musicStyleText'

const row = (id: string, changed: string[]) => ({ id, title: id.toUpperCase(), changed })
const lists = [
  { id: 'act1', kind: 'act', title: 'Act I: The Lantern', tracks: [row('a', ['style'])] },
  { id: 'act2', kind: 'act', title: 'Act II: The Road', tracks: [row('b', ['brief'])] },
  { id: 'stingers', kind: 'stingers', title: 'Stingers', tracks: [row('c', ['style', 'key'])] },
] as unknown as MusicListSummary[]

describe('the tracks older than the style', () => {
  it('counts those whose style words changed, by list, leaving out lists with none', () => {
    expect(olderByList(lists, (t) => t.changed.includes('style'))).toEqual([
      { id: 'act1', kind: 'act', name: 'Act I', tracks: [{ id: 'a', title: 'A' }] },
      { id: 'stingers', kind: 'stingers', name: 'Stingers', tracks: [{ id: 'c', title: 'C' }] },
    ])
  })

  it('says one and many', () => {
    expect(olderLine(1)).toBe('1 track plays a take made before this style.')
    expect(olderLine(38)).toBe('38 tracks play a take made before this style.')
    expect(olderAdvice(38)).toBe(
      'The game keeps playing them. Make new takes to hear the style, or Accept to count them as up to date.',
    )
    expect(olderAdvice(1)).toBe(
      'The game keeps playing it. Make new takes to hear the style, or Accept to count it as up to date.',
    )
    expect([acceptLabel(38), acceptLabel(1)]).toEqual(['Accept all 38', 'Accept it'])
    expect(acceptQuestion(38, 'x')).toBe(
      'Accept all 38? They will count as made in this style, and nothing will mark them as older. The music itself does not change. This cannot be undone.',
    )
    expect(acceptQuestion(1, 'Village lane')).toBe(
      'Accept Village lane? It will count as made in this style, and nothing will mark it as older. The music itself does not change. This cannot be undone.',
    )
    expect([confirmLabel(38), confirmLabel(1)]).toEqual(['Accept 38 tracks', 'Accept 1 track'])
    expect(acceptedLine(36)).toBe('36 tracks now count as up to date with this style.')
    expect(acceptedLine(1)).toBe('1 track now counts as up to date with this style.')
    expect(stillLine(2)).toBe('2 are still marked: something else about them changed too.')
    expect(stillLine(1)).toBe('1 is still marked: something else about it changed too.')
  })

  it('tags a take with what is earlier about it', () => {
    expect(earlierTag({ earlier: false })).toBeNull()
    expect(earlierTag({ earlier: true })).toBe('brief')
    expect(earlierTag({ earlier: true, earlierOf: 'style' })).toBe('style')
    expect(earlierTag({ earlier: true, earlierOf: 'both' })).toBe('brief and style')
  })
})
