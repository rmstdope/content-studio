import { join } from 'node:path'
import type { Unpainted } from '../core/meshTakes'
import { fakePng } from './imagesFake'
import { createMeshJobs, REFUSED_STATUS, STEP_FILES, type MeshJobs, type MeshStep } from './meshJob'
import { createSerial } from './serial'

/** A picture of a grey box on white, or four of them side by side as a mesh's sheet of views. */
function standInPng(sheet: boolean, seed: number): Uint8Array {
  return fakePng(sheet ? 256 : 64, 64, seed)
}

/** The corners of the stand-in's box, face by face: each face's normal and two directions along it. */
const BOX_FACES: [number[], number[], number[]][] = [
  [
    [0, 0, 1],
    [1, 0, 0],
    [0, 1, 0],
  ],
  [
    [0, 0, -1],
    [-1, 0, 0],
    [0, 1, 0],
  ],
  [
    [1, 0, 0],
    [0, 0, -1],
    [0, 1, 0],
  ],
  [
    [-1, 0, 0],
    [0, 0, 1],
    [0, 1, 0],
  ],
  [
    [0, 1, 0],
    [1, 0, 0],
    [0, 0, -1],
  ],
  [
    [0, -1, 0],
    [1, 0, 0],
    [0, 0, 1],
  ],
]

/** A small real GLB, a box with a patterned texture, so a stand-in mesh can be turned in 3D. */
export function standInGlb(seed: number): Uint8Array {
  const positions: number[] = []
  const normals: number[] = []
  const uvs: number[] = []
  const indices: number[] = []
  for (const [normal, right, up] of BOX_FACES) {
    const first = positions.length / 3
    for (const [u, v] of [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ] as const) {
      for (let axis = 0; axis < 3; axis++) {
        const along = (u - 0.5) * right[axis]! + (v - 0.5) * up[axis]!
        positions.push((normal[axis]! / 2 + along) * 0.6)
        normals.push(normal[axis]!)
      }
      uvs.push(u, 1 - v)
    }
    indices.push(first, first + 1, first + 2, first, first + 2, first + 3)
  }
  const blobs = [
    new Uint8Array(new Float32Array(positions).buffer),
    new Uint8Array(new Float32Array(normals).buffer),
    new Uint8Array(new Float32Array(uvs).buffer),
    new Uint8Array(new Uint16Array(indices).buffer),
    fakePng(64, 64, seed),
  ]
  const padded = (bytes: Uint8Array, fill: number) => {
    const out = new Uint8Array(Math.ceil(bytes.length / 4) * 4).fill(fill)
    out.set(bytes)
    return out
  }
  let offset = 0
  const bufferViews = blobs.map((blob) => {
    const view = { buffer: 0, byteOffset: offset, byteLength: blob.length }
    offset += Math.ceil(blob.length / 4) * 4
    return view
  })
  const json = padded(
    new TextEncoder().encode(
      JSON.stringify({
        asset: { version: '2.0' },
        scene: 0,
        scenes: [{ nodes: [0] }],
        nodes: [{ mesh: 0 }],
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
          { bufferView: 0, componentType: 5126, count: 24, type: 'VEC3' },
          { bufferView: 1, componentType: 5126, count: 24, type: 'VEC3' },
          { bufferView: 2, componentType: 5126, count: 24, type: 'VEC2' },
          { bufferView: 3, componentType: 5123, count: 36, type: 'SCALAR' },
        ],
        bufferViews,
        buffers: [{ byteLength: offset }],
      }),
    ),
    0x20,
  )
  const glb = new Uint8Array(12 + 8 + json.length + 8 + offset)
  const view = new DataView(glb.buffer)
  view.setUint32(0, 0x46546c67, true)
  view.setUint32(4, 2, true)
  view.setUint32(8, glb.length, true)
  view.setUint32(12, json.length, true)
  view.setUint32(16, 0x4e4f534a, true)
  glb.set(json, 20)
  const bin = 20 + json.length
  view.setUint32(bin, offset, true)
  view.setUint32(bin + 4, 0x004e4942, true)
  blobs.forEach((blob, i) => glb.set(blob, bin + 8 + bufferViews[i]!.byteOffset))
  return glb
}

/**
 * Stand-in mesh jobs for tests: the studio's own order, cancel and results, with each step
 * writing its files at once and no program run. `refuse` refuses the mesh with that reason,
 * `noSkeleton` the skeleton; `failAt` fails that step.
 */
export function createFakeMeshJobs({
  refuse,
  noSkeleton,
  failAt,
  unpainted,
}: {
  refuse?: string
  noSkeleton?: string
  failAt?: MeshStep
  /** What the clean step reports it did not paint; absent: it leaves no report. */
  unpainted?: Unpainted | []
} = {}): MeshJobs {
  const jobs = createMeshJobs({
    queue: createSerial(),
    free: () => {},
    async runStep({ step, request }) {
      if (step === 'colour' && refuse !== undefined) return { status: REFUSED_STATUS, said: refuse }
      if (step === 'rig' && noSkeleton !== undefined) {
        return { status: REFUSED_STATUS, said: noSkeleton }
      }
      if (step === failAt) return { status: 1, said: `The stand-in failed at ${step}.` }
      const files =
        step === 'uncoloured-views'
          ? [STEP_FILES.views.meshViews!]
          : Object.values(STEP_FILES[step])
      const seed = request.stage === 'poses' ? 0 : request.seed
      if (step === 'cutout') {
        // Cutting out keeps what was drawn, so a change to a picture can be seen.
        const drawn = Bun.file(join(request.folder, STEP_FILES.concept.concept!))
        await Bun.write(join(request.folder, STEP_FILES.cutout.cutout!), await drawn.bytes())
        return { status: 0, said: '' }
      }
      for (const file of files) {
        if (file === STEP_FILES.clean.paint) {
          if (unpainted !== undefined) {
            await Bun.write(join(request.folder, file), JSON.stringify({ unpainted }))
          }
          continue
        }
        await Bun.write(
          join(request.folder, file),
          file.endsWith('.png')
            ? standInPng(file.includes('sheet'), seed)
            : file.endsWith('clean.glb') || file.endsWith('mesh.glb')
              ? standInGlb(seed)
              : step,
        )
      }
      return { status: 0, said: '' }
    },
  })
  return {
    ...jobs,
    async draw(drawing, source, target) {
      if (failAt === drawing) return { ok: false, reason: `The stand-in failed at ${failAt}.` }
      // A skeleton is no picture; the stand-in's is the name of its step, as a job's is.
      await Bun.write(target, drawing === 'held-rig' ? 'rig' : standInPng(true, source.length))
      return { ok: true }
    },
    standIn: true,
  }
}
