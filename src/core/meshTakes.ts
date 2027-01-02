import { z } from 'zod'
import { MESH_KINDS, type MeshEntry } from './meshes'
import {
  MESH_COLOURS,
  MESH_DETAILS,
  MESH_FACINGS,
  type MeshColour,
  type MeshDetail,
  MESH_TEXTURES,
  type MeshTexture,
  type MeshSettings,
} from './meshSettings'
import type { MeshWords } from './meshWords'
import { CLOSENESS, type Closeness } from './moreLike'
import type { Problem } from './project'

/** The two steps a mesh is made in here: its picture, then the mesh made from it. */
export const MESH_STAGES = ['picture', 'mesh'] as const

/** A step of making a mesh that has takes of its own. */
export type MeshTakeStage = (typeof MESH_STAGES)[number]

/** How many takes one press makes: at most this many, and this many to begin with. */
export const TAKE_COUNTS: Record<MeshTakeStage, { most: number; start: number }> = {
  picture: { most: 10, start: 4 },
  mesh: { most: 4, start: 1 },
}

/** The poses a humanoid's skeleton is tried in, in the order the job's sheet holds them. */
export const MESH_POSES = [
  'At rest',
  'Arms up',
  'Arms down',
  'Arms forward',
  'Elbows bent',
  'Stepping',
  'Crouching',
  'Bowing and twisting',
] as const

/** The four views of a mesh take, in the order the job's sheet holds them. */
export const MESH_VIEWS = ['Front', 'Left', 'Back', 'Three-quarter'] as const

const count = z.number().int().positive()
const seed = z.number().int().nonnegative()
const sha = z.string().regex(/^[0-9a-f]{64}$/)
const models = z.array(z.object({ name: z.string().min(1), licence: z.string().min(1) })).min(1)

/** What every take records: what it was made from, and when. */
const TAKE = {
  n: count,
  words: z.string().min(1),
  gameWords: z.string().min(1),
  kind: z.enum(MESH_KINDS),
  height: z.number().positive(),
  seed,
  models,
  at: z.string(),
  /** It has been looked at, so it is no longer marked new. */
  seen: z.boolean().default(false),
}

/** Part of a picture as fractions of its width and height. */
const MarkSchema = z
  .object({
    x: z.number().min(0).max(1),
    y: z.number().min(0).max(1),
    width: z.number().positive().max(1),
    height: z.number().positive().max(1),
  })
  .strict()

/** A marked part of a picture, as fractions of it. */
export type MeshMark = z.output<typeof MarkSchema>

const instruction = z.string().trim().min(1)

/** Where a take made from another came from. */
const FromSchema = z.discriminatedUnion('how', [
  z.object({ how: z.literal('like'), take: count, closeness: z.enum(CLOSENESS) }),
  z.object({
    how: z.literal('change'),
    take: count,
    instruction,
    /** The part that was marked; absent: the whole picture could change. */
    area: MarkSchema.optional(),
    /** The marked part was left as it was. */
    nothing: z.boolean().optional(),
  }),
])

/** A mesh take made from another's shape, with other settings. */
const AdjustedSchema = z.object({ how: z.literal('adjust'), take: count })

/** Where a take made from another came from. */
export type MeshFrom = z.output<typeof FromSchema> | z.output<typeof AdjustedSchema>

/** How much of the picture it starts from a "More like this" take keeps, 1 being all of it
 * (measured with FLUX.2 klein: nearly the same, its own turns, its own way). */
export const LIKE_STRENGTH: Record<Closeness, number> = {
  close: 0.75,
  similar: 0.5,
  looser: 0.26,
}

/** A picture take on a mesh's board; `sha` is its picture's checksum. */
const PictureTakeSchema = z.object({
  ...TAKE,
  prompt: z.string().min(1),
  sha,
  from: FromSchema.optional(),
})

const DRAWN_SIDES = z.enum(['left', 'right', 'back'])

/** What of a mesh its picture was not painted on: all of it, or some drawn sides (as-je59). */
const UnpaintedSchema = z.union([z.literal('all'), z.array(DRAWN_SIDES).min(1)])

/** What a take was not painted with: all of it, or these sides, the mesh's own. */
export type Unpainted = z.output<typeof UnpaintedSchema>

/** What the painting leaves in a take's `work/paint.json`; no sides: painted all round. */
export const PaintReportSchema = z.object({
  unpainted: z.union([z.literal('all'), z.array(DRAWN_SIDES)]),
})

