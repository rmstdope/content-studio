import { createContext } from 'react'
import { parseGlb } from '../../../../core/glb'
import { fetchStudio } from '../../../api/core'
import lightUrl from './light.png'
import { createTurnRenderer, type LoadedMesh, type TurnRenderer } from './renderer'
import viewUrl from './view.png'

export type { LoadedMesh }

/** How a mesh is got ready and drawn in this browser; tests put their own in its place. */
export interface TurnKit {
  /** Whether this browser can show 3D. */
  supported(): boolean
  /** The mesh at `url`, ready to be drawn; rejects when it cannot be read. */
  load(url: string): Promise<LoadedMesh>
  /** Draws on the canvas; throws when it cannot. */
  renderer(canvas: HTMLCanvasElement): TurnRenderer
}

async function fetched(url: string): Promise<Blob> {
  const response = await fetchStudio(url)
  if (!response.ok) throw new Error(`${url} answered ${response.status}`)
  return response.blob()
}

/** A picture as its bytes are, with no colour management of the browser's. */
const bitmap = (blob: Blob) =>
  createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })

let lights: Promise<[ImageBitmap, ImageBitmap]> | null = null

/** The two pictures every mesh is lit with, read once; a read that failed is tried again. */
function light(): Promise<[ImageBitmap, ImageBitmap]> {
  lights ??= Promise.all([fetched(lightUrl).then(bitmap), fetched(viewUrl).then(bitmap)]).catch(
    (error: unknown) => {
      lights = null
      throw error
    },
  )
  return lights
}

const browserKit: TurnKit = {
  supported() {
    const gl = document.createElement('canvas').getContext('webgl2')
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
    return Boolean(gl)
  },
  async load(url) {
    const [file, [lit, view]] = await Promise.all([fetched(url), light()])
    const mesh = parseGlb(new Uint8Array(await file.arrayBuffer()))
    const picture = mesh.texture
      ? await bitmap(new Blob([mesh.texture.bytes as BlobPart], { type: mesh.texture.mime }))
      : null
    return { mesh, picture, light: lit, view }
  },
  renderer: createTurnRenderer,
}

/** The kit the full screen of a mesh uses. */
export const TurnKitContext = createContext<TurnKit>(browserKit)
