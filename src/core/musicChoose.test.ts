import { describe, expect, it } from 'bun:test'
import {
  MusicLockSchema,
  MusicManifestSchema,
  formatMusicLock,
  changedFields,
  acceptable,
  tracksDone,
  changedAdvice,
  trackChanges,
  chosenLine,
  inTheGame,
  unchooseFailure,
  unchooseQuestion,
  trackStatus,
  type LockEntry,
} from './musicChoose'
import { MUSIC_MODEL, type TakeInputs } from './musicTake'
import { changedPieces, piecesText } from './whatChanged'

const inputs: TakeInputs = { brief: 'calm', kind: 'loop', seconds: 80, bpm: 84, key: 'D major' }

const entry = (over: Partial<LockEntry> = {}): LockEntry => ({
  fp: '0123456789abcdef',
  model: MUSIC_MODEL,
  seed: 7,
  list: 'act1',
  take: 2,
  inputs,
  at: '2026-11-02T10:00:00.000Z',
  ...over,
})

describe('changedFields', () => {
  it('names nothing when the track is as its take was made', () => {
    expect(changedFields(entry(), inputs)).toEqual([])
  })

  it('names what differs, in the order brief, length, tempo, key', () => {
    const now = { ...inputs, key: 'A minor', brief: 'bold', seconds: 90, bpm: null }
    expect(changedFields(entry({ model: 'old' }), now)).toEqual(['brief', 'length', 'tempo', 'key'])
  })
})

describe('what the box says changed', () => {
  const now: TakeInputs = { brief: 'hopeful', kind: 'loop', seconds: 120, bpm: 90, key: null }

  it('gives each change its old and new value', () => {
    expect(trackChanges(entry(), now)).toEqual([
      { name: 'the brief', was: 'calm', now: 'hopeful', wording: true },
      { name: 'the length', was: '1:20', now: '2:00' },
      { name: 'the tempo', was: '84', now: '90 BPM' },
      { name: 'the key', was: 'D major', now: 'none' },
    ])
  })

  it('says it as one sentence', () => {
    expect(piecesText(changedPieces(trackChanges(entry(), { ...inputs, seconds: 120 })))).toBe(
      'Changed since its take was chosen: the length, 1:20 → 2:00.',
    )
  })

  it('shows the seconds as declared when two lengths round to the same', () => {
    expect(piecesText(changedPieces(trackChanges(entry(), { ...inputs, seconds: 80.4 })))).toBe(
      'Changed since its take was chosen: the length, 80 s → 80.4 s.',
    )
  })

  it('advises hearing what changed, and Accept unless the length changed', () => {
    const meanwhile = 'The game plays the chosen take until you choose another.'
    expect(changedAdvice(['brief', 'tempo', 'key'])).toBe(
      `${meanwhile} Make more takes to hear the new brief, tempo and key, or Accept to count the chosen take as up to date.`,
    )
    expect(changedAdvice(['length'])).toBe(
      `${meanwhile} Make more takes to hear the new length. A changed length needs a new take.`,
    )
  })
})

describe('trackStatus', () => {
  it('is not chosen without a lock entry', () => {
    expect(trackStatus({ lock: undefined, current: inputs, fileExists: false })).toBe('not-chosen')
  })

  it('is chosen when nothing changed and the file is there', () => {
    expect(trackStatus({ lock: entry(), current: inputs, fileExists: true })).toBe('chosen')
  })

  it('is changed when the inputs differ from the chosen take’s own', () => {
    expect(trackStatus({ lock: entry(), current: { ...inputs, bpm: 90 }, fileExists: true })).toBe(
      'changed',
    )
  })

  it('stays chosen whatever model made the take', () => {
    expect(trackStatus({ lock: entry({ model: 'old' }), current: inputs, fileExists: true })).toBe(
      'chosen',
    )
  })

  it('is missing when the file is gone, even if something changed too', () => {
    expect(trackStatus({ lock: entry(), current: { ...inputs, bpm: 90 }, fileExists: false })).toBe(
      'missing',
    )
  })
})

describe('chosenLine', () => {
  it('counts the chosen, and says how many files are missing', () => {
    expect(chosenLine({ chosen: 2, total: 4, missing: 0 })).toBe('2 of 4 chosen.')
    expect(chosenLine({ chosen: 1, total: 3, missing: 1 })).toBe(
      "1 of 3 chosen; one's music file is missing.",
    )
    expect(chosenLine({ chosen: 1, total: 5, missing: 2 })).toBe(
      '1 of 5 chosen; 2 music files are missing.',
    )
  })

  it('counts a track that changed since it was chosen as chosen', () => {
    expect(chosenLine({ chosen: 3, total: 3, missing: 0 })).toBe('3 of 3 chosen.')
  })
})

