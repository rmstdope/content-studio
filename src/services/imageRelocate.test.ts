import { describe, expect, it } from 'bun:test'
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { canRefuseWrites, projectJson, refusingWrites, tempRepo } from '../../test/helpers'
import { readImages } from './imageLists'
import { gameJpeg } from './jpeg'
import { createImageTakes } from './imageTakes'
import { fakePng } from './imagesFake'
import { shaOf } from './placeDisk'
import { encodeTransparentPng } from './png'
import { createSerial } from './serial'
import { createFakeUpscaler } from './upscalerFake'
import { openProject } from './workspace'

const images = {
  from: {
    part: 'tts/{part}/images.json',
    lists: [{ id: 'steam', title: 'Steam', file: 'tts/steam/images.json' }],
  },
  clips: 'web/images',
  manifest: 'web/images/manifest.json',
}
const art = { text: 'art', width: 320, height: 200 }
const HEADER = 'steam/store/header.png'
const SMALL = 'steam/art/small.png'
const listed = (header?: string, small?: string) => [
  { ...art, id: 'header', title: 'Store header', ...(header && { saveTo: header }) },
  { ...art, id: 'small', title: 'Search picture', ...(small && { saveTo: small }) },
]
const LIST = 'tts/steam/images.json'
const LOCK = 'content-studio/images/lock.json'
const MANIFEST = 'web/images/manifest.json'

