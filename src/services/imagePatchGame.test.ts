import { beforeAll, describe, expect, it, spyOn } from 'bun:test'
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { projectJson, refusedSentence, tempRepo } from '../../test/helpers'
import { makeAgainOf, type ImagePatchesView } from '../core/imagePatches'
import { UPSCALER_WEIGHTS, weightsCommand } from '../core/upscale'
import { WriteRefused } from './files'
import { syncImageEntries } from './imageAreas'
import { readImages } from './imageLists'
import { createImagePatches } from './imagePatches'
import { createImageTakes } from './imageTakes'
import type { ImageGenerator } from './images'
import { fakePng } from './imagesFake'
import { decodePng, encodePng, pngSize } from './png'
import { createSerial } from './serial'
import { openProject } from './workspace'
import type { Upscaler } from './upscaler'
import { createFakeUpscaler } from './upscalerFake'

const images = {
  from: { part: 'tts/{part}/images.json' },
  clips: 'web/images',
  manifest: 'web/images/manifest.json',
}
const inn = {
  id: 'inn',
  title: 'Inn',
  text: 'a low inn',
  width: 320,
  height: 200,
  patches: [{ id: 'door', title: 'The door', text: 'the door is gone' }],
}
const EDITS = 'content-studio/images/edits.json'
const MANIFEST = 'web/images/manifest.json'
const warm = ['#000000', '#ffffff', '#ff0000']
const area = { x: 200, y: 100, width: 400, height: 300 }
const FOLDER = 'content-studio/cache/image-patches/inn/door'

/** The fake model: a take is a picture by its seed, an edit one colour by the seed's parity. */
const generator: ImageGenerator = {
  ready: () => ({ ok: true }),
  installed: () => true,
  async generate(request) {
    if (!request.editing) {
      return { png: fakePng(request.width, request.height, request.seed), seed: request.seed }
    }
    // an edit paints the whole picture white, or red: the patch differs from the take
    const data = new Uint8Array(request.width * request.height * 4)
    for (let i = 0; i < data.length; i += 4) {
      data.set(request.seed % 2 ? [255, 255, 255, 255] : [255, 0, 0, 255], i)
    }
    return {
      png: encodePng({ width: request.width, height: request.height, data }),
      seed: request.seed,
    }
  },
}

