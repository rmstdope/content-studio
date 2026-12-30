import { describe, expect, it } from 'bun:test'
import { pcWhisperName } from './whisperModels'

describe('pcWhisperName', () => {
  it('gives the same weights, as openai-whisper names them', () => {
    expect(pcWhisperName('mlx-community/whisper-large-v3-turbo')).toBe('large-v3-turbo')
    expect(pcWhisperName('mlx-community/whisper-large-v3-mlx')).toBe('large-v3')
    expect(pcWhisperName('mlx-community/whisper-tiny')).toBe('tiny')
    expect(pcWhisperName('mlx-community/whisper-small.en-mlx')).toBe('small.en')
  })

  it('has none for a model that is not one of OpenAI’s at full weight', () => {
    expect(pcWhisperName('my-own/whisper-model')).toBeNull()
    expect(pcWhisperName('mlx-community/whisper-large-v3-turbo-q4')).toBeNull()
    expect(pcWhisperName('mlx-community/distil-whisper-large-v3')).toBeNull()
  })
})
