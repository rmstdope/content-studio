import { z } from 'zod'

/**
 * A mesh as it is drawn, read from a GLB as Blender and the mesh maker write one: triangles with
 * a normal and a place in one picture at each corner, all its parts joined.
 */
export interface GlbMesh {
  positions: Float32Array
  normals: Float32Array
  uvs: Float32Array
  indices: Uint32Array
  /** The picture its colours are in; null: it is one plain colour. */
  texture: { mime: string; bytes: Uint8Array } | null
  /** What its colours are multiplied by, linear. */
  colour: [number, number, number]
  /** The box it stands in. */
  min: [number, number, number]
  max: [number, number, number]
}

/** A bone of a mesh's skeleton, as it rests. */
export interface GlbBone {
  name: string
  /** The bone it hangs from, as a place in the list; -1: none. */
  parent: number
  /** Where it is in the world at rest, a 4×4 matrix by column. */
  rest: number[]
}

/** A mesh with the skeleton that moves it, read from a GLB as `blender/rig_humanoid.py` writes one. */
export interface GlbRig {
  /** The mesh as it rests. */
  mesh: GlbMesh
  /** Its bones, each after the one it hangs from. */
  bones: GlbBone[]
  /** For each bone, the 4×4 matrix that takes a corner at rest into the bone's own space. */
  binds: Float32Array
  /** For each corner, the four bones that move it. */
  joints: Uint16Array
  /** For each corner, how much each of its four bones moves it. */
  weights: Float32Array
}

const index = z.number().int().nonnegative()
const three = z.tuple([z.number(), z.number(), z.number()])

const GltfSchema = z.object({
  scene: index.optional(),
  scenes: z.array(z.object({ nodes: z.array(index).default([]) })).min(1),
  nodes: z.array(
    z.object({
      name: z.string().optional(),
      mesh: index.optional(),
      skin: index.optional(),
      children: z.array(index).optional(),
      matrix: z.array(z.number()).length(16).optional(),
      translation: three.optional(),
      rotation: z.tuple([z.number(), z.number(), z.number(), z.number()]).optional(),
      scale: three.optional(),
    }),
  ),
  meshes: z.array(
    z.object({
      primitives: z.array(
        z.object({
          attributes: z.object({
            POSITION: index,
            NORMAL: index,
            TEXCOORD_0: index.optional(),
            JOINTS_0: index.optional(),
            WEIGHTS_0: index.optional(),
          }),
          indices: index,
          material: index.optional(),
          mode: z.literal(4).optional(),
        }),
      ),
    }),
  ),
  skins: z
    .array(z.object({ joints: z.array(index).min(1), inverseBindMatrices: index.optional() }))
    .optional(),
  materials: z
    .array(
      z.object({
        pbrMetallicRoughness: z
          .object({
            baseColorFactor: z.array(z.number()).min(3).optional(),
            baseColorTexture: z.object({ index }).optional(),
          })
          .optional(),
      }),
    )
    .optional(),
  textures: z.array(z.object({ source: index })).optional(),
  images: z.array(z.object({ bufferView: index, mimeType: z.string() })).optional(),
  accessors: z.array(
    z.object({
      bufferView: index,
      byteOffset: index.default(0),
      componentType: z.number(),
      count: index,
      type: z.enum(['SCALAR', 'VEC2', 'VEC3', 'VEC4', 'MAT4']),
    }),
  ),
  bufferViews: z.array(
    z.object({ byteOffset: index.default(0), byteLength: index, byteStride: index.optional() }),
  ),
})

type Gltf = z.output<typeof GltfSchema>

const WIDTHS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 } as const

/** A 4×4 matrix, by column as glTF writes it. */
type Matrix = number[]

const IDENTITY: Matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]

function times(a: Matrix, b: Matrix): Matrix {
  return Array.from({ length: 16 }, (_, i) => {
    const row = i % 4
    const column = i - row
    return [0, 1, 2, 3].reduce((sum, k) => sum + a[k * 4 + row]! * b[column + k]!, 0)
  })
}

/** Where a node puts what it holds, within its parent. */
function placement(node: Gltf['nodes'][number]): Matrix {
  if (node.matrix) return node.matrix
  const [x, y, z, w] = node.rotation ?? [0, 0, 0, 1]
  const [sx, sy, sz] = node.scale ?? [1, 1, 1]
  const [tx, ty, tz] = node.translation ?? [0, 0, 0]
  return [
    (1 - 2 * (y * y + z * z)) * sx,
    2 * (x * y + z * w) * sx,
    2 * (x * z - y * w) * sx,
    0,
    2 * (x * y - z * w) * sy,
    (1 - 2 * (x * x + z * z)) * sy,
    2 * (y * z + x * w) * sy,
    0,
    2 * (x * z + y * w) * sz,
    2 * (y * z - x * w) * sz,
    (1 - 2 * (x * x + y * y)) * sz,
    0,
    tx,
    ty,
    tz,
    1,
  ]
}