/** A mesh take: with the checksum of its GLB, or `refused` with why it cannot be chosen. */
const MeshTakeSchema = z.object({
  ...TAKE,
  /** The picture it was made from. */
  picture: z.object({ take: count, sha }),
  sha: sha.optional(),
  refused: z.string().optional(),
  /** The game's height when it was asked for, when the mesh was not made that tall. */
  gameHeight: z.number().positive().optional(),
  /** How finely it was shaped, when not at normal; absent: normal, whatever the kind. */
  detail: z.enum(['low', 'high']).optional(),
  /** Its colour texture is 1024 pixels a side; absent: 512. */
  texture: z.literal(1024).optional(),
  /** It has the mesh model's own colours, not the picture's. */
  colour: z.literal('own').optional(),
  /** The degrees it was turned from how it was generated. */
  turn: z.union([z.literal(90), z.literal(180), z.literal(270)]).optional(),
  /** Its own making turned it. */
  turned: z.literal(true).optional(),
  from: AdjustedSchema.optional(),
  /** What its picture was not painted on; absent: nothing to say, or not known. */
  unpainted: UnpaintedSchema.optional(),
})

/** A mesh's board, `content-studio/cache/mesh-boards/<id>.json`: its takes. */
export const MeshBoardSchema = z.object({
  /** The next number of each stage; a number is never used twice. */
  next: z.object({ picture: count, mesh: count }),
  pictures: z.array(PictureTakeSchema),
  meshes: z.array(MeshTakeSchema),
  /** A humanoid's chosen mesh take, which is not in the game until it has a skeleton. */
  chosenMesh: count.optional(),
})

/** A picture take on the board. */
export type PictureTake = z.output<typeof PictureTakeSchema>
/** A mesh take on the board. */
export type MeshTake = z.output<typeof MeshTakeSchema>
/** A mesh's board. */
export type MeshBoard = z.output<typeof MeshBoardSchema>

/** The board of a mesh with no take yet. */
export const emptyMeshBoard = (): MeshBoard => ({
  next: { picture: 1, mesh: 1 },
  pictures: [],
  meshes: [],
})

/** A take's number and stage, as a request names it. */
const takeRef = { stage: z.enum(MESH_STAGES), n: count }

/** A texture size as a request gives it. */
const MeshTextureSchema = z.literal([...MESH_TEXTURES])

/** The body that asks for takes: from the words, or from a picture take (`like` or `change`). */
export const MakeMeshTakesBody = z
  .object({
    stage: z.enum(MESH_STAGES),
    count,
    like: z
      .object({ take: count, closeness: z.enum(CLOSENESS) })
      .strict()
      .optional(),
    change: z.object({ take: count, instruction, area: MarkSchema.optional() }).strict().optional(),
    /** One mesh take from another's shape, with these settings and turned so its front faces. */
    adjust: z
      .object({
        take: count,
        height: z.number().positive(),
        detail: z.enum(MESH_DETAILS),
        texture: MeshTextureSchema,
        colour: z.enum(MESH_COLOURS),
        facing: z.enum(MESH_FACINGS).meta({
          description:
            'where the front of the take points now, seen from above with the viewer below, not which way to turn it; towards leaves it as it is',
        }),
      })
      .strict()
      .optional(),
  })
  .strict()
  .refine(({ stage, count }) => count <= TAKE_COUNTS[stage].most, {
    error: 'too many takes at once',
  })
  .refine(
    ({ stage, like, change }) => !(like && change) && (stage === 'picture' || !(like || change)),
    {
      error: 'only a picture is made from another, and in one way',
    },
  )
  .refine(({ stage, count, adjust }) => !adjust || (stage === 'mesh' && count === 1), {
    error: 'only one mesh take is adjusted at a time',
  })
  .meta({
    description: `count is at most ${TAKE_COUNTS.picture.most} pictures or ${TAKE_COUNTS.mesh.most} meshes. like (More like this) or change (Change part of it), never both, makes a picture from a picture take; area is the part to change, as fractions of the picture. adjust makes one mesh take, with count 1, from another's shape; its height is in metres`,
  })

/** What a request for takes asks. */
export type MakeMeshTakes = z.output<typeof MakeMeshTakesBody>

/** The body that saves a mesh's words, or keeps them over the game's new ones. */
export const MeshWordsBody = z
  .union([
    z.object({ words: z.string().max(4000) }).strict(),
    z.object({ keep: z.literal(true) }).strict(),
  ])
  .meta({
    description:
      'Empty words go back to the game’s; keep keeps yours over words the game has changed',
  })

