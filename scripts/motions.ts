/**
 * Writes the studio's stock movements, `src/core/stockMotions.json`, from Quaternius's Universal
 * Animation Library (Standard, CC0): `bun scripts/motions.ts <the library's GLB>`.
 *
 * The library is not kept here. Each movement is written as what `core/meshMotion.ts` plays: for
 * each bone the studio's skeleton has, its turn in the world from where it rests, 30 times a
 * second, and where the hips are.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { POINTS_AT, turnOf, wayTo, type Motions } from '../src/core/meshMotion'

/** The studio's bones (`blender/rig_humanoid.py`), and the library's names for them. */
const BONES: Record<string, string> = {
  Hips: 'pelvis',
  Spine: 'spine_01',
  Chest: 'spine_02',
  UpperChest: 'spine_03',
  Neck: 'neck_01',
  Head: 'Head',
  ...Object.fromEntries(
    (
      [
        ['Left', 'l'],
        ['Right', 'r'],
      ] as const
    ).flatMap(([side, end]) =>
      (
        [
          ['Shoulder', 'clavicle'],
          ['UpperArm', 'upperarm'],
          ['LowerArm', 'lowerarm'],
          ['Hand', 'hand'],
          ['UpperLeg', 'thigh'],
          ['LowerLeg', 'calf'],
          ['Foot', 'foot'],
          ['Toes', 'ball'],
        ] as const
      ).map(([ours, theirs]) => [side + ours, `${theirs}_${end}`]),
    ),
  ),
}

/** The movements kept, by the name the page shows, with the library's clip. */
const CLIPS: { name: string; clip: string; loops: boolean }[] = [
  { name: 'Standing', clip: 'Idle_Loop', loops: true },
  { name: 'Walking', clip: 'Walk_Loop', loops: true },
  { name: 'Running', clip: 'Jog_Fwd_Loop', loops: true },
  { name: 'Sprinting', clip: 'Sprint_Loop', loops: true },
  { name: 'Sword blow', clip: 'Sword_Attack', loops: false },
  { name: 'Punch', clip: 'Punch_Cross', loops: false },
  { name: 'Spell', clip: 'Spell_Simple_Shoot', loops: false },
  { name: 'Being hit', clip: 'Hit_Chest', loops: false },
  { name: 'Rolling', clip: 'Roll', loops: false },
  { name: 'Falling', clip: 'Death01', loops: false },
]

const RATE = 30

type Matrix = number[]
interface Node {
  name?: string
  children?: number[]
  translation?: number[]
  rotation?: number[]
  scale?: number[]
}

const library = process.argv[2]
if (!library) throw new Error('give the library’s GLB')
const bytes = readFileSync(library)
const jsonLength = bytes.readUInt32LE(12)
const gltf = JSON.parse(bytes.subarray(20, 20 + jsonLength).toString()) as {
  scenes: { nodes: number[] }[]
  nodes: Node[]
  accessors: { bufferView: number; byteOffset?: number; count: number; type: string }[]
  bufferViews: { byteOffset?: number }[]
  animations: {
    name: string
    channels: { sampler: number; target: { node: number; path: string } }[]
    samplers: { input: number; output: number }[]
  }[]
}
const binary = bytes.subarray(28 + jsonLength)

/** The floats of an accessor. */
function floats(at: number): Float32Array {
  const accessor = gltf.accessors[at]!
  const width = { SCALAR: 1, VEC3: 3, VEC4: 4 }[accessor.type]!
  const start =
    (gltf.bufferViews[accessor.bufferView]!.byteOffset ?? 0) + (accessor.byteOffset ?? 0)
  return new Float32Array(
    binary.buffer.slice(
      binary.byteOffset + start,
      binary.byteOffset + start + accessor.count * width * 4,
    ),
  )
}

function times(a: Matrix, b: Matrix): Matrix {
  return Array.from({ length: 16 }, (_, i) => {
    const row = i % 4
    const column = i - row
    return [0, 1, 2, 3].reduce((sum, k) => sum + a[k * 4 + row]! * b[column + k]!, 0)
  })
}

function placement(t: ArrayLike<number>, r: ArrayLike<number>, s: ArrayLike<number>): Matrix {
  const [x, y, z, w] = [r[0]!, r[1]!, r[2]!, r[3]!]
  return [
    (1 - 2 * (y * y + z * z)) * s[0]!,
    2 * (x * y + z * w) * s[0]!,
    2 * (x * z - y * w) * s[0]!,
    0,
    2 * (x * y - z * w) * s[1]!,
    (1 - 2 * (x * x + z * z)) * s[1]!,
    2 * (y * z + x * w) * s[1]!,
    0,
    2 * (x * z + y * w) * s[2]!,
    2 * (y * z - x * w) * s[2]!,
    (1 - 2 * (x * x + y * y)) * s[2]!,
    0,
    t[0]!,
    t[1]!,
    t[2]!,
    1,
  ]
}

type Local = {
  translation: ArrayLike<number>
  rotation: ArrayLike<number>
  scale: ArrayLike<number>
}

