import { join } from 'node:path'
import { fakePng } from './imagesFake'
import { createMeshJobs, REFUSED_STATUS, STEP_FILES, type MeshJobs, type MeshStep } from './meshJob'
import { createSerial } from './serial'

/** A picture of a grey box on white, or four of them side by side as a mesh's sheet of views. */
function standInPng(sheet: boolean, seed: number): Uint8Array {
  return fakePng(sheet ? 256 : 64, 64, seed)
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
}: { refuse?: string; noSkeleton?: string; failAt?: MeshStep } = {}): MeshJobs {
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
        await Bun.write(
          join(request.folder, file),
          file.endsWith('.png') ? standInPng(file.includes('sheet'), seed) : step,
        )
      }
      return { status: 0, said: '' }
    },
  })
  return { ...jobs, standIn: true }
}
