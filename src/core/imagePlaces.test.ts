import { describe, expect, test } from 'bun:test'
import { commonFolder, placeProblems, placeView, wantedPlace } from './imagePlaces'

const clips = 'web/images'
const picture = (id: string, title: string, saveTo?: string, listId: string | null = 'steam') => ({
  id,
  title,
  listId,
  ...(saveTo !== undefined && { saveTo }),
})
const check = (...pictures: ReturnType<typeof picture>[]) =>
  placeProblems({ pictures, clips, manifest: 'web/images/manifest.json' })

describe('wantedPlace', () => {
  test('is the place the game names, tidied, else with the game’s other pictures', () => {
    expect(wantedPlace(clips, { id: 'a', saveTo: './steam//store/header.png' })).toBe(
      'steam/store/header.png',
    )
    expect(wantedPlace(clips, { id: 'a' })).toBe('web/images/a.png')
  })
})

describe('placeProblems', () => {
  test('a place of its own has no problem', () => {
    const result = check(picture('a', 'A', 'steam/a.png'), picture('b', 'B'))
    expect([...result.byId]).toEqual([])
    expect([...result.lines]).toEqual([])
  })

  test('two pictures given one file, however its case is written, both cannot be saved', () => {
    const line =
      'Store header and Search picture are both to be saved in steam/store/header.png. Each needs a file of its own. Fix it in the game, then Refresh from the game.'
    const result = check(
      picture('h', 'Store header', 'steam/store/header.png'),
      picture('s', 'Search picture', 'Steam/store/header.png'),
    )
    expect(result.byId.get('h')).toBe(line)
    expect(result.byId.get('s')).toBe(line)
    expect(result.lines.get('steam')).toEqual([line])
  })

  test('three on one file are all named', () => {
    const result = check(
      picture('a', 'A', 'x.png'),
      picture('b', 'B', 'x.png'),
      picture('c', 'C', 'x.png'),
    )
    expect(result.byId.get('a')).toBe(
      'A, B and C are all to be saved in x.png. Each needs a file of its own. Fix it in the game, then Refresh from the game.',
    )
  })

  test('an act’s picture can take the file, but only the list’s picture is stopped', () => {
    const result = check(
      picture('hall', 'Hall', undefined, null),
      picture('a', 'A', 'web/images/hall.png'),
    )
    expect(result.byId.get('a')).toContain(
      'A and Hall are both to be saved in web/images/hall.png.',
    )
    expect(result.byId.has('hall')).toBe(false)
  })

  test.each(['steam/icon.jpg', 'steam/icon.JPEG'])('%s can be written, as a JPEG', (saveTo) => {
    expect([...check(picture('a', 'Icon', saveTo)).byId]).toEqual([])
  })

  test('an act’s own saveTo is not looked at', () => {
    const result = check(picture('hall', 'Hall', '../x.png', null))
    expect([...result.byId]).toEqual([])
  })

  test.each(['../steam/hero.png', '/tmp/hero.png', 'C:\\hero.png', 'steam/../../hero.png'])(
    '%s is outside the game’s folder',
    (saveTo) => {
      expect(check(picture('a', 'Library page', saveTo)).byId.get('a')).toBe(
        `Library page is to be saved outside the game's own folder (${saveTo}). Fix it in the game, then Refresh from the game.`,
      )
    },
  )

  test('a file that is neither a PNG nor a JPEG cannot be written', () => {
    expect(check(picture('a', 'Icon', 'steam/icon.webp')).byId.get('a')).toBe(
      'Icon is to be saved in steam/icon.webp, which is not a .png file. Fix it in the game, then Refresh from the game.',
    )
  })

  test.each(['content-studio/cache/a.png', '.git/a.png'])('%s is the studio’s own', (saveTo) => {
    expect(check(picture('a', 'A', saveTo)).byId.get('a')).toBe(
      `A is to be saved where the studio keeps its own files (${saveTo}). Fix it in the game, then Refresh from the game.`,
    )
  })
})

describe('commonFolder', () => {
  test('is what all the places share', () => {
    expect(commonFolder(['steam/store/a.png', 'steam/library/b.png'])).toBe('steam')
    expect(commonFolder(['steam/a.png', 'steam/b.png'])).toBe('steam')
    expect(commonFolder(['a/b/c.png'])).toBe('a/b')
  })
  test('is none when they share only the game’s folder, or there are none', () => {
    expect(commonFolder(['steam/a.png', 'art/b.png'])).toBeNull()
    expect(commonFolder(['a.png'])).toBeNull()
    expect(commonFolder([])).toBeNull()
  })
})

describe('placeView', () => {
  const wanted = 'steam/a.png'
  const view = (over: Partial<Parameters<typeof placeView>[0]>) =>
    placeView({ wanted, current: null, problem: null, saved: undefined, disk: {}, ...over })
  const there = (sha: string, picture = true) => ({ sha, picture })

  test('nothing chosen and nothing there', () => {
    expect(view({})).toEqual({
      file: wanted,
      saved: null,
      gone: false,
      old: false,
      occupied: null,
      problem: null,
    })
  })

  test('a file the studio did not save is in the way', () => {
    expect(view({ disk: { [wanted]: there('1') } }).occupied).toEqual({
      picture: true,
      version: '1',
    })
    expect(view({ disk: { [wanted]: there('1', false) } }).occupied?.picture).toBe(false)
  })

  test('the studio’s own file is not, until its bytes change', () => {
    const saved = { file: wanted, sha: '1' }
    expect(view({ current: wanted, saved, disk: { [wanted]: there('1') } }).occupied).toBeNull()
    expect(view({ current: wanted, saved, disk: { [wanted]: there('2') } }).occupied).not.toBeNull()
  })

  test('a changed place leaves the picture in the old one', () => {
    const current = 'web/images/a.png'
    const result = view({ current, disk: { [current]: there('1') } })
    expect(result).toMatchObject({ saved: current, old: true, gone: false })
  })

  test('a place that differs only in case is the same file', () => {
    const current = 'Steam/a.png'
    expect(view({ current, disk: { [current]: there('1'), [wanted]: there('1') } }).old).toBe(false)
  })

  test('a saved file that is not there is gone, and then not old', () => {
    expect(view({ current: 'old/a.png' })).toMatchObject({ gone: true, old: false })
  })

  test('the game’s other pictures folder is never asked about', () => {
    const file = 'web/images/a.png'
    const result = view({ wanted: file, defaultFile: file, disk: { [file]: there('1') } })
    expect(result.occupied).toBeNull()
  })

  test('a picture that cannot be saved is neither old nor in the way', () => {
    const result = view({
      current: 'old/a.png',
      problem: 'no',
      disk: { 'old/a.png': there('1'), [wanted]: there('2') },
    })
    expect(result).toMatchObject({ old: false, occupied: null, problem: 'no' })
  })
})
