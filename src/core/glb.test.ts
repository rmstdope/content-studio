import { describe, expect, it } from 'bun:test'
import { parseGlb } from './glb'

/** A GLB of the given JSON and binary chunk. */
function glb(json: unknown, binary: Uint8Array): Uint8Array {
  const text = new TextEncoder().encode(JSON.stringify(json))
  const jsonLength = Math.ceil(text.length / 4) * 4
  const binLength = Math.ceil(binary.length / 4) * 4
  const out = new Uint8Array(12 + 8 + jsonLength + 8 + binLength)
  const view = new DataView(out.buffer)
  view.setUint32(0, 0x46546c67, true)
  view.setUint32(4, 2, true)
  view.setUint32(8, out.length, true)
  view.setUint32(12, jsonLength, true)
  view.setUint32(16, 0x4e4f534a, true)
  out.fill(0x20, 20, 20 + jsonLength)
  out.set(text, 20)
  view.setUint32(20 + jsonLength, binLength, true)
  view.setUint32(24 + jsonLength, 0x004e4942, true)
  out.set(binary, 28 + jsonLength)
  return out
}

const bytesOf = (...arrays: ArrayBufferView[]) => {
  const parts = arrays.map((a) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength))
  const out = new Uint8Array(parts.reduce((n, p) => n + Math.ceil(p.length / 4) * 4, 0))
  const views: { buffer: number; byteOffset: number; byteLength: number }[] = []
  let at = 0
  for (const part of parts) {
    out.set(part, at)
    views.push({ buffer: 0, byteOffset: at, byteLength: part.length })
    at += Math.ceil(part.length / 4) * 4
  }
  return { out, views }
}

/** One textured triangle. */
function triangle(node: object = {}) {
  const { out, views } = bytesOf(
    new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
    new Float32Array([0, 1, 1, 1, 0, 0]),
    new Uint16Array([0, 1, 2]),
    Uint8Array.of(1, 2, 3, 4),
  )
  const json = {
    asset: { version: '2.0' },
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, ...node }],
    meshes: [
      {
        primitives: [
          { attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, indices: 3, material: 0 },
        ],
      },
    ],
    materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }],
    textures: [{ source: 0 }],
    images: [{ bufferView: 4, mimeType: 'image/png' }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' },
      { bufferView: 1, componentType: 5126, count: 3, type: 'VEC3' },
      { bufferView: 2, componentType: 5126, count: 3, type: 'VEC2' },
      { bufferView: 3, componentType: 5123, count: 3, type: 'SCALAR' },
    ],
    bufferViews: views,
  }
  return { json, out }
}

describe('a mesh file', () => {
  it('gives its corners, triangles and picture', () => {
    const { json, out } = triangle()
    const mesh = parseGlb(glb(json, out))
    expect([...mesh.positions]).toEqual([0, 0, 0, 1, 0, 0, 0, 1, 0])
    expect([...mesh.normals]).toEqual([0, 0, 1, 0, 0, 1, 0, 0, 1])
    expect([...mesh.uvs]).toEqual([0, 1, 1, 1, 0, 0])
    expect([...mesh.indices]).toEqual([0, 1, 2])
    expect(mesh.texture).toEqual({ mime: 'image/png', bytes: Uint8Array.of(1, 2, 3, 4) })
    expect(mesh.colour).toEqual([1, 1, 1])
    expect(mesh.min).toEqual([0, 0, 0])
    expect(mesh.max).toEqual([1, 1, 0])
  })

  it('stands where its node puts it', () => {
    const { json, out } = triangle({ translation: [1, 2, 3], scale: [2, 2, 2] })
    const mesh = parseGlb(glb(json, out))
    expect(mesh.min).toEqual([1, 2, 3])
    expect(mesh.max).toEqual([3, 4, 3])
  })

  it('follows a turn, a matrix and a parent node, and joins its parts', () => {
    const half = Math.SQRT1_2
    const turned = triangle({ rotation: [0, 0, half, half] })
    const quarter = parseGlb(glb(turned.json, turned.out))
    expect(quarter.max.map((v) => Math.round(v) + 0)).toEqual([0, 1, 0])
    expect(quarter.min.map((v) => Math.round(v) + 0)).toEqual([-1, 0, 0])

    const { json, out } = triangle({ matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 5, 0, 0, 1] })
    const nodes = [{ children: [1], translation: [0, 0, 2] }, ...json.nodes]
    const primitives = [json.meshes[0]!.primitives[0]!, json.meshes[0]!.primitives[0]!]
    const mesh = parseGlb(glb({ ...json, nodes, meshes: [{ primitives }] }, out))
    expect(mesh.min).toEqual([5, 0, 2])
    expect([...mesh.indices]).toEqual([0, 1, 2, 3, 4, 5])
  })

  it('reads numbers that lie apart', () => {
    const { json, out } = triangle()
    // Every other corner of the positions, as if something lay between them.
    const views = json.bufferViews.map((view, i) => (i === 0 ? { ...view, byteStride: 24 } : view))
    const accessors = json.accessors.map((a, i) => (i < 2 ? { ...a, count: 2 } : a))
    const uv = accessors.map((a, i) => (i === 2 ? { ...a, count: 2 } : a))
    const indices = uv.map((a, i) => (i === 3 ? { ...a, count: 0 } : a))
    const mesh = parseGlb(glb({ ...json, bufferViews: views, accessors: indices }, out))
    expect([...mesh.positions]).toEqual([0, 0, 0, 0, 1, 0])
  })

  it('is grey without a material, as its still views are', () => {
    const { json, out } = triangle()
    const { material: _, ...primitive } = json.meshes[0]!.primitives[0]!
    const bare = { ...json, meshes: [{ primitives: [primitive] }] }
    expect(parseGlb(glb(bare, out)).colour).toEqual([0.8, 0.8, 0.8])
  })

  it('is grey where it has no picture', () => {
    const { json, out } = triangle()
    const plain = {
      ...json,
      materials: [{ pbrMetallicRoughness: { baseColorFactor: [0.5, 0.5, 0.5, 1] } }],
    }
    const mesh = parseGlb(glb(plain, out))
    expect(mesh.texture).toBeNull()
    expect(mesh.colour).toEqual([0.5, 0.5, 0.5])
  })

  it('is refused when it cannot be read', () => {
    const { json, out } = triangle()
    expect(() => parseGlb(new TextEncoder().encode('clean'))).toThrow()
    expect(() => parseGlb(glb(json, out).slice(0, 200))).toThrow()
    expect(() => parseGlb(glb({ ...json, meshes: [] }, out))).toThrow()
  })
})

