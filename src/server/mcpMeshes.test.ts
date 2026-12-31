import { afterAll, describe, expect, it } from 'bun:test'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { projectJson, tempRepo } from '../../test/helpers'
import type { MeshPageView } from '../core/meshTakes'
import { createFakeMeshJobs } from '../services/meshJobFake'
import { startServer } from './index'
import { encode, fish } from './test-support'

/** What a tool call answers, as far as these tests look. */
interface Called {
  isError?: true
  content: { type: string; text: string; mimeType?: string }[]
}

describe('an agent making a mesh through the MCP', () => {
  const listed = [
    { id: 'oak-chest', text: 'An oak chest', kind: 'prop', height: 0.6 },
    { id: 'innkeeper', text: 'A stout innkeeper', kind: 'humanoid', height: 1.8 },
  ]
  const root = tempRepo({
    'content-studio.json': projectJson({
      meshes: {
        from: { shared: 'tts/meshes.json' },
        clips: 'web/meshes',
        manifest: 'web/meshes/manifest.json',
      },
    }),
    'content-studio/narration/cast.json': { speakers: {} },
    'tts/meshes.json': listed,
  })
  // Takes wait here until let go, so an agent can be seen following one.
  let held: Promise<void> = Promise.resolve()
  const fake = createFakeMeshJobs()
  const studio = startServer({
    projectFile: join(root, 'content-studio.json'),
    port: 0,
    fish,
    encode,
    meshes: {
      ...fake,
      run: async (request, options) => {
        await held
        return fake.run(request, options)
      },
    },
    meshesReady: async () => true,
  })
  afterAll(() => studio.stop(true))

  let id = 0
  const call = async (name: string, args: Record<string, unknown>): Promise<Called> => {
    const response = await fetch(new URL('/mcp', studio.url), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: ++id,
        method: 'tools/call',
        params: { name, arguments: args },
      }),
    })
    return ((await response.json()) as { result: Called }).result
  }
  const text = (c: Called) => c.content[0]!.text
  const read = async <T>(path: string) => JSON.parse(text(await call('studio_read', { path }))) as T
  const act = (path: string, body: unknown, confirmed?: true) =>
    call('studio_act', { method: 'POST', path, body, ...(confirmed && { confirmed }) })
  const done = async (path: string, body: unknown, confirmed?: true) => {
    const answer = await act(path, body, confirmed)
    expect(text(answer)).toBe('{"ok":true}')
  }
  const picture = async (path: string) => {
    const answer = await call('studio_fetch', { path })
    expect(answer.isError).toBeUndefined()
    expect(answer.content.find((c) => c.type === 'image')?.mimeType).toBe('image/png')
  }
  const until = async (mesh: string, met: (view: MeshPageView) => boolean) => {
    for (let i = 0; i < 500; i++) {
      const view = await read<MeshPageView>(`/api/meshes/${mesh}`)
      if (met(view)) return view
      await Bun.sleep(2)
    }
    throw new Error('never finished')
  }
  const idle = (mesh: string) => until(mesh, (view) => !view.busy)

  it('is told of the reads and steps of the Meshes pages', async () => {
    const pages = JSON.parse(text(await call('studio_pages', {}))) as {
      read: Record<string, { path: string }[]>
      actions: Record<string, { path: string; confirm?: string }[]>
    }
    expect((pages.read.Meshes ?? []).map((r) => r.path)).toContain('/api/meshes/:id')
    expect((pages.actions.Meshes ?? []).map((a) => a.path)).toContain('/api/meshes/:id/choose')
  })

  it('lists the meshes, starts a picture take and follows it', async () => {
    const list = await read<{ meshes: { rows: { id: string }[] } }>('/api/meshes')
    expect(list.meshes.rows.map((r) => r.id)).toEqual(['oak-chest', 'innkeeper'])

    let release = () => {}
    held = new Promise((resolve) => (release = resolve))
    await done('/api/meshes/oak-chest/make', { stage: 'picture', count: 1 })
    expect((await read<MeshPageView>('/api/meshes/oak-chest')).picture.making?.waiting).toEqual([1])
    expect(await read('/api/meshes/making')).toEqual({
      'oak-chest': { making: 1, failed: false },
    })
    release()
    const view = await idle('oak-chest')
    expect(view.picture.takes.map((t) => t.n)).toEqual([1])
    await picture('/api/meshes/oak-chest/takes/picture/1')
  })

  it('is refused as the page is', async () => {
    const early = await act('/api/meshes/oak-chest/make', { stage: 'mesh', count: 1 })
    expect(early.isError).toBe(true)
    expect(text(early)).toContain('409')
    expect(text(early)).toContain('Choose a picture first')
    const many = await act('/api/meshes/oak-chest/make', { stage: 'mesh', count: 9 })
    expect(text(many)).toContain('too many takes at once')
  })

  it('chooses takes, reads the sheet of views and puts the mesh in the game', async () => {
    const before = (await (await fetch(new URL('/api/agent-changes', studio.url))).json()) as {
      count: number
    }
    await done('/api/meshes/oak-chest/choose', { stage: 'picture', n: 1 })
    await picture('/api/meshes/oak-chest/picture')
    await done('/api/meshes/oak-chest/make', { stage: 'mesh', count: 2 })
    await idle('oak-chest')
    await picture('/api/meshes/oak-chest/takes/mesh/1')
    await done('/api/meshes/oak-chest/choose', { stage: 'mesh', n: 1 })
    expect(existsSync(join(root, 'web/meshes/oak-chest.glb'))).toBe(true)
    // What an open page polls, to read again.
    const after = (await (await fetch(new URL('/api/agent-changes', studio.url))).json()) as {
      count: number
    }
    expect(after.count).toBe(before.count + 3)
  })

  it('drops and un-chooses only once the user has agreed', async () => {
    const drop = { stage: 'mesh', n: 2 }
    const unchoose = { stage: 'mesh' }
    for (const [path, body] of [
      ['/api/meshes/oak-chest/drop', drop],
      ['/api/meshes/oak-chest/unchoose', unchoose],
    ] as const) {
      const answer = await act(path, body)
      expect(answer.isError).toBe(true)
      expect(text(answer)).toContain('confirmation')
    }
    expect((await read<MeshPageView>('/api/meshes/oak-chest')).mesh.takes).toHaveLength(2)
    expect(existsSync(join(root, 'web/meshes/oak-chest.glb'))).toBe(true)

    await done('/api/meshes/oak-chest/drop', drop, true)
    await done('/api/meshes/oak-chest/unchoose', unchoose, true)
    expect((await read<MeshPageView>('/api/meshes/oak-chest')).mesh.takes).toHaveLength(1)
    expect(existsSync(join(root, 'web/meshes/oak-chest.glb'))).toBe(false)
  })

  it('takes a humanoid through Poses', async () => {
    await done('/api/meshes/innkeeper/make', { stage: 'picture', count: 1 })
    await idle('innkeeper')
    await done('/api/meshes/innkeeper/choose', { stage: 'picture', n: 1 })
    await done('/api/meshes/innkeeper/make', { stage: 'mesh', count: 1 })
    await idle('innkeeper')
    await done('/api/meshes/innkeeper/choose', { stage: 'mesh', n: 1 })
    await until('innkeeper', (view) => view.poses?.[1]?.state === 'made')
    await picture('/api/meshes/innkeeper/poses/1')
    await done('/api/meshes/innkeeper/poses/choose', { n: 1 })
    expect(existsSync(join(root, 'web/meshes/innkeeper.glb'))).toBe(true)
    expect((await act('/api/meshes/innkeeper/poses/unchoose', {})).isError).toBe(true)
    await done('/api/meshes/innkeeper/poses/unchoose', {}, true)
    expect(existsSync(join(root, 'web/meshes/innkeeper.glb'))).toBe(false)
  })
})
