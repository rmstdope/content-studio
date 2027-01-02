import type { GlbRig } from './glb'

/**
 * A humanoid's mesh moved by the studio's stock movements (§8.15, Watching a mesh move). The
 * movements are kept apart from any skeleton: for each bone, how it is turned in the world from
 * where it rests, so they fit a mesh whatever its build and however its arms hang.
 */

type Vector = [number, number, number]
/** A turn, as x, y, z, w. */
type Turn = [number, number, number, number]

/** The movements, as `scripts/motions.ts` writes them. */
export interface Motions {
  /** The bones they move, by the names `blender/rig_humanoid.py` gives. */
  bones: string[]
  /** Where the hips rest in the skeleton the movements were made on. */
  hips: number[]
  /** The way each limb bone points at rest in that skeleton, by bone. */
  aims: Record<string, number[]>
  clips: MotionClip[]
}

/** One movement. */
export interface MotionClip {
  name: string
  /** Its frames a second. */
  rate: number
  /** It ends where it starts, to be played round and round. */
  loops: boolean
  /** For each frame and each bone, the turn from rest, in the world: four numbers. */
  turns: number[]
  /** For each frame, where the hips are: three numbers. */
  hips: number[]
}

/**
 * The bone a limb bone points at, which says which way it lies. A shoulder is left as the mesh has
 * it: laid another way it would move where the arm starts.
 */
export const POINTS_AT: Record<string, string> = Object.fromEntries(
  ['Left', 'Right'].flatMap((side) =>
    [
      ['UpperArm', 'LowerArm'],
      ['LowerArm', 'Hand'],
      ['UpperLeg', 'LowerLeg'],
      ['LowerLeg', 'Foot'],
      ['Foot', 'Toes'],
    ].map(([from, to]) => [side + from, side + to]),
  ),
)

/** The bones with no bone to point at, which lie as the one before them does. */
const LIES_AS: Record<string, string> = {
  LeftHand: 'LeftLowerArm',
  RightHand: 'RightLowerArm',
  LeftToes: 'LeftFoot',
  RightToes: 'RightFoot',
}

/** The seconds a movement that does not go round rests at its end before it starts again. */
export const REST_AT_END = 0.7

const NO_TURN: Turn = [0, 0, 0, 1]

function timesTurn(a: Turn, b: Turn): Turn {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ]
}

const back = (q: Turn): Turn => [-q[0], -q[1], -q[2], q[3]]

function unit(q: Turn): Turn {
  const length = Math.hypot(...q) || 1
  return [q[0] / length, q[1] / length, q[2] / length, q[3] / length]
}

/** A point turned. */
function turned(q: Turn, [x, y, z]: Vector): Vector {
  const [a, b, c, w] = q
  const tx = 2 * (b * z - c * y)
  const ty = 2 * (c * x - a * z)
  const tz = 2 * (a * y - b * x)
  return [
    x + w * tx + (b * tz - c * ty),
    y + w * ty + (c * tx - a * tz),
    z + w * tz + (a * ty - b * tx),
  ]
}

/** The turn of a 4×4 matrix by column, whatever its scale. */
export function turnOf(m: ArrayLike<number>): Turn {
  const axis = (at: number): Vector => {
    const length = Math.hypot(m[at]!, m[at + 1]!, m[at + 2]!) || 1
    return [m[at]! / length, m[at + 1]! / length, m[at + 2]! / length]
  }
  const [m00, m10, m20] = axis(0)
  const [m01, m11, m21] = axis(4)
  const [m02, m12, m22] = axis(8)
  const trace = m00 + m11 + m22
  if (trace > 0) {
    const s = Math.sqrt(trace + 1) * 2
    return unit([(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, s / 4])
  }
  if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1 + m00 - m11 - m22) * 2
    return unit([s / 4, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s])
  }
  if (m11 > m22) {
    const s = Math.sqrt(1 + m11 - m00 - m22) * 2
    return unit([(m01 + m10) / s, s / 4, (m12 + m21) / s, (m02 - m20) / s])
  }
  const s = Math.sqrt(1 + m22 - m00 - m11) * 2
  return unit([(m02 + m20) / s, (m12 + m21) / s, s / 4, (m10 - m01) / s])
}

const placeOf = (m: ArrayLike<number>): Vector => [m[12]!, m[13]!, m[14]!]

