import { describe, expect, it } from 'bun:test'
import { effectWords, newName, savedWords, valueWords } from './settingsText'

const none = { count: 0, voices: 0, parts: [] as number[] }

const clips = (
  wording: 'fish' | 'speed' | 'all',
  count: number,
  voices: number,
  parts = [1, 2],
  back = none,
) => ({ kind: 'clips', wording, count, voices, parts, back }) as const

/** An effect whose clips only come back. */
const backed = (wording: 'fish' | 'speed' | 'all', count: number, voices: number, parts = [1]) =>
  clips(wording, 0, 0, [], { count, voices, parts })

const said = (effect: Parameters<typeof effectWords>[0], key = 'narration.output.bitrate') => {
  const words = effectWords(effect, key, 'Part')
  return [words.tone, `${words.strong ?? ''}${words.rest}`]
}

describe('what the effect box says', () => {
  it('names the Fish voices’ clips', () => {
    expect(effectWords(clips('fish', 162, 4), 'x', 'Part')).toEqual({
      tone: 'warm',
      strong: '162 narration clips will be out of date.',
      rest: " They're the clips of the 4 Fish voices, in Part 1 and Part 2. Each will show as needing a new take; nothing is made again until you make it.",
    })
  })

  it('names the voices without their own speed, and every clip', () => {
    expect(said(clips('speed', 9, 5))[1]).toContain(
      "They're the clips of the 5 voices that don't set their own speed, in Part 1 and Part 2.",
    )
    expect(said(clips('all', 214, 6))[1]).toContain(
      "They're every clip in Part 1 and Part 2, in all 6 voices.",
    )
    expect(said(clips('all', 3, 2, [1, 2, 3]))[1]).toContain(
      'every clip in Part 1, Part 2 and Part 3',
    )
  })

  it('says both voices for exactly two', () => {
    expect(said(clips('all', 4, 2))[1]).toContain(
      "They're every clip in Part 1 and Part 2, in both voices.",
    )
  })

  it('uses the singular for one', () => {
    expect(said(clips('fish', 1, 1, [2]))[1]).toBe(
      "1 narration clip will be out of date. It's the clip of the Fish voice, in Part 2. It will show as needing a new take; nothing is made again until you make it.",
    )
    expect(said(clips('speed', 2, 1, [1]))[1]).toContain(
      "They're the clips of the voice that doesn't set its own speed, in Part 1.",
    )
    expect(said(clips('all', 2, 1, [1]))[1]).toContain('every clip in Part 1, in one voice.')
  })

  it('is calm when no clip is affected', () => {
    expect(said(clips('all', 0, 0, []))).toEqual([
      'calm',
      'Nothing already made is affected. Clips made from now on use it.',
    ])
  })

  it('says, in green, whose clips come back up to date', () => {
    expect(effectWords(backed('fish', 4, 2), 'x', 'Act')).toEqual({
      tone: 'good',
      strong: '4 narration clips will be up to date again.',
      rest: " They're the clips of the 2 Fish voices, in Act 1, made with this value. Nothing is made again.",
    })
    expect(effectWords(backed('fish', 1, 1), 'x', 'Act')).toEqual({
      tone: 'good',
      strong: '1 narration clip will be up to date again.',
      rest: " It's the clip of the Fish voice, in Act 1, made with this value. Nothing is made again.",
    })
  })

  it('names what comes back with the out-of-date words', () => {
    expect(said(backed('speed', 4, 2))[1]).toContain(
      "They're the clips of the 2 voices that don't set their own speed, in Part 1, made with this value.",
    )
    expect(said(backed('all', 4, 2))[1]).toContain(
      "They're every clip in Part 1, in both voices, made with this value.",
    )
    expect(said(backed('all', 1, 1))[1]).toContain(
      "It's every clip in Part 1, in one voice, made with this value.",
    )
  })

  it('says both in one warm box when a value does both', () => {
    const back = { count: 4, voices: 2, parts: [1] }
    expect(effectWords(clips('fish', 3, 2, [2], back), 'x', 'Act')).toEqual({
      tone: 'warm',
      strong: '3 narration clips will be out of date.',
      rest: " They're the clips of the 2 Fish voices, in Act 2. Each will show as needing a new take; nothing is made again until you make it.",
      more: {
        strong: '4 others will be up to date again.',
        rest: " They're the clips of the 2 Fish voices, in Act 1, made with this value.",
      },
    })
    const one = { count: 1, voices: 1, parts: [1] }
    expect(effectWords(clips('fish', 3, 2, [2], one), 'x', 'Act').more).toEqual({
      strong: '1 other will be up to date again.',
      rest: " It's the clip of the Fish voice, in Act 1, made with this value.",
    })
  })

  it('counts lines and scenes against now', () => {
    expect(said({ kind: 'lines', after: 31, now: 12 })).toEqual([
      'warm',
      '31 lines will show as not heard well, instead of 12 now. Nothing is made again; you choose what to record again.',
    ])
    expect(said({ kind: 'lines', after: 1, now: 0 })[1]).toStartWith('1 line will show')
    expect(said({ kind: 'lines', why: 'voice', after: 12, now: 3 })).toEqual([
      'warm',
      '12 lines will show as not like their cast voice, instead of 3 now. Nothing is made again; you choose what to record again.',
    ])
    expect(said({ kind: 'lines', why: 'pace', after: 31, now: 7 })[1]).toStartWith(
      '31 lines will show as too slow or too fast, instead of 7 now.',
    )
    expect(said({ kind: 'scenes', after: 3, now: 0 })).toEqual([
      'warm',
      '3 scenes will show as off their loudness, instead of 0 now. Nothing is mixed again.',
    ])
    expect(said({ kind: 'scenes', after: 1, now: 3 })[1]).toStartWith(
      '1 scene will show as off its loudness,',
    )
  })

  it('says what changes from now on', () => {
    const later = (key: string) =>
      said({ kind: 'none' }, key)[1]!.replace(/^Nothing already made is affected\. /, '')
    expect(later('narration.generate.takes')).toBe(
      'Lines recorded from now on get this many takes.',
    )
    expect(later('narration.generate.transcriber')).toBe(
      'Takes made from now on are checked with it.',
    )
    expect(later('narration.generate.whisperModel')).toBe(
      'Takes made from now on are checked with it.',
    )
    expect(later('narration.generate.parallel')).toBe(
      'Work started from now on runs this many requests at once.',
    )
    expect(later('narration.audition.phrase')).toBe('Auditions from now on use it.')
    expect(later('images.takeSize.longSide')).toBe('Image takes made from now on are this size.')
    expect(later('partLabel')).toBe('Only the words the studio shows change.')
    expect(said({ kind: 'none' }, 'partLabel')[0]).toBe('calm')
  })
})

