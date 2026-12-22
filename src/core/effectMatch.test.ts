import { describe, expect, it, test } from 'bun:test'
import {
  foldLabel,
  matchBar,
  matchHeadLine,
  matchMakingLine,
  matchOf,
  matchWord,
  makeSeconds,
  rankTakes,
  takesMade,
  type MatchView,
} from './effectMatch'

const scored = (score: number): MatchView => ({ state: 'scored', score })
const take = (n: number, match?: MatchView) => ({ n, match })

describe('words and bar', () => {
  test('close, fair and far fall where RetroQuest’s effects put them (as-ilrs)', () => {
    expect(matchWord(0.4)).toBe('close')
    expect(matchWord(0.39)).toBe('fair')
    expect(matchWord(0.3)).toBe('fair')
    expect(matchWord(0.29)).toBe('far')
  })
  test('the bar runs from 0.1 to 0.7, half of it at the close line', () => {
    expect(matchBar(-1)).toBe(0)
    expect(matchBar(0.1)).toBe(0)
    expect(matchBar(0.4)).toBeCloseTo(0.5)
    expect(matchBar(0.7)).toBe(1)
    expect(matchBar(9)).toBe(1)
    expect(matchBar(0.64) - matchBar(0.51)).toBeGreaterThan(0.2)
  })
})

describe('matchOf', () => {
  test('a score made against the words in use is shown', () => {
    expect(matchOf({ score: 0.2, against: 'a' }, 'a', null)).toEqual(scored(0.2))
  })
  test('a score against other words is compared again', () => {
    expect(matchOf({ score: 0.2, against: 'b' }, 'a', 'waiting')).toEqual({ state: 'comparing' })
  })
  test('a failed comparison', () => {
    expect(matchOf(undefined, 'a', { failed: 'x' })).toEqual({ state: 'failed' })
  })
})

describe('takesMade', () => {
  test('Small SFX makes three for each asked, unless extras are off', () => {
    expect(takesMade('small-sfx', 4, true)).toBe(12)
    expect(takesMade('small-sfx', 4, false)).toBe(4)
    expect(takesMade('open-1', 4, true)).toBe(4)
  })
})

describe('makeSeconds', () => {
  it('words the menu entries as the take figure gives them', () => {
    expect([3, 6, 12, 24].map((takes) => makeSeconds(takes, 2))).toEqual([6, 12, 25, 50])
  })
})

describe('rankTakes', () => {
  test('the best asked-for are shown, the rest folded in order', () => {
    const takes = [
      take(1, scored(0.1)),
      take(2, scored(0.4)),
      take(3, scored(0.2)),
      take(4, scored(0.4)),
    ]
    const { shown, rest } = rankTakes(takes, 2, true)
    expect(shown.map((t) => t.n)).toEqual([2, 4])
    expect(rest.map((t) => t.n)).toEqual([3, 1])
  })
  test('a take being compared goes at the end of the shown, a failed one last of the rest', () => {
    const takes = [
      take(1, { state: 'failed' }),
      take(2, scored(0.1)),
      take(3, { state: 'comparing' }),
      take(4, scored(0.3)),
      take(5, scored(0.2)),
    ]
    const { shown, rest } = rankTakes(takes, 2, true)
    expect(shown.map((t) => t.n)).toEqual([4, 5, 3])
    expect(rest.map((t) => t.n)).toEqual([2, 1])
  })
  test('takes that could not be compared fill the shown up to the number asked', () => {
    const failed = Array.from({ length: 12 }, (_, i) => take(i + 1, { state: 'failed' }))
    const all = rankTakes(failed, 4, true)
    expect(all.shown.map((t) => t.n)).toEqual([1, 2, 3, 4])
    expect(all.rest).toHaveLength(8)
    const some = rankTakes([take(1, scored(0.2)), ...failed.slice(1)], 4, true)
    expect(some.shown.map((t) => t.n)).toEqual([1, 2, 3, 4])
  })
  test('fewer takes than asked are all shown with no fold', () => {
    const { shown, rest } = rankTakes([take(1, scored(0.1)), take(2, scored(0.3))], 4, true)
    expect(shown.map((t) => t.n)).toEqual([2, 1])
    expect(rest).toEqual([])
  })
  test('without a matching model takes stay in the order made, none folded', () => {
    const { shown, rest } = rankTakes([take(3), take(1), take(2)], 1, false)
    expect(shown.map((t) => t.n)).toEqual([1, 2, 3])
    expect(rest).toEqual([])
  })
})

describe('the words', () => {
  test('fold', () => {
    expect(foldLabel(8, false)).toBe('▸ 8 more takes, further from the description')
    expect(foldLabel(1, true)).toBe('▾ 1 more take, further from the description')
  })
  test('head lines', () => {
    const base = { listed: 12, batches: 1, reworded: false }
    expect(matchHeadLine({ ...base, made: 12, asked: 4 })).toBe(
      'Made 12. The 4 closest to the description are first.',
    )
    expect(matchHeadLine({ ...base, made: 24, asked: 8, batches: 2 })).toBe(
      '8 takes asked for, 24 made. The 8 closest to the description are first.',
    )
    expect(matchHeadLine({ ...base, made: 2, listed: 2, asked: 4 })).toBe(
      'Made 2. The closest to the description is first.',
    )
    expect(matchHeadLine({ ...base, made: 12, asked: 4, reworded: true })).toBe(
      'Made 12. The 4 closest to the description are first. Put in order again for the new description.',
    )
  })
  test('with one take asked for, the one closest is named without a number', () => {
    const base = { listed: 3, batches: 1, reworded: false }
    expect(matchHeadLine({ ...base, made: 3, asked: 1 })).toBe(
      'Made 3. The closest to the description is first.',
    )
  })
  test('counts what was made, however many takes are left in the list', () => {
    const base = { batches: 1, asked: 4, reworded: false }
    expect(matchHeadLine({ ...base, made: 12, listed: 10 })).toBe(
      'Made 12. The 4 closest to the description are first.',
    )
    expect(matchHeadLine({ ...base, made: 12, listed: 3 })).toBe(
      'Made 12. The closest to the description is first.',
    )
    expect(matchHeadLine({ ...base, made: 24, listed: 3, batches: 2 })).toBe(
      '4 takes asked for, 24 made. The closest to the description is first.',
    )
  })
  test('while making', () => {
    expect(matchMakingLine({ total: 12, made: 5, left: '15 s' })).toBe(
      'Making 12 takes · 5 made, about 15 s left. The best so far are first; the order changes as takes come in.',
    )
  })
})