/** The shortest turn that takes one way to another; both of length one. */
export function turnBetween(from: Vector, to: Vector): Turn {
  const dot = from[0] * to[0] + from[1] * to[1] + from[2] * to[2]
  if (dot < -0.999999) {
    // Straight back: half round, about any line across.
    const across: Vector = Math.abs(from[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]
    const [x, y, z] = [
      from[1] * across[2] - from[2] * across[1],
      from[2] * across[0] - from[0] * across[2],
      from[0] * across[1] - from[1] * across[0],
    ]
    return unit([x, y, z, 0])
  }
  return unit([
    from[1] * to[2] - from[2] * to[1],
    from[2] * to[0] - from[0] * to[2],
    from[0] * to[1] - from[1] * to[0],
    1 + dot,
  ])
}

/** The way from one place to another, of length one; null when they are the same place. */
export function wayTo(from: Vector, to: Vector): Vector | null {
  const way: Vector = [to[0] - from[0], to[1] - from[1], to[2] - from[2]]
  const length = Math.hypot(...way)
  return length < 1e-6 ? null : [way[0] / length, way[1] / length, way[2] / length]
}

/** How long a movement takes, once through. */
export function clipSeconds(clip: MotionClip): number {
  return (clip.hips.length / 3 - 1) / clip.rate
}

/** The frame of a movement shown so long after it began, as a place between two frames. */
export function frameAt(clip: MotionClip, seconds: number): number {
  const length = clipSeconds(clip)
  if (length <= 0) return 0
  const round = clip.loops ? length : length + REST_AT_END
  const within = ((seconds % round) + round) % round
  return Math.min(within, length) * clip.rate
}

/** Moves a mesh by the movements: made once for a mesh, then asked for each moment. */
export interface Mover {
  /**
   * Where each corner of the mesh is, and the way it faces, at a frame of a movement. The two
   * lists are the mover's own, written over by the next call.
   */
  at(clip: MotionClip, frame: number): { positions: Float32Array; normals: Float32Array }
}

/** A mover of the mesh by the movements. */
export function createMover(rig: GlbRig, motions: Motions): Mover {
  const count = rig.bones.length
  const restTurn = rig.bones.map((bone) => turnOf(bone.rest))
  const restPlace = rig.bones.map((bone) => placeOf(bone.rest))
  const byName = new Map(rig.bones.map((bone, at) => [bone.name, at]))
  const moved = rig.bones.map((bone) => motions.bones.indexOf(bone.name))
  // Where a bone is from the one it hangs from, and how it is turned from it, at rest.
  const offset = rig.bones.map((bone, at): Vector => {
    if (bone.parent < 0) return restPlace[at]!
    const [x, y, z] = restPlace[at]!
    const [px, py, pz] = restPlace[bone.parent]!
    return turned(back(restTurn[bone.parent]!), [x - px, y - py, z - pz])
  })
  const hangs = rig.bones.map((bone, at) =>
    bone.parent < 0 ? restTurn[at]! : timesTurn(back(restTurn[bone.parent]!), restTurn[at]!),
  )
  // A limb that rests another way than the movements' own is first laid as theirs.
  const lay = (name: string): Turn => {
    const at = byName.get(name)
    const to = byName.get(POINTS_AT[name] ?? '')
    const aim = motions.aims[name]
    if (at === undefined || to === undefined || !aim) return NO_TURN
    const way = wayTo(restPlace[at]!, restPlace[to]!)
    return way ? turnBetween(way, [aim[0]!, aim[1]!, aim[2]!]) : NO_TURN
  }
  const laid = rig.bones.map((bone, at) =>
    timesTurn(lay(LIES_AS[bone.name] ?? bone.name), restTurn[at]!),
  )
  const hips = byName.get('Hips')
  const grown = hips === undefined ? 1 : restPlace[hips]![1] / (motions.hips[1] || 1)

  const corners = rig.mesh.positions.length / 3
  const positions = new Float32Array(corners * 3)
  const normals = new Float32Array(corners * 3)
  const turns: Turn[] = new Array<Turn>(count).fill(NO_TURN)
  const places: Vector[] = new Array<Vector>(count).fill([0, 0, 0])
  // For each bone, what takes a corner at rest to where it is now: 3 rows of 4.
  const moves = new Float32Array(count * 12)
  const put = new Float64Array(6)

  return {
    at(clip, frame) {
      const frames = clip.hips.length / 3
      const first = Math.max(0, Math.min(frames - 1, Math.floor(frame)))
      const next = Math.min(frames - 1, first + 1)
      const share = Math.max(0, Math.min(1, frame - first))
      const width = motions.bones.length * 4
      const turnAt = (bone: number): Turn => {
        const a = first * width + bone * 4
        const b = next * width + bone * 4
        const t = clip.turns
        // The same turn is written two ways; the nearer one is the one to go towards.
        const same =
          t[a]! * t[b]! + t[a + 1]! * t[b + 1]! + t[a + 2]! * t[b + 2]! + t[a + 3]! * t[b + 3]!
        const sign = same < 0 ? -share : share
        return unit([
          t[a]! * (1 - share) + t[b]! * sign,
          t[a + 1]! * (1 - share) + t[b + 1]! * sign,
          t[a + 2]! * (1 - share) + t[b + 2]! * sign,
          t[a + 3]! * (1 - share) + t[b + 3]! * sign,
        ])
      }
      for (let bone = 0; bone < count; bone++) {
        const parent = rig.bones[bone]!.parent
        const from = moved[bone]!
        turns[bone] =
          from >= 0
            ? timesTurn(turnAt(from), laid[bone]!)
            : parent < 0
              ? restTurn[bone]!
              : timesTurn(turns[parent]!, hangs[bone]!)
        if (bone === hips) {
          const rest = restPlace[bone]!
          places[bone] = [0, 1, 2].map((k) => {
            const a = clip.hips[first * 3 + k]!
            const b = clip.hips[next * 3 + k]!
            return rest[k]! + (a + (b - a) * share - motions.hips[k]!) * grown
          }) as Vector
        } else if (parent < 0) {
          places[bone] = restPlace[bone]!
        } else {
          const [x, y, z] = turned(turns[parent]!, offset[bone]!)
          const [px, py, pz] = places[parent]!
          places[bone] = [x + px, y + py, z + pz]
        }
        // The bone's place in the world now, after the corner is taken into the bone's own space.
        const [x, y, z, w] = turns[bone]!
        const r = [
          1 - 2 * (y * y + z * z),
          2 * (x * y - z * w),
          2 * (x * z + y * w),
          2 * (x * y + z * w),
          1 - 2 * (x * x + z * z),
          2 * (y * z - x * w),
          2 * (x * z - y * w),
          2 * (y * z + x * w),
          1 - 2 * (x * x + y * y),
        ]
        const bind = rig.binds.subarray(bone * 16, bone * 16 + 16)
        for (let row = 0; row < 3; row++) {
          for (let column = 0; column < 4; column++) {
            moves[bone * 12 + row * 4 + column] =
              r[row * 3]! * bind[column * 4]! +
              r[row * 3 + 1]! * bind[column * 4 + 1]! +
              r[row * 3 + 2]! * bind[column * 4 + 2]! +
              (column === 3 ? places[bone]![row]! : 0)
          }
        }
      }
      const from = rig.mesh.positions
      const facing = rig.mesh.normals
      for (let corner = 0; corner < corners; corner++) {
        const x = from[corner * 3]!
        const y = from[corner * 3 + 1]!
        const z = from[corner * 3 + 2]!
        const a = facing[corner * 3]!
        const b = facing[corner * 3 + 1]!
        const c = facing[corner * 3 + 2]!
        let total = 0
        put.fill(0)
        for (let k = 0; k < 4; k++) {
          const weight = rig.weights[corner * 4 + k]!
          if (weight <= 0) continue
          total += weight
          const m = rig.joints[corner * 4 + k]! * 12
          for (let row = 0; row < 3; row++) {
            const at = m + row * 4
            put[row]! +=
              weight * (moves[at]! * x + moves[at + 1]! * y + moves[at + 2]! * z + moves[at + 3]!)
            put[row + 3]! += weight * (moves[at]! * a + moves[at + 1]! * b + moves[at + 2]! * c)
          }
        }
        // A corner no bone moves stays where it rests.
        for (let row = 0; row < 3; row++) {
          positions[corner * 3 + row] = total > 0 ? put[row]! / total : from[corner * 3 + row]!
          normals[corner * 3 + row] = total > 0 ? put[row + 3]! : facing[corner * 3 + row]!
        }
      }
      return { positions, normals }
    },
  }
}

/** The box a mesh is watched in as it moves: its own, widened to hold a stride and a fall. */
export function movingBox(rig: GlbRig): { min: Vector; max: Vector } {
  const { min, max } = rig.mesh
  const reach = (max[1] - min[1]) * 0.6
  const [x, z] = [(min[0] + max[0]) / 2, (min[2] + max[2]) / 2]
  return {
    min: [Math.min(min[0], x - reach), min[1], Math.min(min[2], z - reach)],
    max: [Math.max(max[0], x + reach), max[1], Math.max(max[2], z + reach)],
  }
}
