import { existsSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import type { MeshEntry } from '../core/meshes'
import { armsMissing, meshFailure, partStates, type PosesState } from '../core/meshTakes'
import { errorText } from '../core/failure'
import { takeHasLongClothes } from './meshClothes'
import { OLD_POSE_SHEETS, STAGE_STEPS, STEP_FILES, type MeshJobs, type MeshStep } from './meshJob'
import { posesViews } from './meshRedraw'

/** A mesh take's poses waiting, being made or failed. Made ones are only their files. */
interface PoseJob {
  state: 'waiting' | 'making' | 'failed'
  done: Set<MeshStep>
  step: MeshStep | null
  stop: AbortController
  /** Why they failed. */
  reason?: string
  /** No skeleton fits: the answer would be the same again. */
  refused?: boolean
  /** The step Try again starts at. */
  failedStep?: MeshStep
  /** The take whose turn this one's poses follow. */
  turnedFrom?: number
}

/** The mesh take whose poses are meant: its project, mesh and number, and its own folder. */
export interface PosedTake {
  projectFile: string
  id: string
  n: number
  folder: string
}

/** The mesh with its skeleton, in a take's folder. */
export const riggedFile = (folder: string) => join(folder, STEP_FILES.rig.rigged!)

/**
 * Makes the poses of humanoid mesh takes (§8.15): the skeleton and the pictures of it, kept in
 * the take's own folder, so that dropping the take drops them. What is waiting, being made or
 * failed is kept in memory.
 */
export function createMeshPoses(jobs: MeshJobs) {
  const shared = globalThis as unknown as { contentStudioMeshPoses?: Map<string, PoseJob> }
  const active = (shared.contentStudioMeshPoses ??= new Map<string, PoseJob>())
  const keyOf = ({ projectFile, id, n }: PosedTake) => `${projectFile}\0${id}\0${n}`

  /** Where a take's poses stand. */
  function stateOf(take: PosedTake): PosesState {
    const job = active.get(keyOf(take))
    if (job?.state === 'failed') {
      return {
        state: 'failed',
        reason: job.reason!,
        retry: !job.refused,
        ...(job.refused && armsMissing(job.reason!) && { arms: true as const }),
      }
    }
    if (job) {
      return {
        state: 'making',
        parts: partStates('poses', job.done, job.step),
        ...(job.turnedFrom !== undefined && { turnedFrom: job.turnedFrom }),
      }
    }
    const made = existsSync(riggedFile(take.folder)) && posesViews(take.folder) !== null
    return { state: made ? 'made' : 'none' }
  }

  /** Forgets a take's job, ending it if it runs. */
  function discard(take: PosedTake): void {
    active.get(keyOf(take))?.stop.abort()
    active.delete(keyOf(take))
  }

  return {
    stateOf,
    discard,

    /**
     * Makes a take's poses unless they are made or being made, or no skeleton fits it; a failed
     * try starts again at the part that failed. `mesh` is the game's entry, and `turnedFrom` the
     * take this one is a turn of, when the poses follow the turn.
     */
    start(take: PosedTake, mesh: MeshEntry, turnedFrom?: number): void {
      const before = active.get(keyOf(take))
      if (before && (before.state !== 'failed' || before.refused)) return
      if (!before && stateOf(take).state === 'made') return
      const from = before?.failedStep
      const job: PoseJob = {
        ...((turnedFrom ?? before?.turnedFrom) !== undefined && {
          turnedFrom: turnedFrom ?? before?.turnedFrom,
        }),
        state: 'waiting',
        done: new Set(from ? STAGE_STEPS.poses.slice(0, STAGE_STEPS.poses.indexOf(from)) : []),
        step: null,
        stop: new AbortController(),
      }
      active.set(keyOf(take), job)
      const failed = (reason: string, step: MeshStep, refused = false) => {
        Object.assign(job, { state: 'failed', reason, failedStep: step, refused, step: null })
      }
      void jobs
        .run(
          {
            id: take.id,
            kind: mesh.kind,
            height: mesh.height,
            folder: take.folder,
            stage: 'poses',
            mesh: join(take.folder, STEP_FILES.clean.clean!),
            ...(takeHasLongClothes(take.folder) && { longClothes: true }),
            ...(from && { from }),
          },
          {
            signal: job.stop.signal,
            onProgress: (progress) => {
              job.state = 'making'
              if (progress.state === 'started') job.step = progress.step
              else {
                job.done.add(progress.step)
                job.step = null
              }
            },
          },
        )
        .then((result) => {
          if (job.stop.signal.aborted) return
          if (result.status === 'done' && !result.files.poseViews) {
            // A job that ran only part of the stage must not look like a take with no poses made.
            const step = existsSync(riggedFile(take.folder)) ? 'poses' : 'rig'
            failed(meshFailure('poses', 'poses', 'It made no pictures of the poses'), step)
          } else if (result.status === 'done' || result.status === 'cancelled') {
            active.delete(keyOf(take))
          } else if (result.status === 'refused') failed(result.reason, 'rig', true)
          else failed(meshFailure('poses', result.step, result.reason), result.step)
        })
        .catch((error: unknown) => {
          if (!job.stop.signal.aborted) failed(errorText(error), from ?? 'rig')
        })
    },

    /** Ends a take's poses and takes what was made of them away. */
    async cancel(take: PosedTake): Promise<void> {
      if (!active.has(keyOf(take))) return
      discard(take)
      await rm(riggedFile(take.folder), { force: true })
      for (const sheet of [STEP_FILES.poses.poseViews!, ...OLD_POSE_SHEETS]) {
        await rm(join(take.folder, sheet), { force: true })
      }
    },
  }
}
