import { STARTING_SECONDS } from '../core/takeTimes'
import { describe, expect, it } from 'bun:test'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join, basename } from 'node:path'
import { projectJson, tempRepo } from '../../test/helpers'
import { meshInGame } from '../core/meshes'
import type { MeshLockEntry } from '../core/meshes'
import type { MeshPageView } from '../core/meshTakes'
import type { MeshJobs, MeshRequest } from './meshJob'
import { createFakeMeshJobs } from './meshJobFake'
import { createMeshTakes, type MeshTakes } from './meshTakes'
import { boardFile } from './meshBoards'
import type { ImageGenerator } from './images'
import { createFakeImages } from './imagesFake'
import { decodePng, encodePng } from './png'

const LIST = 'tts/meshes.json'
const LOCK = 'content-studio/meshes/lock.json'
const GUARD_GAME = 'web/meshes/guard.glb'
const GLB = 'web/meshes/oak-chest.glb'
const chest = { id: 'oak-chest', text: 'An oak chest', kind: 'prop', height: 0.6 }
const guard = { id: 'guard', text: 'A guard', kind: 'humanoid', height: 1.8 }

function repo() {
  const root = tempRepo({
    'content-studio.json': projectJson({
      meshes: {
        from: { shared: LIST },
        clips: 'web/meshes',
        manifest: 'web/meshes/manifest.json',
      },
    }),
    [LIST]: [chest, guard],
  })
  return { root, file: join(root, 'content-studio.json') }
}

/** Waits until nothing is being made of the mesh. */
async function settled(takes: MeshTakes, file: string, id = 'oak-chest'): Promise<MeshPageView> {
  for (;;) {
    const view = (await takes.view(file, id)) as MeshPageView
    if (!view.busy) return view
    await Bun.sleep(2)
  }
}

/** Seeds that count up, so no two takes draw the same stand-in picture, as two random ones may. */
let seeds = 0
const { draw } = createFakeMeshJobs()
const service = (jobs: MeshJobs = createFakeMeshJobs(), ready = true) =>
  createMeshTakes({
    jobs,
    painter: createFakeImages(0),
    ready: async () => ready,
    seed: () => ++seeds,
  })

const json = (root: string, path: string) =>
  JSON.parse(readFileSync(join(root, path), 'utf8')) as Record<string, never>

/** Makes one picture take and chooses it. */
async function withPicture(takes: MeshTakes, file: string, id = 'oak-chest') {
  await takes.make(file, id, { stage: 'picture', count: 1 })
  await settled(takes, file, id)
  await takes.choose(file, id, { stage: 'picture', n: 1 })
}

describe('making takes', () => {
  it('puts numbered picture takes on the board, newest last, each marked new', async () => {
    const { file } = repo()
    const takes = service()
    expect(await takes.make(file, 'oak-chest', { stage: 'picture', count: 2 })).toEqual({
      ok: true,
    })
    const view = await settled(takes, file)
    expect(view.picture.takes).toEqual([
      { n: 1, seen: false },
      { n: 2, seen: false },
    ])
    expect(view.picture.making).toBeNull()
    expect(await takes.takeFile(file, 'oak-chest', 'picture', 1)).toEndWith('cutout.png')
    await takes.seen(file, 'oak-chest', { stage: 'picture', n: 2 })
    expect((await settled(takes, file)).picture.takes[1]).toEqual({ n: 2, seen: true })
  })

  it('refuses a mesh with no picture chosen, and anything with something missing', async () => {
    const { file } = repo()
    expect(await service().make(file, 'oak-chest', { stage: 'mesh', count: 1 })).toEqual({
      ok: false,
      message: 'Choose a picture first',
    })
    expect(
      await service(undefined, false).make(file, 'oak-chest', { stage: 'picture', count: 1 }),
    ).toEqual({ ok: false, message: 'Something needed to make meshes is missing. See Setup.' })
  })

  it('is null for a mesh the game does not list', async () => {
    const { file } = repo()
    expect(await service().view(file, 'nope')).toBeNull()
  })

  it('shows the take being made and the ones waiting, and cancels them', async () => {
    const { file, root } = repo()
    // A job that never ends by itself: only a cancel ends it.
    const held: MeshJobs = {
      draw,
      run: (request, options) =>
        new Promise((resolve) => {
          if (request.folder.endsWith('picture-1')) {
            options?.onProgress?.({ step: 'concept', state: 'started' })
          }
          options?.signal?.addEventListener('abort', () => resolve({ status: 'cancelled' }))
        }),
    }
    const takes = service(held)
    await takes.make(file, 'oak-chest', { stage: 'picture', count: 3 })
    const view = (await takes.view(file, 'oak-chest')) as MeshPageView
    expect(view.busy).toBe(true)
    expect(view.picture.making?.current?.n).toBe(1)
    expect(view.picture.making?.current?.parts.map((p) => p.state)).toEqual(['now', 'todo'])
    expect(view.picture.making?.waiting).toEqual([2, 3])
    expect(takes.making(file)).toEqual({ 'oak-chest': { making: 3, failed: false } })
    expect(await takes.make(file, 'oak-chest', { stage: 'picture', count: 1 })).toEqual({
      ok: false,
      message: 'Takes are being made for this mesh.',
    })
    await takes.cancel(file, 'oak-chest', { stage: 'picture', ns: [2, 3] })
    await takes.cancel(file, 'oak-chest', { stage: 'picture', ns: [1] })
    expect((await settled(takes, file)).picture.takes).toEqual([])
    const folder = join(root, 'content-studio/cache/mesh-takes/oak-chest/picture-1')
    while (existsSync(folder)) await Bun.sleep(2)
    expect(existsSync(join(root, 'content-studio/cache/mesh-takes/oak-chest/picture-1'))).toBe(
      false,
    )
    // Numbers are not used again.
    const after = service()
    await after.make(file, 'oak-chest', { stage: 'picture', count: 1 })
    expect((await settled(after, file)).picture.takes[0]!.n).toBe(4)
  })

  it('keeps a failed take with its reason, and Try again starts at the part that failed', async () => {
    const { file } = repo()
    const steps: string[] = []
    let fail = true
    const jobs: MeshJobs = {
      draw,
      run: (request, options) => {
        steps.push(request.from ?? 'start')
        const real = createFakeMeshJobs(fail && request.stage === 'mesh' ? { failAt: 'clean' } : {})
        return real.run(request, options)
      },
    }
    const takes = service(jobs)
    await withPicture(takes, file)
    await takes.make(file, 'oak-chest', { stage: 'mesh', count: 1 })
    const failed = (await settled(takes, file)).mesh.failed
    expect(failed).toHaveLength(1)
    expect(failed[0]).toMatchObject({
      n: 1,
      reason: 'Cleaning it up stopped: The stand-in failed at clean.',
      part: 'Cleaning it up',
    })
    expect(takes.making(file)['oak-chest']).toEqual({ making: 0, failed: true })
    fail = false
    await takes.retry(file, 'oak-chest', { stage: 'mesh', n: 1 })
    const view = await settled(takes, file)
    expect(steps.at(-1)).toBe('clean')
    expect(view.mesh.failed).toEqual([])
    expect(view.mesh.takes).toMatchObject([{ n: 1, seen: false }])
  })

  it('has the model its sheet of views is of: the clean mesh, or a refused take’s own', async () => {
    for (const [jobs, name] of [
      [createFakeMeshJobs(), 'clean.glb'],
      [createFakeMeshJobs({ refuse: 'It does not line up.' }), 'mesh.glb'],
    ] as const) {
      const { file } = repo()
      const takes = service(jobs)
      await withPicture(takes, file)
      await takes.make(file, 'oak-chest', { stage: 'mesh', count: 1 })
      await settled(takes, file)
      expect(basename((await takes.modelFile(file, 'oak-chest', 1))!)).toBe(name)
    }
  })

  it('keeps a refused mesh as a take that cannot be chosen', async () => {
    const { file } = repo()
    const takes = service(createFakeMeshJobs({ refuse: 'It does not line up.' }))
    await withPicture(takes, file)
    await takes.make(file, 'oak-chest', { stage: 'mesh', count: 1 })
    const view = await settled(takes, file)
    expect(view.mesh.takes).toMatchObject([{ n: 1, seen: false, refused: 'It does not line up.' }])
    expect(await takes.takeFile(file, 'oak-chest', 'mesh', 1)).toEndWith('sheet_mesh_2.png')
    const chosen = await takes.choose(file, 'oak-chest', { stage: 'mesh', n: 1 })
    expect(chosen?.ok).toBe(false)
  })
})

