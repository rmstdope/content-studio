import { describe, expect, test } from 'bun:test'
import { applySettings, applyWords, keepWords, MeshEditsSchema, meshWords } from './meshWords'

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

describe('applySettings', () => {
  const usual = { height: null, detail: 'normal', texture: 512, colour: 'picture' } as const
  const creature = { height: 0.6, kind: 'creature' } as const

  test('keeps only what is not as usual', () => {
    expect(applySettings(undefined, { ...usual, height: 0.8, detail: 'high' }, creature)).toEqual({
      height: 0.8,
      detail: 'high',
    })
    expect(applySettings(undefined, usual, creature)).toBeUndefined()
    expect(applySettings({ colour: 'own' }, usual, creature)).toBeUndefined()
  })

  test('keeps 1024 for a humanoid only', () => {
    const humanoid = { height: 1.8, kind: 'humanoid' } as const
    const sharp = { ...usual, texture: 1024 } as const
    expect(applySettings(undefined, sharp, humanoid)).toEqual({ texture: 1024 })
    expect(applySettings({ texture: 1024 }, usual, humanoid)).toBeUndefined()
    expect(applySettings(undefined, sharp, creature)).toBeUndefined()
    expect(applyWords({ texture: 1024 }, 'A low chest', game)).toMatchObject({ texture: 1024 })
    expect(MeshEditsSchema.safeParse({ guard: { texture: 512 } }).success).toBe(false)
  })

  test('keeps a prop’s Normal, and not its Low', () => {
    const prop = { height: 0.6, kind: 'prop' } as const
    expect(applySettings(undefined, usual, prop)).toEqual({ detail: 'normal' })
    expect(applySettings({ detail: 'low' }, { ...usual, detail: 'low' }, prop)).toBeUndefined()
    expect(MeshEditsSchema.safeParse({ chest: { detail: 'normal' } }).success).toBe(true)
  })

  test('takes the game’s height as going back to it', () => {
    expect(applySettings({ height: 0.8 }, { ...usual, height: 0.6 }, creature)).toBeUndefined()
  })

  test('leaves the words, and words leave the settings', () => {
    const edit = { words: 'A low chest', gameWords: game, detail: 'low' as const }
    expect(applySettings(edit, usual, creature)).toEqual({ words: 'A low chest', gameWords: game })
    expect(applyWords(edit, '', game)).toEqual({ detail: 'low' })
    expect(applyWords(edit, 'A tall chest', game)).toEqual({ ...edit, words: 'A tall chest' })
    expect(keepWords({ detail: 'low' }, 'A silver chest')).toEqual({ detail: 'low' })
    expect(meshWords({ detail: 'low' }, game)).toEqual({ text: game, game, mine: false })
  })
})
