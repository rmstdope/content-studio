import { describe, expect, it } from 'bun:test'
import { chmodSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { projectJson, tempRepo } from '../../test/helpers'
import { chosenPicture } from './chosenPicture'
import { createImageFineTunes } from './imageFineTunes'
import { readImages } from './imageLists'
import { createImagePatches } from './imagePatches'
import { createImageTakes } from './imageTakes'
import type { ImageGenerator } from './images'
import { fakePng } from './imagesFake'
import { createSerial } from './serial'
import { createFakeUpscaler } from './upscalerFake'
import { openProject } from './workspace'

const BOARD = 'content-studio/cache/images/inn.json'
const TAKE = 'content-studio/cache/image-takes/inn/3.png'
const board = {
  next: 4,
  takes: [{ n: 3, seed: 7, model: 'flux2-klein-4b', width: 256, height: 256 }],
}

/** A project with take 3 of `inn` on its board and its picture there. */
function setup(boardFile: unknown = board) {
  const root = tempRepo({ [BOARD]: boardFile, [TAKE]: '' })
  writeFileSync(join(root, TAKE), fakePng(32, 16, 1))
  return root
}

describe('the chosen take’s picture', () => {
  it('is there, with its size', async () => {
    const root = setup()
    expect(await chosenPicture(root, 'inn', 3)).toEqual({
      picture: { path: join(root, TAKE), width: 32, height: 16 },
      lost: null,
    })
  })

  it('is gone when the file is', async () => {
    const root = setup()
    rmSync(join(root, TAKE))
    expect(await chosenPicture(root, 'inn', 3)).toEqual({
      picture: null,
      lost: { take: 3, why: 'gone' },
    })
  })

  it('is gone when the file is no picture', async () => {
    const root = setup()
    writeFileSync(join(root, TAKE), 'not a picture')
    expect(await chosenPicture(root, 'inn', 3)).toEqual({
      picture: null,
      lost: { take: 3, why: 'gone' },
    })
  })

  it('is unlisted when the board has no such take, the file there or not', async () => {
    const root = setup({ next: 1, takes: [] })
    const there = await chosenPicture(root, 'inn', 3)
    expect(there.lost).toEqual({ take: 3, why: 'unlisted' })
    expect(there.picture).not.toBeNull()
    rmSync(join(root, TAKE))
    expect(await chosenPicture(root, 'inn', 3)).toEqual({
      picture: null,
      lost: { take: 3, why: 'unlisted' },
    })
  })

  it('goes by the file alone while the board cannot be read', async () => {
    const root = setup('not a board')
    expect((await chosenPicture(root, 'inn', 3)).lost).toBeNull()
  })

  it('takes the takes the caller has read in place of the board', async () => {
    const root = setup()
    expect((await chosenPicture(root, 'inn', 3, [])).lost).toEqual({ take: 3, why: 'unlisted' })
  })
})

/** A project whose image `inn` has take 3 chosen and in the game, in an older look than the style's. */
function studio(listed: boolean) {
  const size = { width: 320, height: 200 }
  const root = tempRepo({
    'content-studio.json': projectJson({
      images: {
        from: { part: 'tts/{part}/images.json' },
        clips: 'web/images',
        manifest: 'web/images/manifest.json',
      },
    }),
    'tts/act1/images.json': [{ id: 'inn', title: 'Inn', text: 'a low inn', ...size }],
    'content-studio/images/edits.json': {
      style: { look: 'pixel art', keepOut: 'text', palette: ['#000000'] },
      images: {},
    },
    'content-studio/images/lock.json': {
      inn: {
        model: 'flux2-klein-4b',
        seed: 7,
        take: 3,
        inputs: { text: 'a low inn', ...size },
      },
    },
    'web/images/manifest.json': { inn: { file: 'inn.png', ...size } },
    'web/images/inn.png': '',
    [BOARD]: listed
      ? {
          next: 4,
          takes: [{ ...board.takes[0]!, madeFrom: { words: 'a low inn', style: 'x', ...size } }],
        }
      : { next: 1, takes: [] },
    [TAKE]: '',
  })
  writeFileSync(join(root, 'web/images/inn.png'), fakePng(320, 200, 2))
  writeFileSync(join(root, TAKE), fakePng(256, 256, 9))
  return root
}

/** The image views of the project at `root`, with fakes for what they would make pictures with. */
function viewsOf() {
  const generator: ImageGenerator = {
    ready: () => ({ ok: true }),
    installed: () => true,
    generate: async () => ({ png: fakePng(8, 8, 1), seed: 1 }),
  }
  const deps = { generator, queue: createSerial(), free: () => {}, newSeed: () => 1 }
  const takes = createImageTakes({ ...deps, upscaler: createFakeUpscaler() })
  const patches = createImagePatches({ ...deps, upscaler: createFakeUpscaler() })
  const tunes = createImageFineTunes({ ...deps, takes, upscaler: createFakeUpscaler() })
  return { takes, patches, tunes }
}

/** The numbers of the takes of `inn` that Make lists. */
async function listedTakes(root: string) {
  const view = await viewsOf().takes.view(join(root, 'content-studio.json'), 'inn')
  return view && 'takes' in view ? view.takes.map((take) => take.n) : null
}

/** What the lists, takes, patches and fine-tune views say of `inn`'s chosen take. */
async function fourViews(root: string) {
  const file = join(root, 'content-studio.json')
  const { takes, patches, tunes } = viewsOf()
  const opened = await openProject(file)
  if (!opened.ok) throw new Error('the project did not open')
  const lists = await readImages(root, opened.project, [])
  const take = await takes.view(file, 'inn')
  const patch = await patches.view(file, 'inn')
  const tune = await tunes.view(file, 'inn')
  if (!take || !('takes' in take) || !patch || !('patches' in patch)) throw new Error('no view')
  if (!tune || !('picture' in tune)) throw new Error('no view')
  return {
    lists: lists?.lookNotice?.needImageTake,
    takes: take.chosenLost,
    patches: patch.chosenLost,
    tunes: tune.picture.kind === 'none' ? tune.picture.chosenLost : tune.picture.kind,
  }
}

describe('the four views of an image', () => {
  const lost = (why: 'gone' | 'unlisted') => {
    const answer = { take: 3, why }
    return { lists: ['Inn'], takes: answer, patches: answer, tunes: answer }
  }

  it('agree that the picture is there', async () => {
    expect(await fourViews(studio(true))).toEqual({
      lists: undefined,
      takes: undefined,
      patches: undefined,
      tunes: 'take',
    })
  })

  it('agree when the picture is deleted', async () => {
    const root = studio(true)
    rmSync(join(root, TAKE))
    expect(await fourViews(root)).toEqual(lost('gone'))
  })

  it('agree when the file is damaged', async () => {
    const root = studio(true)
    writeFileSync(join(root, TAKE), 'not a picture')
    expect(await fourViews(root)).toEqual(lost('gone'))
  })

  it('differ, as before, over a take the board does not list while its file is there', async () => {
    const answer = { take: 3, why: 'unlisted' as const }
    expect(await fourViews(studio(false))).toEqual({
      lists: ['Inn'],
      takes: answer,
      patches: undefined,
      tunes: 'take',
    })
  })

  it('leave a damaged chosen take on Make while the game has no copy to show', async () => {
    const root = studio(true)
    writeFileSync(join(root, TAKE), 'not a picture')
    rmSync(join(root, 'web/images/inn.png'))
    const answer = { take: 3, why: 'gone' as const }
    expect(await fourViews(root)).toEqual({
      lists: ['Inn'],
      takes: undefined,
      patches: answer,
      tunes: answer,
    })
    expect(await listedTakes(root)).toEqual([3])
  })

  it('leave the lists silent while the board cannot be read', async () => {
    const root = studio(true)
    writeFileSync(join(root, BOARD), 'not a board')
    rmSync(join(root, TAKE))
    const file = join(root, 'content-studio.json')
    const opened = await openProject(file)
    if (!opened.ok) throw new Error('the project did not open')
    const lists = await readImages(root, opened.project, [])
    expect(lists?.lookNotice).not.toBeNull()
    expect(lists?.lookNotice?.needImageTake).toBeUndefined()
  })

  it('agree when the board does not list the take and its picture is gone', async () => {
    const root = studio(false)
    rmSync(join(root, TAKE))
    expect(await fourViews(root)).toEqual(lost('unlisted'))
  })
})

describe('a chosen picture that may not be read (as-8tt5)', () => {
  /** Runs `check` while `path` may not be read. */
  async function withoutPermission(path: string, check: () => Promise<void>) {
    chmodSync(path, 0o000)
    try {
      await check()
    } finally {
      chmodSync(path, 0o755)
    }
  }

  async function listsOf(root: string) {
    const opened = await openProject(join(root, 'content-studio.json'))
    if (!opened.ok) throw new Error('the project did not open')
    const lists = await readImages(root, opened.project, [])
    const row = lists!.acts[0]!.rows[0]!
    return { notice: lists!.lookNotice, looksOld: row.looksOld, takesOld: row.takesOld }
  }

  /** `inn` with take 3 chosen, and a sign on `yard` that is to look like it. */
  function liked() {
    const root = studio(true)
    const size = { width: 320, height: 200 }
    const sign = { id: 'sign', title: 'Sign', text: 'a sign' }
    writeFileSync(
      join(root, 'tts/act1/images.json'),
      JSON.stringify([
        { id: 'inn', title: 'Inn', text: 'a low inn', ...size },
        { id: 'yard', title: 'Yard', text: 'a yard', ...size, patches: [sign] },
      ]),
    )
    writeFileSync(
      join(root, 'content-studio/images/edits.json'),
      JSON.stringify({
        images: { yard: { patches: { sign: { like: { image: 'inn', title: 'Inn' } } } } },
      }),
    )
    return root
  }

  for (const [name, path] of [
    ['the takes folder', 'content-studio/cache/image-takes'],
    ['the image’s takes folder', 'content-studio/cache/image-takes/inn'],
    ['the picture itself', TAKE],
  ] as const) {
    it(`is neither missing nor an old look to the lists: ${name}`, async () => {
      const root = studio(true)
      const readable = await listsOf(root)
      expect(readable.looksOld).toBe(true)
      await withoutPermission(join(root, path), async () => {
        expect(await listsOf(root)).toEqual({ notice: null, looksOld: false, takesOld: false })
      })
      expect(await listsOf(root)).toEqual(readable)
    })

    it(`is not said to be missing where a patch is to look like it: ${name}`, async () => {
      const root = liked()
      const file = join(root, 'content-studio.json')
      const { patches } = viewsOf()
      await withoutPermission(join(root, path), async () => {
        await expect(patches.view(file, 'yard')).rejects.toThrow('EACCES')
      })
      const view = await patches.view(file, 'yard')
      expect(view && 'patches' in view && view.patches[0]!.like?.state).toBe('ready')
    })

    it(`makes the panels say it could not be read: ${name}`, async () => {
      const root = studio(true)
      const file = join(root, 'content-studio.json')
      await withoutPermission(join(root, path), async () => {
        const { takes, patches, tunes } = viewsOf()
        await expect(takes.view(file, 'inn')).rejects.toThrow('EACCES')
        await expect(patches.view(file, 'inn')).rejects.toThrow('EACCES')
        await expect(tunes.view(file, 'inn')).rejects.toThrow('EACCES')
        const change = { count: 1, words: 'Add a cat', area: null }
        await expect(tunes.make(file, 'inn', change)).rejects.toThrow('EACCES')
      })
    })
  }
})