describe('choosing', () => {
  it('marks the take chosen as looked at, and it stays so after un-choosing', async () => {
    const { file } = repo()
    const takes = service()
    await withPicture(takes, file)
    await takes.make(file, 'oak-chest', { stage: 'mesh', count: 1 })
    await settled(takes, file)
    await takes.choose(file, 'oak-chest', { stage: 'mesh', n: 1 })
    let view = await settled(takes, file)
    expect(view.picture.takes).toMatchObject([{ n: 1, seen: true }])
    expect(view.mesh.takes).toMatchObject([{ n: 1, seen: true }])
    await takes.unchoose(file, 'oak-chest', { stage: 'mesh' })
    await takes.unchoose(file, 'oak-chest', { stage: 'picture' })
    view = await settled(takes, file)
    expect(view.picture.takes).toMatchObject([{ n: 1, seen: true }])
    expect(view.mesh.takes).toMatchObject([{ n: 1, seen: true }])
  })

  it('keeps a take chosen before choosing noted it from turning new when replaced', async () => {
    for (const leave of ['choose', 'unchoose'] as const) {
      const { file, root } = repo()
      const takes = service()
      await takes.make(file, 'oak-chest', { stage: 'picture', count: 2 })
      await settled(takes, file)
      await takes.choose(file, 'oak-chest', { stage: 'picture', n: 1 })
      const path = join(root, boardFile('oak-chest'))
      writeFileSync(path, readFileSync(path, 'utf8').replaceAll('"seen": true', '"seen": false'))
      const after = service()
      if (leave === 'choose') await after.choose(file, 'oak-chest', { stage: 'picture', n: 2 })
      else await after.unchoose(file, 'oak-chest', { stage: 'picture' })
      expect((await settled(after, file)).picture.takes[0]).toMatchObject({ n: 1, seen: true })
    }
  })

  it('keeps a mesh chosen before choosing noted it from turning new when replaced', async () => {
    const { file, root } = repo()
    const takes = service()
    await withPicture(takes, file)
    await takes.make(file, 'oak-chest', { stage: 'mesh', count: 2 })
    await settled(takes, file)
    await takes.choose(file, 'oak-chest', { stage: 'mesh', n: 1 })
    const path = join(root, boardFile('oak-chest'))
    writeFileSync(path, readFileSync(path, 'utf8').replaceAll('"seen": true', '"seen": false'))
    const after = service()
    await after.choose(file, 'oak-chest', { stage: 'mesh', n: 2 })
    expect((await settled(after, file)).mesh.takes[0]).toMatchObject({ n: 1, seen: true })
  })

  it('does not call a chosen take new when the board never noted it as looked at', async () => {
    const { file, root } = repo()
    const takes = service()
    await withPicture(takes, file)
    await takes.make(file, 'oak-chest', { stage: 'mesh', count: 1 })
    await settled(takes, file)
    await takes.choose(file, 'oak-chest', { stage: 'mesh', n: 1 })
    // As a board written before choosing noted it.
    const path = join(root, boardFile('oak-chest'))
    writeFileSync(path, readFileSync(path, 'utf8').replaceAll('"seen": true', '"seen": false'))
    const view = await settled(service(), file)
    expect(view.picture.takes).toMatchObject([{ n: 1, seen: true }])
    expect(view.mesh.takes).toMatchObject([{ n: 1, seen: true }])
  })

  it('writes the chosen picture and its lock entry, and un-choosing takes both out', async () => {
    const { file, root } = repo()
    const takes = service()
    await withPicture(takes, file)
    const picture = join(root, 'content-studio/meshes/pictures/oak-chest.png')
    expect(existsSync(picture)).toBe(true)
    expect(json(root, LOCK)['oak-chest']).toMatchObject({
      picture: { take: 1, words: 'An oak chest', gameWords: 'An oak chest', kind: 'prop' },
    })
    expect((await settled(takes, file)).chosen).toEqual({
      ok: true,
      picture: { n: 1, here: true },
      mesh: null,
    })
    await takes.unchoose(file, 'oak-chest', { stage: 'picture' })
    expect(existsSync(picture)).toBe(false)
    expect(json(root, LOCK)).toEqual({})
    expect((await settled(takes, file)).picture.takes).toHaveLength(1)
  })

  it('puts a prop’s chosen mesh in the game, and un-choose takes it out, keeping the take', async () => {
    const { file, root } = repo()
    const takes = service()
    await withPicture(takes, file)
    await takes.make(file, 'oak-chest', { stage: 'mesh', count: 1 })
    await settled(takes, file)
    expect(await takes.choose(file, 'oak-chest', { stage: 'mesh', n: 1 })).toEqual({ ok: true })
    expect(existsSync(join(root, GLB))).toBe(true)
    expect(json(root, 'web/meshes/manifest.json')).toEqual({
      'oak-chest': { file: 'oak-chest.glb', kind: 'prop', height: 0.6 },
    } as never)
    expect(json(root, LOCK)['oak-chest']).toMatchObject({
      picture: { take: 1 },
      mesh: { take: 1, picture: { take: 1 }, height: 0.6 },
    })
    const view = await settled(takes, file)
    expect(view.chosen.ok && view.chosen.mesh).toEqual({
      n: 1,
      here: true,
      inGame: true,
      fileExists: true,
      changed: false,
      anotherPicture: null,
      madeFrom: 1,
    })
    expect(await takes.drop(file, 'oak-chest', { stage: 'mesh', n: 1 })).toMatchObject({
      ok: false,
    })
    await takes.unchoose(file, 'oak-chest', { stage: 'mesh' })
    expect(existsSync(join(root, GLB))).toBe(false)
    expect(json(root, 'web/meshes/manifest.json')).toEqual({})
    expect((await settled(takes, file)).mesh.takes).toHaveLength(1)
    expect(await takes.drop(file, 'oak-chest', { stage: 'mesh', n: 1 })).toEqual({ ok: true })
    expect((await settled(takes, file)).mesh.takes).toEqual([])
  })

  it('says what has happened since: the game’s change, another picture, a missing file', async () => {
    const { file, root } = repo()
    const takes = service()
    await withPicture(takes, file)
    await takes.make(file, 'oak-chest', { stage: 'mesh', count: 1 })
    await settled(takes, file)
    await takes.choose(file, 'oak-chest', { stage: 'mesh', n: 1 })
    await takes.make(file, 'oak-chest', { stage: 'picture', count: 1 })
    await settled(takes, file)
    await takes.choose(file, 'oak-chest', { stage: 'picture', n: 2 })
    writeFileSync(join(root, LIST), JSON.stringify([{ ...chest, height: 0.4 }]))
    rmSync(join(root, GLB))
    const view = await settled(takes, file)
    expect(view.chosen.ok && view.chosen.mesh).toMatchObject({
      changed: true,
      anotherPicture: 2,
      fileExists: false,
    })
  })

  /** Picture 1 chosen, and a mesh take made from picture 2, which was chosen only while it was made. */
  async function meshOfPicture2(takes: MeshTakes, file: string, id = 'oak-chest') {
    await withPicture(takes, file, id)
    await takes.make(file, id, { stage: 'picture', count: 1 })
    await settled(takes, file, id)
    await takes.choose(file, id, { stage: 'picture', n: 2 })
    await takes.make(file, id, { stage: 'mesh', count: 1 })
    await settled(takes, file, id)
    await takes.choose(file, id, { stage: 'picture', n: 1 })
  }
  const committed = (root: string, id = 'oak-chest') =>
    readFileSync(join(root, `content-studio/meshes/pictures/${id}.png`))
  const cutout = (root: string, n: number, id = 'oak-chest') =>
    readFileSync(join(root, `content-studio/cache/mesh-takes/${id}/picture-${n}/work/cutout.png`))

  it('chooses the picture a chosen mesh was made from, in the lock and the committed file', async () => {
    const { file, root } = repo()
    const takes = service()
    await meshOfPicture2(takes, file)
    expect(await takes.choose(file, 'oak-chest', { stage: 'mesh', n: 1 })).toEqual({ ok: true })
    const entry = json(root, LOCK)['oak-chest'] as unknown as MeshLockEntry
    expect(entry.picture).toMatchObject({ take: 2, sha: entry.mesh!.picture.sha })
    expect(committed(root)).toEqual(cutout(root, 2))
    const view = await settled(takes, file)
    expect(view.chosen.ok && view.chosen.mesh).toMatchObject({ anotherPicture: null, madeFrom: 2 })
  })

  it('puts the missing picture file back, the lock naming the mesh’s picture already', async () => {
    const { file, root } = repo()
    const takes = service()
    await meshOfPicture2(takes, file)
    await takes.choose(file, 'oak-chest', { stage: 'picture', n: 2 })
    const before = (json(root, LOCK)['oak-chest'] as unknown as MeshLockEntry).picture
    rmSync(join(root, 'content-studio/meshes/pictures/oak-chest.png'))
    await takes.choose(file, 'oak-chest', { stage: 'mesh', n: 1 })
    expect(committed(root)).toEqual(cutout(root, 2))
    expect((json(root, LOCK)['oak-chest'] as unknown as MeshLockEntry).picture).toEqual(before!)
  })

  it('chooses the mesh’s picture when none is chosen', async () => {
    const { file, root } = repo()
    const takes = service()
    await meshOfPicture2(takes, file)
    await takes.unchoose(file, 'oak-chest', { stage: 'picture' })
    await takes.choose(file, 'oak-chest', { stage: 'mesh', n: 1 })
    expect(json(root, LOCK)['oak-chest']).toMatchObject({ picture: { take: 2 } })
    expect(committed(root)).toEqual(cutout(root, 2))
  })

  it('keeps the chosen picture when the mesh’s own picture has been dropped', async () => {
    const { file, root } = repo()
    const takes = service()
    await meshOfPicture2(takes, file)
    expect(await takes.drop(file, 'oak-chest', { stage: 'picture', n: 2 })).toEqual({ ok: true })
    expect(await takes.choose(file, 'oak-chest', { stage: 'mesh', n: 1 })).toEqual({ ok: true })
    expect(existsSync(join(root, GLB))).toBe(true)
    expect(json(root, LOCK)['oak-chest']).toMatchObject({ picture: { take: 1 }, mesh: { take: 1 } })
    expect(committed(root)).toEqual(cutout(root, 1))
    const view = await settled(takes, file)
    expect(view.chosen.ok && view.chosen.mesh).toMatchObject({ anotherPicture: 1, madeFrom: 2 })
  })

  it('keeps the chosen picture when the mesh’s own picture file is not on this computer', async () => {
    const { file, root } = repo()
    const takes = service()
    await meshOfPicture2(takes, file)
    rmSync(join(root, 'content-studio/cache/mesh-takes/oak-chest/picture-2/work/cutout.png'))
    expect(await takes.choose(file, 'oak-chest', { stage: 'mesh', n: 1 })).toEqual({ ok: true })
    expect(json(root, LOCK)['oak-chest']).toMatchObject({ picture: { take: 1 }, mesh: { take: 1 } })
    expect(committed(root)).toEqual(cutout(root, 1))
  })

  it('does not take another computer’s take number for its own', async () => {
    const { file, root } = repo()
    const takes = service()
    await withPicture(takes, file)
    rmSync(join(root, 'content-studio/cache'), { recursive: true })
    const view = await settled(takes, file)
    expect(view.chosen.ok && view.chosen.picture).toEqual({ n: 1, here: false })
    await takes.make(file, 'oak-chest', { stage: 'picture', count: 1 })
    expect((await settled(takes, file)).picture.takes[0]!.n).toBe(2)
    // The committed picture is what meshes are made from, take or no take.
    await takes.make(file, 'oak-chest', { stage: 'mesh', count: 1 })
    expect((await settled(takes, file)).mesh.takes).toHaveLength(1)
  })

  it('leaves a humanoid’s chosen mesh out of the game', async () => {
    const { file, root } = repo()
    const takes = service()
    await withPicture(takes, file, 'guard')
    await takes.make(file, 'guard', { stage: 'mesh', count: 1 })
    await settled(takes, file, 'guard')
    expect(await takes.choose(file, 'guard', { stage: 'mesh', n: 1 })).toEqual({ ok: true })
    expect(existsSync(join(root, 'web/meshes/guard.glb'))).toBe(false)
    const view = await settled(takes, file, 'guard')
    expect(view.chosen.ok && view.chosen.mesh).toMatchObject({ n: 1, inGame: false })
    await takes.unchoose(file, 'guard', { stage: 'mesh' })
    const after = await settled(takes, file, 'guard')
    expect(after.chosen.ok && after.chosen.mesh).toBeNull()
  })

  it('changes nothing while what is chosen cannot be read, but still makes pictures', async () => {
    const { file, root } = repo()
    const takes = service()
    mkdirSync(join(root, 'content-studio/meshes'), { recursive: true })
    writeFileSync(join(root, LOCK), '[')
    await takes.make(file, 'oak-chest', { stage: 'picture', count: 1 })
    const view = await settled(takes, file)
    expect(view.chosen.ok).toBe(false)
    expect(view.picture.takes).toHaveLength(1)
    expect((await takes.drop(file, 'oak-chest', { stage: 'picture', n: 1 }))?.ok).toBe(false)
    expect((await takes.choose(file, 'oak-chest', { stage: 'picture', n: 1 }))?.ok).toBe(false)
    expect((await takes.make(file, 'oak-chest', { stage: 'mesh', count: 1 }))?.ok).toBe(false)
  })
})

describe('the sweep at start', () => {
  it('removes a take folder no board lists', async () => {
    const { file, root } = repo()
    const takes = service()
    await takes.make(file, 'oak-chest', { stage: 'picture', count: 1 })
    await settled(takes, file)
    const left = join(root, 'content-studio/cache/mesh-takes/oak-chest/mesh-7/work')
    mkdirSync(left, { recursive: true })
    await takes.sweep(file)
    expect(existsSync(left)).toBe(false)
    expect(existsSync(join(root, 'content-studio/cache/mesh-takes/oak-chest/picture-1'))).toBe(true)
  })
})

describe('when the game changes a mesh’s kind', () => {
  const list = (root: string, entry: object) =>
    writeFileSync(join(root, LIST), JSON.stringify([entry]))
  const meshTake = async (takes: MeshTakes, file: string) => {
    await takes.make(file, 'oak-chest', { stage: 'mesh', count: 1 })
    return settled(takes, file)
  }

  it('puts a humanoid’s take in the game once it is a prop', async () => {
    const { file, root } = repo()
    list(root, { ...chest, kind: 'humanoid' })
    const takes = service()
    await withPicture(takes, file)
    await meshTake(takes, file)
    list(root, chest)
    await takes.choose(file, 'oak-chest', { stage: 'mesh', n: 1 })
    expect(existsSync(join(root, GLB))).toBe(true)
    expect(json(root, 'web/meshes/manifest.json')['oak-chest']).toMatchObject({ kind: 'prop' })
  })

  it('keeps what is in the game while a humanoid waits, and shows the take chosen since', async () => {
    const { file, root } = repo()
    const takes = service()
    await withPicture(takes, file)
    await meshTake(takes, file)
    await takes.choose(file, 'oak-chest', { stage: 'mesh', n: 1 })
    list(root, { ...chest, kind: 'humanoid' })
    await meshTake(takes, file)
    const glb = readFileSync(join(root, GLB))
    await takes.choose(file, 'oak-chest', { stage: 'mesh', n: 2 })
    // The take behind the waiting choice, on a board that never noted it.
    const path = join(root, boardFile('oak-chest'))
    writeFileSync(path, readFileSync(path, 'utf8').replaceAll('"seen": true', '"seen": false'))
    let view = await settled(service(), file)
    expect(view.mesh.takes).toMatchObject([
      { n: 1, seen: true },
      { n: 2, seen: true },
    ])
    view = await settled(takes, file)
    expect(view.chosen.ok && view.chosen.mesh).toMatchObject({ n: 2, inGame: false })
    expect(readFileSync(join(root, GLB))).toEqual(glb)
    await takes.unchoose(file, 'oak-chest', { stage: 'mesh' })
    view = await settled(takes, file)
    expect(view.chosen.ok && view.chosen.mesh).toMatchObject({ n: 1, inGame: true })
    expect(existsSync(join(root, GLB))).toBe(true)
  })

  /** Take 1 of a prop in the game, then the mesh made a humanoid with take 2 chosen. */
  async function waitingOver(root: string, takes: MeshTakes, file: string) {
    await withPicture(takes, file)
    await meshTake(takes, file)
    await takes.choose(file, 'oak-chest', { stage: 'mesh', n: 1 })
    list(root, { ...chest, kind: 'humanoid' })
    await meshTake(takes, file)
    await takes.choose(file, 'oak-chest', { stage: 'mesh', n: 2 })
  }

  it('still counts the mesh that stays in the game behind a waiting choice', async () => {
    const { file, root } = repo()
    const takes = service()
    await waitingOver(root, takes, file)
    const view = await settled(takes, file)
    expect(view.chosen.ok && view.chosen.mesh).toMatchObject({
      n: 2,
      behind: { n: 1, here: true, fileExists: true },
    })
    expect(view.chosen.ok && meshInGame({ chosen: view.chosen, takes: true })).toBe(true)
  })

  it('un-chooses at once after a humanoid chooses the take in the game again', async () => {
    const { file, root } = repo()
    const takes = service()
    await waitingOver(root, takes, file)
    await takes.choose(file, 'oak-chest', { stage: 'mesh', n: 1 })
    await takes.unchoose(file, 'oak-chest', { stage: 'mesh' })
    expect(existsSync(join(root, GLB))).toBe(false)
    const view = await settled(takes, file)
    expect(view.chosen.ok && view.chosen.mesh).toBeNull()
  })

  it('puts a humanoid’s missing file back with Choose again', async () => {
    const { file, root } = repo()
    const takes = service()
    await withPicture(takes, file)
    await meshTake(takes, file)
    await takes.choose(file, 'oak-chest', { stage: 'mesh', n: 1 })
    list(root, { ...chest, kind: 'humanoid' })
    rmSync(join(root, GLB))
    await takes.choose(file, 'oak-chest', { stage: 'mesh', n: 1 })
    expect(existsSync(join(root, GLB))).toBe(true)
    // The same file as before, which has no skeleton.
    expect(json(root, 'web/meshes/manifest.json')['oak-chest']).toMatchObject({ kind: 'prop' })
  })

  it('forgets a waiting choice whose take is dropped', async () => {
    const { file, root } = repo()
    list(root, { ...chest, kind: 'humanoid' })
    const takes = service()
    await withPicture(takes, file)
    await meshTake(takes, file)
    await takes.choose(file, 'oak-chest', { stage: 'mesh', n: 1 })
    list(root, chest)
    await takes.drop(file, 'oak-chest', { stage: 'mesh', n: 1 })
    expect(json(root, 'content-studio/cache/mesh-boards/oak-chest.json')).not.toHaveProperty(
      'chosenMesh',
    )
  })

  it('can drop the take a humanoid had chosen once it is a prop', async () => {
    const { file, root } = repo()
    list(root, { ...chest, kind: 'humanoid' })
    const takes = service()
    await withPicture(takes, file)
    await meshTake(takes, file)
    await takes.choose(file, 'oak-chest', { stage: 'mesh', n: 1 })
    list(root, chest)
    expect(await takes.drop(file, 'oak-chest', { stage: 'mesh', n: 1 })).toEqual({ ok: true })
  })
})

