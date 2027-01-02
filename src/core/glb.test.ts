import { describe, expect, it } from 'bun:test'
import { parseGlb, parseRig } from './glb'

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

/** A triangle with a skeleton of a hip and a hand, the hand named first, under a node that moves them. */
function rigged() {
  const { out, views } = bytesOf(
    new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
    new Uint16Array([0, 1, 2]),
    new Uint8Array([0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0]),
    new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 0.5, 0.5, 0, 0]),
    new Float32Array([
      ...[1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -1, -3, 0, 1],
      ...[1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, -2, 0, 1],
    ]),
  )
  const json = {
    asset: { version: '2.0' },
    scenes: [{ nodes: [0] }],
    nodes: [
      { name: 'Skeleton', children: [1, 3], translation: [0, 1, 0] },
      { name: 'Hips', children: [2], translation: [0, 1, 0] },
      { name: 'Hand', translation: [1, 1, 0] },
      { name: 'Body', mesh: 0, skin: 0, translation: [9, 9, 9] },
    ],
    meshes: [
      {
        primitives: [
          { attributes: { POSITION: 0, NORMAL: 1, JOINTS_0: 3, WEIGHTS_0: 4 }, indices: 2 },
        ],
      },
    ],
    skins: [{ joints: [2, 1], inverseBindMatrices: 5 }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' },
      { bufferView: 1, componentType: 5126, count: 3, type: 'VEC3' },
      { bufferView: 2, componentType: 5123, count: 3, type: 'SCALAR' },
      { bufferView: 3, componentType: 5121, count: 3, type: 'VEC4' },
      { bufferView: 4, componentType: 5126, count: 3, type: 'VEC4' },
      { bufferView: 5, componentType: 5126, count: 2, type: 'MAT4' },
    ],
    bufferViews: views,
  }
  return { json, out }
}

describe('a mesh file with a skeleton', () => {
  it('gives its bones, each after the one it hangs from, where they rest', () => {
    const { json, out } = rigged()
    const rig = parseRig(glb(json, out))
    expect(rig.bones.map((bone) => [bone.name, bone.parent])).toEqual([
      ['Hips', -1],
      ['Hand', 0],
    ])
    expect(rig.bones[0]!.rest.slice(12, 15)).toEqual([0, 2, 0])
    expect(rig.bones[1]!.rest.slice(12, 15)).toEqual([1, 3, 0])
    // The hand's own space, now second.
    expect([...rig.binds.subarray(16 + 12, 16 + 15)]).toEqual([-1, -3, 0])
  })

  it('gives each corner the bones that move it, by their place in the list', () => {
    const { json, out } = rigged()
    const rig = parseRig(glb(json, out))
    expect([...rig.joints]).toEqual([1, 1, 1, 1, 0, 1, 1, 1, 1, 0, 1, 1])
    expect([...rig.weights]).toEqual([1, 0, 0, 0, 1, 0, 0, 0, 0.5, 0.5, 0, 0])
  })

  it('leaves the mesh where its bones are, not where its own node is', () => {
    const { json, out } = rigged()
    expect(parseRig(glb(json, out)).mesh.max).toEqual([1, 1, 0])
  })

  it('is still a mesh to draw', () => {
    const { json, out } = rigged()
    expect(parseGlb(glb(json, out)).indices).toHaveLength(3)
  })

  it('is refused without a skeleton, or with corners no bone moves', () => {
    const plain = triangle()
    expect(() => parseRig(glb(plain.json, plain.out))).toThrow('no skeleton')
    const { json, out } = rigged()
    const bare = { attributes: { POSITION: 0, NORMAL: 1 }, indices: 2 }
    expect(() => parseRig(glb({ ...json, meshes: [{ primitives: [bare] }] }, out))).toThrow()
    expect(() => parseRig(glb({ ...json, skins: [{ joints: [2] }] }, out))).toThrow()
  })
})
