import { describe, expect, it } from 'bun:test'
import { statSync } from 'node:fs'
import { join } from 'node:path'
import { tempDir } from '../../test/tempDirs'
import { createMeshJobs } from './meshJob'

// Live: makes one prop from words with the real models and Blender, about five minutes on the
// development Mac. Opt in with CONTENT_STUDIO_LIVE_MESH=1; it needs what `worker/mesh/README.md`
// lists. The files are removed with the run unless CONTENT_STUDIO_LIVE_MESH_DIR names a folder.
const live = process.env.CONTENT_STUDIO_LIVE_MESH === '1'

describe.skipIf(!live)('a mesh job, with the real pipeline', () => {
  it(
    'makes one prop, from its words to the views of its mesh',
    async () => {
      const dir = process.env.CONTENT_STUDIO_LIVE_MESH_DIR ?? tempDir()
      const jobs = createMeshJobs()
      const asset = { id: 'chest', kind: 'prop', height: 0.7 } as const
      const run = (request: Parameters<typeof jobs.run>[0]) =>
        jobs.run(request, {
          onProgress: (event) => console.log(event),
        })

      const picture = await run({
        ...asset,
        folder: join(dir, 'picture'),
        stage: 'picture',
        prompt:
          'A wooden chest with iron bands, the whole object seen from the front on a plain white background.',
        seed: 31,
      })
      if (picture.status !== 'done') throw new Error(JSON.stringify(picture))

      const mesh = await run({
        ...asset,
        folder: join(dir, 'mesh'),
        stage: 'mesh',
        picture: picture.files.cutout!,
        seed: 31,
      })
      if (mesh.status !== 'done') throw new Error(JSON.stringify(mesh))
      expect(statSync(mesh.files.clean!).size).toBeGreaterThan(10_000)
      expect(statSync(mesh.files.views!).size).toBeGreaterThan(10_000)
    },
    60 * 60_000,
  )
})
