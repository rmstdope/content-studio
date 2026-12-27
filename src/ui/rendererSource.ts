import { cropWindow } from '../core/imagePixels'

/** A picture on the page, with its own size in pixels (0 until it has loaded). */
type Picture = CanvasImageSource & { naturalWidth: number; naturalHeight: number }

/** What the motion renderer is given to redraw: a picture and its size in pixels. */
export interface RendererSource {
  image: CanvasImageSource
  width: number
  height: number
  /** The patches laid over the picture now, in order, cut as the picture is; asked for anew each frame. */
  patches?: () => CanvasImageSource[]
}

/** `image` cut in the middle to the shape of `size`, as the game cuts it; itself when it has that shape or no canvas can be had. */
function cut(
  image: Picture,
  size: { width: number; height: number },
  canvas: () => HTMLCanvasElement,
): { image: CanvasImageSource; width: number; height: number } {
  const picture = { width: image.naturalWidth, height: image.naturalHeight }
  const whole = { image, ...picture }
  const crop = cropWindow(picture, size)
  if (crop.width === picture.width && crop.height === picture.height) return whole
  const made = canvas()
  made.width = crop.width
  made.height = crop.height
  const context = made.getContext('2d')
  if (!context) return whole
  context.drawImage(image, crop.x, crop.y, crop.width, crop.height, 0, 0, crop.width, crop.height)
  return { image: made, width: crop.width, height: crop.height }
}

/**
 * The picture for the renderer, cut as the game cuts it to the shape of `size` when it has another
 * (what the model made of a take), so an effect's spot falls on the same things as on the game's
 * picture. The whole picture when it already has the shape, or no canvas can be had to cut it on.
 * With `laid`, the patches laid over the picture go with it (those that have loaded, each cut the
 * same way, once), so an effect that redraws the picture redraws them too, as in the game.
 */
export function rendererSource(
  image: Picture,
  size: { width: number; height: number },
  canvas: () => HTMLCanvasElement = () => document.createElement('canvas'),
  laid?: () => readonly Picture[],
): RendererSource {
  const source: RendererSource = cut(image, size, canvas)
  if (!laid) return source
  const cuts = new Map<Picture, CanvasImageSource>()
  source.patches = () =>
    laid()
      .filter((patch) => patch.naturalWidth > 0 && patch.naturalHeight > 0)
      .map((patch) => {
        const had = cuts.get(patch)
        if (had) return had
        const made = cut(patch, size, canvas).image
        cuts.set(patch, made)
        return made
      })
  return source
}