describe('the line after a save', () => {
  it('counts what is affected, and is bare otherwise', () => {
    expect(savedWords(clips('all', 214, 6))).toBe('Saved · 214 clips now out of date')
    expect(savedWords(clips('all', 1, 1))).toBe('Saved · 1 clip now out of date')
    expect(savedWords(clips('all', 0, 0))).toBe('Saved')
    expect(savedWords(backed('all', 4, 2))).toBe('Saved · 4 clips up to date again')
    expect(savedWords(backed('all', 1, 1))).toBe('Saved · 1 clip up to date again')
    expect(savedWords(clips('all', 3, 2, [2], { count: 4, voices: 2, parts: [1] }))).toBe(
      'Saved · 3 clips now out of date · 4 up to date again',
    )
    expect(savedWords({ kind: 'lines', after: 31, now: 12 })).toBe(
      'Saved · 31 lines now not heard well',
    )
    expect(savedWords({ kind: 'lines', why: 'voice', after: 12, now: 3 })).toBe(
      'Saved · 12 lines now not like their cast voice',
    )
    expect(savedWords({ kind: 'lines', why: 'pace', after: 31, now: 7 })).toBe(
      'Saved · 31 lines now too slow or too fast',
    )
    expect(savedWords({ kind: 'scenes', after: 1, now: 0 })).toBe(
      'Saved · 1 scene now off its loudness',
    )
    expect(savedWords({ kind: 'scenes', after: 2, now: 0 })).toBe(
      'Saved · 2 scenes now off their loudness',
    )
    expect(savedWords({ kind: 'none' })).toBe('Saved')
  })
})

describe('the words of a setting', () => {
  it('lowers the first letter only, and keeps Whisper', () => {
    expect(newName('Temperature')).toBe('New temperature')
    expect(newName('Top P')).toBe('New top P')
    expect(newName('Whisper model')).toBe('New Whisper model')
  })

  it('writes a value, none for an empty one', () => {
    expect(valueWords(0.7)).toBe('0.7')
    expect(valueWords('')).toBe('none')
    expect(valueWords({})).toBe('none')
    expect(valueWords({ en: 'Hi.', sv: 'Hej.' })).toBe('en: Hi. · sv: Hej.')
  })
})
