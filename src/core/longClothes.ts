/**
 * Whether a humanoid's clothes hide its legs (§8.15): a robe, a dress or a long skirt, told by the
 * mesh's shape at the shins.
 */
import type { GlbMesh } from './glb'

/** The heights, as shares of the mesh's, between which the shins are looked at, and how often. */
const SHIN_FROM = 0.1
const SHIN_TO = 0.2
const LEVELS = 11
/** How far out from the middle, as shares of the height, the legs are looked for. */
const LEGS_AT = Array.from({ length: 13 }, (_, i) => 0.03 + i * 0.01)
/**
 * How deep, front to back, the mesh must be in the middle against its shallower side to be one
 * piece of cloth there. Trousers that touch meet in much less than a leg's depth.
 */
const AS_DEEP = 0.75

/** A piece of the outline at one height: from one place across and deep to another. */
type Piece = [x0: number, z0: number, x1: number, z1: number]

/** The mesh's outline where it is cut at `height`. */
function outline({ positions, indices }: GlbMesh, height: number): Piece[] {
  const pieces: Piece[] = []
  for (let i = 0; i < indices.length; i += 3) {
    const corners = [indices[i]!, indices[i + 1]!, indices[i + 2]!].map((n) => n * 3)
    const ends: number[] = []
    for (let side = 0; side < 3; side++) {
      const a = corners[side]!
      const b = corners[(side + 1) % 3]!
      const [from, to] = [positions[a + 1]!, positions[b + 1]!]
      if (from < height === to < height) continue
      const share = (height - from) / (to - from)
      ends.push(
        positions[a]! + (positions[b]! - positions[a]!) * share,
        positions[a + 2]! + (positions[b + 2]! - positions[a + 2]!) * share,
      )
    }
    if (ends.length === 4) pieces.push(ends as Piece)
  }
  return pieces
}

/** How far apart the front and the back of the outline are at `x`; 0 where there is nothing. */
function depthAt(pieces: Piece[], x: number): number {
  let front = -Infinity
  let back = Infinity
  for (const [x0, z0, x1, z1] of pieces) {
    if (x0 <= x === x1 <= x) continue
    const z = z0 + ((z1 - z0) * (x - x0)) / (x1 - x0)
    front = Math.max(front, z)
    back = Math.min(back, z)
  }
  return front > back ? front - back : 0
}

/** Whether the mesh, facing +z on its feet, has its legs hidden by its clothes. */
export function hasLongClothes(mesh: GlbMesh): boolean {
  const height = mesh.max[1] - mesh.min[1]
  let hidden = 0
  for (let level = 0; level < LEVELS; level++) {
    const share = SHIN_FROM + ((SHIN_TO - SHIN_FROM) * level) / (LEVELS - 1)
    const pieces = outline(mesh, mesh.min[1] + height * share)
    const middle = depthAt(pieces, 0)
    const [left, right] = [1, -1].map((side) =>
      Math.max(...LEGS_AT.map((out) => depthAt(pieces, side * out * height))),
    )
    const leg = Math.min(left!, right!)
    if (leg > 0 && middle >= leg * AS_DEEP) hidden++
  }
  return hidden > LEVELS / 2
}