/** The GLB's two chunks. */
function chunks(bytes: Uint8Array): { json: unknown; binary: Uint8Array } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (view.getUint32(0, true) !== 0x46546c67 || view.getUint32(8, true) > bytes.length) {
    throw new Error('not a whole GLB')
  }
  const jsonLength = view.getUint32(12, true)
  const json: unknown = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + jsonLength)))
  const binLength = view.getUint32(20 + jsonLength, true)
  const start = 28 + jsonLength
  return { json, binary: bytes.subarray(start, start + binLength) }
}

type Primitive = Gltf['meshes'][number]['primitives'][number]

/** A part of a GLB's mesh: where its node puts it, and the node. */
interface Part {
  primitive: Primitive
  world: Matrix
  node: number
}

/** A GLB opened: its parts, where every node is at rest, and the reading of its numbers. */
function opened(bytes: Uint8Array) {
  const { json, binary } = chunks(bytes)
  const gltf = GltfSchema.parse(json)

  const slice = (at: number) => {
    const view = gltf.bufferViews[at]
    if (!view || view.byteOffset + view.byteLength > binary.length) throw new Error('cut short')
    return {
      bytes: binary.subarray(view.byteOffset, view.byteOffset + view.byteLength),
      stride: view.byteStride,
    }
  }

  /** The numbers of an accessor, in order. */
  const numbers = (at: number): number[] => {
    const accessor = gltf.accessors[at]
    if (!accessor) throw new Error('no accessor')
    const { bytes, stride } = slice(accessor.bufferView)
    const size = { 5121: 1, 5123: 2, 5125: 4, 5126: 4 }[accessor.componentType]
    if (!size) throw new Error('unknown number type')
    const width = WIDTHS[accessor.type]
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const out = new Array<number>(accessor.count * width)
    for (let i = 0; i < accessor.count; i++) {
      const start = accessor.byteOffset + i * (stride ?? size * width)
      for (let k = 0; k < width; k++) {
        const place = start + k * size
        out[i * width + k] =
          accessor.componentType === 5126
            ? view.getFloat32(place, true)
            : accessor.componentType === 5125
              ? view.getUint32(place, true)
              : accessor.componentType === 5123
                ? view.getUint16(place, true)
                : view.getUint8(place)
      }
    }
    return out
  }

  const parts: Part[] = []
  const worlds = new Map<number, Matrix>()
  const parents = new Map<number, number>()
  const walk = (at: number, parent: Matrix, depth: number) => {
    const node = gltf.nodes[at]
    if (!node || depth > 32) throw new Error('a broken node tree')
    const world = times(parent, placement(node))
    worlds.set(at, world)
    if (node.mesh !== undefined) {
      const mesh = gltf.meshes[node.mesh]
      if (!mesh) throw new Error('no such mesh')
      for (const primitive of mesh.primitives) parts.push({ primitive, world, node: at })
    }
    for (const child of node.children ?? []) {
      parents.set(child, at)
      walk(child, world, depth + 1)
    }
  }
  for (const at of gltf.scenes[gltf.scene ?? 0]?.nodes ?? []) walk(at, IDENTITY, 0)
  if (!parts.length) throw new Error('nothing to draw')
  return { gltf, slice, numbers, parts, worlds, parents }
}

