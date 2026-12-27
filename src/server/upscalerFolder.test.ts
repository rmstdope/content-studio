import { afterAll, describe, expect, it } from 'bun:test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { UPSCALER_WEIGHTS } from '../core/upscale'
import { projectJson, tempRepo } from '../../test/helpers'
import { createFakeImages } from '../services/imagesFake'
import { startServer } from './index'
import { until } from './test-support'

/**
 * What the page is told to download for a take that waits for the upscaler, by a studio whose
 * upscaler folder holds the weights or not.
 */
async function toDownload(weights: boolean): Promise<string[] | undefined> {
  const root = tempRepo({
    'content-studio.json': projectJson({
      images: {
        from: { part: 'tts/{part}/images.json' },
        clips: 'web/images',
        manifest: 'web/images/manifest.json',
        takeSize: { longSide: 256 },
      },
    }),
    'tts/act1/images.json': [
      { id: 'inn', title: 'Inn', text: 'a low inn', width: 640, height: 400 },
    ],
    'content-studio/images/edits.json': {
      style: { look: 'pixel art', keepOut: 'text', parts: {} },
      images: {},
    },
  })
  const upscaler = join(root, 'upscaler')
  mkdirSync(upscaler)
  if (weights) {
    for (const { file } of Object.values(UPSCALER_WEIGHTS)) writeFileSync(join(upscaler, file), '')
  }
  let refused = false
  const server = startServer({
    projectFile: join(root, 'content-studio.json'),
    port: 0,
    images: createFakeImages(0),
    // The take never reaches the game, so it waits for the upscaler.
    upscaler: {
      upscale: async () => {
        refused = true
        throw new Error('not now')
      },
    },
    folders: { upscaler },
  })
  afterAll(() => server.stop(true))
  const get = async (path: string) => (await fetch(new URL(path, server.url))).json()
  await fetch(new URL('/api/images/inn/takes', server.url), {
    method: 'POST',
    headers: { origin: server.url.origin, 'content-type': 'application/json' },
    body: JSON.stringify({ count: 1 }),
  })
  await until(() => refused || !weights)
  type Notice = { download: string[] } | null
  let notice = null as Notice
  for (let i = 0; i < 200 && !notice; i++) {
    notice = ((await get('/api/images/notices')) as { upscaleNotice: Notice }).upscaleNotice
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  return notice?.download
}

describe('the upscaler folder a studio is given', () => {
  it('is where the take notices look for the weights', async () => {
    expect(await toDownload(true)).toEqual([])
    expect(await toDownload(false)).toHaveLength(1)
  })
})