describe('when something goes wrong', () => {
  it('leaves nothing waiting when the picture cannot be copied for a mesh', async () => {
    const { file, root } = repo()
    const takes = service()
    await withPicture(takes, file)
    const folder = join(root, 'content-studio/cache/mesh-takes/oak-chest')
    // A file where the take's folder must go.
    writeFileSync(join(folder, 'mesh-2'), '')
    await expect(takes.make(file, 'oak-chest', { stage: 'mesh', count: 2 })).rejects.toThrow()
    expect((await takes.view(file, 'oak-chest'))!).toMatchObject({ busy: false })
    // The folder made before the one that failed goes too.
    expect(existsSync(join(folder, 'mesh-1'))).toBe(false)
  })

  it('does not ask what the computer has while takes are being made', async () => {
    const { file } = repo()
    let asked = 0
    const held: MeshJobs = {
      draw,
      run: (_request, options) =>
        new Promise((resolve) => {
          options?.signal?.addEventListener('abort', () => resolve({ status: 'cancelled' }))
        }),
    }
    const takes = createMeshTakes({
      jobs: held,
      painter: createFakeImages(0),
      ready: async () => ++asked > 0,
    })
    await takes.make(file, 'oak-chest', { stage: 'picture', count: 1 })
    const before = asked
    expect(await takes.view(file, 'oak-chest')).toMatchObject({ busy: true, ready: true })
    expect(asked).toBe(before)
    await takes.cancel(file, 'oak-chest', { stage: 'picture', ns: [1] })
  })

  it('asks what the computer has once while takes are drawn again, not on every read', async () => {
    const { file, root } = repo()
    const maker = service()
    await withPicture(maker, file)
    await maker.make(file, 'oak-chest', { stage: 'mesh', count: 1 })
    await settled(maker, file)
    const work = 'content-studio/cache/mesh-takes/oak-chest/mesh-1/work'
    renameSync(join(root, work, 'sheet_clean_2.png'), join(root, work, 'sheet_clean.png'))
    let asked = 0
    let finish: (() => void) | undefined
    const takes = createMeshTakes({
      jobs: {
        run: createFakeMeshJobs().run,
        draw: () =>
          new Promise((resolve) => {
            finish = () => resolve({ ok: false, reason: 'Stopped.' })
          }),
      },
      painter: createFakeImages(0),
      // A computer that cannot make meshes must still be told so while it draws.
      ready: async () => ++asked < 0,
    })
    await takes.redraw(file, 'oak-chest', { first: [], retry: true })
    await takes.view(file, 'oak-chest')
    const before = asked
    expect(await takes.view(file, 'oak-chest')).toMatchObject({
      ready: false,
      redraw: { drawing: true },
    })
    expect(asked).toBe(before)
    // The drawing begins a moment after `redraw` answers. It is shared by the whole process, so
    // one left running would keep every later test's takes waiting.
    while (!finish) await Bun.sleep(2)
    finish()
    while (((await takes.view(file, 'oak-chest')) as MeshPageView).redraw?.drawing) {
      await Bun.sleep(2)
    }
  })
})

const EDITS = 'content-studio/meshes/edits.json'

describe('the person’s own words', () => {
  it('saves them, makes pictures from them, and says a take from other words', async () => {
    const { file, root } = repo()
    const takes = service()
    await takes.make(file, 'oak-chest', { stage: 'picture', count: 1 })
    await settled(takes, file)
    expect(await takes.words(file, 'oak-chest', { words: 'A low chest' })).toEqual({ ok: true })
    await takes.make(file, 'oak-chest', { stage: 'picture', count: 1 })
    const view = await settled(takes, file)
    expect(view.words).toEqual({ text: 'A low chest', game: 'An oak chest', mine: true })
    expect(view.picture.takes[0]).toMatchObject({ n: 1, words: 'An oak chest' })
    expect(view.picture.takes[1]).toEqual({ n: 2, seen: false })
    const board = json(root, 'content-studio/cache/mesh-boards/oak-chest.json') as unknown as {
      pictures: { words: string; gameWords: string; prompt: string }[]
    }
    expect(board.pictures[1]).toMatchObject({ words: 'A low chest', gameWords: 'An oak chest' })
    expect(board.pictures[1]!.prompt).toStartWith('A low chest. The whole object')
    await takes.choose(file, 'oak-chest', { stage: 'picture', n: 1 })
    const chosen = await settled(takes, file)
    expect(chosen.chosen.ok && chosen.chosen.picture?.words).toBe('An oak chest')
  })

  it('goes back to the game’s words for an emptied box, and keeps mine when asked', async () => {
    const { file, root } = repo()
    const takes = service()
    await takes.words(file, 'oak-chest', { words: 'A low chest' })
    writeFileSync(join(root, LIST), JSON.stringify([{ ...chest, text: 'A silver chest' }, guard]))
    expect((await settled(takes, file)).words).toEqual({
      text: 'A low chest',
      game: 'A silver chest',
      mine: true,
      before: 'An oak chest',
    })
    await takes.words(file, 'oak-chest', { keep: true })
    expect((await settled(takes, file)).words.before).toBeUndefined()
    await takes.words(file, 'oak-chest', { words: '' })
    expect((await settled(takes, file)).words.mine).toBe(false)
    expect(json(root, EDITS)).toEqual({})
  })

  it('says when they cannot be saved', async () => {
    const { file, root } = repo()
    mkdirSync(join(root, EDITS), { recursive: true })
    const result = await service().words(file, 'oak-chest', { words: 'A low chest' })
    expect(result).toMatchObject({ ok: false })
    expect(result && 'message' in result && result.message).toStartWith(
      'The words could not be saved: ',
    )
  })

  it('makes no picture while the edits cannot be read', async () => {
    const { file, root } = repo()
    mkdirSync(join(root, 'content-studio/meshes'), { recursive: true })
    writeFileSync(join(root, EDITS), 'nope')
    const takes = service()
    const result = await takes.make(file, 'oak-chest', { stage: 'picture', count: 1 })
    expect(result).toMatchObject({ ok: false })
    expect((await settled(takes, file)).wordsProblems).toHaveLength(1)
  })
})

describe('takes made from a take', () => {
  const picture = async (takes: MeshTakes, file: string) => {
    await takes.make(file, 'oak-chest', { stage: 'picture', count: 1 })
    await settled(takes, file)
  }

  it('starts like takes from the take, with the words now', async () => {
    const { file, root } = repo()
    const seen: unknown[] = []
    const fake = createFakeMeshJobs()
    const takes = service({
      standIn: true,
      draw,
      run: (request, options) => {
        seen.push(request)
        return fake.run(request, options)
      },
    })
    await picture(takes, file)
    await takes.words(file, 'oak-chest', { words: 'A low chest' })
    await takes.make(file, 'oak-chest', {
      stage: 'picture',
      count: 1,
      like: { take: 1, closeness: 'looser' },
    })
    const view = await settled(takes, file)
    expect(view.picture.takes[1]).toEqual({
      n: 2,
      seen: false,
      from: { how: 'like', take: 1, closeness: 'looser' },
    })
    const folder = join(root, 'content-studio/cache/mesh-takes/oak-chest/picture-2')
    expect(seen[1]).toMatchObject({ start: { file: join(folder, 'source.png'), strength: 0.26 } })
    expect(existsSync(join(folder, 'source.png'))).toBe(true)
  })

  it('refuses a take that is not on this computer', async () => {
    const { file } = repo()
    expect(
      await service().make(file, 'oak-chest', {
        stage: 'picture',
        count: 1,
        like: { take: 9, closeness: 'close' },
      }),
    ).toEqual({
      ok: false,
      message: 'Its take is not on this computer, so nothing can be made from it.',
    })
  })

  /** An edit model that paints the upper left of what it is given red. */
  const painting: ImageGenerator = {
    ...createFakeImages(0),
    generate: async (request) => {
      const given = decodePng(new Uint8Array(readFileSync(request.editing!)))
      for (let y = 0; y < given.height / 2; y++) {
        for (let x = 0; x < given.width / 4; x++) {
          given.data.set([255, 0, 0, 255], (y * given.width + x) * 4)
        }
      }
      return { png: encodePng(given), seed: request.seed }
    },
  }

  it('changes a marked part and keeps the rest, keeping the source’s words', async () => {
    const { file, root } = repo()
    const takes = createMeshTakes({
      jobs: createFakeMeshJobs(),
      painter: painting,
      ready: async () => true,
    })
    await picture(takes, file)
    await takes.words(file, 'oak-chest', { words: 'A low chest' })
    const area = { x: 0, y: 0, width: 0.25, height: 0.5 }
    await takes.make(file, 'oak-chest', {
      stage: 'picture',
      count: 1,
      change: { take: 1, instruction: 'Make the lock dark iron', area },
    })
    const view = await settled(takes, file)
    expect(view.picture.takes[1]).toMatchObject({
      words: 'An oak chest',
      from: {
        how: 'change',
        take: 1,
        instruction: 'Make the lock dark iron',
        area,
        nothing: false,
      },
    })
    const folder = join(root, 'content-studio/cache/mesh-takes/oak-chest/picture-2/work')
    const source = decodePng(new Uint8Array(readFileSync(join(folder, '../source.png'))))
    const made = decodePng(new Uint8Array(readFileSync(join(folder, 'concept.png'))))
    // Far from the mark nothing changes.
    const far = made.data.length - 4
    expect([...made.data.subarray(far)]).toEqual([...source.data.subarray(far)])
    expect([...made.data]).not.toEqual([...source.data])
    // The stand-in cuts out what was drawn, so the page shows the change.
    expect(readFileSync(join(folder, 'cutout.png'))).toEqual(
      readFileSync(join(folder, 'concept.png')),
    )
  })

  it('changes nothing outside the mark, even where the model painted past it', async () => {
    const { file, root } = repo()
    const all: ImageGenerator = {
      ...createFakeImages(0),
      generate: async (request) => {
        const given = decodePng(new Uint8Array(readFileSync(request.editing!)))
        for (let i = 0; i < given.data.length; i += 4) given.data.set([255, 0, 0, 255], i)
        return { png: encodePng(given), seed: request.seed }
      },
    }
    const takes = createMeshTakes({
      jobs: createFakeMeshJobs(),
      painter: all,
      ready: async () => true,
    })
    await picture(takes, file)
    await takes.make(file, 'oak-chest', {
      stage: 'picture',
      count: 1,
      change: { take: 1, instruction: 'x', area: { x: 0.25, y: 0.25, width: 0.5, height: 0.5 } },
    })
    await settled(takes, file)
    const folder = join(root, 'content-studio/cache/mesh-takes/oak-chest/picture-2')
    const source = decodePng(new Uint8Array(readFileSync(join(folder, 'source.png'))))
    const made = decodePng(new Uint8Array(readFileSync(join(folder, 'work/concept.png'))))
    const { width, height } = source
    let changedOutside = 0
    let changedInside = 0
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4
        const same = [0, 1, 2].every((c) => made.data[i + c] === source.data[i + c])
        const inside =
          x >= width / 4 && x < (width * 3) / 4 && y >= height / 4 && y < (height * 3) / 4
        if (same) continue
        if (inside) changedInside++
        else changedOutside++
      }
    }
    expect(changedOutside).toBe(0)
    expect(changedInside).toBeGreaterThan(0)
    // The change fades in from the mark's side, with no hard line: along the middle row, where
    // the source is one colour beside the mark's right side.
    const row = Math.floor(height / 2) * width * 4
    const moved = (x: number) => made.data[row + x * 4]! - source.data[row + x * 4]!
    const side = (width * 3) / 4 - 1
    const inner = side - 10
    expect(moved(inner)).not.toBe(0)
    expect(Math.abs(moved(side))).toBeGreaterThan(0)
    expect(Math.abs(moved(side))).toBeLessThan(Math.abs(moved(inner)) / 3)
  })

  it('does not say nothing changed of a small mark that was painted', async () => {
    const { file } = repo()
    const all: ImageGenerator = {
      ...createFakeImages(0),
      generate: async (request) => {
        const given = decodePng(new Uint8Array(readFileSync(request.editing!)))
        // All but a ring of the crop, by which the edit's drift is judged.
        for (let y = 2; y < given.height - 2; y++) {
          for (let x = 2; x < given.width - 2; x++) {
            given.data.set([0, 255, 255, 255], (y * given.width + x) * 4)
          }
        }
        return { png: encodePng(given), seed: request.seed }
      },
    }
    const takes = createMeshTakes({
      jobs: createFakeMeshJobs(),
      painter: all,
      ready: async () => true,
    })
    await picture(takes, file)
    const side = 20 / 64
    await takes.make(file, 'oak-chest', {
      stage: 'picture',
      count: 1,
      change: { take: 1, instruction: 'x', area: { x: 0.25, y: 0.25, width: side, height: side } },
    })
    const view = await settled(takes, file)
    expect(view.picture.takes.at(-1)!.from).not.toMatchObject({ nothing: true })
  })

  it('says when the marked part was left as it was', async () => {
    const { file } = repo()
    const still: ImageGenerator = {
      ...createFakeImages(0),
      generate: async (request) => ({
        png: new Uint8Array(readFileSync(request.editing!)),
        seed: request.seed,
      }),
    }
    const takes = createMeshTakes({
      jobs: createFakeMeshJobs(),
      painter: still,
      ready: async () => true,
    })
    await picture(takes, file)
    await takes.make(file, 'oak-chest', {
      stage: 'picture',
      count: 1,
      change: { take: 1, instruction: 'x', area: { x: 0, y: 0, width: 0.5, height: 0.5 } },
    })
    expect((await settled(takes, file)).picture.takes[1]!.from).toMatchObject({ nothing: true })
  })

  it('keeps a failed change’s number to try again, until its source is dropped', async () => {
    const { file } = repo()
    let fail = true
    const painter: ImageGenerator = {
      ...createFakeImages(0),
      generate: async (request) => {
        if (fail) throw new Error('The generator ran out of memory.')
        return createFakeImages(0).generate(request)
      },
    }
    const takes = createMeshTakes({
      jobs: createFakeMeshJobs(),
      painter,
      ready: async () => true,
    })
    await picture(takes, file)
    await takes.make(file, 'oak-chest', {
      stage: 'picture',
      count: 1,
      change: { take: 1, instruction: 'x' },
    })
    const failed = (await settled(takes, file)).picture.failed
    expect(failed).toMatchObject([
      { n: 2, reason: 'The picture model ran out of memory.', from: { how: 'change', take: 1 } },
    ])
    await takes.drop(file, 'oak-chest', { stage: 'picture', n: 1 })
    expect((await settled(takes, file)).picture.failed[0]!.gone).toBe(true)
    fail = false
    expect(await takes.retry(file, 'oak-chest', { stage: 'picture', n: 2 })).toEqual({
      ok: false,
      message: 'Take 1 is no longer here, so this take cannot be made again.',
    })
  })
})

