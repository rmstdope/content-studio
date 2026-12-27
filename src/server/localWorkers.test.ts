import { afterAll, describe, expect, it } from 'bun:test'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { tempRepo } from '../../test/helpers'
import { localWorkers } from './localWorkers'

// An empty folder for a home: the workers are made, none is started.
const home = tempRepo({})
afterAll(() => rmSync(home, { recursive: true, force: true }))

describe('localWorkers', () => {
  it('names every local worker and the model folders of the home it is given', () => {
    const workers = localWorkers(join(home, 'content-studio.json'), {}, home)

    for (const name of [
      'transcriber',
      'voicePrinter',
      'music',
      'effects',
      'images',
      'upscaler',
      'checker',
      'meter',
      'matcher',
    ] as const) {
      expect(workers[name], name).toBeDefined()
    }
    expect(workers.folders.upscaler).toBe(join(home, '.cache', 'realesrgan'))
  })

  it('takes stand-ins where the environment asks for them', async () => {
    const workers = localWorkers(
      join(home, 'content-studio.json'),
      { CONTENT_STUDIO_FAKE_IMAGES: '1', CONTENT_STUDIO_FAKE_MUSIC: '1' },
      home,
    )

    expect((await workers.images.ready()).ok).toBe(true)
    expect((await workers.music.ready('short')).ok).toBe(true)
  })
})
