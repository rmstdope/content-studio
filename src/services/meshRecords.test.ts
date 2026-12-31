import { describe, expect, it, spyOn } from 'bun:test'
import { chmodSync, existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tempRepo } from '../../test/helpers'
import type { MeshLockEntry, MeshManifestEntry } from '../core/meshes'
import type { Problem, MeshesConfig } from '../core/project'
import * as files from './files'
import {
  readMeshList,
  readMeshRecords,
  writeMeshRecords,
  type MeshRecord,
  type MeshRecordChange,
} from './meshRecords'

const meshes: MeshesConfig = {
  from: { shared: 'tts/meshes.json' },
  clips: 'web/meshes',
  manifest: 'web/meshes/manifest.json',
}
const LOCK = 'content-studio/meshes/lock.json'

const sha = 'a'.repeat(64)
const picture: NonNullable<MeshLockEntry['picture']> = {
  take: 1,
  seed: 7,
  words: 'An oak chest',
  gameWords: 'An oak chest',
  kind: 'prop',
  prompt: 'An oak chest on white',
  models: [{ name: 'FLUX.2 klein', licence: 'Apache-2.0' }],
  sha,
  at: '2026-11-04T09:56:41.790Z',
}
const mesh: NonNullable<MeshLockEntry['mesh']> = {
  take: 2,
  seed: 8,
  picture: { take: 1, sha },
  words: 'An oak chest',
  gameWords: 'An oak chest',
  kind: 'prop',
  height: 0.6,
  models: [{ name: 'TRELLIS.2', licence: 'MIT' }],
  sha,
  at: '2026-11-04T10:00:00.000Z',
}
const listed: MeshManifestEntry = { file: 'oak-chest.glb', kind: 'prop', height: 0.6 }

const read = (root: string, path: string) => readFileSync(join(root, path), 'utf8')
const change = (root: string, id: string, next: MeshRecordChange) =>
  writeMeshRecords({ root, meshes, id, change: () => next })

describe('reading the game’s mesh list', () => {
  it('reads it', async () => {
    const chest = { id: 'oak-chest', text: 'An oak chest', kind: 'prop', height: 0.6 }
    const root = tempRepo({ 'tts/meshes.json': [chest] })
    const list = await readMeshList(root, meshes.from.shared)
    expect(list.status === 'ok' && list.meshes).toEqual([chest] as never)
  })

  it('says a list the game has not written is missing, and a broken one why', async () => {
    const root = tempRepo({ 'tts/broken.json': '[' })
    expect(await readMeshList(root, meshes.from.shared)).toEqual({ status: 'missing' })
    const broken = await readMeshList(root, 'tts/broken.json')
    expect(broken.status === 'invalid' && broken.problems[0]!.file).toBe('tts/broken.json')
  })
})

