/** A read of an open project that fails says where and why (as-hbab). */
import { afterAll, describe, expect, it } from 'bun:test'
import { chmodSync, cpSync, mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startServer } from './index'

const root = mkdtempSync(join(tmpdir(), 'content-studio-test-'))
cpSync(join(import.meta.dir, '../../test/fixtures/sample'), root, { recursive: true })
const server = startServer({
  meter: null,
  matcher: null,
  projectFile: join(root, 'content-studio.json'),
  port: 0,
  transcriber: null,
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