/**
 * A broad flat face and a narrow one bent up from its edge, their shared corners facing half-way
 * between the two, as the clean step's smooth shading leaves them. The second face's corners are
 * its own, as where a picture is cut.
 */
function bevel(order = [0, 1, 2, 3, 4, 5]) {
  const half = Math.SQRT1_2
  const { out, views } = bytesOf(
    new Float32Array([0, 0, 0, 10, 0, 0, 0, 10, 0, 10, 0, 0, 0, 0, 0, 0, 0, 1]),
    new Float32Array([
      0,
      half,
      half,
      0,
      half,
      half,
      0,
      0,
      1,
      0,
      half,
      half,
      0,
      half,
      half,
      0,
      1,
      0,
    ]),
    new Uint16Array(order),
  )
  const json = {
    asset: { version: '2.0' },
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1 }, indices: 2 }] }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 6, type: 'VEC3' },
      { bufferView: 1, componentType: 5126, count: 6, type: 'VEC3' },
      { bufferView: 2, componentType: 5123, count: order.length, type: 'SCALAR' },
    ],
    bufferViews: views,
  }
  return glb(json, out)
}

describe('the way a mesh’s corners face', () => {
  it('follows the broad faces, so a flat one is not shaded by its narrow edge', () => {
    const mesh = parseGlb(bevel())
    const corner = (n: number) => [...mesh.normals.slice(n * 3, n * 3 + 3)]
    // The broad face has fifty times the area of the narrow one: (0, 5, 50) of length 50.25.
    for (const n of [0, 1, 3, 4]) {
      expect(corner(n)[1]).toBeCloseTo(0.0995, 3)
      expect(corner(n)[2]).toBeCloseTo(0.995, 3)
    }
    // A corner of one face alone faces as that face does.
    expect(corner(2)).toEqual([0, 0, 1])
    expect(corner(5)[1]).toBeCloseTo(1, 5)
  })

  it('goes by the file’s side of a triangle wound the other way', () => {
    // The generator's raw mesh, which a refused take shows, has such triangles.
    const mesh = parseGlb(bevel([0, 1, 2, 3, 5, 4]))
    expect(mesh.normals[1]).toBeCloseTo(0.0995, 3)
    expect(mesh.normals[2]).toBeCloseTo(0.995, 3)
    expect(mesh.normals[5 * 3 + 1]).toBeCloseTo(1, 5)
  })

  it('leaves a mesh as fine as the generator’s raw one as its file has it', () => {
    // A refused take shows that mesh: its triangles are all small, and it has no blotches to lose.
    const mesh = parseGlb(bevel(Array.from({ length: 180_000 }, (_, i) => i % 6)))
    expect(mesh.normals[1]).toBeCloseTo(Math.SQRT1_2, 5)
    expect(mesh.normals[2]).toBeCloseTo(Math.SQRT1_2, 5)
  })

  it('keeps the file’s where a corner is of no triangle with an area', () => {
    const mesh = parseGlb(bevel([0, 1, 2]))
    expect([...mesh.normals.slice(15, 18)]).toEqual([0, 1, 0])
  })
})
