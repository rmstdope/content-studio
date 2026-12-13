/**
 * When a take is smaller than the size the game lists for it, it is upscaled (Real-ESRGAN) on the
 * way to the game, before it is cut and brought to the look (as-lneo).
 */
import type { LookSize } from './imageLook'
import { cropWindow } from './imagePixels'

/** How many times larger each way the upscaler makes a picture: one set of weights each. */
export type UpscaleFactor = 2 | 4

/** The folder the weights are read from, under the person's home folder. */
export const UPSCALER_HOME = '~/.cache/realesrgan'

const RELEASES = 'https://github.com/xinntao/Real-ESRGAN/releases/download'

/** The official Real-ESRGAN weights (BSD-3) each factor runs: the file and where it comes from. */
export const UPSCALER_WEIGHTS: Record<UpscaleFactor, { file: string; url: string }> = {
  2: {
    file: 'RealESRGAN_x2plus.pth',
    url: `${RELEASES}/v0.2.1/RealESRGAN_x2plus.pth`,
  },
  4: {
    file: 'RealESRGAN_x4plus.pth',
    url: `${RELEASES}/v0.1.0/RealESRGAN_x4plus.pth`,
  },
}

/** The command that downloads a factor's weights into the folder the studio reads. */
export function weightsCommand(factor: UpscaleFactor): string {
  const { file, url } = UPSCALER_WEIGHTS[factor]
  return `curl -L --create-dirs -o ${UPSCALER_HOME}/${file} ${url}`
}

/**
 * The factor a take of size `from` needs to reach `size`: null when what bringing it keeps of it
 * is already that large, else 2 when doubling covers it, else 4.
 */
export function upscaleFactor(from: LookSize, size: LookSize): UpscaleFactor | null {
  const cut = cropWindow(from, size)
  if (cut.width >= size.width && cut.height >= size.height) return null
  return cut.width * 2 >= size.width && cut.height * 2 >= size.height ? 2 : 4
}

/** The size the take is upscaled to: scaled, in its own shape, so that its cut covers `size`. */
export function upscaledSize(from: LookSize, size: LookSize): LookSize {
  const cut = cropWindow(from, size)
  const scale = Math.max(size.width / cut.width, size.height / cut.height)
  // A scale that lands on a whole number is not rounded up past it by the arithmetic.
  const side = (length: number) => Math.ceil(length * scale - 1e-6)
  return { width: side(from.width), height: side(from.height) }
}
