import { existsSync } from 'node:fs'
import { copyFile, mkdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { errorText } from '../core/failure'
import type { MeshEntry } from '../core/meshes'
import type { MeshColour, MeshDetail, MeshTexture } from '../core/meshSettings'
import { freeGpu, GPU, gpuQueue } from './gpu'
import { WORKERS_DIR } from './lineWorker'
import type { Serial } from './serial'
import { killGroup, stopWithStudio } from './stopWithStudio'

/** The mesh pipeline's program (§8.15), which runs one step at a time for the studio. */
export const MESH_PROGRAM = join(WORKERS_DIR, 'mesh/make_mesh.py')

/** The stages a mesh is made in, each from a take chosen in the one before. */
export type MeshStage = 'picture' | 'mesh' | 'poses'

/** A step of a mesh job. */
export type MeshStep =
  'concept' | 'cutout' | 'mesh' | 'colour' | 'solid' | 'clean' | 'views' | 'rig' | 'poses'

/** A file a mesh job makes. */
export type MeshFile =
  | 'concept'
  | 'cutout'
  | 'mesh'
  | 'coloured'
  | 'solid'
  | 'clean'
  | 'paint'
  | 'meshViews'
  | 'views'
  | 'rigged'
  | 'poseViews'

/** The files of a job that are on disk, as whole paths. */
export type MeshFiles = Partial<Record<MeshFile, string>>

/** The steps of each stage, in order. */
export const STAGE_STEPS: Record<MeshStage, readonly MeshStep[]> = {
  picture: ['concept', 'cutout'],
  mesh: ['mesh', 'colour', 'solid', 'clean', 'views'],
  poses: ['rig', 'poses'],
}

/** The files each step leaves, named from the take's folder; the program writes them in `work/`. */
export const STEP_FILES: Record<MeshStep, MeshFiles> = {
  concept: { concept: 'work/concept.png' },
  cutout: { cutout: 'work/cutout.png' },
  mesh: { mesh: 'work/mesh.glb' },
  colour: { coloured: 'work/coloured.glb' },
  solid: { solid: 'work/solid.ply' },
  // `paint` is the painting's report of what it did not paint, which only a painted mesh has.
  clean: { clean: 'work/clean.glb', paint: 'work/paint.json' },
  // The number of a sheet goes up when it is drawn another way; `OLD_SHEETS` are drawn again.
  views: { meshViews: 'work/sheet_mesh_2.png', views: 'work/sheet_clean_2.png' },
  rig: { rigged: 'work/rigged.glb' },
  // The number goes up when the poses are struck another way: older sheets are drawn again.
  poses: { poseViews: 'work/sheet_poses_6.png' },
}

/** The sheets as they were drawn before the daylight of §8.15: shown until drawn again. */
export const OLD_SHEETS = {
  meshViews: 'work/sheet_mesh.png',
  views: 'work/sheet_clean.png',
} as const satisfies MeshFiles

/** The sheets of poses of before, newest first, which show the front and the back alone. */
export const OLD_POSE_SHEETS = [5, 4, 3, 2].map((n) => `work/sheet_poses_${n}.png`)

/** The steps that always run a model, which wait their turn on the GPU queue. */
const GPU_STEPS: ReadonlySet<MeshStep> = new Set<MeshStep>(['concept', 'mesh'])

/**
 * The kinds whose cleaned mesh is painted all round, for which the picture model draws the sides
 * in the clean step: `PAINTED` in worker/mesh/make_mesh.py.
 */
export const PAINTED_KINDS: readonly string[] = ['humanoid']

/** Whether the clean step paints a mesh of this kind and colour all round. */
export function paintsMesh(kind: MeshEntry['kind'], colour: MeshColour = 'picture'): boolean {
  return PAINTED_KINDS.includes(kind) && colour === 'picture'
}

/** Whether a step of a request runs a model, and so waits its turn on the GPU queue. */
export function runsAModel(step: MeshStep, request: MeshRequest): boolean {
  if (GPU_STEPS.has(step)) return true
  return step === 'clean' && request.stage === 'mesh' && paintsMesh(request.kind, request.colour)
}

/** The status the program ends with when the colour step or the skeleton refuses the mesh. */
export const REFUSED_STATUS = 3

/** The key mesh jobs queue under: one runs at a time. */
const MESH_JOBS = 'mesh-job'

/** The key poses queue under: they do not wait for meshes being made. */
const POSE_JOBS = 'mesh-poses'

/** What one stage of a mesh is made from. */
export type MeshRequest = {
  id: string
  kind: MeshEntry['kind']
  /** How tall the mesh stands, in metres. */
  height: number
  /** The take's own folder, which holds every file its steps make. */
  folder: string
  /** The step to start again at, using the files the earlier steps left; absent: the first. */
  from?: MeshStep
} & (
  | {
      stage: 'picture'
      prompt: string
      seed: number
      /** A picture the new one starts from, and how much of it stays. */
      start?: { file: string; strength: number }
      /**
       * Makes `work/concept.png` in place of the picture model's step, in that step's turn on the
       * GPU (a change to a picture, which an edit model makes).
       */
      draw?: (signal?: AbortSignal) => Promise<void>
    }
  /** `picture` is the chosen picture's cut-out. */
  | {
      stage: 'mesh'
      picture: string
      seed: number
      detail?: MeshDetail
      /** The side of its colour texture, when not 512. */
      texture?: MeshTexture
      colour?: MeshColour
      /** The degrees to turn the generated mesh about its up axis. */
      turn?: number
    }
  /**
   * `mesh` is the chosen mesh's cleaned GLB. A skeleton has no seed. `longClothes`: its legs are
   * hidden, so its clothes are to move as one piece.
   */
  | { stage: 'poses'; mesh: string; longClothes?: boolean }
)

/** A step that has begun or ended; a job with none begun is waiting its turn. */
export type MeshProgress =
  { step: MeshStep; state: 'started' } | { step: MeshStep; state: 'done'; seconds: number }

/** How a mesh job ended. */
export type MeshResult =
  | { status: 'done'; files: MeshFiles }
  /** The mesh does not match its picture, or no skeleton fits it: a result, not a failure. */
  | { status: 'refused'; reason: string; files: MeshFiles }
  | { status: 'failed'; step: MeshStep; reason: string; files: MeshFiles }
  | { status: 'cancelled' }

/**
 * What is drawn again of a mesh that is made: a sheet of its views or of a humanoid's poses, or
 * the skeleton of a humanoid in long clothes, before its poses.
 */
export type MeshDrawing = 'views' | 'poses' | 'held-rig'

/** Whether a sheet was drawn, and if not why. */
export type MeshDrawn = { ok: true } | { ok: false; reason: string }

const BLENDER_SCRIPTS = join(WORKERS_DIR, '../blender')
const DRAWING_SCRIPTS: Record<MeshDrawing, { script: string; flags: string[] }> = {
  views: { script: 'render_views.py', flags: [] },
  poses: { script: 'pose_views.py', flags: [] },
  'held-rig': { script: 'rig_humanoid.py', flags: ['--long-clothes'] },
}

/** Makes the stages of meshes. Behind an interface, so tests use a fake. */
export interface MeshJobs {
  /** Its steps run no program, so how long they take says nothing about this computer. */
  readonly standIn?: boolean
  /**
   * Makes a stage, after the jobs asked for before it, telling `onProgress` of each step.
   * Aborting `signal` ends the step running, or the wait, and answers `cancelled`; the folder is
   * the caller's to remove.
   */
  run(
    request: MeshRequest,
    options?: { signal?: AbortSignal; onProgress?: (progress: MeshProgress) => void },
  ): Promise<MeshResult>
  /**
   * Draws the sheet or skeleton of the mesh in `source` into `target`, now: it waits for no job. Aborting
   * `signal` ends it.
   */
  draw(
    drawing: MeshDrawing,
    source: string,
    target: string,
    signal?: AbortSignal,
  ): Promise<MeshDrawn>
}

/** One run of one step; `uncoloured-views` renders what there is of a refused mesh. */
export interface MeshStepRun {
  step: MeshStep | 'uncoloured-views'
  request: MeshRequest
}

/** Runs a step to its end, giving its status and, when it is not 0, why. */
export type MeshStepRunner = (
  run: MeshStepRun,
  signal?: AbortSignal,
) => Promise<{ status: number; said: string }>

/**
 * Runs each step as one process of the mesh pipeline's program, in its own process group: a
 * cancel or a step past `timeoutMs` kills the group, what the step started included, and no model
 * stays in memory between steps. `command` replaces the program (tests).
 */
export function pythonStepRunner({
  command = ['python3', MESH_PROGRAM],
  timeoutMs = 60 * 60_000,
  env = () => ({}),
}: {
  command?: string[]
  timeoutMs?: number
  /** What the program's environment holds besides the studio's own, asked at each step. */
  env?: () => Record<string, string>
} = {}): MeshStepRunner {
  return async ({ step, request }, signal) => {
    // Each value is joined to its name: words that begin with a dash are not read as an option.
    const given = {
      id: request.id,
      text: request.stage === 'picture' ? request.prompt : '',
      seed: request.stage === 'poses' ? 0 : request.seed,
      kind: request.kind,
      height: request.height,
      folder: request.folder,
      only: step,
      ...(request.stage === 'mesh' && {
        detail: request.detail ?? 'normal',
        texture: request.texture ?? 512,
        colour: request.colour ?? 'picture',
        turn: request.turn ?? 0,
      }),
      ...(request.stage === 'picture' &&
        request.start && {
          'start-from': request.start.file,
          strength: request.start.strength,
        }),
    }
    const flags =
      step === 'rig' && request.stage === 'poses' && request.longClothes ? ['--long-clothes'] : []
    const options = Object.entries(given).map(([k, v]) => `--${k}=${v}`)
    return runProgram([...command, ...options, ...flags], {
      timeoutMs,
      env: env(),
      signal,
    })
  }
}

/**
 * Runs a program in a process group of its own to its end, giving its status and the last line of
 * its errors; `signal` and `timeoutMs` kill the group, what it started included.
 */
async function runProgram(
  command: string[],
  {
    timeoutMs,
    env = {},
    signal,
  }: { timeoutMs: number; env?: Record<string, string>; signal?: AbortSignal },
): Promise<{ status: number; said: string }> {
  const { proc, forget } = stopWithStudio(() =>
    Bun.spawn(command, {
      cwd: WORKERS_DIR,
      env: { ...process.env, ...env },
      stdin: 'ignore',
      // What a program says is in its errors: it ends them with why it stopped.
      stdout: 'ignore',
      stderr: 'pipe',
      detached: true,
    }),
  )
  let tooLong = false
  const stop = () => killGroup(proc.pid)
  const limit = setTimeout(() => {
    tooLong = true
    stop()
  }, timeoutMs)
  signal?.addEventListener('abort', stop, { once: true })
  if (signal?.aborted) stop()
  try {
    const [status, said] = await Promise.all([proc.exited, new Response(proc.stderr).text()])
    if (tooLong) {
      return { status: 1, said: `It took longer than ${timeoutMs / 1000} s; it was stopped.` }
    }
    // The program says why on its last line; anything before it is noise.
    const why = said.trim().split('\n').at(-1)
    return { status, said: why || `It stopped with status ${status}.` }
  } finally {
    clearTimeout(limit)
    signal?.removeEventListener('abort', stop)
    forget()
  }
}

/**
 * Runs `job` in its turn in `queue`; null when `signal` is aborted before the turn comes, at once
 * and without running it.
 */
function inTurn<T>(
  queue: Serial,
  key: string,
  signal: AbortSignal | undefined,
  job: () => Promise<T>,
): Promise<T | null> {
  if (signal?.aborted) return Promise.resolve(null)
  return new Promise((resolve, reject) => {
    let begun = false
    const leave = () => {
      if (!begun) resolve(null)
    }
    signal?.addEventListener('abort', leave, { once: true })
    queue
      .run(key, async () => {
        if (signal?.aborted) return null
        begun = true
        return job()
      })
      .then(resolve, reject)
      .finally(() => signal?.removeEventListener('abort', leave))
  })
}

/** The files of `steps` that are in the folder. */
function filesOf(folder: string, steps: readonly MeshStep[]): MeshFiles {
  const named = steps.flatMap((step) => Object.entries(STEP_FILES[step]))
  return Object.fromEntries(
    named.map(([file, path]) => [file, join(folder, path)]).filter(([, path]) => existsSync(path!)),
  )
}

/** Puts in the take's folder what the stage is made from. */
async function prepare(request: MeshRequest): Promise<void> {
  await mkdir(join(request.folder, 'work'), { recursive: true })
  const [source, step] =
    request.stage === 'mesh'
      ? [request.picture, 'cutout' as const]
      : request.stage === 'poses'
        ? [request.mesh, 'clean' as const]
        : [null, null]
  if (source === null) return
  const target = join(request.folder, Object.values(STEP_FILES[step])[0]!)
  if (source !== target) await copyFile(source, target)
}

/**
 * The studio's mesh jobs: one after another, poses apart from the rest, the steps that run a model
 * also in their turn on the GPU `queue`, with the workers that hold its memory closed first
 * (`free`). `runStep` runs a step; the mesh pipeline's program unless a test or a stand-in gives its
 * own.
 */
export function createMeshJobs({
  runStep = pythonStepRunner(),
  queue = gpuQueue(),
  free = freeGpu,
  blender = ['blender'],
}: {
  runStep?: MeshStepRunner
  /** What runs the drawing scripts (tests put their own in Blender's place). */
  blender?: string[]
  queue?: Serial
  free?: () => void | Promise<void>
} = {}): MeshJobs {
  return {
    async draw(drawing, source, target, signal) {
      const { script: name, flags } = DRAWING_SCRIPTS[drawing]
      const script = join(BLENDER_SCRIPTS, name)
      const command = [...blender, '--background', '--python-exit-code', '1', '--python', script]
      const ran = await runProgram([...command, '--', source, target, ...flags], {
        timeoutMs: 5 * 60_000,
        signal,
      })
      return ran.status === 0 ? { ok: true } : { ok: false, reason: ran.said }
    },

    async run(request, { signal, onProgress } = {}) {
      const all = STAGE_STEPS[request.stage]
      const start = request.from === undefined ? 0 : all.indexOf(request.from)
      if (start < 0) throw new Error(`The ${request.stage} stage has no step ${request.from}.`)
      const cancelled: MeshResult = { status: 'cancelled' }

      async function make(): Promise<MeshResult> {
        let step = all[start]!
        const failed = (reason: string): MeshResult => ({
          status: 'failed',
          step,
          reason,
          files: filesOf(request.folder, all),
        })
        try {
          await prepare(request)
          // What the steps to run left before goes first, so no file of an earlier try stays.
          for (const later of all.slice(start)) {
            for (const path of Object.values(STEP_FILES[later])) {
              await rm(join(request.folder, path), { force: true })
            }
          }
          for (step of all.slice(start)) {
            const one = async () => {
              onProgress?.({ step, state: 'started' })
              const began = performance.now()
              const draw =
                step === 'concept' && request.stage === 'picture' ? request.draw : undefined
              const ran = draw
                ? await draw(signal).then(() => ({ status: 0, said: '' }))
                : await runStep({ step, request }, signal)
              return { ...ran, seconds: (performance.now() - began) / 1000 }
            }
            const ran = runsAModel(step, request)
              ? await inTurn(queue, GPU, signal, async () => {
                  await free()
                  return signal?.aborted ? null : one()
                })
              : await one()
            if (!ran || signal?.aborted) return cancelled
            if (step === 'colour' && ran.status === REFUSED_STATUS) {
              // Views that cannot be rendered leave it refused all the same.
              await runStep({ step: 'uncoloured-views', request }, signal)
              if (signal?.aborted) return cancelled
              return { status: 'refused', reason: ran.said, files: filesOf(request.folder, all) }
            }
            if (step === 'rig' && ran.status === REFUSED_STATUS) {
              return { status: 'refused', reason: ran.said, files: filesOf(request.folder, all) }
            }
            if (ran.status !== 0) return failed(ran.said)
            onProgress?.({ step, state: 'done', seconds: ran.seconds })
          }
          return { status: 'done', files: filesOf(request.folder, all) }
        } catch (error) {
          return signal?.aborted ? cancelled : failed(errorText(error))
        }
      }

      const key = request.stage === 'poses' ? POSE_JOBS : MESH_JOBS
      return (await inTurn(queue, key, signal, make)) ?? cancelled
    },
  }
}