/** The body that saves how new shapes of a mesh are made. */
export const MeshSettingsBody = z
  .object({
    height: z.number().positive().nullable(),
    detail: z.enum(MESH_DETAILS),
    texture: MeshTextureSchema,
    colour: z.enum(MESH_COLOURS),
  })
  .strict()
  .meta({
    description:
      'height is in metres; null follows the game’s. texture is a humanoid’s colour texture, in pixels a side; others are made at 512',
  })

/** The body that names one take: choose, drop, seen, try again. */
export const MeshTakeBody = z.object(takeRef).strict()

/** The body that names a stage: un-choose. */
export const MeshStageBody = z.object({ stage: z.enum(MESH_STAGES) }).strict()

/** The body that names a mesh take whose poses are meant: make, cancel, choose. */
export const MeshPosesBody = z.object({ n: count }).strict()

/** The body that asks for the takes with old views to be drawn again. */
export const MeshRedrawBody = z
  .object({ first: z.array(count).max(100), retry: z.boolean() })
  .strict()
  .meta({
    description:
      'first: the take numbers to draw before the others; retry: try again those that could not be drawn',
  })

/** What a request to draw takes again asks. */
export type RedrawMeshTakes = z.output<typeof MeshRedrawBody>

/** The body that takes a humanoid's mesh out of the game again. */
export const MeshPosesUnchooseBody = z.object({}).strict()

/** The body that turns the chosen humanoid take so that another side of it is the front. */
export const MeshTurnBody = z
  .object({
    n: count,
    facing: z.enum(['left', 'away', 'right']).meta({
      description:
        'where the front of the take points now, seen from above with the viewer below, not which way to turn it',
    }),
  })
  .strict()
  .meta({
    description:
      'turns a humanoid’s chosen take n: a new take from its shape, which becomes the chosen one and gets its poses',
  })

/** What a request to turn a take asks. */
export type TurnMeshTake = z.output<typeof MeshTurnBody>

/** The chosen take being turned, or that could not be. */
export interface TurningTake {
  /** The take turned, which stays chosen until the new one is made. */
  of: number
  /** The take being made. */
  n: number
  /** The way its front pointed, which is the side that was pressed. */
  facing: TurnMeshTake['facing']
  state: 'waiting' | 'turning' | 'failed'
  /** Why it failed. */
  reason?: string
  /** For the turn alone, without the poses that follow it. */
  secondsLeft: number
}

/** Whether a refused skeleton's reason says an arm could not be found (`rig_humanoid.py`). */
export const armsMissing = (reason: string) =>
  reason.startsWith('One of its arms could not be found')

/** Where the poses of one mesh take stand. */
export type PosesState =
  | { state: 'none' }
  | { state: 'made' }
  /** `turnedFrom`: they follow a turn of that take, as one piece of work with it. */
  | { state: 'making'; parts: PartState[]; turnedFrom?: number }
  /**
   * `retry` is false when no skeleton fits, which trying again would not change; `arms` when it is
   * an arm that could not be found, which turning the mesh may change.
   */
  | { state: 'failed'; reason: string; retry: boolean; arms?: true }

/** The body that cancels takes waiting or being made. */
export const CancelMeshTakesBody = z
  .object({ stage: z.enum(MESH_STAGES), ns: z.array(count).max(100) })
  .strict()

/** Words the studio puts around the game's words, by kind, to make a picture a mesh is made from. */
const FRAMING: Record<MeshEntry['kind'], string> = {
  prop: 'The whole object, seen from the front, alone on a plain white background.',
  creature: 'The whole creature, seen from the front, alone on a plain white background.',
  // The picture model draws the arms hanging when asked for an "A-pose", so it is told where they are.
  // With the arms held out it draws a mannequin with a blank head, so it is told of the face too.
  humanoid:
    'The whole body from head to feet, seen from the front, with a face with eyes, a nose and a mouth, standing with both arms stretched down and out to the sides, away from the body, with empty hands, alone on a plain white background.',
}

/** The prompt sent for a picture take. */
export function meshPrompt(words: string, kind: MeshEntry['kind']): string {
  return `${words.replace(/[.\s]+$/, '')}. ${FRAMING[kind]}`
}

/** A part of the work of a take, as the page ticks it off, with the job's steps it covers. */
export interface MeshPart {
  name: string
  /** Empty for a part that was done before the take began. */
  steps: readonly string[]
}

/** A stage of a mesh that is made in parts: the two with takes, and a humanoid's poses. */
export type MeshWorkStage = MeshTakeStage | 'poses'

