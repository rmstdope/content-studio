import { describe, expect, it } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { MESH_KINDS } from './meshes'
import {
  FACING_TURN,
  MESH_DETAILS,
  MESH_TEXTURES,
  hasTexture,
  meshSettings,
  meshTriangles,
  parseHeight,
  startDetail,
  usualSettings,
} from './meshSettings'

describe('parseHeight', () => {
  it('understands a point or a comma, with or without the unit', () => {
    expect(parseHeight('0.8')).toBe(0.8)
    expect(parseHeight(' 0,8 ')).toBe(0.8)
    expect(parseHeight('.5')).toBe(0.5)
    expect(parseHeight('2 m')).toBe(2)
  })

  it('refuses what is not a height above 0', () => {
    for (const text of ['', '  ', '0', '0,0', '-1', 'tall', '1e3', '0.8.1', '9'.repeat(400)]) {
      expect(parseHeight(text)).toBeNull()
    }
  })
})

describe('the settings of a mesh', () => {
  it('are the usual ones of the kind without an edit', () => {
    for (const kind of MESH_KINDS) {
      expect(meshSettings(undefined, kind)).toEqual(usualSettings(kind))
      expect(meshSettings({}, kind)).toEqual(usualSettings(kind))
    }
  })

  it('start a prop at Low detail, and a humanoid or creature at Normal', () => {
    expect(startDetail('prop')).toBe('low')
    expect(startDetail('humanoid')).toBe('normal')
    expect(startDetail('creature')).toBe('normal')
    expect(meshTriangles('prop', usualSettings('prop').detail)).toBe(1500)
  })

  it('keep the level picked, whatever the kind starts at', () => {
    expect(meshSettings({ detail: 'normal' }, 'prop').detail).toBe('normal')
    expect(meshSettings({ detail: 'low' }, 'creature').detail).toBe('low')
  })

  it('are what was kept', () => {
    expect(meshSettings({ height: 0.8, colour: 'own' }, 'prop')).toEqual({
      height: 0.8,
      detail: 'low',
      texture: 512,
      colour: 'own',
    })
  })

  it('give a humanoid the texture size, and nothing else one', () => {
    expect(MESH_KINDS.filter(hasTexture)).toEqual(['humanoid'])
    expect(usualSettings('humanoid').texture).toBe(512)
    expect(meshSettings({ texture: 1024 }, 'humanoid').texture).toBe(1024)
    // Kept from when the game said humanoid.
    expect(meshSettings({ texture: 1024 }, 'prop').texture).toBe(512)
    expect(meshSettings({ texture: 1024 }, 'creature').texture).toBe(512)
  })

  it('turns the front to face the viewer from where it points, seen from above', () => {
    expect(FACING_TURN).toEqual({ towards: 0, left: 90, away: 180, right: 270 })
  })
})

describe('the triangles of a level of detail', () => {
  it('are those the mesh worker cleans to', () => {
    const worker = readFileSync(join(import.meta.dir, '../../worker/mesh/make_mesh.py'), 'utf8')
    /** A one-line table of numbers in the worker. */
    const table = (name: string): Record<string, number> =>
      JSON.parse(new RegExp(`^${name} = (\\{.*\\})$`, 'm').exec(worker)![1]!)
    const kinds = table('KINDS')
    const levels = table('DETAIL')
    for (const kind of MESH_KINDS) {
      for (const detail of MESH_DETAILS) {
        expect(meshTriangles(kind, detail)).toBe(kinds[kind]! * levels[detail]!)
      }
    }
  })
})

describe('the texture sizes', () => {
  it('are those the mesh worker bakes', () => {
    const worker = readFileSync(join(import.meta.dir, '../../worker/mesh/make_mesh.py'), 'utf8')
    expect(/^TEXTURES = \((.*)\)$/m.exec(worker)![1]).toBe(MESH_TEXTURES.join(', '))
  })
})