const usual = { height: null, detail: 'low', texture: 512, colour: 'picture' } as const
const takeFile = (root: string, n: number, name: string) =>
  join(root, `content-studio/cache/mesh-takes/oak-chest/mesh-${n}/work/${name}`)

/** The stand-in jobs, keeping what each was asked. */
function recorded(jobs: MeshJobs = createFakeMeshJobs()) {
  const requests: MeshRequest[] = []
  return {
    requests,
    jobs: {
      standIn: true,
      draw,
      run: (request, options) => {
        requests.push(request)
        return jobs.run(request, options)
      },
    } satisfies MeshJobs,
  }
}

/** A service with a chosen picture and one mesh take of the oak chest. */
async function withMesh(jobs?: MeshJobs) {
  const { file, root } = repo()
  const { requests, jobs: kept } = recorded(jobs)
  const takes = service(kept)
  await withPicture(takes, file)
  await takes.make(file, 'oak-chest', { stage: 'mesh', count: 1 })
  await settled(takes, file)
  return { file, root, takes, requests }
}

const adjust = (
  takes: MeshTakes,
  file: string,
  take: number,
  change: Partial<{
    height: number
    detail: 'low' | 'normal' | 'high'
    texture: 512 | 1024
    colour: 'picture' | 'own'
    facing: 'towards' | 'left' | 'away' | 'right'
  }> = {},
) =>
  takes.make(file, 'oak-chest', {
    stage: 'mesh',
    count: 1,
    adjust: {
      take,
      height: 0.6,
      detail: 'low',
      texture: 512,
      colour: 'picture',
      facing: 'towards',
      ...change,
    },
  })

const made = (view: MeshPageView, n: number) => view.mesh.takes.find((t) => t.n === n)

describe('how new shapes are made', () => {
  it('keeps the person’s settings beside the words, and makes new shapes with them', async () => {
    const { file, root } = repo()
    const { requests, jobs } = recorded()
    const takes = service(jobs)
    expect((await settled(takes, file)).settings).toEqual(usual)
    await takes.words(file, 'oak-chest', { words: 'A low chest' })
    const own = { height: 0.8, detail: 'high', texture: 512, colour: 'own' } as const
    expect(await takes.settings(file, 'oak-chest', own)).toEqual({ ok: true })
    expect(json(root, EDITS)['oak-chest']).toEqual({
      words: 'A low chest',
      gameWords: 'An oak chest',
      height: 0.8,
      detail: 'high',
      colour: 'own',
    } as never)
    expect((await settled(service(), file)).settings).toEqual(own)
    await withPicture(takes, file)
    await takes.make(file, 'oak-chest', { stage: 'mesh', count: 1 })
    const view = await settled(takes, file)
    expect(requests.at(-1)).toMatchObject({ height: 0.8, detail: 'high', colour: 'own' })
    expect(made(view, 1)!.made).toEqual({ kind: 'prop', ...own, picture: 1, here: true })
    await takes.settings(file, 'oak-chest', usual)
    expect(json(root, EDITS)['oak-chest']).toEqual({
      words: 'A low chest',
      gameWords: 'An oak chest',
    } as never)
  })

  it('makes a prop at Low when nothing is set, and at Normal when Normal is picked', async () => {
    const { file, root, takes, requests } = await withMesh()
    expect(requests.at(-1)).toMatchObject({ detail: 'low' })
    await takes.settings(file, 'oak-chest', { ...usual, detail: 'normal' })
    expect(json(root, EDITS)['oak-chest']).toEqual({ detail: 'normal' } as never)
    await takes.make(file, 'oak-chest', { stage: 'mesh', count: 1 })
    const view = await settled(takes, file)
    expect(view.settings.detail).toBe('normal')
    expect(requests.at(-1)).not.toHaveProperty('detail')
    expect(made(view, 2)!.made).toMatchObject({ detail: 'normal' })
  })

  it('puts a mesh in the game at the height it was made, with nothing changed by the game', async () => {
    const { file, root } = repo()
    const takes = service()
    await takes.settings(file, 'oak-chest', { ...usual, height: 0.8, detail: 'low' })
    await withPicture(takes, file)
    await takes.make(file, 'oak-chest', { stage: 'mesh', count: 1 })
    await settled(takes, file)
    await takes.choose(file, 'oak-chest', { stage: 'mesh', n: 1 })
    expect(json(root, 'web/meshes/manifest.json')['oak-chest']).toMatchObject({ height: 0.8 })
    expect(json(root, LOCK)['oak-chest']).toMatchObject({
      mesh: { height: 0.8, gameHeight: 0.6, detail: 'low' },
    })
    const view = await settled(takes, file)
    expect(view.height).toBe(0.6)
    expect(view.chosen.ok && view.chosen.mesh?.changed).toBe(false)
    writeFileSync(join(root, LIST), JSON.stringify([{ ...chest, height: 0.4 }]))
    const after = await settled(takes, file)
    expect(after.chosen.ok && after.chosen.mesh?.changed).toBe(true)
    // A height the person set stays; one left alone follows the game.
    expect(after.settings.height).toBe(0.8)
  })

  it('saves nothing while the edits cannot be read, and makes no mesh', async () => {
    const { file, root } = repo()
    const takes = service()
    await withPicture(takes, file)
    mkdirSync(join(root, 'content-studio/meshes'), { recursive: true })
    writeFileSync(join(root, EDITS), '[')
    const saved = await takes.settings(file, 'oak-chest', { ...usual, detail: 'high' })
    expect(saved).toMatchObject({ ok: false })
    expect(saved && !saved.ok && 'message' in saved && saved.message).toStartWith(
      'The settings could not be saved:',
    )
    expect((await takes.make(file, 'oak-chest', { stage: 'mesh', count: 1 }))?.ok).toBe(false)
  })
})

describe('the texture size of a humanoid', () => {
  const sharp = { height: null, detail: 'normal', texture: 1024, colour: 'picture' } as const
  const guardTake = async (takes: MeshTakes, file: string) =>
    (await takes.view(file, 'guard')) as MeshPageView

  /** A 1024 take of the guard, made from a chosen picture. */
  async function sharpGuard() {
    const { file, root } = repo()
    const { requests, jobs } = recorded()
    const takes = service(jobs)
    await withPicture(takes, file, 'guard')
    await takes.settings(file, 'guard', sharp)
    await takes.make(file, 'guard', { stage: 'mesh', count: 1 })
    await settled(takes, file, 'guard')
    return { file, root, takes, requests }
  }

  it('makes new shapes at the size set, and puts it on the take and in the game', async () => {
    const { file, root, takes, requests } = await sharpGuard()
    expect(json(root, EDITS)['guard']).toEqual({ texture: 1024 } as never)
    expect(requests.at(-1)).toMatchObject({ texture: 1024 })
    const shown = await guardTake(takes, file)
    expect(shown.settings.texture).toBe(1024)
    expect(made(shown, 1)!.made).toMatchObject({ texture: 1024 })
    await takes.choose(file, 'guard', { stage: 'mesh', n: 1 })
    await settled(takes, file, 'guard')
    await takes.choosePoses(file, 'guard', { n: 1 })
    expect(json(root, LOCK)['guard']).toMatchObject({ mesh: { texture: 1024 } })
  })

  it('is kept by a turn of the take', async () => {
    const { file, takes, requests } = await sharpGuard()
    await takes.choose(file, 'guard', { stage: 'mesh', n: 1 })
    await settled(takes, file, 'guard')
    await takes.turn(file, 'guard', { n: 1, facing: 'left' })
    const shown = await settled(takes, file, 'guard')
    expect(requests.find((r) => r.stage === 'mesh' && r.from === 'clean')).toMatchObject({
      texture: 1024,
    })
    expect(made(shown, 2)!.made).toMatchObject({ texture: 1024 })
  })

  it('is kept when a failed take is tried again', async () => {
    const { file } = repo()
    let fail = true
    const { requests, jobs } = recorded({
      draw,
      run: (request, options) =>
        createFakeMeshJobs(fail && request.stage === 'mesh' ? { failAt: 'clean' } : {}).run(
          request,
          options,
        ),
    })
    const takes = service(jobs)
    await withPicture(takes, file, 'guard')
    await takes.settings(file, 'guard', sharp)
    await takes.make(file, 'guard', { stage: 'mesh', count: 1 })
    await settled(takes, file, 'guard')
    fail = false
    await takes.retry(file, 'guard', { stage: 'mesh', n: 1 })
    const shown = await settled(takes, file, 'guard')
    expect(requests.at(-1)).toMatchObject({ from: 'clean', texture: 1024 })
    expect(made(shown, 1)!.made).toMatchObject({ texture: 1024 })
  })

  it('is changed by Adjust, which leaves the settings', async () => {
    const { file, takes, requests } = await sharpGuard()
    const from = { stage: 'mesh', count: 1 } as const
    const as = { take: 1, height: 1.8, detail: 'normal', colour: 'picture' } as const
    await takes.make(file, 'guard', {
      ...from,
      adjust: { ...as, texture: 512, facing: 'towards' },
    })
    await settled(takes, file, 'guard')
    expect(requests.at(-1)).not.toHaveProperty('texture')
    const shown = await guardTake(takes, file)
    expect(made(shown, 2)!.made).toMatchObject({ texture: 512 })
    expect(shown.settings.texture).toBe(1024)
  })

  it('is not for a prop, whatever is asked', async () => {
    const { file, root, takes, requests } = await withMesh()
    await takes.settings(file, 'oak-chest', { ...usual, texture: 1024 })
    expect(
      existsSync(join(root, EDITS)) ? json(root, EDITS)['oak-chest'] : undefined,
    ).toBeUndefined()
    await adjust(takes, file, 1, { texture: 1024, height: 0.8 })
    const shown = await settled(takes, file)
    expect(requests.at(-1)).not.toHaveProperty('texture')
    expect(shown.settings.texture).toBe(512)
    expect(made(shown, 2)!.made).toMatchObject({ texture: 512 })
  })
})

