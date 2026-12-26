import { describe, expect, it } from 'bun:test'
import type { SceneAct, SceneRow } from './scenes'
import {
  effectsText,
  linesNaming,
  nextLine,
  silentCount,
  somethingSounds,
  walkPlaces,
  type WalkLine,
} from './walk'

const scene = (id: string, name = id): SceneRow =>
  ({ id, name, states: [], triggers: [], effects: [] }) as unknown as SceneRow

const act = (over: Partial<SceneAct>): SceneAct => ({
  id: 'act1',
  title: 'Act I',
  state: 'ok',
  canRefresh: true,
  mixFile: 'mix.json',
  tracks: [],
  scenes: [],
  ...over,
})

describe('walkPlaces', () => {
  it('are the act’s scenes in the game’s order', () => {
    const places = walkPlaces(act({ scenes: [scene('b'), scene('a')] }))
    expect(places?.map((p) => p.id)).toEqual(['b', 'a'])
    expect(places?.[0]?.scene?.id).toBe('b')
  })

  it('are the music list when the game names no scenes', () => {
    const places = walkPlaces(
      act({
        tracks: [
          { id: 'x', title: 'X song', playable: true, problem: null, clip: null },
          { id: 'y', title: 'Y song', playable: false, problem: null, clip: null },
        ],
      }),
    )
    expect(places?.map((p) => [p.id, p.name, p.scene])).toEqual([
      ['x', 'X song', null],
      ['y', 'Y song', null],
    ])
    expect(places?.map((p) => [p.sound.music.track, p.sound.music.playable])).toEqual([
      ['x', true],
      ['y', false],
    ])
  })

  it('are none when the act lists neither', () => {
    expect(walkPlaces(act({}))).toEqual([])
  })
})

describe('effectsText', () => {
  it('counts the effects and says when they are silent', () => {
    expect(effectsText(0, 0)).toBe('No effects')
    expect(effectsText(1, 0)).toBe('1 effect')
    expect(effectsText(3, 0)).toBe('3 effects')
    expect(effectsText(1, 1)).toBe('1 effect, silent')
    expect(effectsText(2, 2)).toBe('2 effects, both silent')
    expect(effectsText(3, 3)).toBe('3 effects, all silent')
    expect(effectsText(3, 1)).toBe('3 effects, 1 silent')
  })
})

describe('silentCount', () => {
  it('counts every effect that can never sound: no take, or gone effect, state or trigger', () => {
    const row = (over: Record<string, boolean> = {}) => ({
      silent: false,
      goneEffect: false,
      goneState: false,
      goneTrigger: false,
      ...over,
    })
    const rows = [
      row(),
      row({ silent: true }),
      row({ goneEffect: true }),
      row({ goneState: true }),
      row({ goneTrigger: true }),
    ]
    expect(silentCount(rows)).toBe(4)
  })
})

describe('somethingSounds', () => {
  const row = (
    state: string | null,
    mode: 'loop' | 'trigger' = 'loop',
    url: string | null = 'u',
  ) => ({
    url,
    state,
    play: { mode },
  })
  const heard = (rows: ReturnType<typeof row>[], music: string | null = null) => ({
    music: { url: music },
    rows,
  })

  it('counts the music, and effects of the starting state or of every state', () => {
    expect(somethingSounds(heard([], 'm'), null)).toBe(true)
    expect(somethingSounds(heard([row(null)]), 'day')).toBe(true)
    expect(somethingSounds(heard([row('day')]), 'day')).toBe(true)
  })

  it('does not count another state’s effect, one waiting for a trigger, or one with no clip', () => {
    expect(somethingSounds(heard([row('night')]), 'day')).toBe(false)
    expect(somethingSounds(heard([row(null, 'trigger')]), null)).toBe(false)
    expect(somethingSounds(heard([row(null, 'loop', null)]), null)).toBe(false)
  })
})

describe('linesNaming', () => {
  const line = (key: string, text: string, file: string | null = key + '.mp3'): WalkLine => ({
    key,
    speaker: 'Narrator',
    text,
    file,
  })
  it('offers the recorded lines whose words name the place', () => {
    const lines = [
      line('1', 'You enter the Lantern hall.'),
      line('2', 'Nothing here.'),
      line('3', 'The lantern hall is cold.', null),
      line('4', 'Back in the lantern   Hall again.'),
    ]
    expect(linesNaming('Lantern hall', lines)).toEqual({
      named: true,
      lines: [lines[0]!, lines[3]!],
    })
  })

  it('matches whole words only', () => {
    const lines = [line('1', 'A long hallway.'), line('2', 'The hall, at last.')]
    expect(linesNaming('Hall', lines)).toEqual({ named: true, lines: [lines[1]!] })
  })

  it('falls back to the other recorded lines and says so', () => {
    const lines = [line('1', 'Hello.'), line('2', 'Bye.', null)]
    expect(linesNaming('Cellar', lines)).toEqual({ named: false, lines: [lines[0]!] })
  })

  it('is empty when nothing is recorded', () => {
    expect(linesNaming('Cellar', [line('1', 'x', null)])).toEqual({ named: false, lines: [] })
  })
})

describe('nextLine', () => {
  it('goes on from the one played, and after the last to the first', () => {
    expect(nextLine(4, null)).toBe(0)
    expect(nextLine(4, 0)).toBe(1)
    expect(nextLine(4, 3)).toBe(0)
    expect(nextLine(0, null)).toBeNull()
  })
})
