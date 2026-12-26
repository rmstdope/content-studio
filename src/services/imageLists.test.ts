import { describe, expect, it } from 'bun:test'
import { projectJson, tempRepo } from '../../test/helpers'
import { join } from 'node:path'
import type { Problem } from '../core/project'
import { readImages, readPatchChoices } from './imageLists'
import { openProject } from './workspace'

const board = (chosen: Record<string, number>, takes: object[]) => ({
  next: 9,
  takes: takes.map((t) => ({
    seed: 1,
    words: 'w',
    area: { x: 0, y: 0, width: 9, height: 9 },
    ...t,
  })),
  chosen,
  inGame: chosen,
})
const patches = [
  { id: 'vines', title: 'Vines cut' },
  { id: 'stick', title: 'Stick', over: 'vines' },
]
const boards = (stickOn: number) => ({
  'content-studio/cache/image-patches/inn/vines/board.json': board({ '1': 3 }, [{ n: 3, base: 1 }]),
  'content-studio/cache/image-patches/inn/stick/board.json': board({ '1': 2 }, [
    { n: 2, base: 1, under: { patch: 'vines', n: stickOn } },
  ]),
})

describe('the choices of patches that lie on top of others', () => {
  it('counts a take painted on what is underneath as chosen, and says what lies on what', async () => {
    const root = tempRepo({ 'content-studio.json': projectJson({}), ...boards(3) })
    const read = await readPatchChoices(root, [{ id: 'inn', patches }])
    expect(read.patchChoices).toEqual({ inn: { vines: [1], stick: [1] } })
    expect(read.patchCarries).toEqual({ inn: { vines: { 3: ['stick'] } } })
    expect(read.patchChoice.inn!.stick![1]).toEqual({
      n: 2,
      valid: true,
      on: { patch: 'vines', n: 3 },
    })
  })
  it('sets aside a take painted on a take the patch underneath no longer has chosen', async () => {
    const root = tempRepo({ 'content-studio.json': projectJson({}), ...boards(1) })
    const read = await readPatchChoices(root, [{ id: 'inn', patches }])
    expect(read.patchChoices).toEqual({ inn: { vines: [1] } })
    expect(read.patchChoice.inn!.stick![1]).toMatchObject({
      valid: false,
      on: { patch: 'vines', n: 1 },
    })
    // What was painted on take 1 is still known, for the question when take 1 is dropped.
    expect(read.patchCarries).toEqual({ inn: { vines: { 1: ['stick'] } } })
  })
})

describe('the take a carried patch was painted on (as-v0bh)', () => {
  it('is told for each take of the image where it is unanswered, and nowhere else', async () => {
    const root = tempRepo({
      'content-studio.json': projectJson({}),
      'content-studio/cache/image-patches/inn/vines/board.json': board({ '1': 3, '2': 4, '3': 5 }, [
        { n: 3, base: 1 },
        { n: 4, base: 2, carried: { from: 1, unanswered: true } },
        { n: 5, base: 3, carried: { from: 1, unanswered: false } },
      ]),
    })
    const read = await readPatchChoices(root, [{ id: 'inn', patches }])
    expect(read.patchPainted).toEqual({ inn: { vines: { 2: 1 } } })
  })
})

describe('a list of no part (as-pann)', () => {
  const images = {
    from: {
      part: 'tts/{part}/images.json',
      lists: [{ id: 'steam', title: 'Steam', file: 'tts/steam/images.json' }],
    },
    clips: 'pictures',
    manifest: 'pictures/manifest.json',
  }
  const art = { id: 'steam-header', title: 'Store header', text: 'art', width: 920, height: 430 }
  const read = async (files: Record<string, unknown>, refresh?: object) => {
    const root = tempRepo({
      'content-studio.json': projectJson({ images, ...(refresh && { refresh }) }),
      ...files,
    })
    const opened = await openProject(join(root, 'content-studio.json'))
    if (!opened.ok) throw new Error('project')
    const problems: Problem[] = []
    const summary = await readImages(root, opened.project, problems)
    return { list: summary!.acts.at(-1)!, problems }
  }

  it('reads the list the project names, refreshed by the shared command', async () => {
    const { list } = await read({ 'tts/steam/images.json': [art] }, { shared: 'true' })
    expect(list).toMatchObject({ id: 'steam', title: 'Steam', ownList: true, canRefresh: true })
    expect(list.rows.map((r) => r.id)).toEqual(['steam-header'])
  })

  it('says it is not listed yet, or cannot be read, with the file and the place', async () => {
    const none = await read({}, { part: 'x {part}' })
    expect(none.list).toMatchObject({ state: 'missing', canRefresh: false })
    expect(none.problems).toEqual([])
    const bad = await read({ 'tts/steam/images.json': [{ ...art, width: 'x' }] })
    expect(bad.list.state).toBe('invalid')
    expect(bad.problems.map((p) => [p.file, p.path])).toEqual([
      ['tts/steam/images.json', '[0].width'],
    ])
  })

  it('reads what is where a picture is to be saved (as-rr9a)', async () => {
    const { list } = await read({
      'tts/steam/images.json': [
        { ...art, saveTo: 'steam/store/header.png' },
        { ...art, id: 'steam-small', saveTo: 'steam/small.png' },
      ],
      'steam/store/header.png': 'not a picture',
    })
    expect(list.folder).toBe('steam')
    expect(list.rows[0]!.place).toMatchObject({
      file: 'steam/store/header.png',
      occupied: { picture: false },
    })
    expect(list.rows[1]!.place!.occupied).toBeNull()
  })
})
