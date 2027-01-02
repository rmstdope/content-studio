import type { GlbMesh } from '../src/core/glb'

/** A box, by where it starts and ends along each axis: x across, y up, z front to back. */
export interface Box {
  x: [number, number]
  y: [number, number]
  z: [number, number]
}

/** The triangles of a box's six faces, by corner: bit 0 is x, bit 1 y, bit 2 z. */
const FACES = [
  [0, 2, 3, 1],
  [4, 5, 7, 6],
  [0, 1, 5, 4],
  [2, 6, 7, 3],
  [0, 4, 6, 2],
  [1, 3, 7, 5],
]

/** A mesh made of boxes, for tests of what is read from a mesh's shape. */
export function boxMesh(boxes: Box[]): GlbMesh {
  const positions: number[] = []
  const indices: number[] = []
  for (const box of boxes) {
    const first = positions.length / 3
    for (let corner = 0; corner < 8; corner++) {
      positions.push(box.x[corner & 1]!, box.y[(corner >> 1) & 1]!, box.z[(corner >> 2) & 1]!)
    }
    for (const [a, b, c, d] of FACES) {
      indices.push(...[a!, b!, c!, a!, c!, d!].map((i) => first + i))
    }
  }
  const along = (axis: number) => positions.filter((_, i) => i % 3 === axis)
  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(positions.length),
    uvs: new Float32Array((positions.length / 3) * 2),
    indices: new Uint32Array(indices),
    texture: null,
    colour: [1, 1, 1],
    min: [Math.min(...along(0)), Math.min(...along(1)), Math.min(...along(2))],
    max: [Math.max(...along(0)), Math.max(...along(1)), Math.max(...along(2))],
  }
}
