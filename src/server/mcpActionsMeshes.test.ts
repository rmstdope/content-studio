import { describe, expect, it } from 'bun:test'
import { join } from 'node:path'
import { projectJson, tempRepo } from '../../test/helpers'
import { bodyText } from '../core/bodyText'
import { MakeMeshTakesBody } from '../core/meshTakes'
import { createContext } from './context'
import { studioRoutes } from './index'
import { confirmLine, matchAction } from './mcpActions'
import { MESH_ACTIONS } from './mcpActionsMeshes'

describe('the Meshes steps an agent may do', () => {
  const root = tempRepo({ 'content-studio.json': projectJson() })
  const routes = studioRoutes(
    createContext({ projectFile: join(root, 'content-studio.json'), port: 0 }),
  ) as unknown as Record<string, Record<string, unknown>>
  const changes = Object.entries(routes)
    .filter(([path]) => /^\/api\/meshes(\/|$)/.test(path))
    .flatMap(([path, methods]) =>
      Object.keys(methods)
        .filter((method) => method !== 'GET')
        .map((method) => `${method} ${path}`),
    )
    .sort()

  it('lists every change route of the pages, and only those', () => {
    expect(MESH_ACTIONS.map((a) => `${a.method} ${a.path}`).sort()).toEqual(changes)
    expect(matchAction('POST', '/api/meshes/oak-chest/make')?.page).toBe('Meshes')
    expect(matchAction('POST', '/api/meshes/oak-chest/poses/choose')?.page).toBe('Meshes')
  })

  it('asks before a take is dropped or a chosen one is taken back, and at no other step', () => {
    const asking = MESH_ACTIONS.filter((a) => confirmLine(a, {})).map((a) => a.path)
    expect(asking.sort()).toEqual([
      '/api/meshes/:id/drop',
      '/api/meshes/:id/poses/unchoose',
      '/api/meshes/:id/unchoose',
    ])
  })

  it('asks about what the stage being un-chosen would lose', () => {
    const unchoose = matchAction('POST', '/api/meshes/oak-chest/unchoose')!
    expect(confirmLine(unchoose, { stage: 'picture' })).not.toContain('game')
    expect(confirmLine(unchoose, { stage: 'mesh' })).toContain('only waiting in Poses')
  })

  it('says what facing and height mean in an adjustment', () => {
    expect(bodyText(MakeMeshTakesBody)).toContain('where the front of the take points now')
    expect(bodyText(MakeMeshTakesBody)).toContain('height is in metres')
  })

  it('speaks of meshes in the agreed words', () => {
    const told = MESH_ACTIONS.map((a) => `${a.about} ${confirmLine(a, {}) ?? ''}`).join(' ')
    expect(told).not.toMatch(/\b(model|asset|GLB|reject|delete|rig|version|variant|select)/i)
  })
})