/** The parts of each stage's work, in order. */
export const MESH_PARTS: Record<MeshWorkStage, readonly MeshPart[]> = {
  picture: [
    { name: 'Drawing the picture', steps: ['concept'] },
    { name: 'Cutting it out', steps: ['cutout'] },
  ],
  mesh: [
    { name: 'Picture cut out', steps: [] },
    { name: 'Shaping the mesh', steps: ['mesh'] },
    { name: 'Colouring it', steps: ['colour'] },
    { name: 'Cleaning it up', steps: ['solid', 'clean'] },
    { name: 'Taking its views', steps: ['views'] },
  ],
  poses: [
    { name: 'Giving it a skeleton', steps: ['rig'] },
    { name: 'Taking the poses', steps: ['poses'] },
  ],
}

/** The part of the work a step of the job belongs to. */
export function partOfStep(stage: MeshWorkStage, step: string): string {
  return MESH_PARTS[stage].find((part) => part.steps.includes(step))?.name ?? step
}

/** Why a take could not be made, as the page says it. */
export function meshFailure(stage: MeshWorkStage, step: string, reason: string): string {
  // A humanoid's sides are drawn by the picture model in the clean step.
  if ((step === 'concept' || step === 'clean') && /out of memory/i.test(reason)) {
    return 'The picture model ran out of memory.'
  }
  const why = reason.replace(/[.\s]+$/, '')
  return `${partOfStep(stage, step)} stopped: ${why}.`
}

/** How far a part of a take being made has come. */
export interface PartState {
  name: string
  state: 'done' | 'now' | 'todo'
}

/** The parts of a take being made, from the steps done and the one running (null: none yet). */
export function partStates(
  stage: MeshWorkStage,
  done: ReadonlySet<string>,
  now: string | null,
): PartState[] {
  return MESH_PARTS[stage].map(({ name, steps }) => ({
    name,
    state:
      now !== null && steps.includes(now)
        ? 'now'
        : steps.every((step) => done.has(step))
          ? 'done'
          : 'todo',
  }))
}

/**
 * The seconds left of one take: the steps not done, less how long the running one has been at it
 * (which never takes more than that step's own figure off).
 */
export function takeSecondsLeft(
  stage: MeshTakeStage,
  figure: (step: string) => number,
  done: ReadonlySet<string>,
  now: string | null,
  elapsed: number,
): number {
  let left = 0
  for (const { steps } of MESH_PARTS[stage]) {
    for (const step of steps) {
      if (done.has(step)) continue
      left += step === now ? Math.max(5, figure(step) - elapsed) : figure(step)
    }
  }
  return left
}

/** A time a person reads, to ten seconds: "40 s", "1 min 20 s", "4 min". */
export function meshTimeText(seconds: number): string {
  const s = Math.max(10, Math.round(seconds / 10) * 10)
  const minutes = Math.floor(s / 60)
  const rest = s % 60
  if (!minutes) return `${s} s`
  return rest ? `${minutes} min ${rest} s` : `${minutes} min`
}

/** The height as the pages say it: "0.6 m". */
export const meshHeight = (metres: number): string => `${metres} m`

/** Where a mesh stands in the list: the first that applies. */
export type MeshStatus =
  | { kind: 'making'; takes: number }
  | {
      kind:
        | 'missing'
        | 'changed'
        | 'another-picture'
        | 'choose-again'
        | 'in-game'
        | 'mesh-chosen'
        | 'failed'
        | 'picture-chosen'
        | 'not-chosen'
        | 'none-yet'
        | 'unknown'
    }

/** What is known of one mesh without its takes in memory. */
export interface MeshStanding {
  /** Null when what is chosen cannot be read. */
  chosen: {
    picture: ChosenPictureState | null
    mesh: ChosenMeshState | null
  } | null
  takes: boolean
}

/** The chosen picture. */
export interface ChosenPictureState {
  n: number
  /** Its take is on this computer. */
  here: boolean
  /** The words it was made from, when they are not the words now. */
  words?: string
}

/** The chosen mesh, and what has happened since it was chosen. */
export interface ChosenMeshState {
  n: number
  here: boolean
  /** In the game; false for a humanoid's chosen mesh. */
  inGame: boolean
  /** The game's file is still there (true for a humanoid). */
  fileExists: boolean
  /** The game has changed the words, kind or height since. */
  changed: boolean
  /** The number of the picture chosen now, when the mesh was made from another. */
  anotherPicture: number | null
  /** The picture the mesh was made from. */
  madeFrom: number
  /** The file in the game has the skeleton the studio gave it. */
  skeleton?: true
  /** Its long clothes move the old way in the game, until it is chosen again. */
  movesOld?: true
  /** The take that stays in the game while a humanoid's choice waits over it. */
  behind?: { n: number; here: boolean; fileExists: boolean; movesOld?: true }
}

