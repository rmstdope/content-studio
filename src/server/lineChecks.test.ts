import { afterAll, describe, expect, it } from 'bun:test'
import { join } from 'node:path'
import { pcCard } from '../../test/pcCard'
import { projectJson, tempRepo } from '../../test/helpers'
import type { JobState } from '../services/jobs'
import { startServer } from './index'
import { encode, fish } from './test-support'

const failing = {
  transcribe: async () => {
    throw new Error('Whisper: OutOfMemoryError: CUDA out of memory.')
  },
  close() {},
}

/** A studio on a PC (`pc`) or a Mac (none), with a two-line act. */
function studio(pc: ReturnType<typeof pcCard> | undefined) {
  const root = tempRepo({
    'content-studio.json': projectJson(),
    'content-studio/narration/cast.json': { speakers: { narrator: { voice: 'v1' } } },
    'tts/act1/script.json': [
      { id: 'a', speaker: 'narrator', text: 'Once upon a time.' },
      { id: 'b', speaker: 'narrator', text: 'Twice.' },
    ],
  })
  const server = startServer({
    projectFile: join(root, 'content-studio.json'),
    port: 0,
    fish,
    encode,
    transcriber: failing,
    lineChecking: pc,
  })
  afterAll(() => server.stop(true))
  const post = async (path: string, body: unknown = {}) => {
    const response = await fetch(new URL(path, server.url), {
      method: 'POST',
      headers: { origin: server.url.origin, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    return { status: response.status, body: (await response.json()) as Record<string, unknown> }
  }
  const get = async <T>(path: string) =>
    (await (await fetch(new URL(path, server.url))).json()) as T
  return { post, get }
}

const record = { kind: 'record', stage: 'draft', speaker: null, keys: ['a', 'b'], orphans: [] }

describe('the studio on a PC with no card', () => {
  const pc = pcCard()
  pc.lose()
  const { post, get } = studio(pc)
  const why = 'No NVIDIA card was found. Setup says what is missing.'

  it('says why lines wait', async () => {
    expect(await get<{ why: string }>('/api/line-checks')).toEqual({ why })
  })

  it('refuses everything that records, measures or checks a line', async () => {
    const refused = { status: 409, body: expect.objectContaining({ ok: false }) }
    for (const path of ['lines/a/record', 'lines/a/takes', 'lines/a/check']) {
      const answer = await post(`/api/parts/act1/${path}`)
      expect({ path, ...answer }).toMatchObject(refused)
      expect(answer.body.message).toBe(`Lines can't be recorded yet. ${why}`)
    }
    for (const kind of ['record', 'measure', 'check']) {
      const answer = await post('/api/parts/act1/jobs', { ...record, kind })
      expect(answer.status).toBe(409)
    }
    expect((await post('/api/parts/act1/jobs', record)).body.error).toBe(
      `Lines can't be recorded yet. ${why}`,
    )
  })
})

describe('the studio on a PC whose check fails', () => {
  const { post, get } = studio(pcCard())

  it('lets lines be recorded, keeps them unchecked, and measures them again', async () => {
    expect(await get<{ why: null }>('/api/line-checks')).toEqual({ why: null })
    const { body } = await post('/api/parts/act1/jobs', record)
    let job = body as unknown as JobState
    for (let i = 0; i < 400 && job.status !== 'done'; i++) {
      await new Promise((resolve) => setTimeout(resolve, 5))
      job = await get<JobState>(`/api/jobs/${job.id}`)
    }
    expect(job.unchecked.map((line) => line.key).sort()).toEqual(['a', 'b'])
    const again = await post('/api/parts/act1/jobs', { ...record, kind: 'measure', keys: ['a'] })
    expect(again.status).toBe(200)
  })
})

describe('the studio on a Mac', () => {
  const { get } = studio(undefined)

  it('has nothing to wait for', async () => {
    expect(await get<{ why: null }>('/api/line-checks')).toEqual({ why: null })
  })
})