describe('adjusting a take', () => {
  it('makes one take with the same shape, from the clean-up on, and leaves its source', async () => {
    const { file, root, takes, requests } = await withMesh()
    const before = readFileSync(takeFile(root, 1, 'clean.glb'), 'utf8')
    expect(await adjust(takes, file, 1, { height: 0.8, colour: 'own' })).toEqual({ ok: true })
    const view = await settled(takes, file)
    expect(requests.at(-1)).toMatchObject({
      stage: 'mesh',
      from: 'clean',
      height: 0.8,
      colour: 'own',
      turn: 0,
    })
    expect(requests.at(-1)).toMatchObject({ detail: 'low' })
    for (const name of ['mesh.glb', 'coloured.glb', 'solid.ply', 'cutout.png']) {
      expect(existsSync(takeFile(root, 2, name))).toBe(true)
    }
    expect(made(view, 2)).toEqual({
      n: 2,
      seen: false,
      from: { how: 'adjust', take: 1 },
      made: {
        kind: 'prop',
        height: 0.8,
        detail: 'low',
        texture: 512,
        colour: 'own',
        picture: 1,
        here: true,
      },
    })
    expect(made(view, 1)!.made).toEqual({
      kind: 'prop',
      height: 0.6,
      detail: 'low',
      texture: 512,
      colour: 'picture',
      picture: 1,
      here: true,
    })
    expect(readFileSync(takeFile(root, 1, 'clean.glb'), 'utf8')).toBe(before)
    // It stands alone once its source is gone, and Make a mesh is set as it was.
    await takes.drop(file, 'oak-chest', { stage: 'mesh', n: 1 })
    expect(await adjust(takes, file, 2, { detail: 'high' })).toEqual({ ok: true })
    expect((await settled(takes, file)).settings).toEqual(usual)
  })

  it('turns from how the take it came from stood, and says so of that take alone', async () => {
    const { file, takes, requests } = await withMesh()
    await adjust(takes, file, 1, { facing: 'left' })
    await settled(takes, file)
    expect(requests.at(-1)).toMatchObject({ turn: 90 })
    await adjust(takes, file, 2, { facing: 'away' })
    await settled(takes, file)
    expect(requests.at(-1)).toMatchObject({ turn: 270 })
    await adjust(takes, file, 3, { detail: 'high' })
    const view = await settled(takes, file)
    expect(requests.at(-1)).toMatchObject({ turn: 270 })
    expect([2, 3, 4].map((n) => made(view, n)!.made!.turned)).toEqual([true, true, undefined])
  })

  it('keeps the game’s height it was made against until the person picks another', async () => {
    const { file, root, takes } = await withMesh()
    writeFileSync(join(root, LIST), JSON.stringify([{ ...chest, height: 0.4 }]))
    await adjust(takes, file, 1, { detail: 'high' })
    await settled(takes, file)
    await takes.choose(file, 'oak-chest', { stage: 'mesh', n: 2 })
    let view = await settled(takes, file)
    expect(view.chosen.ok && view.chosen.mesh?.changed).toBe(true)
    await adjust(takes, file, 1, { height: 0.5 })
    await settled(takes, file)
    await takes.choose(file, 'oak-chest', { stage: 'mesh', n: 3 })
    view = await settled(takes, file)
    expect(view.chosen.ok && view.chosen.mesh?.changed).toBe(false)
  })

  it('uses the picture of the take, though another is chosen or none', async () => {
    const { file, takes } = await withMesh()
    await takes.unchoose(file, 'oak-chest', { stage: 'picture' })
    expect(await adjust(takes, file, 1, { height: 0.8 })).toEqual({ ok: true })
    expect(made(await settled(takes, file), 2)!.made!.picture).toBe(1)
  })

  it('refuses a take that does not match its picture, or whose files are elsewhere', async () => {
    const refusedOne = await withMesh(createFakeMeshJobs({ refuse: 'It does not line up.' }))
    expect(await adjust(refusedOne.takes, refusedOne.file, 1, { height: 0.8 })).toEqual({
      ok: false,
      message: 'This take does not match its picture.',
    })
    const { file, root, takes } = await withMesh()
    rmSync(takeFile(root, 1, 'mesh.glb'))
    expect(made(await settled(takes, file), 1)!.made!.here).toBe(false)
    expect(await adjust(takes, file, 1, { height: 0.8 })).toEqual({
      ok: false,
      message: 'Its take is not on this computer, so nothing can be made from it.',
    })
  })

  it('shows the parts it has already, and Try again keeps its number and settings', async () => {
    let fail = false
    const { file, takes, requests } = await withMesh({
      draw,
      run: (request, options) =>
        createFakeMeshJobs(fail ? { failAt: 'clean' } : {}).run(request, options),
    })
    fail = true
    await adjust(takes, file, 1, { height: 0.8, facing: 'right' })
    const failed = (await settled(takes, file)).mesh.failed
    expect(failed).toMatchObject([
      { n: 2, part: 'Cleaning it up', from: { how: 'adjust', take: 1 } },
    ])
    expect(failed[0]!.parts.map((p) => p.state)).toEqual(['done', 'done', 'done', 'todo', 'todo'])
    expect(failed[0]!.gone).toBeUndefined()
    fail = false
    await takes.drop(file, 'oak-chest', { stage: 'mesh', n: 1 })
    expect(await takes.retry(file, 'oak-chest', { stage: 'mesh', n: 2 })).toEqual({ ok: true })
    await settled(takes, file)
    expect(requests.at(-1)).toMatchObject({ from: 'clean', height: 0.8, turn: 270 })
  })
})

