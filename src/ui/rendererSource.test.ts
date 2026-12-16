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
})
