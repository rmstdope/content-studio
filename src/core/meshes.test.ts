import { describe, expect, it } from 'bun:test'
import { MeshLockSchema, MeshManifestSchema, readMeshEntries } from './meshes'

const LIST = 'tts/meshes.json'
const chest = { id: 'oak-chest', text: 'An oak chest with iron bands', kind: 'prop', height: 0.6 }

const read = (json: unknown) => {
  const result = readMeshEntries(json, LIST)
  if (!result.ok) throw new Error('expected a list')
  return result
}

describe('the game’s mesh list', () => {
  it('reads each mesh’s id, words, kind and height', () => {
    const troll = { id: 'troll', title: 'Troll', text: 'A troll', kind: 'creature', height: 2.4 }
    const guard = { id: 'guard', text: 'A guard', kind: 'humanoid', height: 1.8 }
    const list = read([chest, troll, guard])
    expect(list.meshes).toEqual([chest, troll, guard] as typeof list.meshes)
    expect(list.problems).toEqual([])
    expect(list.unreadable).toBe(0)
  })

  it('leaves out a mesh with a problem and says where it is', () => {
    const list = read([
      chest,
      { ...chest, id: 'door', kind: 'building' },
      { ...chest, id: 'lamp', height: 0 },
      { ...chest, id: 'Bad Id' },
    ])
    expect(list.meshes.map((m) => m.id)).toEqual(['oak-chest'])
    expect(list.problems.map((p) => p.path)).toEqual(['[1].kind', '[2].height', '[3].id'])
    expect(list.problems.every((p) => p.file === LIST)).toBe(true)
    expect(list.unreadable).toBe(3)
    expect(list.seenIds.has('door')).toBe(true)
  })

  it('leaves out both meshes that share an id', () => {
    const list = read([chest, chest])
    expect(list.meshes).toEqual([])
    expect(list.problems).toEqual([
      { file: LIST, path: '[0].id', message: '"oak-chest" is used twice' },
      { file: LIST, path: '[1].id', message: '"oak-chest" is used twice' },
    ])
  })

  it('refuses a file that is not a list', () => {
    expect(readMeshEntries({}, LIST)).toEqual({
      ok: false,
      problems: [{ file: LIST, path: '', message: 'expected a list of meshes' }],
    })
  })
})

const sha = 'a'.repeat(64)
const models = [{ name: 'FLUX.2 klein', licence: 'Apache-2.0' }]
const picture = {
  take: 2,
  seed: 7,
  words: 'An oak chest',
  gameWords: 'A chest',
  kind: 'prop',
  prompt: 'An oak chest, whole, from the front, on plain white',
  models,
  sha,
  at: '2026-11-04T09:56:41.790Z',
}
const mesh = {
  take: 3,
  seed: 11,
  picture: { take: 2, sha },
  words: 'An oak chest',
  gameWords: 'A chest',
  kind: 'prop',
  height: 0.6,
  models,
  sha,
  at: '2026-11-04T10:00:00.000Z',
}

describe('the meshes lock', () => {
  it('keeps the chosen picture and the mesh in the game, either without the other', () => {
    const lock = { 'oak-chest': { picture, mesh }, door: { picture }, lamp: { mesh } }
    expect(MeshLockSchema.parse(lock)).toEqual(lock as never)
  })

  it('refuses an entry with neither', () => {
    expect(MeshLockSchema.safeParse({ door: {} }).success).toBe(false)
  })

  it('refuses a checksum that is not a SHA-256', () => {
    expect(MeshLockSchema.safeParse({ door: { picture: { ...picture, sha: 'x' } } }).success).toBe(
      false,
    )
  })
})

describe('the meshes manifest', () => {
  it('names each chosen mesh’s file, kind and height', () => {
    const manifest = { 'oak-chest': { file: 'oak-chest.glb', kind: 'prop', height: 0.6 } }
    expect(MeshManifestSchema.parse(manifest)).toEqual(manifest as never)
  })

  it('refuses a kind the studio does not know', () => {
    const bad = { door: { file: 'door.glb', kind: 'building', height: 2 } }
    expect(MeshManifestSchema.safeParse(bad).success).toBe(false)
  })
})
