import { describe, expect, it } from 'bun:test'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { projectJson, tempRepo } from '../../test/helpers'
import { setTrackActStyle } from './briefs'
import { acceptMusicStyle, setMusicStyle } from './musicStyle'
import { readMusic } from './musicLists'
import { openProject } from './workspace'

const music = {
  from: { part: 'tts/{part}/music.json', shared: 'tts/stingers.json' },
  clips: 'audio/music',
  manifest: 'audio/music/manifest.json',
}
const loop = (id: string) => ({ id, title: id, text: `${id} words`, seconds: 30 })
const chosen = (list: string, brief: string, seconds = 30, kind = 'loop') => ({
  fp: '0123456789abcdef',
  model: 'm',
  list,
  take: 1,
  inputs: { text: brief, kind, seconds, bpm: null, key: null },
  at: '2026-11-02T10:00:00.000Z',
})

function repo(extra: Record<string, unknown> = {}) {
  const root = tempRepo({
    'content-studio.json': projectJson({ music }),
    'tts/act1/music.json': [loop('hall'), loop('lane')],
    'tts/stingers.json': [loop('victory')].map((t) => ({ ...t, seconds: 6 })),
    'audio/music/hall.mp3': 'x',
    'audio/music/lane.mp3': 'x',
    'audio/music/victory.mp3': 'x',
    'content-studio/music/lock.json': {
      hall: chosen('act1', 'hall words'),
      lane: chosen('act1', 'old words'),
      victory: chosen('shared', 'victory words', 6, 'stinger'),
    },
    ...extra,
  })
  const file = join(root, 'content-studio.json')
  const read = (path: string) => readFileSync(join(root, path), 'utf8')
  const rows = async () => {
    const opened = await openProject(file)
    if (!opened.ok) throw new Error('no project')
    const summary = await readMusic(root, opened.project, [])
    return Object.fromEntries(summary!.lists.flatMap((l) => l.tracks).map((t) => [t.id, t]))
  }
  return { root, file, read, rows }
}

const STYLE = 'content-studio/music/style.json'

describe('setMusicStyle', () => {
  it('saves the words for the game and an act, and takes emptied ones away', async () => {
    const { file, read } = repo()
    expect(await setMusicStyle(file, null, ' folk ')).toEqual({ ok: true })
    expect(await setMusicStyle(file, 'act1', 'homely')).toEqual({ ok: true })
    expect(JSON.parse(read(STYLE))).toEqual({ game: 'folk', acts: { act1: 'homely' } })
    await setMusicStyle(file, null, '')
    expect(JSON.parse(read(STYLE))).toEqual({ acts: { act1: 'homely' } })
  })

  it('knows no act the project has not', async () => {
    const { root, file } = repo()
    expect(await setMusicStyle(file, 'act9', 'x')).toBeNull()
    expect(existsSync(join(root, STYLE))).toBe(false)
  })

  it('writes nothing over a file it cannot read', async () => {
    const { root, file, read } = repo()
    await setMusicStyle(file, null, 'x')
    writeFileSync(join(root, STYLE), '{')
    const result = await setMusicStyle(file, null, 'folk')
    expect(result).toMatchObject({ ok: false, problems: [{ file: STYLE }] })
    expect(read(STYLE)).toBe('{')
  })
})

describe('setTrackActStyle', () => {
  it('leaves the act’s words out of one loop, and takes them back', async () => {
    const { file, rows } = repo()
    await setMusicStyle(file, 'act1', 'homely')
    expect(await setTrackActStyle(file, 'hall', false)).toEqual({ ok: true })
    expect((await rows()).hall!.style).toMatchObject({ actOn: false, act: '' })
    await setTrackActStyle(file, 'hall', true)
    expect((await rows()).hall!.style).toMatchObject({ actOn: true, act: 'homely' })
  })

  it('is not there for a stinger', async () => {
    const { file } = repo()
    expect(await setTrackActStyle(file, 'victory', false)).toBeNull()
  })
})

describe('acceptMusicStyle', () => {
  it('counts the chosen takes as made in the style, and leaves the other marks', async () => {
    const { file, rows, read } = repo()
    await setMusicStyle(file, null, 'folk')
    await setMusicStyle(file, 'act1', 'homely')
    expect((await rows()).hall!.status).toBe('changed')
    const result = await acceptMusicStyle(file, ['hall', 'lane', 'victory', 'nobody'])
    expect(result).toEqual({
      ok: true,
      accepted: ['hall', 'lane', 'victory'],
      stillMarked: ['lane'],
    })
    const after = await rows()
    expect(after.hall!.status).toBe('chosen')
    expect(after.victory!.status).toBe('chosen')
    expect(after.lane!.changed).toEqual(['brief'])
    expect(JSON.parse(read('content-studio/music/lock.json')).victory.inputs.style).toEqual({
      game: 'folk',
      act: '',
    })
  })

  it('settles only the tracks asked for that are still older', async () => {
    const { file, rows } = repo()
    await setMusicStyle(file, null, 'folk')
    expect(await acceptMusicStyle(file, ['hall'])).toMatchObject({ accepted: ['hall'] })
    expect((await rows()).victory!.status).toBe('changed')
    expect(await acceptMusicStyle(file, ['hall'])).toMatchObject({ accepted: [] })
  })

  it('refuses while the style or the lock cannot be read', async () => {
    const broken = repo({ [STYLE]: '{' })
    expect(await acceptMusicStyle(broken.file, ['hall'])).toEqual({
      ok: false,
      message: 'The music style cannot be read.',
    })
    const unread = repo({ 'content-studio/music/lock.json': '{' })
    expect(await acceptMusicStyle(unread.file, ['hall'])).toEqual({
      ok: false,
      message: 'The music lock could not be read.',
    })
  })
})
