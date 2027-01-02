import { describe, expect, it } from 'bun:test'
import type { GlbRig } from './glb'
import {
  clipSeconds,
  createMover,
  frameAt,
  movingBox,
  REST_AT_END,
  turnBetween,
  turnOf,
  type MotionClip,
  type Motions,
} from './meshMotion'
import stock from './stockMotions.json'

const at = (x: number, y: number, z: number) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]

/** Hips with an arm that hangs straight down, and a corner at each bone. */
function rig(): GlbRig {
  const places: [string, number, [number, number, number]][] = [
    ['Hips', -1, [0, 1, 0]],
    ['LeftUpperArm', 0, [0.2, 1.4, 0]],
    ['LeftLowerArm', 1, [0.2, 1, 0]],
    ['LeftHand', 2, [0.2, 0.7, 0]],
  ]
  const corners = places.flatMap(([, , place]) => place)
  return {
    mesh: {
      positions: new Float32Array(corners),
      normals: new Float32Array(places.flatMap(() => [0, 0, 1])),
      uvs: new Float32Array(places.length * 2),
      indices: new Uint32Array([0, 1, 2]),
      texture: null,
      colour: [1, 1, 1],
      min: [0, 0.7, 0],
      max: [0.2, 1.4, 0],
    },
    bones: places.map(([name, parent, place]) => ({ name, parent, rest: at(...place) })),
    binds: new Float32Array(places.flatMap(([, , [x, y, z]]) => at(-x, -y, -z))),
    joints: new Uint16Array(places.flatMap((_, bone) => [bone, 0, 0, 0])),
    weights: new Float32Array(places.flatMap(() => [1, 0, 0, 0])),
  }
}

const BONES = ['Hips', 'LeftUpperArm', 'LeftLowerArm', 'LeftHand']
const still = (frames: number) =>
  Array.from({ length: frames }, () => BONES.flatMap(() => [0, 0, 0, 1])).flat()

function motions(clip: Partial<MotionClip> = {}, aims: Motions['aims'] = {}): Motions {
  return {
    bones: BONES,
    hips: [0, 2, 0],
    aims,
    clips: [
      { name: 'Still', rate: 30, loops: true, turns: still(2), hips: [0, 2, 0, 0, 2, 0], ...clip },
    ],
  }
}

const corner = (positions: Float32Array, n: number) =>
  [...positions.subarray(n * 3, n * 3 + 3)].map((value) => Number(value.toFixed(4)))