describe('a humanoid’s poses', () => {
  const GAME = 'web/meshes/guard.glb'
  const BOARD = 'content-studio/cache/mesh-boards/guard.json'
  const FOLDER = 'content-studio/cache/mesh-takes/guard/mesh-1/work'
  const posesOf = async (takes: MeshTakes, file: string) =>
    (await settled(takes, file, 'guard')).poses
  const chosenOf = async (takes: MeshTakes, file: string) => {
    const view = await settled(takes, file, 'guard')
    return view.chosen.ok ? view.chosen.mesh : undefined
  }

  /** A guard with mesh take 1 chosen, so that its poses have been asked for. */
  async function chosenGuard(jobs?: MeshJobs, ready = true) {
    const { root, file } = repo()
    const takes = service(jobs)
    await withPicture(takes, file, 'guard')
    await takes.make(file, 'guard', { stage: 'mesh', count: 1 })
    await settled(takes, file, 'guard')
    const chooser = ready ? takes : service(jobs, false)
    expect(await chooser.choose(file, 'guard', { stage: 'mesh', n: 1 })).toEqual({ ok: true })
    return { root, file, takes }
  }

  /** The stand-in job, noting what each poses request starts from, and failing while told to. */
  function posing(fail: { at?: 'rig' | 'poses' }) {
    const asked: (string | undefined)[] = []
    const jobs: MeshJobs = {
      draw,
      run: (request, options) => {
        if (request.stage === 'poses') asked.push(request.from)
        const real = createFakeMeshJobs(fail.at ? { failAt: fail.at } : {})
        return real.run(request, options)
      },
    }
    return { jobs, asked }
  }

  /** The stand-in job with poses that take a while, and a wait for every poses job asked for. */
  function slowPoses() {
    const real = createFakeMeshJobs()
    const running: Promise<unknown>[] = []
    const jobs: MeshJobs = {
      draw,
      run: (request, options) => {
        if (request.stage !== 'poses') return real.run(request, options)
        const run = Bun.sleep(100).then(() => real.run(request, options))
        running.push(run)
        return run
      },
    }
    return { jobs, posesDone: () => Promise.all(running) }
  }

  it('come by themselves when its mesh is chosen, and put nothing in the game', async () => {
    const { root, file, takes } = await chosenGuard()
    expect(await posesOf(takes, file)).toEqual({ 1: { state: 'made' } })
    expect(await takes.posesFile(file, 'guard', 1)).toEndWith('sheet_poses_6.png')
    expect(existsSync(join(root, GAME))).toBe(false)
  })

  it('chooses the picture the mesh was made from once it goes in the game, not before', async () => {
    const { root, file, takes } = await chosenGuard()
    await takes.make(file, 'guard', { stage: 'picture', count: 1 })
    await settled(takes, file, 'guard')
    await takes.choose(file, 'guard', { stage: 'picture', n: 2 })
    // Only the board holds the mesh chosen so far: the committed record stays.
    await takes.choose(file, 'guard', { stage: 'mesh', n: 1 })
    expect(json(root, LOCK)['guard']).toMatchObject({ picture: { take: 2 } })
    await settled(takes, file, 'guard')
    expect(await takes.choosePoses(file, 'guard', { n: 1 })).toEqual({ ok: true })
    expect(json(root, LOCK)['guard']).toMatchObject({ picture: { take: 1 }, mesh: { take: 1 } })
    expect(readFileSync(join(root, 'content-studio/meshes/pictures/guard.png'))).toEqual(
      readFileSync(join(root, 'content-studio/cache/mesh-takes/guard/picture-1/work/cutout.png')),
    )
    // Choosing the take in the game again brings its picture back too.
    await takes.choose(file, 'guard', { stage: 'picture', n: 2 })
    await takes.choose(file, 'guard', { stage: 'mesh', n: 1 })
    expect(json(root, LOCK)['guard']).toMatchObject({ picture: { take: 1 }, mesh: { take: 1 } })
  })

  it('put the mesh in the game with its skeleton when chosen', async () => {
    const { root, file, takes } = await chosenGuard()
    await settled(takes, file, 'guard')
    expect(await takes.choosePoses(file, 'guard', { n: 1 })).toEqual({ ok: true })
    expect(readFileSync(join(root, GAME), 'utf8')).toBe('rig')
    expect(json(root, 'web/meshes/manifest.json')['guard']).toEqual({
      file: 'guard.glb',
      kind: 'humanoid',
      height: 1.8,
    } as never)
    const locked = json(root, LOCK)['guard'] as unknown as {
      mesh: { sha: string; takeSha: string }
    }
    expect(locked.mesh.takeSha).not.toBe(locked.mesh.sha)
    expect(await chosenOf(takes, file)).toMatchObject({ n: 1, inGame: true, skeleton: true })
    expect(json(root, BOARD)).not.toHaveProperty('chosenMesh')
    expect(await takes.drop(file, 'guard', { stage: 'mesh', n: 1 })).toMatchObject({ ok: false })
  })

  it('take only that step back on un-choose: the mesh stays chosen', async () => {
    const { root, file, takes } = await chosenGuard()
    await settled(takes, file, 'guard')
    await takes.choosePoses(file, 'guard', { n: 1 })
    expect(await takes.unchoosePoses(file, 'guard')).toEqual({ ok: true })
    expect(existsSync(join(root, GAME))).toBe(false)
    expect(json(root, LOCK)['guard']).not.toHaveProperty('mesh')
    expect(await chosenOf(takes, file)).toMatchObject({ n: 1, inGame: false })
    expect(await posesOf(takes, file)).toEqual({ 1: { state: 'made' } })
    expect(await takes.choosePoses(file, 'guard', { n: 1 })).toEqual({ ok: true })
    expect(existsSync(join(root, GAME))).toBe(true)
  })

  it('keep a take put in the game from Poses from turning new when it leaves', async () => {
    const { jobs, posesDone } = slowPoses()
    const { root, file, takes } = await chosenGuard(jobs)
    await takes.make(file, 'guard', { stage: 'mesh', count: 2 })
    await settled(takes, file, 'guard')
    for (const n of [2, 3]) {
      await takes.poses(file, 'guard', { n })
      // Not `settled`: the page is not busy with a take it does not show.
      await posesDone()
      expect(await takes.choosePoses(file, 'guard', { n })).toEqual({ ok: true })
    }
    let view = await settled(takes, file, 'guard')
    expect(view.mesh.takes[1]).toMatchObject({ n: 2, seen: true })
    // One put in the game before that was noted, then taken out.
    const board = join(root, BOARD)
    writeFileSync(board, readFileSync(board, 'utf8').replaceAll('"seen": true', '"seen": false'))
    const after = service()
    await after.unchoosePoses(file, 'guard')
    await after.unchoose(file, 'guard', { stage: 'mesh' })
    view = await settled(after, file, 'guard')
    expect(view.mesh.takes[2]).toMatchObject({ n: 3, seen: true })
  })

  it('say no skeleton fits, with nothing to choose and nothing to try again', async () => {
    const said = 'One of its feet could not be found.'
    const { file, takes } = await chosenGuard(createFakeMeshJobs({ noSkeleton: said }))
    const failed = { 1: { state: 'failed', reason: said, retry: false } } as const
    expect(await posesOf(takes, file)).toEqual(failed)
    expect(await takes.choosePoses(file, 'guard', { n: 1 })).toMatchObject({ ok: false })
    await takes.poses(file, 'guard', { n: 1 })
    expect(await posesOf(takes, file)).toEqual(failed)
  })

  it('try again from the part that failed', async () => {
    const fail: { at?: 'rig' | 'poses' } = { at: 'poses' }
    const { jobs, asked } = posing(fail)
    const { file, takes } = await chosenGuard(jobs)
    expect(await posesOf(takes, file)).toEqual({
      1: {
        state: 'failed',
        reason: 'Taking the poses stopped: The stand-in failed at poses.',
        retry: true,
      },
    })
    delete fail.at
    expect(await takes.poses(file, 'guard', { n: 1 })).toEqual({ ok: true })
    expect(await posesOf(takes, file)).toEqual({ 1: { state: 'made' } })
    expect(asked).toEqual([undefined, 'poses'])
  })

  it('say they failed when the job ends without their sheet, and are made on Try again', async () => {
    const real = createFakeMeshJobs()
    let short = true
    const jobs: MeshJobs = {
      draw,
      // A job that ran the skeleton step only, and ended as done.
      run: async (request, options) => {
        const result = await real.run(request, options)
        if (request.stage === 'poses' && short && result.status === 'done') {
          rmSync(result.files.poseViews!)
          delete result.files.poseViews
        }
        return result
      },
    }
    const { file, takes } = await chosenGuard(jobs)
    expect(await posesOf(takes, file)).toEqual({
      1: {
        state: 'failed',
        reason: 'Taking the poses stopped: It made no pictures of the poses.',
        retry: true,
      },
    })
    short = false
    expect(await takes.poses(file, 'guard', { n: 1 })).toEqual({ ok: true })
    expect(await posesOf(takes, file)).toEqual({ 1: { state: 'made' } })
  })

  it('show their parts while being made, and Cancel leaves none', async () => {
    const real = createFakeMeshJobs()
    const held: MeshJobs = {
      draw,
      run: (request, options) => {
        if (request.stage !== 'poses') return real.run(request, options)
        options?.onProgress?.({ step: 'rig', state: 'started' })
        return new Promise((resolve) => {
          options?.signal?.addEventListener('abort', () => resolve({ status: 'cancelled' }))
        })
      },
    }
    const { root, file, takes } = await chosenGuard(held)
    const view = (await takes.view(file, 'guard')) as MeshPageView
    expect(view.busy).toBe(true)
    expect(view.poses).toEqual({
      1: {
        state: 'making',
        parts: [
          { name: 'Giving it a skeleton', state: 'now' },
          { name: 'Taking the poses', state: 'todo' },
        ],
      },
    })
    expect(await takes.choosePoses(file, 'guard', { n: 1 })).toMatchObject({ ok: false })
    expect(await takes.cancelPoses(file, 'guard', { n: 1 })).toEqual({ ok: true })
    expect(await posesOf(takes, file)).toEqual({ 1: { state: 'none' } })
    expect(existsSync(join(root, FOLDER, 'rigged.glb'))).toBe(false)
  })

  it('are not started with something missing, and then not offered', async () => {
    const { file, takes } = await chosenGuard(undefined, false)
    expect(await posesOf(takes, file)).toEqual({ 1: { state: 'none' } })
    expect(await service(undefined, false).poses(file, 'guard', { n: 1 })).toMatchObject({
      ok: false,
    })
  })

  it('keep the one in the game while another is chosen and tried', async () => {
    const { root, file, takes } = await chosenGuard()
    await settled(takes, file, 'guard')
    await takes.choosePoses(file, 'guard', { n: 1 })
    await takes.make(file, 'guard', { stage: 'mesh', count: 1 })
    await settled(takes, file, 'guard')
    const game = readFileSync(join(root, GAME))
    await takes.choose(file, 'guard', { stage: 'mesh', n: 2 })
    expect(await chosenOf(takes, file)).toMatchObject({ n: 2, inGame: false, behind: { n: 1 } })
    expect(await posesOf(takes, file)).toEqual({ 1: { state: 'made' }, 2: { state: 'made' } })
    expect(readFileSync(join(root, GAME))).toEqual(game)
    // Un-choosing the one in the game leaves the new one chosen.
    await takes.unchoosePoses(file, 'guard')
    expect(await chosenOf(takes, file)).toMatchObject({ n: 2, inGame: false })
    expect(existsSync(join(root, GAME))).toBe(false)
  })

  it('put a missing file back, rigged, with Choose again on either tab', async () => {
    const { root, file, takes } = await chosenGuard()
    await settled(takes, file, 'guard')
    await takes.choosePoses(file, 'guard', { n: 1 })
    rmSync(join(root, GAME))
    await takes.choose(file, 'guard', { stage: 'mesh', n: 1 })
    expect(readFileSync(join(root, GAME), 'utf8')).toBe('rig')
  })

  it('put a mesh that is in the game without a skeleton in again with one', async () => {
    const { root, file } = repo()
    writeFileSync(join(root, LIST), JSON.stringify([{ ...guard, kind: 'prop' }]))
    const takes = service()
    await withPicture(takes, file, 'guard')
    await takes.make(file, 'guard', { stage: 'mesh', count: 1 })
    await settled(takes, file, 'guard')
    await takes.choose(file, 'guard', { stage: 'mesh', n: 1 })
    writeFileSync(join(root, LIST), JSON.stringify([guard]))
    expect(await chosenOf(takes, file)).not.toHaveProperty('skeleton')
    expect(await posesOf(takes, file)).toEqual({ 1: { state: 'none' } })
    await takes.poses(file, 'guard', { n: 1 })
    await settled(takes, file, 'guard')
    expect(await takes.choosePoses(file, 'guard', { n: 1 })).toEqual({ ok: true })
    expect(await chosenOf(takes, file)).toMatchObject({ inGame: true, skeleton: true })
  })
})

