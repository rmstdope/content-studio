import { describe, expect, it } from 'bun:test'
import { rendererSource } from './rendererSource'

const picture = (naturalWidth: number, naturalHeight: number) =>
  ({ naturalWidth, naturalHeight }) as HTMLImageElement

/** A canvas that notes what was drawn on it. */
function fakeCanvas() {
  const drawn: number[][] = []
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => ({
      drawImage: (_image: unknown, ...numbers: number[]) => drawn.push(numbers),
    }),
  }
  return { canvas: canvas as unknown as HTMLCanvasElement, drawn }
}

describe('the picture the renderer redraws', () => {
  it('is the picture itself when it has the image’s shape', () => {
    const image = picture(1024, 640)
    expect(rendererSource(image, { width: 320, height: 200 })).toEqual({
      image,
      width: 1024,
      height: 640,
    })
  })

  it('is cut in the middle to the image’s shape when it has another', () => {
    const { canvas, drawn } = fakeCanvas()
    const source = rendererSource(picture(1024, 1024), { width: 320, height: 200 }, () => canvas)
    expect(source).toEqual({ image: canvas, width: 1024, height: 640 })
    expect(drawn).toEqual([[0, 192, 1024, 640, 0, 0, 1024, 640]])
  })

  it('hands over the laid patches that have loaded, in order, asked for anew each time', () => {
    const image = picture(1024, 640)
    const first = picture(1024, 640)
    const loading = picture(0, 0)
    let laid = [first, loading]
    const source = rendererSource(image, { width: 320, height: 200 }, undefined, () => laid)
    expect(source.patches?.()).toEqual([first])
    const second = picture(320, 200)
    laid = [second, first]
    expect(source.patches?.()).toEqual([second, first])
  })

  it('cuts a laid patch of another shape as it cuts the picture, once', () => {
    const made: ReturnType<typeof fakeCanvas>[] = []
    const canvas = () => {
      made.push(fakeCanvas())
      return made.at(-1)!.canvas
    }
    const patch = picture(1024, 1024)
    const source = rendererSource(picture(1024, 1024), { width: 320, height: 200 }, canvas, () => [
      patch,
    ])
    expect(source.patches?.()).toEqual([made[1]!.canvas])
    expect(made[1]!.drawn).toEqual([[0, 192, 1024, 640, 0, 0, 1024, 640]])
    source.patches?.()
    expect(made).toHaveLength(2)
  })
})
