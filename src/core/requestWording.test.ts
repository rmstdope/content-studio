import { describe, expect, it } from 'bun:test'
import { effectPrompt, musicPrompt } from './requestWording'

const track = { brief: 'warm lute by a fire', kind: 'loop', bpm: 84, key: 'D major' } as const

describe('musicPrompt', () => {
  it('leads ACE-Step with the style, and leaves tempo and key to their own fields', () => {
    expect(musicPrompt('acestep', track)).toBe(
      'instrumental video game soundtrack, warm lute by a fire',
    )
  })

  it('gives Stable Audio the genre first and the tempo last', () => {
    expect(musicPrompt('stable-audio', track)).toBe(
      'Soundtrack, instrumental video game music, warm lute by a fire, D major, 84 BPM',
    )
    expect(musicPrompt('stable-audio', { ...track, bpm: null, key: null })).toBe(
      'Soundtrack, instrumental video game music, warm lute by a fire',
    )
  })

  it('gives Eleven Music the brief as written, with its tempo and key added (not tested: no paid plan)', () => {
    expect(musicPrompt('elevenlabs', track)).toBe('warm lute by a fire, 84 BPM, D major')
    expect(musicPrompt('elevenlabs', { ...track, bpm: null, key: null })).toBe(
      'warm lute by a fire',
    )
    expect(musicPrompt('elevenlabs', { ...track, brief: 'chime, no vocals.' })).toBe(
      'chime, no vocals., 84 BPM, D major',
    )
  })

  it('calls a stinger a stinger', () => {
    const stinger = { ...track, kind: 'stinger' } as const
    expect(musicPrompt('acestep', stinger)).toStartWith('instrumental video game stinger, ')
    expect(musicPrompt('stable-audio', stinger)).toStartWith(
      'Soundtrack, instrumental video game stinger, ',
    )
  })

  it('drops "no vocals", which every model is told another way, and a closing full stop', () => {
    const brief = 'A dim hut: herbs in bundles, no vocals. Mysterious and dark.'
    expect(musicPrompt('acestep', { ...track, brief })).toBe(
      'instrumental video game soundtrack, A dim hut: herbs in bundles. Mysterious and dark',
    )
    expect(musicPrompt('acestep', { ...track, brief: 'short chime, No vocals' })).toBe(
      'instrumental video game soundtrack, short chime',
    )
    // Words that go on are the person's meaning, not the switch.
    expect(musicPrompt('acestep', { ...track, brief: 'choir, no vocals until the end' })).toBe(
      'instrumental video game soundtrack, choir, no vocals until the end',
    )
  })
})

describe('effectPrompt', () => {
  it('gives Small SFX the description as written (the blind listen found no gain in a "TrackType: SFX" mark)', () => {
    expect(effectPrompt('small-sfx', 'a door creaks.')).toBe('a door creaks.')
  })

  it('asks Open 1.0 for a high-quality sound effect', () => {
    expect(effectPrompt('open-1', 'a door creaks')).toBe('a door creaks, high-quality sound effect')
  })
})

describe('musicPrompt with a style', () => {
  const styled = { ...track, style: { game: 'small folk group.', act: 'homely, no vocals' } }

  it('follows the brief with the act’s words, then the game’s', () => {
    expect(musicPrompt('acestep', styled)).toBe(
      'instrumental video game soundtrack, warm lute by a fire, homely, small folk group',
    )
    expect(musicPrompt('stable-audio', styled)).toBe(
      'Soundtrack, instrumental video game music, warm lute by a fire, homely, small folk group, D major, 84 BPM',
    )
    expect(musicPrompt('elevenlabs', styled)).toBe(
      'warm lute by a fire, homely, small folk group, 84 BPM, D major',
    )
  })

  it('leaves out words that are not there', () => {
    expect(musicPrompt('acestep', { ...track, style: { game: 'folk', act: '' } })).toBe(
      'instrumental video game soundtrack, warm lute by a fire, folk',
    )
  })
})
