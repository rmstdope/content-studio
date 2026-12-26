import { describe, expect, it } from 'bun:test'
import { MusicStyleSchema, applyStyleWords, formatMusicStyle, styleWordsFor } from './musicStyle'

const style = { game: 'small folk group', acts: { act1: 'homely', act2: 'grand' } }

describe('the music style file', () => {
  it('reads the words for the game and per act, both optional', () => {
    expect(MusicStyleSchema.parse(style)).toEqual(style)
    expect(MusicStyleSchema.parse({})).toEqual({ acts: {} })
  })

  it('refuses a key it does not know, so nothing typed by hand is silently lost', () => {
    expect(MusicStyleSchema.safeParse({ gmae: 'x' }).success).toBe(false)
  })

  it('is written with the game first and the acts in id order', () => {
    expect(formatMusicStyle({ acts: { act2: 'b', act1: 'a' }, game: 'g' })).toBe(
      '{\n "game": "g",\n "acts": {\n  "act1": "a",\n  "act2": "b"\n }\n}\n',
    )
    expect(formatMusicStyle({ acts: {} })).toBe('{}\n')
  })
})

describe('applyStyleWords', () => {
  it('sets the words, trimmed, and takes emptied words away', () => {
    expect(applyStyleWords(style, null, '  new  ').game).toBe('new')
    expect(applyStyleWords(style, null, ' ').game).toBeUndefined()
    expect(applyStyleWords(style, 'act3', 'cold').acts.act3).toBe('cold')
    expect(applyStyleWords(style, 'act1', '').acts).toEqual({ act2: 'grand' })
  })
})

describe('styleWordsFor', () => {
  it('gives a loop the game’s words and its act’s', () => {
    expect(styleWordsFor(style, 'act1', 'loop', true)).toEqual({
      game: 'small folk group',
      act: 'homely',
    })
  })

  it('leaves the act’s words out of a loop that says so, and of every stinger', () => {
    expect(styleWordsFor(style, 'act1', 'loop', false)).toEqual({
      game: 'small folk group',
      act: '',
    })
    expect(styleWordsFor(style, 'act1', 'stinger', true)?.act).toBe('')
  })

  it('is nothing at all without any words', () => {
    expect(styleWordsFor({ acts: {} }, 'act1', 'loop', true)).toBeUndefined()
  })
})
