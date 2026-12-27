import { describe, expect, it } from 'bun:test'
import { homedir } from 'node:os'
import { thisComputersFolders } from './modelFolders'
import { createSerial } from './serial'
import { createRealEsrganUpscaler, missingUpscaler } from './upscaler'

const folders = thisComputersFolders(process.env, homedir())

// Live: upscales one small picture with each weight file through the real worker, which installs
// torch the first time. Opt in with CONTENT_STUDIO_LIVE_UPSCALE=1; the weights are read from
// ~/.cache/realesrgan, or from CONTENT_STUDIO_LIVE_UPSCALE_DIR.
const dir = process.env.CONTENT_STUDIO_LIVE_UPSCALE_DIR ?? folders.upscaler
const live =
  process.env.CONTENT_STUDIO_LIVE_UPSCALE === '1' &&
  Bun.which('uv') !== null &&
  !missingUpscaler(dir, 2) &&
  !missingUpscaler(dir, 4)

describe.skipIf(!live)('createRealEsrganUpscaler, with the real worker', () => {
  for (const factor of [2, 4] as const) {
    it(
      `gives the size asked with the x${factor} weights, the same bytes each time`,
      async () => {
        const data = new Uint8Array(600 * 560 * 4).map((_, i) =>
          i % 4 === 3 ? 255 : (i * 7) % 251,
        )
        const picture = { width: 600, height: 560, data }
        const run = async () => {
          const upscaler = createRealEsrganUpscaler({ dir, queue: createSerial() })
          try {
            return await upscaler.upscale(picture, factor, { width: 1100, height: 1027 })
          } finally {
            await upscaler.close()
          }
        }
        const first = await run()
        expect([first.width, first.height]).toEqual([1100, 1027])
        expect(Bun.hash((await run()).data)).toBe(Bun.hash(first.data))
      },
      30 * 60_000,
    )
  }
})