/** The parts of an opened GLB as one mesh, each put where `world` says. */
function joined(
  { gltf, slice, numbers }: ReturnType<typeof opened>,
  parts: { primitive: Primitive; world: Matrix }[],
): GlbMesh {
  const positions: number[] = []
  const normals: number[] = []
  const uvs: number[] = []
  const indices: number[] = []
  const min: [number, number, number] = [Infinity, Infinity, Infinity]
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity]
  for (const { primitive, world: m } of parts) {
    const first = positions.length / 3
    const corners = numbers(primitive.attributes.POSITION)
    const count = corners.length / 3
    const facing = numbers(primitive.attributes.NORMAL)
    const places =
      primitive.attributes.TEXCOORD_0 === undefined
        ? new Array<number>(count * 2).fill(0)
        : numbers(primitive.attributes.TEXCOORD_0)
    if (facing.length !== corners.length || places.length !== count * 2) {
      throw new Error('corners without their normals')
    }
    for (let i = 0; i < count; i++) {
      const [x, y, z] = [corners[i * 3]!, corners[i * 3 + 1]!, corners[i * 3 + 2]!]
      const [a, b, c] = [facing[i * 3]!, facing[i * 3 + 1]!, facing[i * 3 + 2]!]
      for (let k = 0; k < 3; k++) {
        const value = m[k]! * x + m[4 + k]! * y + m[8 + k]! * z + m[12 + k]!
        positions.push(value)
        min[k] = Math.min(min[k]!, value)
        max[k] = Math.max(max[k]!, value)
        // Uneven scales do not come out of Blender or the mesh maker; the length is set when drawn.
        normals.push(m[k]! * a + m[4 + k]! * b + m[8 + k]! * c)
      }
      uvs.push(places[i * 2]!, places[i * 2 + 1]!)
    }
    for (const n of numbers(primitive.indices)) {
      if (n >= count) throw new Error('a corner that is not there')
      indices.push(first + n)
    }
  }

  const named = gltf.materials?.[parts[0]!.primitive.material ?? -1]
  const material = named?.pbrMetallicRoughness
  const source = material?.baseColorTexture && gltf.textures?.[material.baseColorTexture.index]
  const image = source && gltf.images?.[source.source]
  // With no material at all it is the grey its still views show (`blender/sheet.py`).
  const plain = named ? 1 : 0.8
  const [r = plain, g = plain, b = plain] = material?.baseColorFactor ?? []
  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    uvs: new Float32Array(uvs),
    indices: new Uint32Array(indices),
    texture: image ? { mime: image.mimeType, bytes: slice(image.bufferView).bytes.slice() } : null,
    colour: [r, g, b],
    min,
    max,
  }
}

/** Reads a GLB; throws when it is not one this can draw. */
export function parseGlb(bytes: Uint8Array): GlbMesh {
  const file = opened(bytes)
  return joined(file, file.parts)
}

/** Reads a GLB of a mesh with its skeleton; throws when it has none, or is not one this can draw. */
export function parseRig(bytes: Uint8Array): GlbRig {
  const file = opened(bytes)
  const { gltf, numbers, parts, worlds, parents } = file
  const skinAt = gltf.nodes[parts[0]!.node]?.skin
  const skin = gltf.skins?.[skinAt ?? -1]
  if (!skin || parts.some((part) => gltf.nodes[part.node]?.skin !== skinAt)) {
    throw new Error('no skeleton')
  }
  // A mesh with a skeleton is put where its bones are, not where its own node is.
  const mesh = joined(
    file,
    parts.map(({ primitive }) => ({ primitive, world: IDENTITY })),
  )
  const corners = mesh.positions.length / 3
  const joints: number[] = []
  const weights: number[] = []
  for (const { primitive } of parts) {
    const { JOINTS_0, WEIGHTS_0 } = primitive.attributes
    if (JOINTS_0 === undefined || WEIGHTS_0 === undefined) throw new Error('corners no bone moves')
    joints.push(...numbers(JOINTS_0))
    weights.push(...numbers(WEIGHTS_0))
  }
  if (joints.length !== corners * 4 || weights.length !== corners * 4) {
    throw new Error('corners without their bones')
  }
  if (joints.some((joint) => joint >= skin.joints.length))
    throw new Error('a bone that is not there')

  // Each bone after the one it hangs from: by how deep it is.
  const depth = (node: number): number => {
    const parent = parents.get(node)
    return parent === undefined ? 0 : depth(parent) + 1
  }
  const order = skin.joints
    .map((node, joint) => ({ node, joint }))
    .sort((a, b) => depth(a.node) - depth(b.node))
  const placeOf = new Map(order.map(({ joint }, place) => [joint, place]))
  const placeOfNode = new Map(order.map(({ node }, place) => [node, place]))
  const above = (node: number): number => {
    const parent = parents.get(node)
    if (parent === undefined) return -1
    return placeOfNode.get(parent) ?? above(parent)
  }
  const given = skin.inverseBindMatrices === undefined ? null : numbers(skin.inverseBindMatrices)
  if (given && given.length !== skin.joints.length * 16) throw new Error('bones without their rest')
  const binds = new Float32Array(order.length * 16)
  const bones = order.map(({ node, joint }, place) => {
    const rest = worlds.get(node)
    if (!rest) throw new Error('a bone outside the scene')
    binds.set(given ? given.slice(joint * 16, joint * 16 + 16) : IDENTITY, place * 16)
    return { name: gltf.nodes[node]?.name ?? '', parent: above(node), rest }
  })
  return {
    mesh,
    bones,
    binds,
    joints: Uint16Array.from(joints, (joint) => placeOf.get(joint)!),
    weights: new Float32Array(weights),
  }
}