describe('the lock and the manifest', () => {
  /** An entry as the lock file holds it: the brief as `text`. */
  const written = (over: Record<string, unknown> = {}) => ({
    fp: '0123456789abcdef',
    model: MUSIC_MODEL,
    seed: 7,
    list: 'act1',
    take: 2,
    inputs: { text: 'calm', kind: 'loop', seconds: 80, bpm: 84, key: 'D major' },
    at: '2026-11-02T10:00:00.000Z',
    ...over,
  })

  it('reads a lock entry, its text as the brief, and a manifest entry', () => {
    expect(MusicLockSchema.parse({ a: written() })).toEqual({ a: entry() })
    expect(MusicManifestSchema.safeParse({ a: { file: 'a.mp3', duration: 80 } }).success).toBe(true)
  })

  it('reads a stinger’s list, `shared`, as the stingers', () => {
    expect(MusicLockSchema.parse({ a: written({ list: 'shared' }) }).a!.list).toBe('stingers')
  })

  it('rejects a lock entry without its take, or with a brief in place of its text', () => {
    const { take: _take, ...broken } = written()
    expect(MusicLockSchema.safeParse({ a: broken }).success).toBe(false)
    const brief = written({ inputs: { ...inputs } })
    expect(MusicLockSchema.safeParse({ a: brief }).success).toBe(false)
  })

  it('writes one entry per line in id order, the brief as text and a stinger’s list as shared', () => {
    const { seed: _seed, ...unseeded } = entry({ list: 'stingers' })
    const text = formatMusicLock({ b: entry(), a: unseeded })
    expect(text).toBe(
      `{\n "a": ${JSON.stringify({ ...written({ list: 'shared' }), seed: undefined })},\n "b": ${JSON.stringify(written())}\n}\n`,
    )
    expect(MusicLockSchema.parse(JSON.parse(text))).toEqual({ a: unseeded, b: entry() })
  })
})

describe('inTheGame', () => {
  const file = { file: 'assets/music/willowbrook.mp3', exists: true }

  it('is the chosen take, with what Un-choose does', () => {
    expect(inTheGame({ current: { kind: 'take', take: 3, exists: true }, gameFile: file })).toEqual(
      {
        kind: 'take',
        take: 3,
        missing: false,
        hint: 'Un-choose and the game goes back to its own file.',
      },
    )
    expect(inTheGame({ current: { kind: 'take', take: 2, exists: true }, gameFile: null })).toEqual(
      {
        kind: 'take',
        take: 2,
        missing: false,
        hint: 'Un-choose and the game plays nothing here.',
      },
    )
  })

  it('is not known while the music lock cannot be read, whatever the game’s own file', () => {
    expect(inTheGame({ current: { kind: 'unknown' }, gameFile: file })).toEqual({
      kind: 'unknown',
      hint: 'Which take the game plays is not known until the lock can be read; fix it, then reload.',
    })
  })

  it('is the chosen take with its music file missing', () => {
    expect(
      inTheGame({ current: { kind: 'take', take: 3, exists: false }, gameFile: null }),
    ).toMatchObject({ kind: 'take', missing: true })
  })

  it('is the game’s own file when no take is chosen, there or not', () => {
    const current = { kind: 'game', ...file } as const
    expect(inTheGame({ current, gameFile: file })).toEqual({
      kind: 'game',
      file: file.file,
      exists: true,
      hint: 'Choose a take below and the game plays it instead.',
    })
    expect(
      inTheGame({ current: { ...current, exists: false }, gameFile: { ...file, exists: false } }),
    ).toMatchObject({ kind: 'game', exists: false })
  })

  it('is nothing without a take or a file', () => {
    expect(inTheGame({ current: { kind: 'none' }, gameFile: null })).toEqual({
      kind: 'nothing',
      hint: 'Choose a take below and the game plays it.',
    })
  })
})

