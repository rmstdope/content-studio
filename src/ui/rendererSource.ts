import { cropWindow } from '../core/imagePixels'

/** What the motion renderer is given to redraw: a picture and its size in pixels. */
export interface RendererSource {
  image: CanvasImageSource
  width: number
  height: number
}

/**
 * The picture for the renderer, cut as the game cuts it to the shape of `size` when it has another
 * (what the model made of a take), so an effect's spot falls on the same things as on the game's
 * picture. The whole picture when it already has the shape, or no canvas can be had to cut it on.
 */
export function rendererSource(
  image: CanvasImageSource & { naturalWidth: number; naturalHeight: number },
  size: { width: number; height: number },
  canvas: () => HTMLCanvasElement = () => document.createElement('canvas'),
): RendererSource {
  const picture = { width: image.naturalWidth, height: image.naturalHeight }
  const whole = { image, ...picture }
  const crop = cropWindow(picture, size)
  if (crop.width === picture.width && crop.height === picture.height) return whole
  const cut = canvas()
  cut.width = crop.width
  cut.height = crop.height
  const context = cut.getContext('2d')
  if (!context) return whole
  context.drawImage(image, crop.x, crop.y, crop.width, crop.height, 0, 0, crop.width, crop.height)
  return { image: cut, width: crop.width, height: crop.height }
}
