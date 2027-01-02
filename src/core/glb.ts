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

const index = z.number().int().nonnegative()
const three = z.tuple([z.number(), z.number(), z.number()])

const GltfSchema = z.object({
  scene: index.optional(),
  scenes: z.array(z.object({ nodes: z.array(index).default([]) })).min(1),
  nodes: z.array(
    z.object({
      mesh: index.optional(),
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
          attributes: z.object({ POSITION: index, NORMAL: index, TEXCOORD_0: index.optional() }),
          indices: index,
          material: index.optional(),
          mode: z.literal(4).optional(),
        }),
      ),
    }),
  ),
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
      type: z.enum(['SCALAR', 'VEC2', 'VEC3', 'VEC4']),
    }),
  ),
  bufferViews: z.array(
    z.object({ byteOffset: index.default(0), byteLength: index, byteStride: index.optional() }),
  ),
})

type Gltf = z.output<typeof GltfSchema>

const WIDTHS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 } as const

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

/**
 * The most triangles of a mesh whose corners are evened: a cleaned one has at most some thousands,
 * the generator's raw one, which a refused take shows, some hundred thousand small ones.
 */
const FINE_TRIANGLES = 50_000

/**
 * The way each corner faces: the faces around it, a broad one counting for more than a narrow one,
 * as `even_normals` in `blender/sheet.py` has it for the stills. A broad flat face is then not
 * shaded by the narrow faces at its edges, which the smooth normals of the file do, and which shows
 * as blotches. Corners at one place face alike, so no seam shows where the picture is cut; every
 * mesh the studio makes is smooth all over. The file's normals still say which side of a face is
 * out: the generator's raw mesh has some wound the other way. A corner of no face with an area
 * keeps the file's, and so does a mesh of more than `FINE_TRIANGLES`, which has no blotches to
 * lose and whose surface doubles back on itself in places.
 */
function evenNormals(positions: number[], indices: number[], facing: number[]): Float32Array {
  if (indices.length > FINE_TRIANGLES * 3) return new Float32Array(facing)
  const places = new Map<string, number>()
  const place: number[] = []
  for (let i = 0; i < positions.length; i += 3) {
    const key = `${positions[i]},${positions[i + 1]},${positions[i + 2]}`
    let at = places.get(key)
    if (at === undefined) places.set(key, (at = places.size))
    place.push(at)
  }
  const sums = new Float64Array(places.size * 3)
  for (let i = 0; i + 2 < indices.length; i += 3) {
    const [a, b, c] = [indices[i]! * 3, indices[i + 1]! * 3, indices[i + 2]! * 3]
    const side = (from: number, k: number) => positions[from + k]! - positions[a + k]!
    const [ux, uy, uz] = [side(b, 0), side(b, 1), side(b, 2)]
    const [vx, vy, vz] = [side(c, 0), side(c, 1), side(c, 2)]
    // As long as twice the face's area, which is the weight.
    let face = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]
    const said = (k: number) => facing[a + k]! + facing[b + k]! + facing[c + k]!
    if (face[0]! * said(0) + face[1]! * said(1) + face[2]! * said(2) < 0) {
      face = face.map((value) => -value)
    }
    for (const corner of [a, b, c]) {
      const at = place[corner / 3]! * 3
      for (let k = 0; k < 3; k++) sums[at + k]! += face[k]!
    }
  }
  const out = new Float32Array(facing.length)
  for (let i = 0; i < facing.length; i += 3) {
    const at = place[i / 3]! * 3
    const length = Math.hypot(sums[at]!, sums[at + 1]!, sums[at + 2]!)
    for (let k = 0; k < 3; k++) out[i + k] = length ? sums[at + k]! / length : facing[i + k]!
  }
  return out
}

/** Reads a GLB; throws when it is not one this can draw. */
export function parseGlb(bytes: Uint8Array): GlbMesh {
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

  const parts: { primitive: Gltf['meshes'][number]['primitives'][number]; world: Matrix }[] = []
  const walk = (at: number, parent: Matrix, depth: number) => {
    const node = gltf.nodes[at]
    if (!node || depth > 32) throw new Error('a broken node tree')
    const world = times(parent, placement(node))
    if (node.mesh !== undefined) {
      const mesh = gltf.meshes[node.mesh]
      if (!mesh) throw new Error('no such mesh')
      for (const primitive of mesh.primitives) parts.push({ primitive, world })
    }
    for (const child of node.children ?? []) walk(child, world, depth + 1)
  }
  for (const at of gltf.scenes[gltf.scene ?? 0]?.nodes ?? []) walk(at, IDENTITY, 0)
  if (!parts.length) throw new Error('nothing to draw')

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
    normals: evenNormals(positions, indices, normals),
    uvs: new Float32Array(uvs),
    indices: new Uint32Array(indices),
    texture: image ? { mime: image.mimeType, bytes: slice(image.bufferView).bytes.slice() } : null,
    colour: [r, g, b],
    min,
    max,
  }
}
