/** A read of an open project that fails says where and why (as-hbab). */
import { afterAll, describe, expect, it } from 'bun:test'
import { chmodSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { startServer } from './index'
import { tempDir } from '../../test/tempDirs'
import { copySample } from '../../test/sample'

const root = tempDir()
copySample(root)
const server = startServer({
  projectFile: join(root, 'content-studio.json'),
  port: 0,
  elevenlabs: null,
})
afterAll(() => server.stop(true))

describe('reading the project', () => {
  it('names the folder that cannot be read, and why', async () => {
    const clips = join(root, 'web/public/images/generated')
    mkdirSync(clips, { recursive: true })
    chmodSync(clips, 0o000)
    try {
      const response = await fetch(new URL('/api/project', server.url))
      expect(response.status).toBe(500)
      expect(await response.json()).toEqual({
        error: { cause: 'permission denied', file: 'web/public/images/generated' },
      })
    } finally {
      chmodSync(clips, 0o755)
    }
  })
})