describe('the Un-choose question', () => {
  it('says where the game goes, and what is deleted', () => {
    expect(unchooseQuestion(3, 'assets/music/freetouse/willowbrook-village.mp3')).toBe(
      "The game goes back to its own file (assets/music/freetouse/willowbrook-village.mp3). Take 3's music file is deleted from the game; Take 3 stays with the other takes, to be chosen again.",
    )
    expect(unchooseQuestion(2, null)).toBe(
      "The game plays nothing here until another take is chosen. Take 2's music file is deleted from the game; Take 2 stays with the other takes, to be chosen again.",
    )
  })

  it('reads a refusal as the end of the sentence', () => {
    expect(unchooseFailure(3, 'No take is chosen for this track.')).toBe(
      'Take 3 could not be un-chosen: no take is chosen for this track. Nothing was changed.',
    )
  })

  it('says why it failed and that nothing changed', () => {
    expect(unchooseFailure(3, 'the music lock could not be read')).toBe(
      'Take 3 could not be un-chosen: the music lock could not be read. Nothing was changed.',
    )
  })

  it('claims nothing about what changed when the game’s files could not be put back', () => {
    expect(
      unchooseFailure(
        3,
        'content-studio/music/lock.json could not be written, and the game’s files could not be put back',
        true,
      ),
    ).toBe(
      'Take 3 could not be un-chosen: content-studio/music/lock.json could not be written, and the game’s files could not be put back.',
    )
  })
})

describe('acceptable', () => {
  it('is a change of the brief, tempo or key, never one with the length', () => {
    expect(acceptable(['brief'])).toBe(true)
    expect(acceptable(['tempo', 'key'])).toBe(true)
    expect(acceptable(['brief', 'length'])).toBe(false)
    expect(acceptable([])).toBe(false)
  })
})

describe('tracksDone', () => {
  it('counts the tracks chosen and up to date out of all, and names the rest', () => {
    const tracks = [
      { id: 'a', status: 'chosen' },
      { id: 'b', status: 'changed' },
      { id: 'c', status: 'not-chosen' },
    ] as never
    expect(tracksDone(tracks)).toEqual({ done: 1, total: 3, needs: ['b', 'c'] })
  })
})

describe('the style a take was made from', () => {
  const made: TakeInputs = { ...inputs, style: { game: 'folk', act: 'homely' } }
  const chosen = entry({ inputs: made })

  it('is a change of the music style, the act’s style, or both', () => {
    const now = (game: string, act: string) => ({ ...inputs, style: { game, act } })
    expect(changedFields(chosen, made)).toEqual([])
    expect(changedFields(chosen, now('brass', 'homely'))).toEqual(['style'])
    expect(changedFields(chosen, now('folk', ''))).toEqual(['act style'])
    expect(changedFields(chosen, inputs)).toEqual(['style', 'act style'])
  })

  it('marks a take made before any style once there is one, and none while there is none', () => {
    expect(changedFields(entry(), inputs)).toEqual([])
    expect(changedFields(entry(), made)).toEqual(['style', 'act style'])
  })

  it('is not compared while the style cannot be read', () => {
    expect(changedFields(chosen, inputs, false)).toEqual([])
  })

  it('can be accepted', () => {
    expect(acceptable(['style', 'act style'])).toBe(true)
    expect(acceptable(['length', 'style'])).toBe(false)
  })

  it('names the act and says none where there were no words', () => {
    const changes = trackChanges(entry(), made, 'Act I')
    expect(piecesText(changedPieces(changes))).toBe(
      "Changed since its take was chosen: the music style, none → “folk”, and Act I's style, none → “homely”.",
    )
    expect(changedAdvice(['style', 'act style'], changes)).toBe(
      "The game plays the chosen take until you choose another. Make more takes to hear the new music style and Act I's style, or Accept to count the chosen take as up to date.",
    )
  })

  it('says to hear it without when words were only taken away', () => {
    const now = { ...inputs, style: { game: 'folk', act: '' } }
    const changes = trackChanges(chosen, now, 'Act I')
    expect(piecesText(changedPieces(changes))).toBe(
      "Changed since its take was chosen: Act I's style, “homely” → none.",
    )
    expect(changedAdvice(['act style'], changes)).toBe(
      'The game plays the chosen take until you choose another. Make more takes to hear it without, or Accept to count the chosen take as up to date.',
    )
  })

  it('is kept in the lock', () => {
    const lock = { walk: chosen }
    expect(MusicLockSchema.parse(JSON.parse(formatMusicLock(lock)))).toEqual(lock)
  })
})

describe('a reason that opens with a path (as-xiai)', () => {
  it('keeps the path as it is written', () => {
    expect(unchooseFailure(3, 'Assets/music: permission denied')).toContain('Assets/music:')
  })
})
