import { describe, expect, test } from 'bun:test'
import { EFFECT_MODEL_IDS } from './effectModels'
import {
  CLOSENESS,
  canStartFromTake,
  likeFailedHeading,
  likeLine,
  likeModel,
  likeOf,
  likeSource,
  likeStrength,
  makeLikeLabel,
  notStarted,
  switchedLine,
  type Like,
} from './moreLike'
import { MUSIC_MODEL_IDS } from './musicModels'
import type { Wav } from './wav'

const like: Like = { track: 'hall', title: 'Lantern Hall', n: 3, uid: 'u1', closeness: 'similar' }

/** A mono 16-bit WAV of 4 samples a second holding `samples`. */
function wav(samples: number[]): Wav {
  return {
    format: { channels: 1, sampleRate: 4, bitsPerSample: 16 },
    data: new Uint8Array(new Int16Array(samples).buffer),
  }
}
const samplesOf = ({ data }: Wav) => [...new Int16Array(data.slice().buffer)]

describe('likeStrength', () => {
  test('every local model has three different strengths; ElevenLabs has none', () => {
    for (const id of [...MUSIC_MODEL_IDS, ...EFFECT_MODEL_IDS]) {
      const strengths = CLOSENESS.map((c) => likeStrength(id, c))
      if (id === 'eleven') {
        expect(strengths).toEqual([null, null, null])
        expect(canStartFromTake(id)).toBe(false)
      } else {
        expect(new Set(strengths).size).toBe(3)
        expect(canStartFromTake(id)).toBe(true)
      }
    }
  })

  test('ACE-Step’s three steps are ones turbo’s 8-step schedule tells apart', () => {
    expect(CLOSENESS.map((c) => likeStrength('balanced', c))).toEqual([0.6, 0.2, 0.1])
  })

  test('Close is the nearest to the take: most of it kept by ACE-Step, least noise by Stable Audio', () => {
    const ace = CLOSENESS.map((c) => likeStrength('balanced', c)!)
    expect(ace).toEqual([...ace].sort((a, b) => b - a))
    for (const id of ['short', 'shortest', 'small-sfx', 'open-1'] as const) {
      const noise = CLOSENESS.map((c) => likeStrength(id, c)!)
      expect(noise).toEqual([...noise].sort((a, b) => a - b))
    }
  })
})

describe('likeModel', () => {
  const all = ['balanced', 'quick', 'eleven'] as const
  const usable = (ids: string[]) => (id: string) => ids.includes(id)

  test('the model that made the take, when it can', () => {
    expect(likeModel('quick', 'balanced', all, usable(['balanced', 'quick']))).toBe('quick')
  })

  test('else the project’s, else the first that can, else none', () => {
    expect(likeModel('eleven', 'quick', all, usable(['balanced', 'quick']))).toBe('quick')
    expect(likeModel('eleven', 'eleven', all, usable(['quick']))).toBe('quick')
    expect(likeModel(null, 'balanced', all, usable([]))).toBeNull()
  })
})

describe('likeSource', () => {
  test('lays a loop’s first sample where told, with its end leading up to it', () => {
    expect(samplesOf(likeSource(wav([1, 2, 3, 4]), 2.5, true, 0.5))).toEqual([
      3, 4, 1, 2, 3, 4, 1, 2, 3, 4,
    ])
  })

  test('a loop wraps round to the length asked', () => {
    expect(samplesOf(likeSource(wav([1, 2, 3, 4]), 2.5, true))).toEqual([
      1, 2, 3, 4, 1, 2, 3, 4, 1, 2,
    ])
  })

  test('a one-shot is followed by silence, or cut', () => {
    expect(samplesOf(likeSource(wav([1, 2]), 1, false))).toEqual([1, 2, 0, 0])
    expect(samplesOf(likeSource(wav([1, 2, 3, 4, 5]), 1, false))).toEqual([1, 2, 3, 4])
  })
})

describe('where a take came from', () => {
  const none = () => null

  test('here, under its number now', () => {
    const at = likeOf(like, 'hall', [{ n: 7, uid: 'u1', file: 'a.7.wav' }], none)
    expect(at).toEqual({ n: 7, closeness: 'similar', state: 'here', file: 'a.7.wav' })
    expect(likeLine(at)).toBe('like Take 7 · similar')
  })

  test('since dropped', () => {
    const at = likeOf(like, 'hall', [], none)
    expect(likeLine(at)).toBe('like Take 3, since dropped · similar')
  })

  test('since moved', () => {
    const at = likeOf(like, 'hall', [], () => 'The Long Road')
    expect(likeLine(at)).toBe('like Take 3, since moved to The Long Road · similar')
  })

  test('a take moved away names the first track', () => {
    const at = likeOf(like, 'road', [{ n: 3, uid: 'u1', file: 'a.3.wav' }], none)
    expect(at.file).toBeUndefined()
    expect(likeLine(at)).toBe('like Take 3 of Lantern Hall · similar')
  })
})

describe('words', () => {
  test('the make button follows the number', () => {
    expect(makeLikeLabel(2)).toBe('Make 2 takes')
    expect(makeLikeLabel(1)).toBe('Make 1 take')
  })

  test('a take that could not be made names its source', () => {
    expect(likeFailedHeading(6, 3)).toBe('Take 6, like Take 3, could not be made.')
  })

  test('the press that failed', () => {
    expect(notStarted('the list of takes could not be written')).toBe(
      'No takes were started: the list of takes could not be written.',
    )
    expect(notStarted('No takes were made: the disk is full.')).toBe(
      'No takes were started: the disk is full.',
    )
  })

  test('why the choices opened on another model', () => {
    expect(switchedLine('Eleven Music', 'Balanced', 'cant')).toBe(
      'Eleven Music can’t start from a take, so these are made with Balanced.',
    )
    expect(switchedLine('Short', 'Balanced', 'absent')).toBe(
      'Short isn’t on this computer, so these are made with Balanced.',
    )
    expect(switchedLine('Short', 'Balanced', 'long')).toBe(
      'Short can’t make a track this long, so these are made with Balanced.',
    )
  })
})

describe('More like this with no NVIDIA card', () => {
  test('says the model needs the card', () => {
    expect(switchedLine('Stable Audio Open 1.0', 'Stable Audio 3 Small SFX', 'card')).toBe(
      'Stable Audio Open 1.0 needs the NVIDIA card, so these are made with Stable Audio 3 Small SFX.',
    )
  })
})

describe('switching from a model that needs git', () => {
  test('says so', () => {
    expect(switchedLine('Stable Audio 3 Small SFX', 'Stable Audio Open 1.0', 'git')).toBe(
      'Stable Audio 3 Small SFX needs git, so these are made with Stable Audio Open 1.0.',
    )
  })
})
