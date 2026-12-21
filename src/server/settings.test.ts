import { afterAll, describe, expect, it } from 'bun:test'
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { projectJson, tempRepo } from '../../test/helpers'
import { startServer } from './index'
import { encode, fish } from './test-support'

describe('server, the settings of the project file', () => {
  const root = tempRepo({ 'content-studio.json': projectJson({ author: 'me' }) })
  const file = join(root, 'content-studio.json')
  const server = startServer({
    meter: null,
    matcher: null,
    projectFile: file,
    port: 0,
    fish,
    encode,
    transcriber: null,
  })
  afterAll(() => server.stop(true))
  const read = async () => (await fetch(new URL('/api/settings', server.url))).json()

  it('sends the file as written, with the schema, and writes nothing', async () => {
    const text = readFileSync(file, 'utf8')
    const files = readdirSync(root).sort()
    const answer = await read()
    expect(answer.ok).toBe(true)
    // As written: an unknown key is kept, and no default is filled in.
    expect(answer.file).toEqual(JSON.parse(text))
    expect(answer.schema.title).toBe('content-studio.json')
    expect(answer.schema.properties.narration.title).toBe('Narration')
    expect(readFileSync(file, 'utf8')).toBe(text)
    expect(readdirSync(root).sort()).toEqual(files)
  })

  it('says the line and column where the JSON broke', async () => {
    writeFileSync(file, '{\n  "version": 2,\n  name: "x"\n}\n')
    expect((await read()).reason).toStartWith('not valid JSON at line 3, column 3: ')
  })

  it('reads the file again each time, and says why it cannot be read', async () => {
    writeFileSync(file, '{ "version": 2, }')
    const broken = await read()
    expect(broken.ok).toBe(false)
    expect(broken.reason).toStartWith('not valid JSON at line 1, column 17: ')
    rmSync(file)
    expect(await read()).toEqual({ ok: false, reason: 'the file is gone' })
  })
})

describe('server, changing one setting', () => {
  const root = tempRepo({})
  const file = join(root, 'content-studio.json')
  // Four spaces, CRLF and a compact sound-alike group: the save keeps the first two.
  const text = JSON.stringify(projectJson({ author: 'me' }), null, 4).replace(/\n/g, '\r\n')
  writeFileSync(file, `${text}\r\n`)
  const server = startServer({
    meter: null,
    matcher: null,
    projectFile: file,
    port: 0,
    fish,
    encode,
    transcriber: null,
  })
  afterAll(() => server.stop(true))
  const KEY = 'narration.generate.fish.temperature'
  const put = (body: unknown, origin = server.url.origin) =>
    fetch(new URL('/api/settings', server.url), {
      method: 'PUT',
      headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })

  it('says what a value would affect, writing nothing', async () => {
    const before = readFileSync(file, 'utf8')
    const query = new URLSearchParams({ key: KEY, value: '0.8' })
    const answer = await fetch(new URL(`/api/settings/effect?${query}`, server.url))
    expect(answer.status).toBe(200)
    expect(await answer.json()).toEqual({
      ok: true,
      effect: {
        kind: 'clips',
        wording: 'fish',
        count: 0,
        voices: 0,
        parts: [],
        back: { count: 0, voices: 0, parts: [] },
      },
    })
    expect(readFileSync(file, 'utf8')).toBe(before)
  })

  it('refuses a request without a key or a value that is JSON', async () => {
    for (const query of ['', `?key=${KEY}`, `?key=${KEY}&value=%7B`]) {
      const answer = await fetch(new URL(`/api/settings/effect${query}`, server.url))
      expect(answer.status).toBe(400)
    }
  })

  it('writes only that setting, in the file’s own indentation and line endings', async () => {
    const saved = await put({ key: KEY, value: 0.8, was: 0.7 })
    expect(saved.status).toBe(200)
    expect((await saved.json()).ok).toBe(true)
    const expected = projectJson({ author: 'me' }) as { narration: Record<string, unknown> }
    expected.narration.generate = { fish: { temperature: 0.8 } }
    expect(readFileSync(file, 'utf8')).toBe(
      `${JSON.stringify(expected, null, 4)}\n`.replace(/\n/g, '\r\n'),
    )
  })

  it('refuses a stale value, a value not allowed, a foreign page and a bad body', async () => {
    const before = readFileSync(file, 'utf8')
    const stale = await put({ key: KEY, value: 0.9, was: 0.7 })
    expect(stale.status).toBe(409)
    expect((await stale.json()).problems[0].message).toBe(
      'the setting in the file changed since the page was read; reload the studio',
    )
    expect((await put({ key: KEY, value: 2, was: 0.8 })).status).toBe(409)
    expect((await put({ key: KEY, value: 0.9, was: 0.8 }, 'http://evil.test')).status).toBe(403)
    expect((await put({ key: 'name', value: 'x', was: 'Test Game' })).status).toBe(400)
    expect(readFileSync(file, 'utf8')).toBe(before)
  })
})
