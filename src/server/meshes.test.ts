import { afterAll, describe, expect, it } from 'bun:test'
import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { projectJson, tempRepo } from '../../test/helpers'
import type { MeshPageView } from '../core/meshTakes'
import { createFakeMeshJobs } from '../services/meshJobFake'
import { startServer } from './index'
import { encode, fish } from './test-support'

describe('server, the meshes', () => {
  const listed = [{ id: 'oak-chest', text: 'An oak chest', kind: 'prop', height: 0.6 }]
  const grown = [...listed, { id: 'hay-cart', text: 'A cart', kind: 'prop', height: 1.6 }]
  const root = tempRepo({
    'content-studio.json': projectJson({
      refresh: { shared: `printf '%s' '${JSON.stringify(grown)}' > tts/meshes.json` },
      meshes: {
        from: { shared: 'tts/meshes.json' },
        clips: 'web/meshes',
        manifest: 'web/meshes/manifest.json',
      },
    }),
    'content-studio/narration/cast.json': { speakers: {} },
    'tts/meshes.json': listed,
  })
  const studio = startServer({
    projectFile: join(root, 'content-studio.json'),
    port: 0,
    fish,
    encode,
    meshes: createFakeMeshJobs(),
    meshesReady: async () => true,
  })
  afterAll(() => studio.stop(true))
  const get = async <T>(path: string) =>
    (await (await fetch(new URL(path, studio.url))).json()) as T
  const post = (path: string, body?: unknown, origin = studio.url.origin) =>
    fetch(new URL(path, studio.url), {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify(body ?? {}),
    })
  const settled = async () => {
    for (;;) {
      const view = await get<MeshPageView>('/api/meshes/oak-chest')
      if (!view.busy) return view
      await Bun.sleep(2)
    }
  }

  it('takes a listed prop to the game, one step at a time, from its own page only', async () => {
    const make = { stage: 'picture', count: 1 }
    expect((await post('/api/meshes/oak-chest/make', make, 'https://evil.example')).status).toBe(
      403,
    )
    expect((await post('/api/meshes/oak-chest/make', { stage: 'picture' })).status).toBe(400)
    expect((await post('/api/meshes/nope/make', make)).status).toBe(404)
    expect((await post('/api/meshes/oak-chest/make', make)).status).toBe(200)
    await settled()
    const picture = await fetch(new URL('/api/meshes/oak-chest/takes/picture/1', studio.url))
    expect(picture.status).toBe(200)
    expect((await post('/api/meshes/oak-chest/choose', { stage: 'picture', n: 1 })).status).toBe(
      200,
    )
    expect((await fetch(new URL('/api/meshes/oak-chest/picture', studio.url))).status).toBe(200)
    expect((await post('/api/meshes/oak-chest/make', { stage: 'mesh', count: 1 })).status).toBe(200)
    await settled()
    const model = await fetch(new URL('/api/meshes/oak-chest/takes/mesh/1/model', studio.url))
    expect(model.status).toBe(200)
    expect((await model.text()).slice(0, 4)).toBe('glTF')
    const none = await fetch(new URL('/api/meshes/oak-chest/takes/mesh/9/model', studio.url))
    expect(none.status).toBe(404)
    expect((await post('/api/meshes/oak-chest/choose', { stage: 'mesh', n: 1 })).status).toBe(200)
    expect(existsSync(join(root, 'web/meshes/oak-chest.glb'))).toBe(true)
    expect((await post('/api/meshes/oak-chest/drop', { stage: 'mesh', n: 1 })).status).toBe(409)
    expect(await get('/api/meshes/making')).toEqual({})
    const project = await get<{ summary: { meshes: { inGame: number; rows: unknown[] } } }>(
      '/api/project',
    )
    expect(project.summary.meshes.inGame).toBe(1)
  })

  it('draws old takes again from its own page only', async () => {
    const asked = { first: [1], retry: true }
    const path = '/api/meshes/oak-chest/redraw'
    expect((await post(path, asked, 'https://evil.example')).status).toBe(403)
    expect((await post(path, { first: [1] })).status).toBe(400)
    expect((await post('/api/meshes/nope/redraw', asked)).status).toBe(404)
    expect(await (await post(path, asked)).json()).toEqual({ ok: true })
  })

  it('saves a mesh’s own words from its own page only, and takes a change to a picture', async () => {
    const words = { words: 'A low chest' }
    expect((await post('/api/meshes/oak-chest/words', words, 'https://evil.example')).status).toBe(
      403,
    )
    expect((await post('/api/meshes/oak-chest/words', { words: 1 })).status).toBe(400)
    expect((await post('/api/meshes/oak-chest/words', words)).status).toBe(200)
    expect((await settled()).words.text).toBe('A low chest')
    const change = { take: 1, instruction: 'x', area: { x: 0, y: 0, width: 2, height: 1 } }
    expect(
      (await post('/api/meshes/oak-chest/make', { stage: 'picture', count: 1, change })).status,
    ).toBe(400)
  })

  it('saves how new shapes are made from its own page only', async () => {
    const settings = { height: 0.8, detail: 'high', texture: 512, colour: 'own' }
    const path = '/api/meshes/oak-chest/settings'
    expect((await post(path, settings, 'https://evil.example')).status).toBe(403)
    expect((await post(path, { height: 0 })).status).toBe(400)
    expect((await post(path, settings)).status).toBe(200)
    expect((await settled()).settings).toEqual(settings as never)
  })

  it('asks the game for its list again and says what changed', async () => {
    const response = await post('/api/meshes/refresh')
    expect(await response.json()).toMatchObject({
      ok: true,
      meshes: 2,
      change: { added: ['hay-cart'], removed: [] },
    })
  })

  it('tries a humanoid in its poses and puts it in the game, from its own page only', async () => {
    writeFileSync(
      join(root, 'tts/meshes.json'),
      JSON.stringify([...listed, { id: 'guard', text: 'A guard', kind: 'humanoid', height: 1.8 }]),
    )
    const done = async () => {
      for (;;) {
        const view = await get<MeshPageView>('/api/meshes/guard')
        if (!view.busy) return view
        await Bun.sleep(2)
      }
    }
    await post('/api/meshes/guard/make', { stage: 'picture', count: 1 })
    await done()
    await post('/api/meshes/guard/choose', { stage: 'picture', n: 1 })
    await post('/api/meshes/guard/make', { stage: 'mesh', count: 1 })
    await done()
    await post('/api/meshes/guard/choose', { stage: 'mesh', n: 1 })
    expect((await done()).poses).toEqual({ 1: { state: 'made' } })
    const sheet = await fetch(new URL('/api/meshes/guard/poses/1', studio.url))
    expect(sheet.status).toBe(200)
    const rigged = await fetch(new URL('/api/meshes/guard/poses/1/model', studio.url))
    expect(rigged.status).toBe(200)
    expect((await fetch(new URL('/api/meshes/guard/poses/9/model', studio.url))).status).toBe(404)
    for (const path of ['poses', 'poses/turn', 'poses/cancel', 'poses/choose', 'poses/unchoose']) {
      const refused = await post(`/api/meshes/guard/${path}`, { n: 1 }, 'https://evil.example')
      expect(refused.status).toBe(403)
    }
    expect((await post('/api/meshes/guard/poses', {})).status).toBe(400)
    expect((await post('/api/meshes/guard/poses/turn', { n: 1 })).status).toBe(400)
    expect((await post('/api/meshes/guard/poses/turn', { n: 9, facing: 'away' })).status).toBe(409)
    expect((await post('/api/meshes/guard/poses', { n: 1 })).status).toBe(200)
    expect((await post('/api/meshes/guard/poses/cancel', { n: 1 })).status).toBe(200)
    expect((await post('/api/meshes/guard/poses/choose', { n: 1 })).status).toBe(200)
    expect(existsSync(join(root, 'web/meshes/guard.glb'))).toBe(true)
    expect((await post('/api/meshes/guard/poses/unchoose', {})).status).toBe(200)
    expect(existsSync(join(root, 'web/meshes/guard.glb'))).toBe(false)
    expect((await post('/api/meshes/guard/poses/choose', { n: 9 })).status).toBe(409)
  })
})