/** A studio over a list of two pictures, each with two takes. */
async function made(list = listed(HEADER, SMALL), files: Record<string, unknown> = {}) {
  const root = tempRepo({
    'content-studio.json': projectJson({ images }),
    'tts/act1/images.json': [{ ...art, id: 'inn', title: 'Inn' }],
    [LIST]: list,
    'content-studio/images/edits.json': {
      style: { look: 'pixel art', keepOut: 'text', palette: ['#000000'] },
      images: {},
    },
    ...files,
  })
  const file = join(root, 'content-studio.json')
  let seed = 100
  const takes = createImageTakes({
    upscaler: createFakeUpscaler(),
    upscalerDir: join(root, 'upscaler'),
    generator: {
      ready: () => ({ ok: true }),
      installed: () => true,
      async generate(request) {
        const png = fakePng(request.width / 16, request.height / 16, request.seed)
        return { png, seed: request.seed }
      },
    },
    queue: createSerial(),
    free: () => {},
    now: () => 0,
    newSeed: () => seed++,
  })
  for (const id of ['header', 'small']) {
    await takes.make(file, id, { count: 2 })
    for (let i = 0; ; i++) {
      const view = await takes.view(file, id)
      if (view && 'takes' in view && view.takes.length === 2 && !view.making.length) {
        if (!view.takes.some((t) => t.look === 'bringing')) break
      }
      if (i > 200) throw new Error('takes never finished')
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
  }
  const at = (path: string) => join(root, path)
  const bytes = (path: string) => readFileSync(at(path)).toString('base64')
  const take = (id: string, n: number) =>
    bytes(`content-studio/cache/image-takes/${id}/${n}.game.png`)
  const json = (path: string) => JSON.parse(readFileSync(at(path), 'utf8'))
  const put = (path: string, content: unknown) => {
    mkdirSync(dirname(at(path)), { recursive: true })
    writeFileSync(at(path), typeof content === 'string' ? content : JSON.stringify(content))
  }
  const places = async () => {
    const opened = await openProject(file)
    if (!opened.ok) throw new Error('project')
    const summary = await readImages(root, opened.project, [])
    return Object.fromEntries(summary!.acts.at(-1)!.rows.map((r) => [r.id, r.place!]))
  }
  return { root, file, takes, at, bytes, take, json, put, places }
}

describe('choosing a picture with a place of its own (as-rr9a)', () => {
  it('says the take is chosen when its saved file and its picture are both gone (as-8axp)', async () => {
    const s = await made()
    await s.takes.choose(s.file, 'header', 2)
    rmSync(s.at(HEADER))
    rmSync(s.at('content-studio/cache/image-takes/header/2.png'))
    rmSync(s.at('content-studio/cache/image-takes/header/2.game.png'))
    expect(await s.takes.view(s.file, 'header')).toMatchObject({
      chosen: { known: true, take: null },
      chosenLost: { take: 2, why: 'gone' },
    })
  })

  it('saves it there, in folders it makes, and not with the game’s pictures', async () => {
    const s = await made()
    expect(await s.takes.choose(s.file, 'header', 1)).toEqual({ ok: true })
    expect(s.bytes(HEADER)).toBe(s.take('header', 1))
    expect(existsSync(s.at('web/images/header.png'))).toBe(false)
    // The game's manifest lists what the game shows: nothing of this picture.
    expect(existsSync(s.at(MANIFEST))).toBe(false)
    expect(s.json(LOCK).header.saved.file).toBe(HEADER)
    expect((await s.places()).header).toMatchObject({
      saved: HEADER,
      gone: false,
      old: false,
      occupied: null,
    })
    // Another take over the studio's own file asks nothing.
    expect(await s.takes.choose(s.file, 'header', 2)).toEqual({ ok: true })
    expect(s.bytes(HEADER)).toBe(s.take('header', 2))
  })

  it('asks before a file the studio did not save is replaced', async () => {
    const s = await made()
    s.put(HEADER, 'by hand')
    expect(await s.takes.choose(s.file, 'header', 1)).toEqual({
      ok: false,
      message: `${HEADER} was not saved by the studio. Nothing was changed.`,
    })
    expect(readFileSync(s.at(HEADER), 'utf8')).toBe('by hand')
    expect(await s.takes.choose(s.file, 'header', 1, true)).toEqual({ ok: true })
    expect(s.bytes(HEADER)).toBe(s.take('header', 1))
  })

  it('refuses a picture that cannot be saved, to choose or to make', async () => {
    const s = await made()
    s.put(LIST, listed(HEADER, HEADER))
    const problem = (await s.places()).header!.problem!
    expect(await s.takes.choose(s.file, 'header', 1)).toEqual({ ok: false, message: problem })
    expect(await s.takes.make(s.file, 'header', { count: 1 })).toEqual({
      ok: false,
      message: problem,
    })
    expect(existsSync(s.at(HEADER))).toBe(false)
  })

  it('will not save over another chosen picture’s file', async () => {
    const s = await made()
    await s.takes.choose(s.file, 'header', 1)
    s.put(LIST, listed(SMALL, HEADER))
    expect((await s.places()).small!.occupied).toBeNull()
    expect(await s.takes.choose(s.file, 'small', 1)).toEqual({
      ok: false,
      message: `Take 1 could not be saved to ${HEADER}: Store header’s picture is still there. Move it first. Nothing was changed.`,
    })
  })

  it('refuses a folder that leads out of the game’s folder', async () => {
    const s = await made()
    symlinkSync(tempRepo({}), s.at('steam'))
    expect(await s.takes.choose(s.file, 'header', 1)).toEqual({
      ok: false,
      message: `Take 1 could not be saved to ${HEADER}: the folder leads outside the game's own folder. Nothing was changed.`,
    })
  })

  it.skipIf(!canRefuseWrites)('says why it could not be saved, and changes nothing', async () => {
    const s = await made()
    await s.takes.choose(s.file, 'header', 1)
    const lock = readFileSync(s.at(LOCK), 'utf8')
    const { answer } = await refusingWrites(s.at('steam/store'), () =>
      s.takes.choose(s.file, 'header', 2),
    )
    expect(answer).toEqual({
      ok: false,
      message: `Take 2 could not be saved to ${HEADER}: permission denied. Nothing was changed.`,
    })
    expect(s.bytes(HEADER)).toBe(s.take('header', 1))
    expect(readFileSync(s.at(LOCK), 'utf8')).toBe(lock)
  })

  it('deletes the saved file when un-chosen, and keeps the take', async () => {
    const s = await made()
    await s.takes.choose(s.file, 'header', 1)
    expect(await s.takes.unchoose(s.file, 'header')).toEqual({ ok: true })
    expect(existsSync(s.at(HEADER))).toBe(false)
    expect(s.json(LOCK)).toEqual({})
    expect((await s.places()).header).toMatchObject({ saved: null, occupied: null })
  })
})

describe('a place the game changed, and a file that is gone (as-rr9a)', () => {
  /** Two pictures chosen with the game's other pictures, before the game gave them places. */
  async function before() {
    const s = await made(listed())
    await s.takes.choose(s.file, 'header', 1)
    await s.takes.choose(s.file, 'small', 1)
    s.put(LIST, listed(HEADER, SMALL))
    return s
  }
  const old = 'web/images/header.png'

  it('leaves the file until it is moved', async () => {
    const s = await before()
    expect((await s.places()).header).toMatchObject({ saved: old, old: true })
    expect(await s.takes.place(s.file, 'header', false)).toEqual({ ok: true })
    expect(s.bytes(HEADER)).toBe(s.take('header', 1))
    expect(existsSync(s.at(old))).toBe(false)
    expect(Object.keys(s.json(MANIFEST))).toEqual(['small'])
    expect((await s.places()).header).toMatchObject({ saved: HEADER, old: false })
  })

  it('moves them all, but not onto a file the studio did not save', async () => {
    const s = await before()
    s.put(SMALL, 'by hand')
    expect(await s.takes.moveAll(s.file, 'steam')).toEqual({
      ok: true,
      moved: 1,
      blocked: [{ title: 'Search picture', file: SMALL }],
    })
    expect(readFileSync(s.at(SMALL), 'utf8')).toBe('by hand')
    expect((await s.places()).small).toMatchObject({ old: true })
    expect(await s.takes.place(s.file, 'small', false)).toMatchObject({ ok: false })
    expect(await s.takes.place(s.file, 'small', true)).toEqual({ ok: true })
    expect(s.bytes(SMALL)).toBe(s.take('small', 1))
  })

  it('moves two pictures that swapped places', async () => {
    const s = await made()
    await s.takes.choose(s.file, 'header', 1)
    await s.takes.choose(s.file, 'small', 2)
    s.put(LIST, listed(SMALL, HEADER))
    expect(await s.takes.moveAll(s.file, 'steam')).toEqual({ ok: true, moved: 2, blocked: [] })
    expect(s.bytes(SMALL)).toBe(s.take('header', 1))
    expect(s.bytes(HEADER)).toBe(s.take('small', 2))
  })

  it('moves a picture back with the game’s others when the game names no place', async () => {
    const s = await made()
    await s.takes.choose(s.file, 'header', 1)
    s.put(LIST, listed())
    expect(await s.takes.place(s.file, 'header', false)).toEqual({ ok: true })
    expect(s.json(MANIFEST)).toEqual({ header: { file: 'header.png', width: 320, height: 200 } })
    expect(existsSync(s.at(HEADER))).toBe(false)
  })

  it('saves a gone file again, the same take', async () => {
    const s = await made()
    await s.takes.choose(s.file, 'header', 2)
    rmSync(s.at(HEADER))
    expect((await s.places()).header).toMatchObject({ gone: true })
    expect(await s.takes.place(s.file, 'header', false)).toEqual({ ok: true })
    expect(s.bytes(HEADER)).toBe(s.take('header', 2))
  })

  it('removes the old file when another take is chosen', async () => {
    const s = await before()
    expect(await s.takes.choose(s.file, 'header', 2)).toEqual({ ok: true })
    expect(s.bytes(HEADER)).toBe(s.take('header', 2))
    expect(existsSync(s.at(old))).toBe(false)
  })

  it.skipIf(!canRefuseWrites)('says which picture could not be moved', async () => {
    const s = await before()
    mkdirSync(s.at('steam/store'), { recursive: true })
    const { answer } = await refusingWrites(s.at('steam/store'), () =>
      s.takes.moveAll(s.file, 'steam'),
    )
    expect(answer).toEqual({
      ok: false,
      message: `Store header could not be moved to ${HEADER}: permission denied. Nothing was changed.`,
    })
    expect(existsSync(s.at(old))).toBe(true)
  })
})

describe('what the review found (as-rr9a)', () => {
  const old = 'web/images/header.png'

  it('writes the new place, and keeps the picture, when the chosen take is chosen again', async () => {
    const s = await made(listed())
    await s.takes.choose(s.file, 'header', 1)
    s.put(LIST, listed(HEADER, SMALL))
    expect(await s.takes.choose(s.file, 'header', 1)).toEqual({ ok: true })
    expect(s.bytes(HEADER)).toBe(s.take('header', 1))
    expect(existsSync(s.at(old))).toBe(false)
  })

  it('does not count a picture the game no longer lists as holding its file', async () => {
    const s = await made()
    await s.takes.choose(s.file, 'header', 1)
    s.put(LIST, [{ ...art, id: 'small', title: 'Search picture', saveTo: HEADER }])
    expect((await s.places()).small!.occupied).not.toBeNull()
    expect(await s.takes.choose(s.file, 'small', 1, true)).toEqual({ ok: true })
    expect(s.bytes(HEADER)).toBe(s.take('small', 1))
  })

  it('never deletes through a link out of the game’s folder', async () => {
    const s = await made()
    await s.takes.choose(s.file, 'header', 1)
    const outside = tempRepo({ 'header.png': 'theirs' })
    rmSync(s.at('steam/store'), { recursive: true })
    symlinkSync(outside, s.at('steam/store'))
    expect(await s.takes.unchoose(s.file, 'header')).toEqual({ ok: true })
    expect(readFileSync(join(outside, 'header.png'), 'utf8')).toBe('theirs')
  })

  it('deletes only a picture on the lock’s word', async () => {
    const s = await made()
    await s.takes.choose(s.file, 'header', 1)
    const lock = s.json(LOCK)
    lock.header.saved.file = 'content-studio.json'
    s.put(LOCK, lock)
    expect(await s.takes.choose(s.file, 'header', 2)).toEqual({ ok: true })
    expect(existsSync(s.at('content-studio.json'))).toBe(true)
  })

  it('leaves a file edited by hand where it is when another take goes elsewhere', async () => {
    const s = await made()
    await s.takes.choose(s.file, 'header', 1)
    s.put(HEADER, 'edited')
    s.put(LIST, listed('steam/new.png', SMALL))
    expect(await s.takes.choose(s.file, 'header', 2)).toEqual({ ok: true })
    expect(readFileSync(s.at(HEADER), 'utf8')).toBe('edited')
  })

  it('moves an edited file as it is, and still asks before replacing it', async () => {
    const s = await made()
    await s.takes.choose(s.file, 'header', 1)
    s.put(HEADER, 'edited')
    s.put(LIST, listed('steam/new.png', SMALL))
    expect(await s.takes.place(s.file, 'header', false)).toEqual({ ok: true })
    expect(readFileSync(s.at('steam/new.png'), 'utf8')).toBe('edited')
    expect((await s.places()).header!.occupied).not.toBeNull()
  })

  it('does not rewrite a file edited by hand', async () => {
    const s = await made()
    await s.takes.choose(s.file, 'header', 1)
    s.put(HEADER, 'edited')
    expect(await s.takes.setEdges(s.file, 'header', 1, true)).toEqual({
      ok: false,
      message: `${HEADER} was changed outside the studio, so it is not written over. Choose a take to replace it. Nothing was changed.`,
    })
    expect(readFileSync(s.at(HEADER), 'utf8')).toBe('edited')
  })

  it('says whose picture keeps another from moving', async () => {
    const s = await made()
    await s.takes.choose(s.file, 'header', 1)
    await s.takes.choose(s.file, 'small', 1)
    s.put('steam/new.png', 'by hand')
    s.put(LIST, listed('steam/new.png', HEADER))
    expect(await s.takes.moveAll(s.file, 'steam')).toEqual({
      ok: true,
      moved: 0,
      blocked: [
        { title: 'Store header', file: 'steam/new.png' },
        { title: 'Search picture', file: HEADER, holder: 'Store header' },
      ],
    })
  })

  it('writes no manifest just to move between places of their own', async () => {
    const s = await made()
    await s.takes.choose(s.file, 'header', 1)
    s.put(LIST, listed('steam/new.png', SMALL))
    await s.takes.place(s.file, 'header', false)
    expect(existsSync(s.at(MANIFEST))).toBe(false)
  })
})

describe('what the follow-up review found (as-rr9a)', () => {
  /** `small` takes over the file of `header`, which the game drops and then lists again. */
  async function takenOver() {
    const s = await made()
    await s.takes.choose(s.file, 'header', 1)
    s.put(LIST, [{ ...art, id: 'small', title: 'Search picture', saveTo: HEADER }])
    await s.takes.choose(s.file, 'small', 1, true)
    s.put(LIST, listed('steam/new.png', HEADER))
    return s
  }

  it('forgets the choice whose file another picture has written over', async () => {
    const s = await takenOver()
    expect(s.json(LOCK).header).toBeUndefined()
    expect(await s.takes.place(s.file, 'header', false)).toEqual({
      ok: false,
      message: 'No take is chosen for this image.',
    })
    expect(await s.takes.moveAll(s.file, 'steam')).toEqual({ ok: true, moved: 0, blocked: [] })
    expect(s.bytes(HEADER)).toBe(s.take('small', 1))
    expect(existsSync(s.at('steam/new.png'))).toBe(false)
  })

  it('forgets it too when a move writes over the file', async () => {
    const s = await made()
    await s.takes.choose(s.file, 'header', 1)
    await s.takes.choose(s.file, 'small', 1)
    s.put(LIST, [{ ...art, id: 'small', title: 'Search picture', saveTo: HEADER }])
    expect(await s.takes.place(s.file, 'small', true)).toEqual({ ok: true })
    expect(s.json(LOCK).header).toBeUndefined()
    expect(s.bytes(HEADER)).toBe(s.take('small', 1))
  })

  it('deletes nothing else when the recorded file may not be touched', async () => {
    const s = await made()
    await s.takes.choose(s.file, 'header', 1)
    rmSync(s.at('steam/store'), { recursive: true })
    symlinkSync(tempRepo({}), s.at('steam/store'))
    s.put('web/images/header.png', 'by hand')
    expect(await s.takes.unchoose(s.file, 'header')).toEqual({ ok: true })
    expect(readFileSync(s.at('web/images/header.png'), 'utf8')).toBe('by hand')
  })
})

describe('a file among the game’s pictures that another picture writes over (as-rr9a)', () => {
  const home = 'web/images/header.png'

  it('forgets the old choice and takes it off the manifest', async () => {
    const s = await made(listed())
    await s.takes.choose(s.file, 'header', 1)
    s.put(LIST, [{ ...art, id: 'small', title: 'Search picture', saveTo: home }])
    expect(await s.takes.choose(s.file, 'small', 1, true)).toEqual({ ok: true })
    expect(s.json(MANIFEST)).toEqual({})
    s.put(LIST, listed('steam/new.png', home))
    expect(await s.takes.choose(s.file, 'header', 2)).toEqual({ ok: true })
    expect(s.bytes(home)).toBe(s.take('small', 1))
  })

  it('does so too when a move writes over it', async () => {
    const s = await made(listed(undefined, SMALL))
    await s.takes.choose(s.file, 'header', 1)
    await s.takes.choose(s.file, 'small', 1)
    s.put(LIST, [{ ...art, id: 'small', title: 'Search picture', saveTo: home }])
    expect(await s.takes.place(s.file, 'small', true)).toEqual({ ok: true })
    expect(s.json(MANIFEST)).toEqual({})
    expect(s.json(LOCK).header).toBeUndefined()
  })
})

describe('a name laid on a picture with a place of its own (as-rr9a, as-325c)', () => {
  const FILE = 'steam/lettering.png'
  const lettering = { file: FILE, x: 0, y: 0, width: 1, height: 1 }
  const named = (saveTo = HEADER) => [
    { ...art, id: 'header', title: 'Store header', saveTo, lettering },
  ]
  /** A see-through lettering, its left half clear. */
  const name = () => {
    const data = new Uint8Array(4 * 2 * 4).fill(255)
    data[3] = data[7] = data[19] = data[23] = 0
    return encodeTransparentPng({ width: 4, height: 2, data })
  }
  const studio = () => made([...named(), ...listed(undefined, SMALL).slice(1)])
  const supply = (s: Awaited<ReturnType<typeof studio>>) => writeFileSync(s.at(FILE), name())

  it('saves the laid picture to the place, and records what it wrote', async () => {
    const s = await studio()
    s.put(FILE, '')
    supply(s)
    expect(await s.takes.choose(s.file, 'header', 1)).toEqual({ ok: true })
    expect(s.bytes(HEADER)).not.toBe(s.take('header', 1))
    const entry = s.json(LOCK).header
    expect(entry.laid.lettering.file).toBe(FILE)
    expect(entry.saved).toEqual({ file: HEADER, sha: shaOf(readFileSync(s.at(HEADER))) })
  })

  it('writes it when the lettering arrives', async () => {
    const s = await studio()
    expect(await s.takes.choose(s.file, 'header', 1)).toEqual({ ok: true })
    expect(existsSync(s.at(HEADER))).toBe(false)
    s.put(FILE, '')
    supply(s)
    expect(await s.takes.layOn(s.file, { old: false })).toMatchObject({ ok: true, laid: 1 })
    expect(s.json(LOCK).header.saved.file).toBe(HEADER)
    expect(existsSync(s.at(HEADER))).toBe(true)
  })

  it('keeps the record of the saved file while another take waits', async () => {
    const s = await studio()
    s.put(FILE, '')
    supply(s)
    await s.takes.choose(s.file, 'header', 1)
    const before = [s.bytes(HEADER), s.json(LOCK).header.saved]
    rmSync(s.at(FILE))
    expect(await s.takes.choose(s.file, 'header', 2)).toEqual({ ok: true })
    expect([s.bytes(HEADER), s.json(LOCK).header.saved]).toEqual(before)
    expect(await s.takes.unchoose(s.file, 'header')).toEqual({ ok: true })
    expect(existsSync(s.at(HEADER))).toBe(false)
  })

  it('never lays it over a file the studio did not save', async () => {
    const s = await studio()
    await s.takes.choose(s.file, 'header', 1)
    s.put(HEADER, 'by hand')
    s.put(FILE, '')
    supply(s)
    expect(await s.takes.layOn(s.file, { old: false })).toEqual({
      ok: false,
      message: `Store header: ${HEADER} was not saved by the studio, so it is not written over. Choose a take to replace it. Nothing was changed.`,
    })
    expect(readFileSync(s.at(HEADER), 'utf8')).toBe('by hand')
  })

  it('never lays it at a place the game’s list got wrong', async () => {
    const s = await studio()
    await s.takes.choose(s.file, 'header', 1)
    s.put(LIST, named('content-studio/header.png'))
    s.put(FILE, '')
    supply(s)
    expect(await s.takes.layOn(s.file, { old: false })).toMatchObject({ ok: false })
    expect(existsSync(s.at('content-studio/header.png'))).toBe(false)
  })

  it('un-chooses a waiting take without touching the pictures folder', async () => {
    const s = await studio()
    await s.takes.choose(s.file, 'header', 1)
    s.put('web/images/header.png', 'by hand')
    expect(await s.takes.unchoose(s.file, 'header')).toEqual({ ok: true })
    expect(readFileSync(s.at('web/images/header.png'), 'utf8')).toBe('by hand')
  })

  /** `small` is saved as a picture among the game's; `header` waits and then loses its `saveTo`. */
  async function movedHome(smallWants: string) {
    const home = 'web/images/header.png'
    const small = (saveTo: string) => ({ ...art, id: 'small', title: 'Search picture', saveTo })
    const s = await made([...named(), small(home)])
    await s.takes.choose(s.file, 'header', 1)
    await s.takes.choose(s.file, 'small', 1)
    const { saveTo: _, ...plain } = named()[0]!
    s.put(LIST, [plain, small(smallWants)])
    s.put(FILE, '')
    supply(s)
    return { ...s, home }
  }

  for (const [when, wants] of [
    ['both are given it', 'web/images/header.png'],
    ['it has not been moved yet', 'steam/new.png'],
  ] as const) {
    it(`never lays it over another picture’s file, when ${when}`, async () => {
      const s = await movedHome(wants)
      expect(await s.takes.layOn(s.file, { old: false })).toMatchObject({ ok: false })
      expect(s.bytes(s.home)).toBe(s.take('small', 1))
      expect(s.json(LOCK).small.saved.file).toBe(s.home)
    })
  }

  it('keeps a waiting choice when another picture is saved among the game’s', async () => {
    const s = await made([...named(), ...listed(undefined, 'web/images/header.png').slice(1)])
    await s.takes.choose(s.file, 'header', 1)
    expect(await s.takes.choose(s.file, 'small', 1)).toEqual({ ok: true })
    expect(s.json(LOCK).header.take).toBe(1)
  })

  it('says a gone file cannot be saved again while the lettering is missing', async () => {
    const s = await studio()
    s.put(FILE, '')
    supply(s)
    await s.takes.choose(s.file, 'header', 1)
    rmSync(s.at(FILE))
    rmSync(s.at(HEADER))
    expect(await s.takes.place(s.file, 'header', false)).toEqual({
      ok: false,
      message: `Store header could not be saved to ${HEADER}: it waits for its lettering. Nothing was changed.`,
    })
  })

  it('remembers the yes to replacing a file until the lettering is there', async () => {
    const s = await studio()
    s.put(HEADER, 'by hand')
    expect(await s.takes.choose(s.file, 'header', 1, true)).toEqual({ ok: true })
    expect(readFileSync(s.at(HEADER), 'utf8')).toBe('by hand')
    s.put(FILE, '')
    supply(s)
    expect(await s.takes.layOn(s.file, { old: false })).toMatchObject({ ok: true, laid: 1 })
    expect(s.json(LOCK).header.saved.file).toBe(HEADER)
    expect(s.json(LOCK).header.replaces).toBeUndefined()
  })

  it('holds that yes only for the file that was there', async () => {
    const s = await studio()
    s.put(HEADER, 'by hand')
    await s.takes.choose(s.file, 'header', 1, true)
    s.put(HEADER, 'by hand again')
    s.put(FILE, '')
    supply(s)
    expect(await s.takes.layOn(s.file, { old: false })).toMatchObject({ ok: false })
    expect(readFileSync(s.at(HEADER), 'utf8')).toBe('by hand again')
  })

  it('never saves over the lettering itself', async () => {
    const s = await studio()
    s.put(LIST, named(FILE))
    s.put(FILE, '')
    supply(s)
    expect(await s.takes.choose(s.file, 'header', 1, true)).toEqual({
      ok: false,
      message: `Store header is to be saved over a lettering the game supplies (${FILE}). Fix it in the game, then Refresh from the game.`,
    })
    expect(s.bytes(FILE)).toBe(Buffer.from(name()).toString('base64'))
  })
})

describe('a picture saved as a JPEG (as-lnbi)', () => {
  const ICON = 'steam/library/icon.jpg'
  const jpegOf = async (s: Awaited<ReturnType<typeof made>>, n: number) =>
    Buffer.from(
      await gameJpeg(
        new Uint8Array(readFileSync(s.at(`content-studio/cache/image-takes/header/${n}.game.png`))),
      ),
    ).toString('base64')

  it('writes a JPEG where saveTo names one, records it, shows it and takes it out', async () => {
    const s = await made(listed(ICON, SMALL))
    expect((await s.places()).header).toMatchObject({ file: ICON, problem: null })
    expect(await s.takes.choose(s.file, 'header', 1)).toEqual({ ok: true })
    expect(s.bytes(ICON)).toBe(await jpegOf(s, 1))
    expect(s.json(LOCK).header.saved).toEqual({
      file: ICON,
      sha: shaOf(new Uint8Array(readFileSync(s.at(ICON)))),
    })
    expect(await s.takes.currentFile(s.file, 'header')).toBe(s.at(ICON))
    // Its own file: another take asks nothing.
    expect(await s.takes.choose(s.file, 'header', 2)).toEqual({ ok: true })
    expect(s.bytes(ICON)).toBe(await jpegOf(s, 2))
    expect(await s.takes.unchoose(s.file, 'header')).toEqual({ ok: true })
    expect(existsSync(s.at(ICON))).toBe(false)
  })

  it('makes a JPEG of a chosen PNG moved to a JPEG name, and a PNG again moved back', async () => {
    const s = await made()
    await s.takes.choose(s.file, 'header', 1)
    s.put(LIST, listed(ICON, SMALL))
    expect(await s.takes.place(s.file, 'header')).toMatchObject({ ok: true })
    expect(s.bytes(ICON)).toBe(await jpegOf(s, 1))
    expect(existsSync(s.at(HEADER))).toBe(false)
    expect((await s.places()).header).toMatchObject({ saved: ICON, old: false, occupied: null })
    s.put(LIST, listed(HEADER, SMALL))
    expect(await s.takes.place(s.file, 'header')).toMatchObject({ ok: true })
    expect([...readFileSync(s.at(HEADER)).subarray(1, 4)]).toEqual([...Buffer.from('PNG')])
    expect(existsSync(s.at(ICON))).toBe(false)
  })

  it('keeps it with the game’s pictures as <id>.jpg when it names no place of its own', async () => {
    const list = listed().map((i) => ({ ...i, file: `steam/${i.id}.jpg` }))
    const s = await made(list)
    expect((await s.places()).header).toMatchObject({ file: 'web/images/header.jpg' })
    expect(await s.takes.choose(s.file, 'header', 1)).toEqual({ ok: true })
    expect(s.bytes('web/images/header.jpg')).toBe(await jpegOf(s, 1))
    expect(s.json(MANIFEST).header.file).toBe('header.jpg')
    expect((await s.places()).header).toMatchObject({ saved: 'web/images/header.jpg', old: false })
    expect(await s.takes.unchoose(s.file, 'header')).toEqual({ ok: true })
    expect(existsSync(s.at('web/images/header.jpg'))).toBe(false)
  })

  it('offers to move a PNG chosen before the game renamed it, and moves it as a JPEG', async () => {
    const s = await made(listed())
    await s.takes.choose(s.file, 'header', 1)
    s.put(
      LIST,
      listed().map((i) => ({ ...i, file: `steam/${i.id}.jpg` })),
    )
    expect((await s.places()).header).toMatchObject({
      saved: 'web/images/header.png',
      old: true,
      gone: false,
    })
    expect(await s.takes.place(s.file, 'header')).toMatchObject({ ok: true })
    expect(s.bytes('web/images/header.jpg')).toBe(await jpegOf(s, 1))
    expect(s.json(MANIFEST).header.file).toBe('header.jpg')
    expect(existsSync(s.at('web/images/header.png'))).toBe(false)
  })
})

describe('a JPEG written beside another picture of the same id (as-lnbi)', () => {
  it('leaves the choice of the picture whose file it did not write over', async () => {
    const s = await made(listed('web/images/inn.jpg', SMALL))
    await s.takes.make(s.file, 'inn', { count: 1 })
    for (let i = 0; ; i++) {
      const view = await s.takes.view(s.file, 'inn')
      if (view && 'takes' in view && view.takes.length === 1 && !view.making.length) {
        if (!view.takes.some((t) => t.look === 'bringing')) break
      }
      if (i > 200) throw new Error('takes never finished')
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    expect(await s.takes.choose(s.file, 'inn', 1)).toEqual({ ok: true })
    expect(await s.takes.choose(s.file, 'header', 1)).toEqual({ ok: true })
    expect(s.json(LOCK).inn.take).toBe(1)
    expect(s.json(MANIFEST).inn.file).toBe('inn.png')
  })
})
