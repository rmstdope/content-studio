/** Every read of the API names the folder or file that cannot be read, and why (as-5ior). */
import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { chmodSync, cpSync, mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createContext } from './context'
import { startServer, studioRoutes } from './index'

const root = mkdtempSync(join(tmpdir(), 'content-studio-test-'))
cpSync(join(import.meta.dir, '../../test/fixtures/sample'), root, { recursive: true })
const options = { projectFile: join(root, 'content-studio.json'), port: 0, elevenlabs: null }
const server = startServer(options)
const folders = ['audio', 'content-studio', 'tts', 'web'].map((name) => join(root, name))
beforeAll(() => {
  for (const folder of folders) mkdirSync(folder, { recursive: true })
  for (const folder of folders) chmodSync(folder, 0o000)
})
afterAll(() => {
  for (const folder of folders) chmodSync(folder, 0o755)
  server.stop(true)
})

/** What stands in for each parameter of a route's path. */
const PARAMETERS: Record<string, string> = {
  part: 'act1',
  key: 'a',
  id: 'narrator',
  file: 'a.mp3',
  patch: 'a',
  n: '1',
}

const reads = Object.entries(studioRoutes(createContext(options)))
  .filter(([path, route]) => path.startsWith('/api/') && 'GET' in (route as object))
  .map(([path]) => path.replace(/:(\w+)/g, (_, name: string) => PARAMETERS[name]!))

describe('a project whose folders cannot be read', () => {
  it.each(reads)('%s answers no bare message', async (path) => {
    const response = await fetch(new URL(path, server.url))
    if (response.status !== 500) return
    const { error } = (await response.json()) as { error: { cause: string; file: string } }
    expect(error.cause).toBe('permission denied')
    expect(error.file).toMatch(/^(audio|content-studio|tts|web)/)
  })

  it('is what the reads of a page meet', async () => {
    const failed = await Promise.all(
      reads.map(async (path) => (await fetch(new URL(path, server.url))).status === 500),
    )
    expect(failed.filter(Boolean).length).toBeGreaterThan(10)
  })
})
