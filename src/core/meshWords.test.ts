import { describe, expect, test } from 'bun:test'
import { applyWords, keepWords, meshWords } from './meshWords'

const game = 'An oak chest'

describe('meshWords', () => {
  test('without an edit the words are the game’s', () => {
    expect(meshWords(undefined, game)).toEqual({ text: game, game, mine: false })
  })

  test('the person’s words are used, the game’s unchanged since', () => {
    expect(meshWords({ words: 'A low chest', gameWords: game }, game)).toEqual({
      text: 'A low chest',
      game,
      mine: true,
    })
  })

  test('a change in the game says what it said before', () => {
    expect(meshWords({ words: 'A low chest', gameWords: game }, 'A silver chest')).toEqual({
      text: 'A low chest',
      game: 'A silver chest',
      mine: true,
      before: game,
    })
  })
})

describe('applyWords', () => {
  test('writes new words with the game’s words of the time', () => {
    expect(applyWords(undefined, '  A low chest ', game)).toEqual({
      words: 'A low chest',
      gameWords: game,
    })
  })

  test('further writing leaves what the game said, until answered', () => {
    const edit = { words: 'A low chest', gameWords: game }
    expect(applyWords(edit, 'A tall chest', 'A silver chest')).toEqual({
      words: 'A tall chest',
      gameWords: game,
    })
  })

  test('an emptied box or the game’s own words typed back go back to the game’s', () => {
    const edit = { words: 'A low chest', gameWords: game }
    expect(applyWords(edit, '  ', game)).toBeUndefined()
    expect(applyWords(edit, game, game)).toBeUndefined()
  })

  test('keeping mine takes the game’s words as seen', () => {
    expect(keepWords({ words: 'A low chest', gameWords: game }, 'A silver chest')).toEqual({
      words: 'A low chest',
      gameWords: 'A silver chest',
    })
  })
})
