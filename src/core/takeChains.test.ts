import { describe, expect, test } from 'bun:test'
import { dropFromChains, takesOnMake, type ChainTake } from './takeChains'

/** A take; `from` is the take it was fine-tuned from, `at` when it was last in the game. */
const take = (n: number, from?: number, at?: number): ChainTake => ({
  n,
  ...(from === undefined ? {} : { fineTunedFrom: { take: from, words: 'w' } }),
  ...(at === undefined ? {} : { inGameAt: at }),
})

describe('takesOnMake', () => {
  test('takes that are no chain all show', () => {
    expect(takesOnMake([take(1), take(2)], 1)).toEqual({
      shown: [1, 2],
      hidden: [],
      owners: [],
      later: false,
    })
  })

  test('the take a chosen fine-tune was made from is hidden, and every one before it', () => {
    const takes = [take(1), take(3), take(4, 3), take(5, 4)]
    expect(takesOnMake(takes, 5)).toEqual({
      shown: [1, 5],
      hidden: [3, 4],
      owners: [5],
      later: false,
    })
  })

  test('after undo the later take is hidden', () => {
    expect(takesOnMake([take(3), take(4, 3, 1)], 3)).toEqual({
      shown: [3],
      hidden: [4],
      owners: [3],
      later: true,
    })
  })

  test('with another take chosen, the chain keeps the take the user was last at', () => {
    const at4 = [take(2), take(3, undefined, 1), take(4, 3, 2)]
    expect(takesOnMake(at4, 2).shown).toEqual([2, 4])
    const at3 = [take(2), take(3, undefined, 3), take(4, 3, 2)]
    expect(takesOnMake(at3, 2).shown).toEqual([2, 3])
  })

  test('where that is not known, the newest take of the chain shows, unless one is in the game', () => {
    const takes = [take(2), take(3), take(4, 3)]
    expect(takesOnMake(takes, 2).shown).toEqual([2, 4])
    expect(takesOnMake(takes, 3).shown).toEqual([2, 3])
    expect(takesOnMake(takes, null).shown).toEqual([2, 4])
  })

  test('two fine-tunes of one take both show', () => {
    const takes = [take(3, undefined, 2), take(4, 3, 1), take(5, 3)]
    expect(takesOnMake(takes, 5)).toEqual({
      shown: [4, 5],
      hidden: [3],
      owners: [4, 5],
      later: false,
    })
  })

  test('undoing to the take two were made from hides the newer and keeps the other', () => {
    const takes = [take(3, undefined, 2), take(4, 3, 1), take(5, 3, 3)]
    expect(takesOnMake(takes, 3)).toEqual({
      shown: [3, 4],
      hidden: [5],
      owners: [3],
      later: true,
    })
  })

  test('steps before and after are not all later', () => {
    const takes = [take(3, undefined, 1), take(4, 3, 3), take(5, 4, 2)]
    expect(takesOnMake(takes, 4)).toEqual({
      shown: [4],
      hidden: [3, 5],
      owners: [4],
      later: false,
    })
  })

  test('dropping a step in the middle brings both neighbours back', () => {
    const takes = [take(2), take(3, undefined, 1), take(5, 4, 2)]
    expect(takesOnMake(takes, 2).shown).toEqual([2, 3, 5])
  })

  test('several chains name every hidden take and every take they belong to', () => {
    const takes = [take(1), take(2), take(3), take(4, 3), take(5, 4), take(6, 5), take(7, 1)]
    expect(takesOnMake(takes, 6)).toEqual({
      shown: [2, 6, 7],
      hidden: [1, 3, 4, 5],
      owners: [6, 7],
      later: false,
    })
  })

  test('dropping a take leaves the other shown ones, though the step behind it was at more recently', () => {
    const takes = [take(2), take(3, undefined, 1), take(4, 3, 2), take(5, 3)]
    expect(takesOnMake(takes, 2).shown).toEqual([2, 4, 5])
    const rest = dropFromChains(takes, 4, 2)
    expect(takesOnMake(rest, 2).shown).toEqual([2, 5])
    // The take in the game stays the latest, for when the lock cannot be read.
    expect(rest.find((t) => t.n === 2)!.inGameAt).toBeGreaterThan(rest[2]!.inGameAt!)
  })

  test('dropping a take notes nothing when nothing shown would go', () => {
    const takes = [take(2), take(3, undefined, 1), take(4, 3, 2)]
    expect(dropFromChains(takes, 4, 2)).toEqual([take(2), take(3, undefined, 1)])
  })

  test('a fine-tune of the game’s own image is a chain of its own', () => {
    const takes = [{ n: 1, fineTunedFrom: { take: null, words: 'w' } }, take(2)]
    expect(takesOnMake(takes, null).shown).toEqual([1, 2])
  })
})