/** What is being made or has failed for a mesh, held in memory. */
export interface MeshActivity {
  making: number
  failed: boolean
}

/** A mesh's status in the list. */
export function meshStatus(standing: MeshStanding, activity?: MeshActivity): MeshStatus {
  if (activity?.making) return { kind: 'making', takes: activity.making }
  const { chosen } = standing
  if (!chosen) return { kind: 'unknown' }
  const { mesh, picture } = chosen
  if (mesh) {
    // Also the file that stays in the game behind a humanoid's waiting choice.
    if ((mesh.inGame && !mesh.fileExists) || mesh.behind?.fileExists === false) {
      return { kind: 'missing' }
    }
    if (mesh.changed) return { kind: 'changed' }
    if (mesh.anotherPicture !== null) return { kind: 'another-picture' }
    if (!mesh.inGame) return { kind: 'mesh-chosen' }
    return { kind: mesh.movesOld ? 'choose-again' : 'in-game' }
  }
  if (activity?.failed) return { kind: 'failed' }
  if (picture) return { kind: 'picture-chosen' }
  return { kind: standing.takes ? 'not-chosen' : 'none-yet' }
}

/** A take as the page lists it. */
export interface MeshTakeView {
  n: number
  seen: boolean
  /** The words it was made from, when they are not the words now. */
  words?: string
  /** Where it came from, when it was made from another take. */
  from?: MeshFrom
  /** Why it cannot be chosen; absent when it can. */
  refused?: string
  /** For a mesh take: what its picture was not painted on. */
  unpainted?: Unpainted
  /** For a mesh take: how it was made. */
  made?: MeshTakeMade
  /** Its views were drawn in the light of before. */
  old?: true
  /** So were its poses, or they show no side. */
  oldPoses?: true
  /** For a humanoid's mesh take: its clothes hide its legs. */
  longClothes?: true
}

/** How a mesh take was made. */
export interface MeshTakeMade {
  /** What the mesh was when the take was made, which says what its detail is usual against. */
  kind: MeshEntry['kind']
  height: number
  detail: MeshDetail
  texture: MeshTexture
  colour: MeshColour
  /** Its own making turned it. */
  turned?: true
  /** The picture its shape was made from. */
  picture: number
  /** Its shape's files are on this computer, so it can be adjusted. */
  here: boolean
}

/** A take being made now. */
export interface MakingTake {
  n: number
  /** The picture a mesh is made from. */
  picture?: number
  /** The take a picture is made from. */
  from?: MeshFrom
  parts: PartState[]
}

/** What one stage is making. */
export interface MakingStage {
  current: MakingTake | null
  /** The takes waiting for their turn. */
  waiting: number[]
  /** For all of them. */
  secondsLeft: number
}

/** A take that could not be made. */
export interface FailedMeshTake {
  n: number
  /** Why. */
  reason: string
  /** The part that Try again starts at. */
  part: string
  parts: PartState[]
  from?: MeshFrom
  /** The take it was to be made from is not there any more, so it cannot be tried again. */
  gone?: true
}

/** One stage of a mesh: its takes, what it is making and what failed. */
export interface MeshStageView {
  takes: MeshTakeView[]
  making: MakingStage | null
  failed: FailedMeshTake[]
  /** About how long one take takes on this computer. */
  secondsPerTake: number
}

/** A mesh's page. */
export interface MeshPageView {
  id: string
  name: string
  kind: MeshEntry['kind']
  height: number
  words: MeshWords
  /** How new shapes are made. */
  settings: MeshSettings
  /** About how long adjusting a take takes on this computer, by the colour it is adjusted to. */
  secondsPerAdjust: Record<MeshColour, number>
  /** The edits could not be read, so the game's words are shown and no picture is made. */
  wordsProblems?: Problem[]
  picture: MeshStageView
  mesh: MeshStageView
  /** For a humanoid: the poses of the chosen take and of the one in the game, by take number. */
  poses?: Record<number, PosesState>
  /** For a humanoid: the turn of the chosen take, while under way or when it failed. */
  turning?: TurningTake
  /** Takes being drawn again in the light of now, and those that could not be. */
  redraw?: { drawing: boolean; failed: number[] }
  /** What is chosen; when it cannot be read, why. */
  chosen:
    | { ok: true; picture: ChosenPictureState | null; mesh: ChosenMeshState | null }
    | { ok: false; problems: Problem[] }
  /** This computer has what making takes needs. */
  ready: boolean
  /** Something is still waiting or being made. */
  busy: boolean
}
