/** Every read of the API names the folder or file that cannot be read, and why (as-5ior). */
import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { chmodSync, cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { createContext } from './context'
import { startServer, studioRoutes } from './index'

/** A studio on its own copy of the sample project. */
function sample() {
  const root = mkdtempSync(join(tmpdir(), 'content-studio-test-'))
  cpSync(join(import.meta.dir, '../../test/fixtures/sample'), root, { recursive: true })
  const options = { projectFile: join(root, 'content-studio.json'), port: 0, elevenlabs: null }
  return { root, options, server: startServer(options) }
}

const { root, options, server } = sample()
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

/** The id of something there is in each area of the sample. */
const IDS: Record<string, string> = {
  music: 'lantern-hall',
  images: 'silver-stag-inn',
  effects: 'door-creak',
}

/**
 * The reads that answer without meeting the project's folders: what the studio knows of itself
 * and its running jobs, and the reads that ask for something first.
 */
const NEVER_MEET_THEM = [
  '/api/project/opening',
  '/api/jobs/narrator',
  '/api/settings',
  '/api/settings/effect',
  '/api/agent-changes',
  '/api/images/making',
  '/api/music/making',
  '/api/effects/making',
  '/api/scene-loudness',
  '/api/images/model-state',
  '/api/music/lists/lantern-hall/batch',
  '/api/image-acts/narrator/batch',
  '/api/images/bring-all',
  '/api/effects/batch',
  '/api/parts/act1/jobs/latest',
  // What the services hold, and the renderer the project names.
  '/api/credit',
  '/api/elevenlabs/account',
  '/api/images/motion',
  // A figure for a guess: the studio does without it.
  '/api/images/take-times',
  // The sample is no git repository, which is what the page says first.
  '/api/changes',
  // A checklist and notices, which say what they can and stay quiet about the rest.
  '/api/setup',
  '/api/elevenlabs/voices/freeable',
  '/api/images/notices',
  '/api/effects/models',
  '/api/music/model-state',
]

const reads = Object.entries(studioRoutes(createContext(options)))
  .filter(([path, route]) => path.startsWith('/api/') && 'GET' in (route as object))
  .map(([path]) => {
    const area = path.split('/')[2]!
    return path.replace(/:(\w+)/g, (_, name: string) =>
      name === 'id' ? (IDS[area] ?? PARAMETERS.id!) : PARAMETERS[name]!,
    )
  })

describe('a project whose folders cannot be read', () => {
  it.each(reads)('%s names it, or is a read that never meets it', async (path) => {
    const response = await fetch(new URL(path, server.url))
    if (response.status !== 500) {
      if (response.status === 200 && !NEVER_MEET_THEM.includes(path)) {
        // Said as a problem of the project instead, with the folder or file.
        expect(await response.text()).toMatch(/EACCES|permission denied/)
      }
      return
    }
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

/** A file or folder of the studio's that only one page reads, and the read that meets it. */
const ONE_PAGE: [string, string][] = [
  ['content-studio/cache/spending.json', '/api/spending'],
  ['content-studio/cache/music-takes', '/api/music/tracks/lantern-hall/takes'],
  ['content-studio/cache/music/lantern-hall.json', '/api/music/tracks/lantern-hall/takes'],
  ['content-studio/cache/effect-takes', '/api/effects/door-creak/takes'],
  ['content-studio/cache/effect-boards/door-creak.json', '/api/effects/door-creak/takes'],
  ['content-studio/cache/image-takes', '/api/images/silver-stag-inn/takes'],
  ['content-studio/cache/images/silver-stag-inn.json', '/api/images/silver-stag-inn/takes'],
  ['content-studio/cache/image-fine-tunes', '/api/images/silver-stag-inn/fine-tunes'],
  ['content-studio/cache/image-patches', '/api/images/silver-stag-inn/patches'],
]

describe('a file only one page reads', () => {
  const own = sample()
  afterAll(() => own.server.stop(true))

  it.each(ONE_PAGE)('%s is named by %s', async (file, path) => {
    const full = join(own.root, file)
    if (file.endsWith('.json')) {
      mkdirSync(dirname(full), { recursive: true })
      writeFileSync(full, '{}')
    } else {
      mkdirSync(full, { recursive: true })
    }
    chmodSync(full, 0o000)
    try {
      const response = await fetch(new URL(path, own.server.url))
      expect(response.status).toBe(500)
      const { error } = (await response.json()) as { error: { cause: string; file: string } }
      expect(error.cause).toBe('permission denied')
      expect(error.file).toStartWith(file)
    } finally {
      chmodSync(full, 0o755)
      rmSync(full, { recursive: true, force: true })
    }
  })
})

describe('a cached file that the whole project reads', () => {
  const own = sample()
  afterAll(() => own.server.stop(true))
  const take = () =>
    fetch(new URL('/api/take-fade', own.server.url), {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', origin: own.server.url.origin },
      body: JSON.stringify({ seconds: 0.2 }),
    })

  it.each(['content-studio/cache/settings.json', 'content-studio/cache/worn-rims.json'])(
    '%s that cannot be read leaves the project open, and nothing is kept once it can be',
    async (file) => {
      const full = join(own.root, file)
      mkdirSync(dirname(full), { recursive: true })
      writeFileSync(full, '{}')
      chmodSync(full, 0o000)
      try {
        expect((await fetch(new URL('/api/project', own.server.url))).status).toBe(200)
      } finally {
        chmodSync(full, 0o644)
      }
      expect((await fetch(new URL('/api/project', own.server.url))).status).toBe(200)
      rmSync(full)
    },
  )

  it('leaves a save saying its reason', async () => {
    const full = join(own.root, 'content-studio/cache/settings.json')
    mkdirSync(dirname(full), { recursive: true })
    writeFileSync(full, '{}')
    chmodSync(full, 0o000)
    try {
      const response = await take()
      expect(response.status).toBe(409)
      expect(await response.text()).toContain('could not be read (EACCES)')
    } finally {
      chmodSync(full, 0o644)
    }
  })
})
