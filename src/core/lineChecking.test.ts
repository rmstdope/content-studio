import { describe, expect, it } from 'bun:test'
import { checkTrouble, lineWait, troubleWords, waitSentence } from './lineChecking'

const card = { name: 'GeForce RTX 5060 Ti', memoryMiB: 16311 }
const model = 'mlx-community/whisper-large-v3-turbo'

describe('lineWait', () => {
  it('makes lines wait without a card, or with a model the PC cannot run', () => {
    expect(lineWait({ transcriber: 'mlx-whisper', cards: [], model })).toBe('no-card')
    expect(lineWait({ transcriber: 'mlx-whisper', cards: [card], model: 'my-own/w' })).toBe('model')
    expect(lineWait({ transcriber: 'mlx-whisper', cards: [card], model })).toBeNull()
  })

  it('does not wait in a project that checks nothing', () => {
    expect(lineWait({ transcriber: 'none', cards: [], model: 'my-own/w' })).toBeNull()
  })

  it('says why in the red box’s words', () => {
    expect(waitSentence('no-card')).toBe('No NVIDIA card was found. Setup says what is missing.')
    expect(waitSentence('model')).toBe(
      "The project's Whisper model can't run on this computer. Setup says what is missing.",
    )
  })
})

describe('a check that failed', () => {
  it('knows the card running out of memory, and the card being gone', () => {
    const memory = checkTrouble('Whisper: OutOfMemoryError: CUDA out of memory. Tried…', true)
    expect(troubleWords(memory, 'recorded')).toBe(
      'The NVIDIA card ran out of memory. Close other programs that use it, then measure the clip.',
    )
    expect(troubleWords(memory, 'measuring')).toBe(
      'The NVIDIA card ran out of memory. Close other programs that use it, then try again.',
    )
    expect(memory.cause).toBe('The NVIDIA card ran out of memory.')

    const gone = checkTrouble('Whisper stopped (exit code 1)', false)
    expect(gone.kind).toBe('no-card')
    expect(troubleWords(gone, 'recorded')).toBe(
      'No NVIDIA card was found. Measure the clip once it is found.',
    )
    expect(troubleWords(gone, 'measuring')).toBe(
      'No NVIDIA card was found. Try again once it is found.',
    )
  })

  it('gives any other reason as it is, as a sentence', () => {
    const other = checkTrouble('Whisper: RuntimeError: bad file', true)
    expect(other.kind).toBe('other')
    expect(troubleWords(other, 'recorded')).toBe('Whisper: RuntimeError: bad file.')
    expect(troubleWords(checkTrouble('It broke.', true), 'measuring')).toBe('It broke.')
  })
})
