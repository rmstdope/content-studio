import { describe, expect, it } from 'bun:test'
import { join } from 'node:path'

const root = join(import.meta.dir, '..')

/** The libraries the pipeline's tools run with, as the batch command asks uv for them. */
const libraries = [
  'numpy',
  'scipy',
  'pillow',
  'pygltflib==1.16.5',
  'trimesh==5.2.6',
  'scikit-image==0.26.0',
]

describe('the mesh pipeline (worker/mesh)', () => {
  // The first run on a computer downloads the libraries.
  it.skipIf(Bun.which('uv') === null)(
    'passes its own tests, none of them skipped',
    async () => {
      const run = Bun.spawn(
        [
          'uv',
          'run',
          '-q',
          ...libraries.flatMap((library) => ['--with', library]),
          'python',
          '-m',
          'unittest',
          'discover',
          '-s',
          'worker/mesh',
        ],
        { cwd: root, stdout: 'pipe', stderr: 'pipe' },
      )
      const [status, said] = await Promise.all([run.exited, new Response(run.stderr).text()])
      expect(status, said).toBe(0)
      expect(said).toMatch(/Ran [1-9]\d* tests/)
      expect(said).not.toContain('skipped')
    },
    300_000,
  )
})
