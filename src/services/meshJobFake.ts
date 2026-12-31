import { join } from 'node:path'
import { createMeshJobs, REFUSED_STATUS, STEP_FILES, type MeshJobs, type MeshStep } from './meshJob'
import { createSerial } from './serial'

/**
 * Stand-in mesh jobs for tests: the studio's own order, cancel and results, with each step
 * writing its files at once and no program run. `refuse` refuses the mesh with that reason;
 * `failAt` fails that step.
 */
export function createFakeMeshJobs({
  refuse,
  failAt,
}: { refuse?: string; failAt?: MeshStep } = {}): MeshJobs {
  return createMeshJobs({
    queue: createSerial(),
    free: () => {},
    async runStep({ step, request }) {
      if (step === 'colour' && refuse !== undefined) return { status: REFUSED_STATUS, said: refuse }
      if (step === failAt) return { status: 1, said: `The stand-in failed at ${step}.` }
      const files =
        step === 'uncoloured-views'
          ? [STEP_FILES.views.meshViews!]
          : Object.values(STEP_FILES[step])
      for (const file of files) await Bun.write(join(request.folder, file), step)
      return { status: 0, said: '' }
    },
  })
}
