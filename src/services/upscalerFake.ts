import type { Upscaler } from './upscaler'

/**
 * A stand-in upscaler for tests and for working on the studio's own pages
 * (`CONTENT_STUDIO_FAKE_IMAGES=1`): every pixel repeated, no model.
 */
export function createFakeUpscaler(): Upscaler {
  return {
    async upscale(picture, _factor, size) {
      const data = new Uint8Array(size.width * size.height * 4)
      // Byte by byte: a view made per pixel costs the tests more than the rest of the copy.
      for (let y = 0; y < size.height; y++) {
        const sy = Math.floor((y * picture.height) / size.height)
        for (let x = 0; x < size.width; x++) {
          const from = (sy * picture.width + Math.floor((x * picture.width) / size.width)) * 4
          const to = (y * size.width + x) * 4
          for (let c = 0; c < 4; c++) data[to + c] = picture.data[from + c]!
        }
      }
      return { ...size, data }
    },
  }
}