describe('a mesh moved by the stock movements', () => {
  it('rests as it was made when nothing turns and its limbs lie as the movements expect', () => {
    const moved = motions({}, { LeftUpperArm: [0, -1, 0], LeftLowerArm: [0, -1, 0] })
    const { positions } = createMover(rig(), moved).at(moved.clips[0]!, 0)
    expect(corner(positions, 0)).toEqual([0, 1, 0])
    expect(corner(positions, 3)).toEqual([0.2, 0.7, 0])
  })

  it('lays an arm that hangs as the movements were made with it, straight out', () => {
    const moved = motions({}, { LeftUpperArm: [1, 0, 0], LeftLowerArm: [1, 0, 0] })
    const { positions } = createMover(rig(), moved).at(moved.clips[0]!, 0)
    expect(corner(positions, 1)).toEqual([0.2, 1.4, 0])
    expect(corner(positions, 2)).toEqual([0.6, 1.4, 0])
    // The hand has nothing to point at and lies as the lower arm.
    expect(corner(positions, 3)).toEqual([0.9, 1.4, 0])
  })

  it('turns a bone in the world, and what hangs from it with it', () => {
    // The hips a quarter round, about the line to the front.
    const quarter = [0, 0, Math.SQRT1_2, Math.SQRT1_2]
    const turns = BONES.flatMap(() => quarter)
    const moved = motions(
      { turns: [...turns, ...turns] },
      { LeftUpperArm: [0, -1, 0], LeftLowerArm: [0, -1, 0] },
    )
    const { positions, normals } = createMover(rig(), moved).at(moved.clips[0]!, 0)
    expect(corner(positions, 0)).toEqual([0, 1, 0])
    expect(corner(positions, 1)).toEqual([-0.4, 1.2, 0])
    expect(corner(positions, 2)).toEqual([0, 1.2, 0])
    expect(corner(normals, 2)).toEqual([0, 0, 1])
  })

  it('moves alike a mesh whose bones rest turned, and a bone the movements do not name', () => {
    // Every bone rests a quarter round about the line to the front, and the lower arm is renamed.
    const turnedRest = (x: number, y: number, z: number) => [
      0,
      1,
      0,
      0,
      -1,
      0,
      0,
      0,
      0,
      0,
      1,
      0,
      x,
      y,
      z,
      1,
    ]
    const twisted = rig()
    twisted.bones = twisted.bones.map((bone) => ({
      ...bone,
      name: bone.name === 'LeftLowerArm' ? 'Sleeve' : bone.name,
      rest: turnedRest(bone.rest[12]!, bone.rest[13]!, bone.rest[14]!),
    }))
    // What takes a corner at rest into each bone's own space: the turn undone, after the move.
    twisted.binds = new Float32Array(
      twisted.bones.flatMap(({ rest: [, , , , , , , , , , , , x, y, z] }) => [
        ...[0, -1, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0],
        ...[-y!, x!, -z!, 1],
      ]),
    )
    const quarter = [0, 0, Math.SQRT1_2, Math.SQRT1_2]
    const turns = BONES.flatMap(() => quarter)
    const moved = motions({ turns: [...turns, ...turns] })
    const mover = createMover(twisted, moved)
    const { positions } = mover.at(moved.clips[0]!, 0)
    expect(corner(positions, 0)).toEqual([0, 1, 0])
    expect(corner(positions, 1)).toEqual([-0.4, 1.2, 0])
    // The sleeve hangs from the upper arm, so it is carried round with it.
    expect(corner(positions, 2)).toEqual([0, 1.2, 0])
    expect(corner(positions, 3)).toEqual([0.3, 1.2, 0])
  })

  it('moves the hips by the build of the mesh, not of the skeleton the movements were made on', () => {
    const moved = motions({ hips: [0, 2, 0, 0.4, 3, 0] })
    const mover = createMover(rig(), moved)
    // Half as tall: half as far.
    expect(corner(mover.at(moved.clips[0]!, 1).positions, 0)).toEqual([0.2, 1.5, 0])
    expect(corner(mover.at(moved.clips[0]!, 0.5).positions, 0)).toEqual([0.1, 1.25, 0])
  })

  it('leaves a corner no bone moves where it rests', () => {
    const still = rig()
    still.weights.fill(0, 4, 8)
    const moved = motions({ hips: [0, 3, 0, 0, 3, 0] })
    expect(corner(createMover(still, moved).at(moved.clips[0]!, 0).positions, 1)).toEqual([
      0.2, 1.4, 0,
    ])
  })

  it('goes round a movement that loops, and rests at the end of one that does not', () => {
    const round: MotionClip = {
      name: 'Round',
      rate: 30,
      loops: true,
      turns: [],
      hips: new Array(31 * 3).fill(0),
    }
    expect(clipSeconds(round)).toBe(1)
    expect(frameAt(round, 0.5)).toBeCloseTo(15)
    expect(frameAt(round, 1.5)).toBeCloseTo(15)
    const once = { ...round, loops: false }
    expect(frameAt(once, 1 + REST_AT_END / 2)).toBe(30)
    expect(frameAt(once, 1 + REST_AT_END + 0.5)).toBeCloseTo(15)
  })

  it('is watched in a box that holds a stride', () => {
    const { min, max } = movingBox(rig())
    expect(max[1] - min[1]).toBeCloseTo(0.7)
    expect(max[0] - min[0]).toBeCloseTo(0.84)
    expect(max[2] - min[2]).toBeCloseTo(0.84)
  })
})

describe('turns', () => {
  it('reads the turn of a matrix whatever its scale', () => {
    const [x, y, z, w] = turnOf([0, 2, 0, 0, -2, 0, 0, 0, 0, 0, 2, 0, 5, 6, 7, 1])
    expect([x, y, z, w].map((v) => Number(v.toFixed(4)))).toEqual([0, 0, 0.7071, 0.7071])
  })

  it('finds the turn from one way to another, straight back too', () => {
    expect(turnBetween([1, 0, 0], [1, 0, 0])).toEqual([0, 0, 0, 1])
    const half = turnBetween([1, 0, 0], [-1, 0, 0])
    expect(half[3]).toBe(0)
    expect(Math.hypot(...half)).toBeCloseTo(1)
  })
})

describe('the stock movements', () => {
  const motions: Motions = stock

  it('move the bones the studio gives a humanoid', () => {
    expect(motions.bones).toHaveLength(22)
    expect(motions.bones).toContain('LeftLowerLeg')
    expect(motions.clips.map((clip) => clip.name)).toEqual([
      'Standing',
      'Walking',
      'Running',
      'Sprinting',
      'Sword blow',
      'Punch',
      'Spell',
      'Being hit',
      'Rolling',
      'Falling',
    ])
  })

  it('hold a turn for every bone at every frame', () => {
    for (const clip of motions.clips) {
      const frames = clip.hips.length / 3
      expect(frames).toBeGreaterThan(1)
      expect(clip.turns).toHaveLength(frames * motions.bones.length * 4)
      expect(clip.turns.every(Number.isFinite)).toBe(true)
    }
  })
})
