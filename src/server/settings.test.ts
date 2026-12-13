import { afterAll, describe, expect, it } from 'bun:test'
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { projectJson, tempRepo } from '../../test/helpers'
import { startServer } from './index'
import { encode, fish } from './test-support'

describe('server, the settings of the project file', () => {
  const root = tempRepo({ 'content-studio.json': projectJson({ author: 'me' }) })
  const file = join(root, 'content-studio.json')
  const server = startServer({ projectFile: file, port: 0, fish, encode, transcriber: null })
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
