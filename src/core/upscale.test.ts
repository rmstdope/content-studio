import { describe, expect, it } from 'bun:test'
import { cropWindow } from './imagePixels'
import { upscaledSize, upscaleFactor, UPSCALER_WEIGHTS, weightsCommand } from './upscale'

const at = (width: number, height: number) => ({ width, height })

describe('upscaleFactor', () => {
  it('is null when the take’s cut is at least as wide as the listed size', () => {
    expect(upscaleFactor(at(2560, 1440), at(1920, 1080))).toBeNull()
    expect(upscaleFactor(at(1024, 576), at(1024, 576))).toBeNull()
    expect(upscaleFactor(at(1024, 1024), at(512, 256))).toBeNull()
  })

  it('doubles when that covers the listed size, else quadruples', () => {
    expect(upscaleFactor(at(1024, 576), at(1920, 1080))).toBe(2)
    expect(upscaleFactor(at(2560, 1440), at(3840, 2160))).toBe(2)
    expect(upscaleFactor(at(1024, 576), at(3840, 2160))).toBe(4)
  })

  it('asks for what the cut of another shape needs, not the whole take', () => {
    // a square take cut to 2:1 keeps 1024 × 512
    expect(upscaleFactor(at(1024, 1024), at(2048, 1024))).toBe(2)
    expect(upscaleFactor(at(1024, 576), at(1024, 1024))).toBe(2)
  })
})

describe('upscaledSize', () => {
  it('scales the take so its cut is the listed size', () => {
    expect(upscaledSize(at(1024, 576), at(3840, 2160))).toEqual(at(3840, 2160))
    expect(upscaledSize(at(1024, 1024), at(2048, 1024))).toEqual(at(2048, 2048))
  })

  it('never falls short of the listed size after the cut', () => {
    const from = at(1024, 576)
    for (const size of [at(1920, 1080), at(1366, 768), at(3000, 2000), at(1025, 1025)]) {
      const cut = cropWindow(upscaledSize(from, size), size)
      expect(cut.width).toBeGreaterThanOrEqual(size.width)
      expect(cut.height).toBeGreaterThanOrEqual(size.height)
    }
  })
})

describe('weightsCommand', () => {
  it('downloads each weight file into the folder the studio reads', () => {
    expect(weightsCommand(2)).toBe(
      'curl -L --create-dirs -o ~/.cache/realesrgan/RealESRGAN_x2plus.pth ' +
        'https://github.com/xinntao/Real-ESRGAN/releases/download/v0.2.1/RealESRGAN_x2plus.pth',
    )
    expect(UPSCALER_WEIGHTS[4].file).toBe('RealESRGAN_x4plus.pth')
  })
})
