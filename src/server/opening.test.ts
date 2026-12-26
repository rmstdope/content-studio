import { afterAll, describe, expect, it } from 'bun:test'
import { join } from 'node:path'
import type { OpeningEvent } from '../core/opening'
import { projectJson, tempRepo } from '../../test/helpers'
import { startServer } from './index'

const root = tempRepo({ 'content-studio.json': projectJson() })
const server = startServer({ projectFile: join(root, 'content-studio.json'), port: 0 })
afterAll(() => server.stop(true))

describe('GET /api/project/opening', () => {
  it('sends the opening a line at a time, ending with the project', async () => {
    const response = await fetch(new URL('/api/project/opening', server.url))
    expect(response.headers.get('content-type')).toBe('application/x-ndjson')
    const events = (await response.text())
      .trimEnd()
      .split('\n')
      .map((line) => JSON.parse(line) as OpeningEvent)
    expect(events[0]).toMatchObject({ type: 'plan', name: 'Test Game' })
    expect(events.at(-1)).toMatchObject({ type: 'loaded', result: { ok: true } })
  })
})
