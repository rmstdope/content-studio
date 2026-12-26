/** A plan, part or job that fails on a folder that cannot be read says which and why (as-cx6m). */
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
  // With a voice check, planning also looks up who has a cast voice's take, reading every folder.
  voicePrinter: { print: async () => [], close: () => {} },
})
afterAll(() => server.stop(true))

describe('planning with a clips folder that cannot be read', () => {
  it.each(['audio/music', 'web/public/images/generated', 'audio/narration/act1/en'])(
    'names %s and why',
    async (folder) => {
      const clips = join(root, folder)
      mkdirSync(clips, { recursive: true })
      chmodSync(clips, 0o000)
      try {
        const response = await fetch(new URL('/api/parts/act1/plan?language=en', server.url))
        expect(response.status).toBe(500)
        expect(await response.json()).toEqual({
          error: { cause: 'permission denied', file: folder },
        })
      } finally {
        chmodSync(clips, 0o755)
      }
    },
  )
})

describe('the act page and Generate with a folder that cannot be read (as-gpig)', () => {
  it.each(['audio/music', 'web/public/images/generated', 'audio/narration/act1/en'])(
    'name %s and why',
    async (folder) => {
      const clips = join(root, folder)
      mkdirSync(clips, { recursive: true })
      chmodSync(clips, 0o000)
      try {
        const answers = {
          part: await fetch(new URL('/api/parts/act1?language=en', server.url)),
          jobs: await fetch(new URL('/api/parts/act1/jobs?language=en', server.url), {
            method: 'POST',
            headers: { 'content-type': 'application/json', origin: server.url.origin },
            body: JSON.stringify({ kind: 'record', speaker: null, keys: [], orphans: [] }),
          }),
        }
        for (const response of Object.values(answers)) {
          expect(response.status).toBe(500)
          expect(await response.json()).toEqual({
            error: { cause: 'permission denied', file: folder },
          })
        }
      } finally {
        chmodSync(clips, 0o755)
      }
    },
  )
})
