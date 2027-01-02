import { createContext } from 'react'
import { parseRig } from '../../../../core/glb'
import { createMover, movingBox, type Motions, type Mover } from '../../../../core/meshMotion'
import stock from '../../../../core/stockMotions.json'
import { canDraw, fetched, pictureOf, type LoadedMesh } from '../turn/kit'
import { createTurnRenderer, type TurnRenderer } from '../turn/renderer'

/** The studio's stock movements. */
export const MOTIONS: Motions = stock

/** A mesh got ready to be watched moving. */
export interface LoadedMover {
  /** The mesh as it rests, in the box it is watched in. */
  loaded: LoadedMesh
  mover: Mover
}

/** How a mesh is got ready and drawn moving in this browser; tests put their own in its place. */
export interface MotionKit {
  /** Whether this browser can show 3D. */
  supported(): boolean
  /** The mesh with its skeleton at `url`, ready to be moved; rejects when it cannot be read. */
  load(url: string): Promise<LoadedMover>
  /** Draws on the canvas; throws when it cannot. */
  renderer(canvas: HTMLCanvasElement): TurnRenderer
  /** Calls `draw` before each picture the screen shows, with the seconds gone; gives its stop. */
  everyFrame(draw: (seconds: number) => void): () => void
}

const browserKit: MotionKit = {
  supported: canDraw,
  async load(url) {
    const file = await fetched(url)
    const rig = parseRig(new Uint8Array(await file.arrayBuffer()))
    const mesh = { ...rig.mesh, ...movingBox(rig) }
    return {
      loaded: { mesh, picture: await pictureOf(rig.mesh) },
      mover: createMover(rig, MOTIONS),
    }
  },
  renderer: createTurnRenderer,
  everyFrame(draw) {
    let last: number | null = null
    let asked = requestAnimationFrame(function step(now) {
      draw(last === null ? 0 : (now - last) / 1000)
      last = now
      asked = requestAnimationFrame(step)
    })
    return () => cancelAnimationFrame(asked)
  },
}

/** The kit the screen of a moving mesh uses. */
export const MotionKitContext = createContext<MotionKit>(browserKit)