describe('the meshes manifest and lock', () => {
  it('writes both, a lock entry on a line and both in id order', async () => {
    const root = tempRepo({})
    await change(root, 'oak-chest', { lock: { picture, mesh }, manifest: listed })
    await change(root, 'door', {
      lock: { picture, mesh },
      manifest: { ...listed, file: 'door.glb' },
    })
    const lock = read(root, LOCK)
    expect(lock.split('\n').map((line) => line.slice(0, 7))).toEqual([
      '{',
      ' "door"',
      ' "oak-c',
      '}',
      '',
    ])
    expect(Object.keys(JSON.parse(read(root, meshes.manifest)) as object)).toEqual([
      'door',
      'oak-chest',
    ])
    expect(await readMeshRecords(root, meshes, [])).toEqual({
      lock: { door: { picture, mesh }, 'oak-chest': { picture, mesh } },
      manifest: { door: { ...listed, file: 'door.glb' }, 'oak-chest': listed },
    })
  })

  it('hands the change what the mesh has now, and takes an entry out', async () => {
    const root = tempRepo({})
    await change(root, 'oak-chest', { lock: { picture, mesh }, manifest: listed })
    let was: MeshRecord | undefined
    const result = await writeMeshRecords({
      root,
      meshes,
      id: 'oak-chest',
      change: (now) => {
        was = now
        return { lock: { picture } }
      },
    })
    expect(result).toEqual({ ok: true })
    expect(was).toEqual({ lock: { picture, mesh }, manifest: listed })
    expect(JSON.parse(read(root, meshes.manifest))).toEqual({})
    expect(JSON.parse(read(root, LOCK))).toEqual({ 'oak-chest': { picture } })
  })

  it('writes each entry’s fields in one order, however they are given', async () => {
    const root = tempRepo({})
    const { take, ...rest } = picture
    await change(root, 'oak-chest', { lock: { picture: { ...rest, take } } })
    expect(read(root, LOCK)).toStartWith('{\n "oak-chest": {"picture":{"take":1,"seed":7,')
  })

  it('puts back the second file of a change when the lock cannot be written', async () => {
    const root = tempRepo({ 'content-studio/meshes/pictures/oak-chest.png': 'before' })
    const png = 'content-studio/meshes/pictures/oak-chest.png'
    const real = files.writeOrRefuse
    const spy = spyOn(files, 'writeOrRefuse').mockImplementation(async (...args) => {
      if (args[1] === LOCK) throw new files.WriteRefused(args[1], 'the disk is full', null)
      return real(...args)
    })
    try {
      const result = await change(root, 'oak-chest', {
        lock: { picture },
        also: { path: png, bytes: new TextEncoder().encode('after') },
      })
      expect(result.ok).toBe(false)
      expect(read(root, png)).toBe('before')
    } finally {
      spy.mockRestore()
    }
  })

  it('says the game’s files changed when the manifest cannot be put back', async () => {
    const root = tempRepo({ [LOCK]: {}, [meshes.manifest]: {} })
    const real = files.writeOrRefuse
    let writes = 0
    const spy = spyOn(files, 'writeOrRefuse').mockImplementation(async (...args) => {
      // The manifest goes in; the lock is refused, and then so is the put-back.
      if (writes++ === 0) return real(...args)
      throw new files.WriteRefused(args[1], 'the disk is full', null)
    })
    try {
      expect(await change(root, 'oak-chest', { lock: { mesh }, manifest: listed })).toEqual({
        ok: false,
        message: `${LOCK} could not be written: the disk is full, and the game’s files could not be put back.`,
        gameChanged: true,
      })
    } finally {
      spy.mockRestore()
    }
  })

  it('writes no manifest for a picture alone', async () => {
    const root = tempRepo({})
    await change(root, 'oak-chest', { lock: { picture } })
    expect(existsSync(join(root, meshes.manifest))).toBe(false)
  })

  it.each([LOCK, meshes.manifest])('writes nothing while %s cannot be read', async (broken) => {
    const root = tempRepo({ [broken]: '{ nonsense' })
    const result = await change(root, 'oak-chest', { lock: { mesh }, manifest: listed })
    expect(result).toEqual({
      ok: false,
      message: `the meshes ${broken === LOCK ? 'lock' : 'manifest'} could not be read`,
    })
    expect(read(root, broken)).toBe('{ nonsense')
    expect(existsSync(join(root, broken === LOCK ? meshes.manifest : LOCK))).toBe(false)
    const problems: Problem[] = []
    expect(await readMeshRecords(root, meshes, problems)).toBeNull()
    expect(problems.map((problem) => problem.file)).toEqual([broken])
  })

  it.skipIf(process.getuid?.() === 0)(
    'puts the manifest back when the lock cannot be written',
    async () => {
      const root = tempRepo({ [LOCK]: {} })
      await change(root, 'oak-chest', { lock: { mesh }, manifest: listed })
      const manifestWas = read(root, meshes.manifest)
      chmodSync(join(root, 'content-studio/meshes'), 0o500)
      try {
        const refused = change(root, 'oak-chest', {
          lock: { mesh: { ...mesh, take: 3 } },
          manifest: { ...listed, height: 2 },
        })
        expect(await refused).toMatchObject({
          ok: false,
          message: `${LOCK} could not be written: permission denied.`,
        })
        expect(read(root, meshes.manifest)).toBe(manifestWas)
      } finally {
        chmodSync(join(root, 'content-studio/meshes'), 0o700)
      }
    },
  )

  it.skipIf(process.getuid?.() === 0)(
    'leaves no manifest behind when there was none and the lock cannot be written',
    async () => {
      const root = tempRepo({ [LOCK]: {} })
      chmodSync(join(root, 'content-studio/meshes'), 0o500)
      try {
        const refused = change(root, 'oak-chest', { lock: { mesh }, manifest: listed })
        expect(await refused).toMatchObject({
          ok: false,
          message: `${LOCK} could not be written: permission denied.`,
        })
        expect(existsSync(join(root, meshes.manifest))).toBe(false)
      } finally {
        chmodSync(join(root, 'content-studio/meshes'), 0o700)
      }
    },
  )
})

describe('the file that goes with a record', () => {
  const file = `${meshes.clips}/oak-chest.glb`
  const commit = (root: string, bytes: Uint8Array | null, next: MeshRecord) =>
    writeMeshRecords({
      root,
      meshes,
      id: 'oak-chest',
      file: { path: file, bytes },
      change: () => next,
    })
  const bytes = new TextEncoder().encode('new mesh')

  it('is written with the records, and leaves no hidden file behind', async () => {
    const root = tempRepo({})
    expect(await commit(root, bytes, { lock: { picture, mesh }, manifest: listed })).toEqual({
      ok: true,
    })
    expect(read(root, file)).toBe('new mesh')
    expect(readdirSync(join(root, meshes.clips)).sort()).toEqual(['manifest.json', 'oak-chest.glb'])
  })

  it('is removed with no bytes', async () => {
    const root = tempRepo({ [file]: 'old mesh' })
    await commit(root, null, {})
    expect(existsSync(join(root, file))).toBe(false)
  })

  it('is put back when the lock cannot be written', async () => {
    const root = tempRepo({ [file]: 'old mesh', [LOCK]: '{}\n' })
    const spy = spyOn(console, 'error').mockImplementation(() => {})
    chmodSync(join(root, 'content-studio/meshes'), 0o500)
    try {
      const result = await commit(root, bytes, { lock: { picture, mesh }, manifest: listed })
      expect(result.ok).toBe(false)
      expect(read(root, file)).toBe('old mesh')
      expect(existsSync(join(root, meshes.manifest))).toBe(false)
    } finally {
      chmodSync(join(root, 'content-studio/meshes'), 0o700)
      spy.mockRestore()
    }
  })
})