describe('turning a humanoid that faces the wrong way', () => {
  const BOARD = 'content-studio/cache/mesh-boards/guard.json'
  const ARMS = 'One of its arms could not be found. Both feet and both arms must show.'
  const FEET = 'One of its feet could not be found. Both feet and both arms must show.'

  /** Stand-in jobs: no skeleton for `refused` takes, and a turn held until let go or failed. */
  function turner({ refused = [1], reason = ARMS } = {}) {
    let open = Promise.resolve()
    let release = () => {}
    let failing: string | undefined
    const requests: MeshRequest[] = []
    const jobs: MeshJobs = {
      standIn: true,
      draw,
      async run(request, options) {
        requests.push(request)
        const n = Number(/-(\d+)$/.exec(request.folder)![1])
        if (request.stage === 'mesh' && request.from === 'clean') {
          options?.onProgress?.({ step: 'clean', state: 'started' })
          await Promise.race([
            open,
            new Promise((done) => options?.signal?.addEventListener('abort', done)),
          ])
          if (options?.signal?.aborted) {
            // A stopped job takes a moment to end, as Blender does.
            await Bun.sleep(50)
            return { status: 'cancelled' }
          }
          if (failing) return { status: 'failed', step: 'clean', reason: failing, files: {} }
        }
        return createFakeMeshJobs(
          request.stage === 'poses' && refused.includes(n) ? { noSkeleton: reason } : {},
        ).run(request, options)
      },
    }
    return {
      jobs,
      requests,
      hold() {
        open = new Promise((done) => (release = done))
      },
      let: () => release(),
      fail: (why: string | undefined) => (failing = why),
    }
  }

  /** A guard whose chosen mesh take 1 got no skeleton. */
  async function refusedGuard(options?: Parameters<typeof turner>[0]) {
    const { root, file } = repo()
    const job = turner(options)
    const takes = service(job.jobs)
    await withPicture(takes, file, 'guard')
    await takes.make(file, 'guard', { stage: 'mesh', count: 1 })
    await settled(takes, file, 'guard')
    await takes.choose(file, 'guard', { stage: 'mesh', n: 1 })
    await settled(takes, file, 'guard')
    return { root, file, takes, job }
  }

  const look = async (takes: MeshTakes, file: string) =>
    (await takes.view(file, 'guard')) as MeshPageView
  const chosen = (view: MeshPageView) => (view.chosen.ok ? view.chosen.mesh?.n : undefined)
  /** Waits until the job has been asked to turn, so that it is under way. */
  async function turning(takes: MeshTakes, file: string) {
    for (;;) {
      const view = await look(takes, file)
      if (view.turning?.state === 'turning') return view
      await Bun.sleep(2)
    }
  }

  it('says that an arm could not be found, and not for a foot', async () => {
    const arms = await refusedGuard()
    expect((await look(arms.takes, arms.file)).poses![1]).toEqual({
      state: 'failed',
      reason: ARMS,
      retry: false,
      arms: true,
    })
    const feet = await refusedGuard({ reason: FEET })
    expect((await look(feet.takes, feet.file)).poses![1]).not.toHaveProperty('arms')
  })

  it('makes a turned take of the same shape, chooses it and poses it', async () => {
    const { root, file, takes, job } = await refusedGuard()
    expect(await takes.turn(file, 'guard', { n: 1, facing: 'away' })).toEqual({ ok: true })
    const view = await settled(takes, file, 'guard')
    expect(chosen(view)).toBe(2)
    expect(view.poses![2]).toEqual({ state: 'made' })
    expect(view.turning).toBeUndefined()
    expect(view.mesh.takes.map((t) => t.n)).toEqual([1, 2])
    expect(view.mesh.takes[1]).toMatchObject({
      from: { how: 'adjust', take: 1 },
      made: { turned: true, height: 1.8 },
    })
    expect(job.requests.find((r) => r.stage === 'mesh' && r.from === 'clean')).toMatchObject({
      turn: 180,
    })
    expect(existsSync(join(root, 'web/meshes/guard.glb'))).toBe(false)
  })

  it('is one piece of work: turning, then the poses of the new take', async () => {
    const { file, takes, job } = await refusedGuard()
    job.hold()
    await takes.turn(file, 'guard', { n: 1, facing: 'left' })
    const view = await turning(takes, file)
    expect(view.turning).toMatchObject({ of: 1, n: 2, facing: 'left', state: 'turning' })
    expect(view.turning!.secondsLeft).toBeGreaterThan(0)
    expect(view.busy).toBe(true)
    expect(chosen(view)).toBe(1)
    job.let()
    // The first read that shows take 2 chosen already has its poses.
    for (;;) {
      const now = await look(takes, file)
      if (chosen(now) !== 2) {
        await Bun.sleep(1)
        continue
      }
      expect(['making', 'made']).toContain(now.poses![2]!.state)
      if (now.poses![2]!.state === 'making') {
        expect(now.poses![2]).toMatchObject({ turnedFrom: 1 })
      }
      break
    }
    await settled(takes, file, 'guard')
  })

  it('refuses a second turn of the take while one runs', async () => {
    const { file, takes, job } = await refusedGuard()
    job.hold()
    await takes.turn(file, 'guard', { n: 1, facing: 'left' })
    expect(await takes.turn(file, 'guard', { n: 1, facing: 'away' })).toEqual({
      ok: false,
      message: 'It is being turned already.',
    })
    job.let()
    await settled(takes, file, 'guard')
  })

  it('makes one turned take of two presses at once', async () => {
    const { file, takes } = await refusedGuard()
    const answers = await Promise.all([
      takes.turn(file, 'guard', { n: 1, facing: 'left' }),
      takes.turn(file, 'guard', { n: 1, facing: 'away' }),
    ])
    expect(answers.filter((answer) => answer!.ok)).toHaveLength(1)
    const view = await settled(takes, file, 'guard')
    expect(view.mesh.takes.map((t) => t.n)).toEqual([1, 2])
  })

  it('poses nothing of a turned take the board could not list', async () => {
    const { root, file, takes, job } = await refusedGuard()
    job.hold()
    await takes.turn(file, 'guard', { n: 1, facing: 'left' })
    await turning(takes, file)
    const boards = join(root, 'content-studio/cache/mesh-boards')
    chmodSync(boards, 0o500)
    job.let()
    const view = await settled(takes, file, 'guard')
    chmodSync(boards, 0o700)
    expect(view.turning).toMatchObject({ state: 'failed' })
    expect(job.requests.filter((r) => r.stage === 'poses')).toHaveLength(1)
  })

  it('waits behind other takes of the mesh', async () => {
    const { file, takes, job } = await refusedGuard()
    await takes.make(file, 'guard', { stage: 'mesh', count: 1 })
    job.hold()
    expect(await takes.turn(file, 'guard', { n: 1, facing: 'left' })).toEqual({ ok: true })
    const view = await turning(takes, file)
    expect(view.turning).toMatchObject({ of: 1 })
    job.let()
    await settled(takes, file, 'guard')
  })

  it('leaves the first take chosen when cancelled, with nothing made', async () => {
    const { root, file, takes, job } = await refusedGuard()
    job.hold()
    await takes.turn(file, 'guard', { n: 1, facing: 'left' })
    await turning(takes, file)
    const folder = join(root, 'content-studio/cache/mesh-takes/guard/mesh-2')
    expect(existsSync(folder)).toBe(true)
    await takes.cancel(file, 'guard', { stage: 'mesh', ns: [2] })
    const view = await settled(takes, file, 'guard')
    expect(view.turning).toBeUndefined()
    expect(chosen(view)).toBe(1)
    expect(view.poses![1]).toMatchObject({ state: 'failed', arms: true })
    expect(view.mesh.takes.map((t) => t.n)).toEqual([1])
    // The page is idle as soon as the take is cancelled; its folder goes once the job has ended.
    for (let i = 0; i < 500 && existsSync(folder); i++) await Bun.sleep(2)
    expect(existsSync(folder)).toBe(false)
  })

  it('does not take the choice from a mesh chosen meanwhile', async () => {
    const { root, file, takes, job } = await refusedGuard()
    await takes.make(file, 'guard', { stage: 'mesh', count: 1 })
    await settled(takes, file, 'guard')
    job.hold()
    await takes.turn(file, 'guard', { n: 1, facing: 'left' })
    await turning(takes, file)
    await takes.choose(file, 'guard', { stage: 'mesh', n: 2 })
    expect((await look(takes, file)).turning).toBeUndefined()
    job.let()
    const view = await settled(takes, file, 'guard')
    expect(chosen(view)).toBe(2)
    expect(view.mesh.takes.map((t) => t.n)).toEqual([1, 2, 3])
    expect(json(root, BOARD)).toHaveProperty('chosenMesh', 2 as never)
    expect(view.poses).not.toHaveProperty('3')
  })

  it('says why it could not be turned, and tries the same turn again', async () => {
    const { file, takes, job } = await refusedGuard()
    job.fail('Blender closed before it was done.')
    await takes.turn(file, 'guard', { n: 1, facing: 'right' })
    const view = await settled(takes, file, 'guard')
    expect(view.turning).toMatchObject({
      of: 1,
      n: 2,
      facing: 'right',
      state: 'failed',
      reason: 'Turning it stopped: Blender closed before it was done.',
    })
    expect(chosen(view)).toBe(1)
    job.fail(undefined)
    expect(await takes.retry(file, 'guard', { stage: 'mesh', n: 2 })).toEqual({ ok: true })
    const after = await settled(takes, file, 'guard')
    expect(chosen(after)).toBe(2)
    expect(job.requests.filter((r) => r.stage === 'mesh').at(-1)).toMatchObject({ turn: 270 })
  })

  it('is timed as cleaning that paints the mesh again, and the views', async () => {
    const { file, takes, job } = await refusedGuard()
    job.hold()
    await takes.turn(file, 'guard', { n: 1, facing: 'left' })
    const view = await turning(takes, file)
    const painted = STARTING_SECONDS['mesh-clean-painted'] + STARTING_SECONDS['mesh-views']
    expect(Math.round(view.turning!.secondsLeft)).toBe(painted)
    job.let()
    await settled(takes, file, 'guard')
  })

  it('turns only the chosen take', async () => {
    const { file, takes } = await refusedGuard()
    await takes.make(file, 'guard', { stage: 'mesh', count: 1 })
    await settled(takes, file, 'guard')
    expect(await takes.turn(file, 'guard', { n: 2, facing: 'away' })).toEqual({
      ok: false,
      message: 'Only the chosen mesh take can be turned.',
    })
    expect((await look(takes, file)).mesh.takes.map((t) => t.n)).toEqual([1, 2])
  })

  it('turns over a mesh in the game, which stays there', async () => {
    const { root, file, takes } = await refusedGuard({ refused: [2] })
    await takes.choosePoses(file, 'guard', { n: 1 })
    await takes.make(file, 'guard', { stage: 'mesh', count: 1 })
    await settled(takes, file, 'guard')
    await takes.choose(file, 'guard', { stage: 'mesh', n: 2 })
    await settled(takes, file, 'guard')
    await takes.turn(file, 'guard', { n: 2, facing: 'away' })
    const view = await settled(takes, file, 'guard')
    expect(chosen(view)).toBe(3)
    expect(view.chosen.ok && view.chosen.mesh!.behind?.n).toBe(1)
    expect(existsSync(join(root, 'web/meshes/guard.glb'))).toBe(true)
  })

  it('turns only a take that is there, of a humanoid', async () => {
    const { file, takes } = await refusedGuard()
    expect(await takes.turn(file, 'guard', { n: 9, facing: 'away' })).toMatchObject({ ok: false })
    expect(await takes.turn(file, 'oak-chest', { n: 1, facing: 'away' })).toMatchObject({
      ok: false,
    })
    expect(await takes.turn(file, 'nothing', { n: 1, facing: 'away' })).toBeNull()
  })
})

describe('takes drawn in the light of before', () => {
  const work = (root: string, id: string, n: number, name: string) =>
    join(root, `content-studio/cache/mesh-takes/${id}/mesh-${n}/work/${name}`)
  const NAMES = [
    ['sheet_clean_2.png', 'sheet_clean.png'],
    ['sheet_mesh_2.png', 'sheet_mesh.png'],
    ['sheet_poses_6.png', 'sheet_poses_5.png'],
  ] as const

  /** Names a take's sheets as they were before the daylight. */
  function asOld(root: string, n: number, id = 'oak-chest') {
    for (const [now, before] of NAMES) {
      const file = work(root, id, n, now)
      if (existsSync(file)) renameSync(file, work(root, id, n, before))
    }
  }

  /**
   * Stand-in jobs that note each drawing, and hold it until `next` is called when `held`, or fail
   * it while its take is in `failing`.
   */
  function drawing({ held = false } = {}) {
    const drawn: string[] = []
    const failing = new Set<number>()
    const waiting: (() => void)[] = []
    const fake = createFakeMeshJobs()
    let last = 0
    const jobs: MeshJobs = {
      run: fake.run,
      async draw(kind, source, target, signal) {
        // The poses of a skeleton just drawn are taken from a scratch file, of the take before.
        const n: number = Number(/mesh-(\d+)/.exec(source)?.[1] ?? last)
        last = n
        drawn.push(`${kind} ${n} ${basename(source)}`)
        if (held) await new Promise<void>((resolve) => void waiting.push(resolve))
        if (failing.has(n)) return { ok: false, reason: 'It broke.' }
        return fake.draw(kind, source, target, signal)
      },
    }
    const next = async () => {
      while (!waiting.length) await Bun.sleep(2)
      waiting.shift()!()
    }
    return { jobs, drawn, failing, next }
  }

  /** A chest with `count` mesh takes, all as they were before. */
  async function oldTakes(jobs: MeshJobs, count = 3) {
    const { file, root } = repo()
    const takes = service(jobs)
    await withPicture(takes, file)
    await takes.make(file, 'oak-chest', { stage: 'mesh', count })
    await settled(takes, file)
    for (let n = 1; n <= count; n++) asOld(root, n)
    return { file, root, takes }
  }

  async function over(takes: MeshTakes, file: string, id = 'oak-chest') {
    for (;;) {
      const view = await settled(takes, file, id)
      if (!view.redraw?.drawing) return view
      await Bun.sleep(2)
    }
  }

  const old = (view: MeshPageView) => view.mesh.takes.filter((t) => t.old).map((t) => t.n)
  const ask = { first: [], retry: true }

  it('are shown as they are until asked to be drawn again', async () => {
    const { jobs, drawn } = drawing()
    const { file, takes } = await oldTakes(jobs, 1)
    const view = await settled(takes, file)
    expect(old(view)).toEqual([1])
    expect(view.redraw).toBeUndefined()
    expect(await takes.takeFile(file, 'oak-chest', 'mesh', 1)).toEndWith('sheet_clean.png')
    expect(await takes.modelFile(file, 'oak-chest', 1)).toEndWith('clean.glb')
    expect(drawn).toEqual([])
  })

  it('are drawn once each, the chosen first and then the newest', async () => {
    const { jobs, drawn, next } = drawing({ held: true })
    const { file, takes } = await oldTakes(jobs)
    await takes.choose(file, 'oak-chest', { stage: 'mesh', n: 2 })
    expect(await takes.redraw(file, 'oak-chest', ask)).toEqual({ ok: true })
    expect((await settled(takes, file)).redraw).toEqual({ drawing: true, failed: [] })
    await next()
    await next()
    await next()
    const view = await over(takes, file)
    expect(drawn).toEqual(['views 2 clean.glb', 'views 3 clean.glb', 'views 1 clean.glb'])
    expect(old(view)).toEqual([])
    expect(view.redraw).toBeUndefined()
    expect(await takes.takeFile(file, 'oak-chest', 'mesh', 1)).toEndWith('sheet_clean_2.png')
    await takes.redraw(file, 'oak-chest', ask)
    expect((await over(takes, file)).redraw).toBeUndefined()
    expect(drawn).toHaveLength(3)
  })

  it('put the take looked at before the ones still waiting', async () => {
    const { jobs, drawn, next } = drawing({ held: true })
    const { file, takes } = await oldTakes(jobs)
    await takes.redraw(file, 'oak-chest', ask)
    while (!drawn.length) await Bun.sleep(2)
    await takes.redraw(file, 'oak-chest', { first: [1], retry: false })
    await next()
    await next()
    await next()
    await over(takes, file)
    expect(drawn.map((d) => d.split(' ')[1])).toEqual(['3', '1', '2'])
  })

  it('keep their old views when they cannot be drawn, until asked to try again', async () => {
    const { jobs, drawn, failing } = drawing()
    const { file, takes } = await oldTakes(jobs, 2)
    failing.add(1)
    await takes.redraw(file, 'oak-chest', ask)
    const view = await over(takes, file)
    expect(view.redraw).toEqual({ drawing: false, failed: [1] })
    expect(old(view)).toEqual([1])
    await takes.redraw(file, 'oak-chest', { first: [1], retry: false })
    await over(takes, file)
    expect(drawn).toHaveLength(2)
    failing.clear()
    await takes.redraw(file, 'oak-chest', ask)
    expect((await over(takes, file)).redraw).toBeUndefined()
    expect(drawn).toHaveLength(3)
  })

  it('leave nothing behind when dropped while being drawn', async () => {
    const { jobs, drawn, next } = drawing({ held: true })
    const { file, root, takes } = await oldTakes(jobs, 1)
    await takes.redraw(file, 'oak-chest', ask)
    while (!drawn.length) await Bun.sleep(2)
    await takes.drop(file, 'oak-chest', { stage: 'mesh', n: 1 })
    await next()
    expect((await over(takes, file)).redraw).toBeUndefined()
    await Bun.sleep(20)
    expect(existsSync(join(root, 'content-studio/cache/mesh-takes/oak-chest/mesh-1'))).toBe(false)
  })

  it('of a refused mesh are drawn from the uncoloured one', async () => {
    const { jobs, drawn } = drawing()
    const refusing = createFakeMeshJobs({ refuse: 'It does not line up.' })
    const { file, takes } = await oldTakes({ run: refusing.run, draw: jobs.draw }, 1)
    await takes.redraw(file, 'oak-chest', ask)
    await over(takes, file)
    expect(drawn).toEqual(['views 1 mesh.glb'])
  })

  it('are not drawn when they are not on this computer', async () => {
    const { jobs, drawn } = drawing()
    const { file, root, takes } = await oldTakes(jobs, 1)
    rmSync(join(root, 'content-studio/cache/mesh-takes'), { recursive: true })
    await takes.redraw(file, 'oak-chest', ask)
    const view = await over(takes, file)
    expect(view.redraw).toBeUndefined()
    expect(old(view)).toEqual([])
    expect(drawn).toEqual([])
  })

  it('draw a humanoid’s poses too, which can be chosen meanwhile', async () => {
    const { jobs, drawn } = drawing()
    const { file, root } = repo()
    const takes = service(jobs)
    await withPicture(takes, file, 'guard')
    await takes.make(file, 'guard', { stage: 'mesh', count: 1 })
    await settled(takes, file, 'guard')
    await takes.choose(file, 'guard', { stage: 'mesh', n: 1 })
    while ((await settled(takes, file, 'guard')).poses?.[1]?.state !== 'made') await Bun.sleep(2)
    asOld(root, 1, 'guard')
    const before = await settled(takes, file, 'guard')
    expect(before.mesh.takes[0]).toMatchObject({ old: true, oldPoses: true })
    expect(before.poses).toEqual({ 1: { state: 'made' } })
    expect(await takes.posesFile(file, 'guard', 1)).toEndWith('sheet_poses_5.png')
    expect(await takes.choosePoses(file, 'guard', { n: 1 })).toEqual({ ok: true })
    await takes.redraw(file, 'guard', ask)
    const view = await over(takes, file, 'guard')
    expect(drawn).toEqual(['views 1 clean.glb', 'held-rig 1 clean.glb', 'poses 1 rigged.glb'])
    expect(view.mesh.takes[0]).not.toHaveProperty('oldPoses')
    expect(await takes.posesFile(file, 'guard', 1)).toEndWith('sheet_poses_6.png')
  })

  /**
   * A guard with its poses drawn as before, and with `chosen` in the game as the studio rigged it
   * then. `trousers` gives its mesh legs that show.
   */
  async function oldGuard(jobs: MeshJobs, { chosen = true, trousers = false } = {}) {
    const { file, root } = repo()
    const takes = service(jobs)
    await withPicture(takes, file, 'guard')
    await takes.make(file, 'guard', { stage: 'mesh', count: 1 })
    await settled(takes, file, 'guard')
    await takes.choose(file, 'guard', { stage: 'mesh', n: 1 })
    while ((await settled(takes, file, 'guard')).poses?.[1]?.state !== 'made') await Bun.sleep(2)
    // Not a mesh with anything at its shins: one whose legs show.
    if (trousers) writeFileSync(work(root, 'guard', 1, 'clean.glb'), 'legs that show')
    asOld(root, 1, 'guard')
    if (chosen) await takes.choosePoses(file, 'guard', { n: 1 })
    return { file, root, takes }
  }

  const chosenOf = (view: MeshPageView) => (view.chosen.ok ? view.chosen.mesh : null)
  const game = (root: string) => readFileSync(join(root, GUARD_GAME))

  it('say a robe in the game moves the old way until it is chosen again', async () => {
    const { jobs, drawn } = drawing()
    const { file, root, takes } = await oldGuard(jobs)
    // Before anything is drawn again, which the list goes by.
    expect(chosenOf(await settled(takes, file, 'guard'))).toMatchObject({ movesOld: true })
    const written = game(root)
    await takes.redraw(file, 'guard', ask)
    const view = await over(takes, file, 'guard')
    expect(drawn).toEqual(['views 1 clean.glb', 'held-rig 1 clean.glb', 'poses 1 rigged.glb'])
    expect(view.mesh.takes[0]).toMatchObject({ longClothes: true })
    expect(chosenOf(view)).toMatchObject({ inGame: true, movesOld: true })
    expect(game(root)).toEqual(written)
    expect(await takes.choosePoses(file, 'guard', { n: 1 })).toEqual({ ok: true })
    const after = await settled(takes, file, 'guard')
    expect(chosenOf(after)).not.toHaveProperty('movesOld')
    expect(json(root, LOCK)['guard']).toMatchObject({ mesh: { longClothes: true } })
    expect(game(root)).not.toEqual(written)
  })

  it('keep a robe’s old skeleton when its poses cannot be drawn with the new one', async () => {
    const { jobs } = drawing()
    const { file, root, takes } = await oldGuard(
      {
        run: jobs.run,
        draw: (kind, ...rest) =>
          kind === 'poses'
            ? Promise.resolve({ ok: false, reason: 'It broke.' })
            : jobs.draw(kind, ...rest),
      },
      { chosen: false },
    )
    const rigged = () => readFileSync(work(root, 'guard', 1, 'rigged.glb'), 'utf8')
    const before = rigged()
    await takes.redraw(file, 'guard', ask)
    expect((await over(takes, file, 'guard')).redraw).toEqual({ drawing: false, failed: [1] })
    expect(rigged()).toBe(before)
  })

  it('leave legs that show as they were, drawn with their side', async () => {
    const { jobs, drawn } = drawing()
    const { file, root, takes } = await oldGuard(jobs, { trousers: true })
    await takes.redraw(file, 'guard', ask)
    const view = await over(takes, file, 'guard')
    expect(drawn).toEqual(['views 1 clean.glb', 'poses 1 rigged.glb'])
    expect(view.mesh.takes[0]).not.toHaveProperty('longClothes')
    expect(chosenOf(view)).not.toHaveProperty('movesOld')
    expect(json(root, LOCK)['guard']).not.toHaveProperty('mesh.longClothes')
  })

  it('say nothing of a robe whose take is not on this computer', async () => {
    const { jobs } = drawing()
    const { file, root, takes } = await oldGuard(jobs)
    rmSync(join(root, 'content-studio/cache/mesh-takes'), { recursive: true })
    expect(chosenOf(await settled(takes, file, 'guard'))).not.toHaveProperty('movesOld')
  })

  it('say it of the robe in the game while a new take is chosen', async () => {
    const { jobs } = drawing()
    const { file, takes } = await oldGuard(jobs)
    await takes.make(file, 'guard', { stage: 'mesh', count: 1 })
    await settled(takes, file, 'guard')
    await takes.choose(file, 'guard', { stage: 'mesh', n: 2 })
    const mesh = chosenOf(await settled(takes, file, 'guard'))!
    expect(mesh).toMatchObject({ n: 2, inGame: false, behind: { n: 1, movesOld: true } })
    expect(mesh).not.toHaveProperty('movesOld')
  })
})

