import { describe, expect, it } from 'bun:test'
import { gameState, gameWords, patchGapText, patchMarkText, type GameState } from './gameLook'

const opts: Parameters<typeof gameState>[3] = {
  lookKey: 'k',
  lookError: null,
  unreadable: new Set<string>(),
  epoch: 0,
}
const state = (
  take: Parameters<typeof gameState>[2],
  over: Partial<Parameters<typeof gameState>[3]> = {},
) => gameState('/api/t', 8, take, { ...opts, ...over })
const srcOf = (s: GameState) => (s.kind === 'shown' ? s.src : null)

describe('where a take’s game picture stands', () => {
  it('has another address when the worn edges are kept (as-ytjr)', () => {
    const window = { x: 1, y: 1, width: 10, height: 10 }
    expect(srcOf(state({ look: 'ready', edges: { state: 'cut', window } }))).not.toBe(
      srcOf(state({ look: 'ready', edges: { state: 'kept', window } })),
    )
  })

  it('has another address for a JPEG picture, so the browser asks again (as-lnbi)', () => {
    expect(srcOf(state({ look: 'ready' }, { jpeg: true }))).not.toBe(
      srcOf(state({ look: 'ready' })),
    )
  })

  it('shows a picture that is there, and says an old look', () => {
    expect(state({ look: 'ready' })).toMatchObject({ kind: 'shown', old: false })
    expect(state({ look: 'old' })).toMatchObject({ kind: 'shown', old: true })
    expect(srcOf(state({ look: 'ready' }))).toStartWith('/api/t/game?v=')
  })

  it('keeps an old picture up, at the same address, while the new one is being made', () => {
    const before = state({ look: 'old' })
    const during = state({ look: 'bringing', held: 'old' })
    expect(during).toEqual(before)
    expect(srcOf(state({ look: 'ready' }))).not.toBe(srcOf(before))
  })

  it('says why there is no picture', () => {
    expect(state({ look: 'bringing' }).kind).toBe('bringing')
    expect(state({ look: 'missing' }).kind).toBe('never')
    expect(state({ look: 'missing', why: 'upscaler' }).kind).toBe('upscaler')
    expect(state({ look: 'missing', why: 'lost' }).kind).toBe('lost')
    expect(state({ look: 'ready' }, { lookError: 'Bad palette.' })).toEqual({
      kind: 'style',
      text: 'Bad palette.',
    })
  })

  it('shows no old picture made for another shape than the image now has', () => {
    expect(state({ look: 'old', reshaped: true })).toEqual({ kind: 'reshaped' })
    expect(state({ look: 'bringing', held: 'old', reshaped: true })).toEqual({ kind: 'bringing' })
    expect(gameWords({ kind: 'reshaped' })).toEqual({
      title: "The game's picture was made for another size.",
      detail: 'Bring it with the button at the top of the page.',
      error: false,
    })
    expect(patchGapText('reshaped', 'Bucket taken').rest).toBe(
      'Its picture was made for another size. Bring it with the button at the top of the page.',
    )
    expect(patchMarkText({ kind: 'reshaped' })).toBe('Other size')
  })

  it('counts a picture that failed to load as one that cannot be read', () => {
    const src = srcOf(state({ look: 'ready' }))!
    expect(state({ look: 'ready' }, { unreadable: new Set([src]) }).kind).toBe('lost')
  })

  it('asks for the picture of a take it has no word about, and lets loading tell', () => {
    expect(state(undefined).kind).toBe('shown')
  })

  it('uses the agreed words', () => {
    expect(gameWords({ kind: 'bringing' })).toEqual({
      title: "Bringing to the game's look…",
      detail: "The game's picture shows here by itself when it is ready.",
      error: false,
    })
    expect(gameWords({ kind: 'lost' }).error).toBe(true)
    expect(gameWords({ kind: 'style', text: 'Bad.' })).toEqual({ title: 'Bad.', error: true })
    expect(patchGapText('upscaler', 'Bucket taken')).toEqual({
      lead: 'Bucket taken is not on this picture.',
      rest: 'It is waiting for the upscaler, which is not on this computer. The download is at the top of the page.',
    })
    expect(patchMarkText({ kind: 'never' })).toBe('Not brought')
    expect(patchMarkText({ kind: 'shown', src: '', old: true })).toBe('Old look')
    expect(patchMarkText({ kind: 'shown', src: '', old: false })).toBeNull()
  })
})