/** Fresh services on the repository at `root`, their fake model seeded from `firstSeed` on. */
function studio(root: string, firstSeed: number, upscaler: Upscaler = createFakeUpscaler()) {
  const file = join(root, 'content-studio.json')
  let seed = firstSeed
  const common = {
    generator,
    upscaler,
    queue: createSerial(),
    free: () => {},
    newSeed: () => seed++,
  }
  const takes = createImageTakes(common)
  const patches = createImagePatches(common)
  const wait = async () => {
    for (let i = 0; i < 400; i++) {
      const view = (await patches.view(file, 'inn')) as ImagePatchesView
      const mine = view.patches[0]!
      if (!mine.making.length && !mine.takes.some((t) => t.look === 'bringing')) return view
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    throw new Error('never finished')
  }
  const read = (path: string) => readFileSync(join(root, path))
  const manifest = () => JSON.parse(read(MANIFEST).toString('utf8'))
  return { root, file, takes, patches, wait, read, manifest, nextSeed: () => seed }
}

/** An image `inn` with a patch, two takes of it made and take 2 chosen, a patch take made on it and chosen. */
async function buildStart() {
  const root = tempRepo({
    'content-studio.json': projectJson({ images }),
    'tts/act1/images.json': [inn],
    [EDITS]: {
      style: { look: 'pixel art', keepOut: 'text', palette: warm, parts: {} },
      images: {},
    },
  })
  const { file, takes, patches, wait, nextSeed } = studio(root, 1)
  await takes.make(file, 'inn', { count: 2 })
  let brought = false
  for (let i = 0; i < 400 && !brought; i++) {
    const view = await takes.view(file, 'inn')
    brought = Boolean(
      view &&
      'takes' in view &&
      view.takes.length === 2 &&
      !view.making.length &&
      view.takes.every((t) => t.look !== 'bringing'),
    )
    if (!brought) await new Promise((resolve) => setTimeout(resolve, 5))
  }
  expect(brought).toBe(true)
  expect(await takes.choose(file, 'inn', 2)).toEqual({ ok: true })
  expect(await patches.make(file, 'inn', 'door', { count: 1, area })).toEqual({ ok: true })
  await wait()
  expect(await patches.choose(file, 'inn', 'door', 1)).toEqual({ ok: true })
  return { root, nextSeed: nextSeed() }
}

let start: Awaited<ReturnType<typeof buildStart>>
beforeAll(async () => {
  start = await buildStart()
})

/**
 * A test's own copy of the starting repository, built once for the file. The services keep what
 * they remember by the project file's path, so no copy sees another's.
 */
function chosenPatch() {
  const root = tempRepo({})
  cpSync(start.root, root, { recursive: true })
  return studio(root, start.nextSeed)
}

describe('a chosen patch across the image’s own choices', () => {
  it('leaves the list the game reads when another take of the image is chosen, and comes back with the original', async () => {
    const s = chosenPatch()
    const picture = s.read('web/images/inn.door.png')
    expect(s.manifest().inn.patches.door).toEqual({
      file: 'inn.door.png',
      width: 320,
      height: 200,
    })
    expect(await s.takes.choose(s.file, 'inn', 1)).toEqual({ ok: true })
    expect(s.manifest().inn).toEqual({ file: 'inn.png', width: 320, height: 200 })
    // the folder holds only what the game shows, and the patch still says it is chosen
    expect(existsSync(join(s.root, 'web/images/inn.door.png'))).toBe(false)
    expect(JSON.parse(s.read(`${FOLDER}/board.json`).toString())).toMatchObject({
      chosen: { '2': 1 },
      inGame: { '2': 1 },
    })
    expect(await s.takes.choose(s.file, 'inn', 2)).toEqual({ ok: true })
    expect(Object.keys(s.manifest().inn.patches)).toEqual(['door'])
    expect(s.read('web/images/inn.door.png')).toEqual(picture)
  })

  it('takes the patches and their pictures out with the image, and puts them back', async () => {
    const picture = chosenPatch().read('web/images/inn.door.png')
    const s = chosenPatch()
    expect(await s.takes.unchoose(s.file, 'inn')).toEqual({ ok: true })
    expect(s.manifest()).toEqual({})
    expect(existsSync(join(s.root, 'web/images/inn.png'))).toBe(false)
    expect(existsSync(join(s.root, 'web/images/inn.door.png'))).toBe(false)
    expect(await s.takes.choose(s.file, 'inn', 2)).toEqual({ ok: true })
    expect(s.manifest().inn.patches.door.file).toBe('inn.door.png')
    expect(s.read('web/images/inn.door.png')).toEqual(picture)
  })

  it('takes out the picture of a patch the game stopped asking for when the image is un-chosen', async () => {
    const s = chosenPatch()
    writeFileSync(join(s.root, 'tts/act1/images.json'), JSON.stringify([{ ...inn, patches: [] }]))
    expect(await s.takes.unchoose(s.file, 'inn')).toEqual({ ok: true })
    expect(existsSync(join(s.root, 'web/images/inn.door.png'))).toBe(false)
  })

  it('keeps the picture of a patch this computer cannot make again when another take is chosen', async () => {
    const s = chosenPatch()
    rmSync(join(s.root, 'content-studio/cache/image-patches'), { recursive: true })
    expect(await s.takes.choose(s.file, 'inn', 1)).toEqual({ ok: true })
    expect(existsSync(join(s.root, 'web/images/inn.door.png'))).toBe(true)
  })

  it('keeps that picture also once a new patch take is made here and not chosen', async () => {
    const s = chosenPatch()
    rmSync(join(s.root, 'content-studio/cache/image-patches'), { recursive: true })
    expect(await s.patches.make(s.file, 'inn', 'door', { count: 1, area })).toEqual({ ok: true })
    await s.wait()
    expect(await s.takes.choose(s.file, 'inn', 1)).toEqual({ ok: true })
    expect(existsSync(join(s.root, 'web/images/inn.door.png'))).toBe(true)
  })

  it('keeps the picture of a patch whose stored game version is gone, the only copy', async () => {
    const s = chosenPatch()
    rmSync(join(s.root, `${FOLDER}/1.png`))
    rmSync(join(s.root, `${FOLDER}/1.game.png`))
    expect(await s.takes.choose(s.file, 'inn', 1)).toEqual({ ok: true })
    expect(existsSync(join(s.root, 'web/images/inn.door.png'))).toBe(true)
  })

  it('removes nothing outside the clips folder for a patch id in the manifest that is no name', async () => {
    const s = chosenPatch()
    const manifest = s.manifest()
    manifest.inn.patches['/../../keep'] = manifest.inn.patches.door
    writeFileSync(join(s.root, MANIFEST), JSON.stringify(manifest))
    writeFileSync(join(s.root, 'web/keep.png'), 'kept')
    expect(await s.takes.unchoose(s.file, 'inn')).toEqual({ ok: true })
    expect(existsSync(join(s.root, 'web/keep.png'))).toBe(true)
  })

  it.skipIf(process.getuid?.() === 0)(
    'leaves the game’s files as they were when the choice or the un-choice fails',
    async () => {
      const s = chosenPatch()
      const files = [MANIFEST, 'web/images/inn.png', 'web/images/inn.door.png']
      const before = files.map((path) => s.read(path))
      // The lock is written last: a folder it cannot be written in fails both, after the manifest.
      const folder = join(s.root, 'content-studio/images')
      const logged = spyOn(console, 'error').mockImplementation(() => {})
      chmodSync(folder, 0o555)
      try {
        expect(await s.takes.choose(s.file, 'inn', 1)).toMatchObject({ ok: false })
        expect(files.map((path) => s.read(path))).toEqual(before)
        expect(await s.takes.unchoose(s.file, 'inn')).toMatchObject({ ok: false })
        expect(files.map((path) => s.read(path))).toEqual(before)
      } finally {
        chmodSync(folder, 0o755)
        logged.mockRestore()
      }
    },
  )

  it('restores the picture of the take that was in the game on the take chosen again', async () => {
    const s = chosenPatch()
    // a patch of the same name chosen on take 1 of the image: one file name, two pictures
    expect(await s.takes.choose(s.file, 'inn', 1)).toEqual({ ok: true })
    expect(
      await s.patches.make(s.file, 'inn', 'door', {
        count: 1,
        area: { x: 10, y: 10, width: 300, height: 300 },
      }),
    ).toEqual({ ok: true })
    await s.wait()
    const view = (await s.patches.view(s.file, 'inn')) as ImagePatchesView
    const second = view.patches[0]!.takes.at(-1)!.n
    expect(await s.patches.choose(s.file, 'inn', 'door', second)).toEqual({ ok: true })
    const forOne = s.read('web/images/inn.door.png')
    expect(await s.takes.choose(s.file, 'inn', 2)).toEqual({ ok: true })
    expect(s.read('web/images/inn.door.png')).not.toEqual(forOne)
    expect(await s.takes.choose(s.file, 'inn', 1)).toEqual({ ok: true })
    expect(s.read('web/images/inn.door.png')).toEqual(forOne)
  })
})

describe('patches set aside, as the rows say', () => {
  const rowOf = async (s: ReturnType<typeof chosenPatch>) => {
    const opened = await openProject(s.file)
    if (!opened.ok) throw new Error('project did not open')
    const images = await readImages(s.root, opened.project, [])
    return images!.acts[0]!.rows[0]!
  }
  it('notes the takes a patch is chosen on, so a patch left behind needs making again', async () => {
    const s = chosenPatch()
    expect((await rowOf(s)).patches[0]).toMatchObject({ chosenOn: [2], chosenOnGone: false })
    expect(await s.takes.choose(s.file, 'inn', 1)).toEqual({ ok: true })
    const row = await rowOf(s)
    expect(row.chosen).toEqual({ known: true, take: 1 })
    expect(makeAgainOf(row).map((p) => p.id)).toEqual(['door'])
    expect(await s.takes.choose(s.file, 'inn', 2)).toEqual({ ok: true })
    expect(makeAgainOf(await rowOf(s))).toEqual([])
  })
  it('gives the area of the chosen patch take, only on the take in the game and while its picture is there', async () => {
    const s = chosenPatch()
    expect((await rowOf(s)).patches[0]!.chosenArea).toEqual({ known: true, take: area })
    expect(await s.takes.choose(s.file, 'inn', 1)).toEqual({ ok: true })
    expect((await rowOf(s)).patches[0]!.chosenArea).toEqual({ known: true, take: null })
    expect(await s.takes.choose(s.file, 'inn', 2)).toEqual({ ok: true })
    rmSync(join(s.root, 'content-studio/cache/image-takes/inn/2.png'))
    expect((await rowOf(s)).patches[0]!.chosenArea).toEqual({ known: true, take: null })
  })
  it('keeps the patch marked after the take it was chosen on is dropped, without touching the game', async () => {
    const s = chosenPatch()
    expect(await s.takes.choose(s.file, 'inn', 1)).toEqual({ ok: true })
    const before = s.read(MANIFEST)
    expect(await s.takes.drop(s.file, 'inn', 2)).toEqual({ ok: true })
    expect(s.read(MANIFEST)).toEqual(before)
    expect((await rowOf(s)).patches[0]).toMatchObject({ chosenOn: [], chosenOnGone: true })
  })
})

describe('patches the image no longer matches', () => {
  it('keeps a patch the game stopped asking for in the list when the image is published again', async () => {
    const s = chosenPatch()
    writeFileSync(join(s.root, 'tts/act1/images.json'), JSON.stringify([{ ...inn, patches: [] }]))
    expect(await s.takes.choose(s.file, 'inn', 1)).toEqual({ ok: true })
    expect(await s.takes.choose(s.file, 'inn', 2)).toEqual({ ok: true })
    expect(s.manifest().inn.patches.door.file).toBe('inn.door.png')
  })

  it('does not count or bring patch takes made on an image take that was dropped', async () => {
    const s = chosenPatch()
    expect(await s.takes.choose(s.file, 'inn', 1)).toEqual({ ok: true })
    expect(await s.patches.make(s.file, 'inn', 'door', { count: 1, area })).toEqual({ ok: true })
    await s.wait()
    expect(await s.takes.choose(s.file, 'inn', 2)).toEqual({ ok: true })
    // patch take 2 was painted on image take 1; drop image take 1
    expect(await s.takes.drop(s.file, 'inn', 1)).toEqual({ ok: true })
    writeFileSync(
      join(s.root, EDITS),
      JSON.stringify({
        style: { look: 'pixel art', keepOut: 'text', palette: ['#00ff00', '#0000ff'], parts: {} },
        images: {},
      }),
    )
    const run = await (async () => {
      expect(await s.takes.bringAll(s.file)).toEqual({ ok: true })
      for (let i = 0; i < 400; i++) {
        const state = s.takes.lookRun(s.file)
        if (!state || !state.running) return state
        await new Promise((resolve) => setTimeout(resolve, 5))
      }
      throw new Error('never ended')
    })()
    expect(run).toBeNull()
  })
})

describe('a chosen patch across a new look', () => {
  const newLook = ['#00ff00', '#0000ff', '#ffff00']
  const restyle = (root: string, palette: string[]) =>
    writeFileSync(
      join(root, EDITS),
      JSON.stringify({
        style: { look: 'pixel art', keepOut: 'text', palette, parts: {} },
        images: {},
      }),
    )
  const run = async (s: ReturnType<typeof chosenPatch>) => {
    expect(await s.takes.bringAll(s.file)).toEqual({ ok: true })
    for (let i = 0; i < 400; i++) {
      const state = s.takes.lookRun(s.file)
      if (!state || !state.running) return state
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    throw new Error('the run never ended')
  }
  const rowOf = async (s: ReturnType<typeof chosenPatch>) => {
    const opened = await openProject(s.file)
    if (!opened.ok) throw new Error('project')
    const summary = await readImages(s.root, opened.project, [])
    return { row: summary!.acts[0]!.rows[0]!, summary: summary! }
  }

  it('brings all with no failure when the dropped image take had a patch take chosen on it', async () => {
    const s = chosenPatch()
    expect(await s.takes.choose(s.file, 'inn', 1)).toEqual({ ok: true })
    expect(await s.patches.make(s.file, 'inn', 'door', { count: 1, area })).toEqual({ ok: true })
    await s.wait()
    expect(await s.patches.choose(s.file, 'inn', 'door', 2)).toEqual({ ok: true })
    expect(await s.takes.choose(s.file, 'inn', 2)).toEqual({ ok: true })
    expect(await s.takes.drop(s.file, 'inn', 1)).toEqual({ ok: true })
    writeFileSync(join(s.root, 'tts/act1/images.json'), JSON.stringify([{ ...inn, height: 120 }]))
    expect(await run(s)).toBeNull()
    const { row, summary } = await rowOf(s)
    expect(row.looksOld).toBe(false)
    expect(summary.lookNotice).toBeNull()
    for (const file of ['inn.png', 'inn.door.png']) {
      expect(pngSize(s.read(`web/images/${file}`))).toEqual({ width: 320, height: 120 })
    }
  })

  const lower = (s: ReturnType<typeof chosenPatch>, patches = inn.patches) =>
    writeFileSync(
      join(s.root, 'tts/act1/images.json'),
      JSON.stringify([{ ...inn, height: 120, patches }]),
    )

  it('says nothing of a lost patch picture chosen on an image take the game no longer shows', async () => {
    const s = chosenPatch()
    expect(await s.takes.choose(s.file, 'inn', 1)).toEqual({ ok: true })
    rmSync(join(s.root, FOLDER, '1.png'))
    lower(s)
    expect(await run(s)).toBeNull()
    expect((await rowOf(s)).summary.lookNotice).toBeNull()
  })

  it('names the patch whose picture is gone when the game shows its take', async () => {
    const s = chosenPatch()
    rmSync(join(s.root, FOLDER, '1.png'))
    lower(s)
    expect((await run(s))?.failed).toMatchObject([
      {
        id: 'inn',
        title: 'Inn',
        reason: 'the model\'s picture of its patch "The door" is missing',
      },
    ])
    // and the image still counts as old, so it is offered again
    expect((await rowOf(s)).row.takesOld).toBe(true)
  })

  it('says the game does not show the patch whose picture is gone until a new take is chosen (as-aj5u)', async () => {
    const s = chosenPatch()
    rmSync(join(s.root, FOLDER, '1.png'))
    lower(s)
    await run(s)
    expect(s.manifest().inn.patches).toBeUndefined()
    expect((await rowOf(s)).row.patches[0]!.notShown).toBe(true)
    expect((await s.takes.notices(s.file))?.run?.failed).toEqual([
      {
        id: 'inn',
        title: 'Inn',
        reason: 'the model\'s picture of its patch "The door" is missing',
        unshown: ['The door'],
      },
    ])

    expect(await s.patches.make(s.file, 'inn', 'door', { count: 1, area })).toEqual({ ok: true })
    await s.wait()
    expect(await s.patches.choose(s.file, 'inn', 'door', 2)).toEqual({ ok: true })
    expect(s.manifest().inn.patches.door.file).toBe('inn.door.png')
    expect((await rowOf(s)).row.patches[0]!.notShown).toBeUndefined()
    expect((await s.takes.notices(s.file))?.run?.failed ?? []).toEqual([])
    expect((await rowOf(s)).summary.lookNotice).toBeNull()
  })

  it('still names that patch in the look notice after a restart (as-8mbj)', async () => {
    const s = chosenPatch()
    rmSync(join(s.root, FOLDER, '1.png'))
    lower(s)
    await run(s)
    // a restart forgets the run; the look notice is all that is left, and it is read from the disk
    expect((await rowOf(s)).summary.lookNotice).toMatchObject({ unshown: ['The door'] })
  })

  it('promises nothing before Bring all when the chosen patch picture is gone (as-omjl)', async () => {
    const s = chosenPatch()
    rmSync(join(s.root, FOLDER, '1.png'))
    lower(s)
    // the game still shows the patch, in its old size
    expect((await rowOf(s)).row.patches[0]!.notShown).toBeUndefined()
    expect((await rowOf(s)).summary.lookNotice).toMatchObject({ needTake: ['The door'] })
    await run(s)
    // once it is left out of the game it is told as that, and once only
    const after = (await rowOf(s)).summary.lookNotice
    expect(after).toMatchObject({ unshown: ['The door'] })
    expect(after?.needTake).toBeUndefined()
  })

  it('asks no new take for a picture that was brought to the look before it went (as-omjl)', async () => {
    const s = chosenPatch()
    lower(s)
    await run(s)
    rmSync(join(s.root, FOLDER, '1.png'))
    // another image's take would keep the notice up; here the patch itself needs nothing
    expect((await rowOf(s)).summary.lookNotice).toBeNull()
    restyle(s.root, newLook)
    expect((await rowOf(s)).summary.lookNotice).toMatchObject({ needTake: ['The door'] })
  })

  /** `lamp`, listed first and asked to lie on `door`, with a take made and chosen there. */
  const lampOnDoor = async () => {
    const s = chosenPatch()
    const patches = [
      { id: 'lamp', title: 'The lamp', text: 'the lamp is out', over: 'door' },
      ...inn.patches,
    ]
    writeFileSync(join(s.root, 'tts/act1/images.json'), JSON.stringify([{ ...inn, patches }]))
    expect(await s.patches.make(s.file, 'inn', 'lamp', { count: 1, area })).toEqual({ ok: true })
    for (let i = 0; i < 400; i++) {
      const view = (await s.patches.view(s.file, 'inn')) as ImagePatchesView
      const lamp = view.patches.find((p) => p.id === 'lamp')!
      if (lamp.takes.length && !lamp.making.length && lamp.takes[0]!.look !== 'bringing') break
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    expect(await s.patches.choose(s.file, 'inn', 'lamp', 1)).toEqual({ ok: true })
    return { ...s, listed: patches }
  }

  it('names the patch underneath when it is its picture that is gone', async () => {
    const s = await lampOnDoor()
    rmSync(join(s.root, FOLDER, '1.png'))
    rmSync(join(s.root, FOLDER, '1.game.png'))
    lower(s, s.listed)
    expect((await run(s))?.failed).toMatchObject([
      {
        id: 'inn',
        title: 'Inn',
        reason: 'the model\'s picture of its patch "The door" is missing',
      },
    ])
    // the one lying on it is not shown either, and only the bottom one is named (as-aj5u)
    expect((await rowOf(s)).row.patches.map((p) => [p.id, p.notShown])).toEqual([
      ['lamp', true],
      ['door', true],
    ])
    expect((await s.takes.notices(s.file))?.run?.failed[0]?.unshown).toEqual(['The door'])
  })

  it('asks before Bring all for a new take of the patch underneath only (as-omjl)', async () => {
    const s = await lampOnDoor()
    rmSync(join(s.root, FOLDER, '1.png'))
    lower(s, s.listed)
    expect((await rowOf(s)).summary.lookNotice).toMatchObject({ needTake: ['The door'] })
  })

  it('says nothing of a set-aside take whose patch underneath was dropped', async () => {
    const s = await lampOnDoor()
    expect(await s.patches.unchoose(s.file, 'inn', 'door')).toEqual({ ok: true })
    expect(await s.patches.drop(s.file, 'inn', 'door', 1)).toEqual({ ok: true })
    lower(s, s.listed)
    expect(await run(s)).toBeNull()
    expect((await rowOf(s)).summary.lookNotice).toBeNull()
  })

  it('counts the image once, brings the patch’s takes and the picture the game has, and notes nothing is made again', async () => {
    const s = chosenPatch()
    restyle(s.root, newLook)
    const before = await rowOf(s)
    expect(before.row.looksOld).toBe(true)
    expect(before.summary.lookNotice?.count).toBe(1)
    const view = (await s.patches.view(s.file, 'inn')) as ImagePatchesView
    expect(view.patches[0]).toMatchObject({ oldLook: true, takes: [{ look: 'old' }] })
    expect(await run(s)).toBeNull()
    const after = (await s.patches.view(s.file, 'inn')) as ImagePatchesView
    expect(after.patches[0]).toMatchObject({ oldLook: false, takes: [{ look: 'ready' }] })
    const clip = decodePng(new Uint8Array(s.read('web/images/inn.door.png')))
    let solid = 0
    for (let i = 0; i < clip.data.length; i += 4) {
      if (clip.data[i + 3] === 0) continue
      solid++
      expect(['0,255,0', '0,0,255', '255,255,0']).toContain(
        `${clip.data[i]},${clip.data[i + 1]},${clip.data[i + 2]}`,
      )
    }
    expect(solid).toBeGreaterThan(0)
    expect((await rowOf(s)).row.looksOld).toBe(false)
  })

  it('counts a patch take never brought as waiting for the upscaler, not an old look', async () => {
    const s = chosenPatch()
    writeFileSync(
      join(s.root, 'tts/act1/images.json'),
      JSON.stringify([{ ...inn, width: 3840, height: 2160 }]),
    )
    rmSync(join(s.root, FOLDER, '1.game.png'))
    const opened = await openProject(s.file)
    if (!opened.ok) throw new Error('project')
    const summary = await readImages(s.root, opened.project, [], join(s.root, 'no-weights'))
    expect(summary!.upscaleNotice).toEqual({ count: 1, download: [weightsCommand(4)] })
  })

  it('does not count a patch take that is being upscaled now as waiting', async () => {
    let release = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    const fake = createFakeUpscaler()
    const { root } = chosenPatch()
    const s = studio(root, start.nextSeed, {
      upscale: async (...asked) => (await gate, fake.upscale(...asked)),
    })
    writeFileSync(
      join(root, 'tts/act1/images.json'),
      // Just past the take's 1024 × 640: upscaled all the same, and little to bring after.
      JSON.stringify([{ ...inn, width: 1088, height: 680 }]),
    )
    const weights = join(root, 'weights')
    mkdirSync(weights, { recursive: true })
    writeFileSync(join(weights, UPSCALER_WEIGHTS[2].file), '')
    expect(await s.patches.make(s.file, 'inn', 'door', { count: 1, area })).toEqual({ ok: true })
    let seen = false
    for (let i = 0; i < 400 && !seen; i++) {
      const view = (await s.patches.view(s.file, 'inn')) as ImagePatchesView
      seen = view.patches[0]!.takes.some((t) => t.look === 'bringing')
      if (!seen) await new Promise((resolve) => setTimeout(resolve, 5))
    }
    expect(seen).toBe(true)
    const opened = await openProject(s.file)
    if (!opened.ok) throw new Error('project')
    const summary = await readImages(root, opened.project, [], weights)
    release()
    await s.wait()
    expect(summary!.upscaleNotice).toBeNull()
  })

  it('counts the image once and gives the image’s reason when it and its patch both fail', async () => {
    const s = chosenPatch()
    rmSync(join(s.root, 'content-studio/cache/image-takes/inn/2.png'))
    rmSync(join(s.root, FOLDER, '1.png'))
    restyle(s.root, newLook)
    const done = await run(s)
    expect(done?.failed).toEqual([{ id: 'inn', title: 'Inn', reason: 'missing' }])
  })

  it('names the patch that could not be brought, and leaves it in the game in its old look', async () => {
    const s = chosenPatch()
    const old = s.read('web/images/inn.door.png')
    rmSync(join(s.root, FOLDER, '1.png'))
    restyle(s.root, newLook)
    expect((await rowOf(s)).row.looksOld).toBe(true)
    const done = await run(s)
    expect(done?.failed).toEqual([
      { id: 'inn', title: 'Inn', reason: `the model's picture of its patch "The door" is missing` },
    ])
    expect(s.read('web/images/inn.door.png')).toEqual(old)
    const view = (await s.patches.view(s.file, 'inn')) as ImagePatchesView
    expect(view.patches[0]!.oldLook).toBe(true)
    // it is still in the game, so nothing says it is not shown (as-aj5u)
    expect((await rowOf(s)).row.patches[0]!.notShown).toBeUndefined()
    const failed = (await s.takes.notices(s.file))?.run?.failed
    expect(failed).toHaveLength(1)
    expect(failed![0]!.unshown).toBeUndefined()
  })

  /** Puts a folder where patch take `n`'s game version belongs, so writing it is refused. */
  const inTheWay = (root: string, n: number) => {
    const path = `${FOLDER}/${n}.game.png`
    rmSync(join(root, path), { force: true })
    mkdirSync(join(root, path), { recursive: true })
    return refusedSentence(path, 'a file or folder is in the way')
  }
  /** Runs `act` with the server log's errors collected; gives its answer and what was logged. */
  const logging = async <T>(act: () => Promise<T>) => {
    const logged = spyOn(console, 'error').mockImplementation(() => {})
    try {
      return { answer: await act(), logged: [...logged.mock.calls] }
    } finally {
      logged.mockRestore()
    }
  }
  const refusedLog = [['bringing the patch take to the look failed', expect.any(WriteRefused)]]

  it('reports a patch whose game version cannot be written, and logs it', async () => {
    const s = chosenPatch()
    restyle(s.root, newLook)
    const sentence = inTheWay(s.root, 1)
    const { answer, logged } = await logging(() => run(s))
    expect(answer?.failed).toEqual([
      { id: 'inn', title: 'Inn', reason: `its patch "The door" ${sentence}` },
    ])
    expect(logged).toEqual(refusedLog)
  })

  it('refuses to choose a patch take whose game version cannot be written, and logs it', async () => {
    const s = chosenPatch()
    const sentence = inTheWay(s.root, 1)
    const { answer, logged } = await logging(() => s.patches.choose(s.file, 'inn', 'door', 1))
    expect(answer).toEqual({
      ok: false,
      message: `Take 1 could not be brought to the game's look: ${sentence}`,
    })
    expect(logged).toEqual(refusedLog)
  })

  it('leaves a patch take just made as the model made it when that write is refused, and logs it', async () => {
    const s = chosenPatch()
    inTheWay(s.root, 2)
    const { logged } = await logging(async () => {
      await s.patches.make(s.file, 'inn', 'door', { count: 1, area })
      await s.wait()
    })
    expect(logged).toEqual(refusedLog)
    const board = JSON.parse(s.read(`${FOLDER}/board.json`).toString())
    const made = board.takes.find((take: { n: number }) => take.n === 2)
    expect(made).toBeDefined()
    expect(made.look).toBeUndefined()
  })
})

describe('a chosen patch after the game lists another size, before Bring all', () => {
  const lamp = { id: 'lamp', title: 'The lamp', text: 'the lamp is out', over: 'door' }
  const list = (root: string, image: object) =>
    writeFileSync(join(root, 'tts/act1/images.json'), JSON.stringify([image]))
  /** Every patch entry says the size of the picture the game has for it. */
  const expectTrueSizes = (s: ReturnType<typeof chosenPatch>) => {
    const patches = Object.values(s.manifest().inn.patches) as {
      file: string
      width: number
      height: number
    }[]
    expect(patches.length).toBeGreaterThan(0)
    for (const { file, width, height } of patches) {
      expect({ file, width, height }).toEqual({ file, ...pngSize(s.read(`web/images/${file}`)) })
    }
  }
  const sync = async (s: ReturnType<typeof chosenPatch>) => {
    const opened = await openProject(s.file)
    if (!opened.ok) throw new Error('project')
    expect(await syncImageEntries(s.file, opened.project, ['inn'])).toEqual({ ok: true })
  }

  it('holds on a save of an area or an effect', async () => {
    const s = chosenPatch()
    list(s.root, { ...inn, height: 120 })
    await sync(s)
    expectTrueSizes(s)
  })

  it('leaves out a patch whose stored game version is broken', async () => {
    const s = chosenPatch()
    writeFileSync(join(s.root, `${FOLDER}/1.game.png`), 'not a picture')
    expect(await s.takes.choose(s.file, 'inn', 1)).toEqual({ ok: true })
    expect(await s.takes.choose(s.file, 'inn', 2)).toEqual({ ok: true })
    expect(s.manifest().inn.patches).toBeUndefined()
    expect(s.read('web/images/inn.door.png').toString()).not.toBe('not a picture')
  })

  it('holds when a take of the image is chosen again', async () => {
    const s = chosenPatch()
    list(s.root, { ...inn, height: 120 })
    expect(await s.takes.choose(s.file, 'inn', 2)).toEqual({ ok: true })
    expectTrueSizes(s)
  })

  it('holds when a take of the patch, and of the one under another, is chosen again', async () => {
    const s = chosenPatch()
    list(s.root, { ...inn, patches: [...inn.patches, lamp] })
    expect(await s.patches.make(s.file, 'inn', 'lamp', { count: 1, area })).toEqual({ ok: true })
    for (let i = 0; i < 400; i++) {
      const view = (await s.patches.view(s.file, 'inn')) as ImagePatchesView
      const made = view.patches.find((p) => p.id === 'lamp')!
      if (!made.making.length && made.takes.length && made.takes[0]!.look !== 'bringing') break
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    expect(await s.patches.choose(s.file, 'inn', 'lamp', 1)).toEqual({ ok: true })
    list(s.root, { ...inn, height: 120, patches: [...inn.patches, lamp] })
    // choosing the patch underneath writes its own entry and that of the one on top
    expect(await s.patches.choose(s.file, 'inn', 'door', 1)).toEqual({ ok: true })
    expect(Object.keys(s.manifest().inn.patches)).toEqual(['door', 'lamp'])
    expectTrueSizes(s)
  })

  /** The image's picture and those of its patches in the game, each as `width x height`. */
  const sizes = (s: ReturnType<typeof chosenPatch>) =>
    [
      'inn.png',
      ...Object.values(s.manifest().inn.patches as Record<string, { file: string }>).map(
        (patch) => patch.file,
      ),
    ].map((file) => {
      const { width, height } = pngSize(s.read(`web/images/${file}`))
      return `${width}x${height}`
    })

  it('makes a patch take chosen again the size of the picture the game has', async () => {
    const s = chosenPatch()
    list(s.root, { ...inn, height: 120 })
    expect(await s.patches.choose(s.file, 'inn', 'door', 1)).toEqual({ ok: true })
    expect(sizes(s)).toEqual(['320x200', '320x200'])
    expectTrueSizes(s)
  })

  it('does so for a take made at the new size, also on a later save of an area', async () => {
    const s = chosenPatch()
    list(s.root, { ...inn, height: 120 })
    expect(await s.patches.make(s.file, 'inn', 'door', { count: 1, area })).toEqual({ ok: true })
    await s.wait()
    expect(await s.patches.choose(s.file, 'inn', 'door', 2)).toEqual({ ok: true })
    expect(sizes(s)).toEqual(['320x200', '320x200'])
    await sync(s)
    expect(sizes(s)).toEqual(['320x200', '320x200'])
    expectTrueSizes(s)
  })

  it('makes the patches the new size of the picture another image take brings, and Bring all agrees', async () => {
    const s = chosenPatch()
    list(s.root, { ...inn, height: 120 })
    expect(await s.takes.choose(s.file, 'inn', 1)).toEqual({ ok: true })
    expect(await s.takes.choose(s.file, 'inn', 2)).toEqual({ ok: true })
    expect(sizes(s)).toEqual(['320x120', '320x120'])
    expectTrueSizes(s)
    expect(await s.takes.bringAll(s.file)).toEqual({ ok: true })
    for (let i = 0; i < 400 && s.takes.lookRun(s.file)?.running; i++) {
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    expect(s.takes.lookRun(s.file)).toBeNull()
    expect(sizes(s)).toEqual(['320x120', '320x120'])
  })
})