/** Where every node is in the world, given where each is in its parent. */
function worlds(local: (node: number) => Local): Matrix[] {
  const out: Matrix[] = []
  const walk = (at: number, parent: Matrix | null) => {
    const { translation, rotation, scale } = local(at)
    const own = placement(translation, rotation, scale)
    out[at] = parent ? times(parent, own) : own
    for (const child of gltf.nodes[at]!.children ?? []) walk(child, out[at]!)
  }
  for (const root of gltf.scenes[0]!.nodes) walk(root, null)
  return out
}

const rest = (node: number): Local => ({
  translation: gltf.nodes[node]!.translation ?? [0, 0, 0],
  rotation: gltf.nodes[node]!.rotation ?? [0, 0, 0, 1],
  scale: gltf.nodes[node]!.scale ?? [1, 1, 1],
})

const names = Object.keys(BONES)
const nodeOf = names.map((name) => {
  const at = gltf.nodes.findIndex((node) => node.name === BONES[name])
  if (at < 0) throw new Error(`the library has no ${BONES[name]}`)
  return at
})
const atRest = worlds(rest)
const back = (q: number[]) => [-q[0]!, -q[1]!, -q[2]!, q[3]!]
const timesTurn = (a: number[], b: number[]) => [
  a[3]! * b[0]! + a[0]! * b[3]! + a[1]! * b[2]! - a[2]! * b[1]!,
  a[3]! * b[1]! - a[0]! * b[2]! + a[1]! * b[3]! + a[2]! * b[0]!,
  a[3]! * b[2]! + a[0]! * b[1]! - a[1]! * b[0]! + a[2]! * b[3]!,
  a[3]! * b[3]! - a[0]! * b[0]! - a[1]! * b[1]! - a[2]! * b[2]!,
]
const restTurns = nodeOf.map((node) => turnOf(atRest[node]!))
const placeOf = (m: Matrix): [number, number, number] => [m[12]!, m[13]!, m[14]!]
const short = (value: number) => Number(value.toFixed(4))

const aims: Record<string, number[]> = {}
for (const [from, to] of Object.entries(POINTS_AT)) {
  const way = wayTo(
    placeOf(atRest[nodeOf[names.indexOf(from)]!]!),
    placeOf(atRest[nodeOf[names.indexOf(to)]!]!),
  )
  if (!way) throw new Error(`${from} has no length`)
  aims[from] = way.map(short)
}

const clips = CLIPS.map(({ name, clip, loops }) => {
  const animation = gltf.animations.find((a) => a.name === clip)
  if (!animation) throw new Error(`the library has no ${clip}`)
  const tracks = new Map<string, { times: Float32Array; values: Float32Array }>()
  let length = 0
  for (const channel of animation.channels) {
    const sampler = animation.samplers[channel.sampler]!
    const times = floats(sampler.input)
    length = Math.max(length, times[times.length - 1]!)
    tracks.set(`${channel.target.node} ${channel.target.path}`, {
      times,
      values: floats(sampler.output),
    })
  }
  /** A track's value at a time, between its two nearest keys. */
  const valueAt = (node: number, path: keyof Local, seconds: number): ArrayLike<number> => {
    const track = tracks.get(`${node} ${path}`)
    if (!track) return rest(node)[path]
    const width = path === 'rotation' ? 4 : 3
    let next = track.times.findIndex((time) => time >= seconds)
    if (next < 0) next = track.times.length - 1
    const first = Math.max(0, next - 1)
    const span = track.times[next]! - track.times[first]!
    const share = span > 0 ? (seconds - track.times[first]!) / span : 0
    const a = track.values.subarray(first * width, first * width + width)
    const b = track.values.subarray(next * width, next * width + width)
    const sign =
      width === 4 && a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]! + a[3]! * b[3]! < 0 ? -1 : 1
    const mixed = Array.from(a, (value, k) => value * (1 - share) + b[k]! * sign * share)
    const size = width === 4 ? Math.hypot(...mixed) || 1 : 1
    return mixed.map((value) => value / size)
  }
  const frames = Math.round(length * RATE) + 1
  const turns: number[] = []
  const hips: number[] = []
  for (let frame = 0; frame < frames; frame++) {
    const seconds = Math.min(frame / RATE, length)
    const now = worlds((node) => ({
      translation: valueAt(node, 'translation', seconds),
      rotation: valueAt(node, 'rotation', seconds),
      scale: valueAt(node, 'scale', seconds),
    }))
    nodeOf.forEach((node, bone) => {
      turns.push(...timesTurn(turnOf(now[node]!), back(restTurns[bone]!)).map(short))
    })
    hips.push(...placeOf(now[nodeOf[0]!]!).map(short))
  }
  return { name, rate: RATE, loops, turns, hips }
})

const motions: Motions = {
  bones: names,
  hips: placeOf(atRest[nodeOf[0]!]!).map(short),
  aims,
  clips,
}
const file = join(import.meta.dir, '../src/core/stockMotions.json')
await Bun.write(file, JSON.stringify(motions) + '\n')
console.log(`${file}: ${clips.map((clip) => `${clip.name} ${clip.hips.length / 3}`).join(', ')}`)
console.log('hips at rest', motions.hips, 'aims', aims)