describe('the clothes of a humanoid', () => {
  it('are told to its skeleton when they hide its legs', async () => {
    const asked: (boolean | undefined)[] = []
    const fake = createFakeMeshJobs()
    const { file } = repo()
    const takes = service({
      draw: fake.draw,
      run: (request, options) => {
        if (request.stage === 'poses') asked.push(request.longClothes)
        return fake.run(request, options)
      },
    })
    await withPicture(takes, file, 'guard')
    await takes.make(file, 'guard', { stage: 'mesh', count: 1 })
    await settled(takes, file, 'guard')
    await takes.choose(file, 'guard', { stage: 'mesh', n: 1 })
    while ((await settled(takes, file, 'guard')).poses?.[1]?.state !== 'made') await Bun.sleep(2)
    // The stand-in's box has nothing but cloth at its shins.
    expect(asked).toEqual([true])
  })
})

describe('the time told for cleaning a mesh', () => {
  /** What the clean step of a take of `id` is told to take. */
  const view = async (takes: MeshTakes, file: string, id: string) =>
    (await takes.view(file, id)) as MeshPageView

  it('is long for a mesh that is painted and short for one that is not', async () => {
    const { file } = repo()
    const takes = service()
    const prop = await view(takes, file, 'oak-chest')
    const humanoid = await view(takes, file, 'guard')
    // The other steps are told alike; painting a humanoid draws its sides (47 s against a few).
    expect(humanoid.mesh.secondsPerTake - prop.mesh.secondsPerTake).toBe(42)
    expect(humanoid.secondsPerAdjust.picture - prop.secondsPerAdjust.picture).toBe(42)
    expect(humanoid.secondsPerAdjust.own).toBe(prop.secondsPerAdjust.own)
    expect(prop.secondsPerAdjust.picture).toBe(prop.secondsPerAdjust.own)

    await takes.settings(file, 'guard', {
      height: null,
      detail: 'normal',
      texture: 512,
      colour: 'own',
    })
    const own = await view(takes, file, 'guard')
    expect(own.mesh.secondsPerTake).toBe(prop.mesh.secondsPerTake)
  })

  it('counts the time left by the colour the take is made in, not the one set now', async () => {
    const { file } = repo()
    await withPicture(service(), file, 'guard')
    const fake = createFakeMeshJobs()
    const held = Promise.withResolvers<void>()
    const takes = service({
      standIn: true,
      draw,
      run: async (request, options) => {
        await held.promise
        return fake.run(request, options)
      },
    })
    await takes.make(file, 'guard', { stage: 'mesh', count: 1 })
    await takes.settings(file, 'guard', {
      height: null,
      detail: 'normal',
      texture: 512,
      colour: 'own',
    })
    const { mesh } = await view(takes, file, 'guard')
    expect(mesh.making!.secondsLeft - mesh.secondsPerTake).toBe(42)
    held.resolve()
    await settled(takes, file, 'guard')
  })

  it('keeps how long painted and unpainted meshes took apart', async () => {
    const { file, root } = repo()
    const fake = createFakeMeshJobs()
    const takes = service({
      standIn: false,
      draw,
      run: (request, options) =>
        fake.run(request, {
          ...options,
          onProgress: (progress) =>
            options?.onProgress?.(
              progress.state === 'done'
                ? { ...progress, seconds: request.kind === 'prop' ? 4 : 47 }
                : progress,
            ),
        }),
    })
    for (const id of ['oak-chest', 'guard']) {
      await withPicture(takes, file, id)
      await takes.make(file, id, { stage: 'mesh', count: 1 })
      await settled(takes, file, id)
    }
    const times = () => json(root, 'content-studio/cache/take-times.json')
    while (!times()['mesh-clean-painted']) await Bun.sleep(2)
    expect(times()).toMatchObject({ 'mesh-clean': [4], 'mesh-clean-painted': [47] })
  })

  it('does not time a cleaning that painted nothing as a painted one', async () => {
    const { file, root } = repo()
    const fake = createFakeMeshJobs({ unpainted: 'all' })
    const takes = service({
      standIn: false,
      draw,
      run: (request, options) =>
        fake.run(request, {
          ...options,
          // The stand-in's steps take no time, and no time is not recorded.
          onProgress: (progress) =>
            options?.onProgress?.(
              progress.state === 'done' ? { ...progress, seconds: 8 } : progress,
            ),
        }),
    })
    await withPicture(takes, file, 'guard')
    await takes.make(file, 'guard', { stage: 'mesh', count: 1 })
    await settled(takes, file, 'guard')
    const times = () => json(root, 'content-studio/cache/take-times.json')
    // The views are timed after the clean step, so its time would be there by now.
    while (!times()['mesh-views']) await Bun.sleep(2)
    expect(times()).not.toHaveProperty('mesh-clean-painted')
  })
})

describe('what a take says of its painting (as-je59)', () => {
  it('keeps what the painter reports on the take, and it is the same after a reload', async () => {
    const { takes, file } = await withMesh(createFakeMeshJobs({ unpainted: ['left', 'back'] }))
    expect(made(await settled(takes, file), 1)!.unpainted).toEqual(['left', 'back'])
    expect(made(await settled(service(), file), 1)!.unpainted).toEqual(['left', 'back'])
  })

  it('keeps that nothing was painted', async () => {
    const { takes, file } = await withMesh(createFakeMeshJobs({ unpainted: 'all' }))
    expect(made(await settled(takes, file), 1)!.unpainted).toBe('all')
  })

  it('says nothing of a take painted all round, or with no report', async () => {
    for (const unpainted of [[], undefined]) {
      const { takes, file } = await withMesh(createFakeMeshJobs({ unpainted }))
      expect(made(await settled(takes, file), 1)).not.toHaveProperty('unpainted')
    }
  })

  it('says nothing of a report it cannot read', async () => {
    const { takes, file } = await withMesh(createFakeMeshJobs({ unpainted: 'nonsense' as never }))
    expect(made(await settled(takes, file), 1)).not.toHaveProperty('unpainted')
  })

  it('says nothing of a take that does not match its picture', async () => {
    const jobs = createFakeMeshJobs({ refuse: 'It does not line up.', unpainted: 'all' })
    const { takes, file } = await withMesh(jobs)
    expect(made(await settled(takes, file), 1)).not.toHaveProperty('unpainted')
  })

  it('has an adjusted take say what happened in its own making', async () => {
    let report: 'all' | [] = 'all'
    const jobs: MeshJobs = {
      standIn: true,
      draw,
      run: (request, options) => createFakeMeshJobs({ unpainted: report }).run(request, options),
    }
    const { takes, file } = await withMesh(jobs)
    report = []
    await adjust(takes, file, 1)
    const view = await settled(takes, file)
    expect(made(view, 1)!.unpainted).toBe('all')
    expect(made(view, 2)).not.toHaveProperty('unpainted')
  })
})
