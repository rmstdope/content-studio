/** A failed action says the folder or file and why, never a status code (as-xiai). */
import { afterAll, describe, expect, it, spyOn } from 'bun:test'
import { chmodSync, cpSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { startServer } from '../server/index'
import { tempDir } from '../../test/tempDirs'
import { fetchStudio } from './api/core'
import { notStartedLine } from './api/batchHooks'
import { ActionFailed, orStudioStopped, unlessStopped } from './studioStopped'

const root = tempDir()
cpSync(join(import.meta.dir, '../../test/fixtures/sample'), root, { recursive: true })
const server = startServer({
  projectFile: join(root, 'content-studio.json'),
  port: 0,
  elevenlabs: null,
})
const errors = spyOn(console, 'error').mockImplementation(() => {})
afterAll(() => {
  server.stop(true)
  errors.mockRestore()
})

const post = (path: string) =>
  fetchStudio(new URL(path, server.url).href, {
    method: 'POST',
    headers: { origin: server.url.origin },
  })

describe('Start audition with the auditions folder unreadable', () => {
  it('fails with the folder and the reason', async () => {
    const folder = join(root, 'content-studio/cache/auditions')
    mkdirSync(folder, { recursive: true })
    chmodSync(folder, 0o000)
    try {
      const failed = await post('/api/auditions/narrator/start').then(
        () => null,
        (error: Error) => error,
      )
      expect(failed).toBeInstanceOf(ActionFailed)
      expect(failed!.message).toMatch(/^content-studio\/cache\/auditions.*: permission denied$/)
    } finally {
      chmodSync(folder, 0o755)
    }
  })
})

describe('an action’s answer of 500', () => {
  const answering = async (body: unknown, method = 'POST') => {
    const fetched = spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json(body, { status: 500 }),
    )
    try {
      return await fetchStudio('/api/x', { method }).then(
        (response) => response.status,
        (error: Error) => error.message,
      )
    } finally {
      fetched.mockRestore()
    }
  }

  it('gives a refused write’s own sentence', async () => {
    const error = 'content-studio/a.json could not be written: permission denied'
    expect(await answering({ error })).toBe(error)
  })

  it('is left to the caller when it names no file', async () => {
    expect(await answering({ error: { cause: 'boom' } })).toBe(500)
  })

  it('is left to the caller of a read', async () => {
    expect(await answering({ error: { cause: 'no', file: 'a' } }, 'GET')).toBe(500)
  })
})

describe('a page’s own line for a failed action', () => {
  const error = new ActionFailed('content-studio/a.json: permission denied')

  it('keeps its words and adds the folder and why', () => {
    const line = 'The take could not be chosen.'
    const both = `${line} ${error.message}`
    expect(orStudioStopped(error, line)).toBe(both)
    expect(unlessStopped(error.message, line)).toBe(both)
    expect(notStartedLine(error)).toContain(error.message)
  })

  it('is left alone when it already says why', () => {
    const line = `Couldn’t save: ${error.message}`
    expect(orStudioStopped(error, line)).toBe(line)
    expect(unlessStopped(error.message, line)).toBe(line)
  })
})
