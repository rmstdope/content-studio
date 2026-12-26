import { listPieces, piecesText, type Change } from './whatChanged'
import { z } from 'zod'
import { EDIT_MODEL_IDS, type EditModelId, type ImageDownload } from './imageModels'
import { PatchAreaSchema, type PatchArea } from './imagePatches'
import { namedChanges, type ActStyleNames, type ImageReason, type ImageRow } from './images'
import type { TakeChange } from './imageSmallMark'
import type { ImageTakeView } from './imageTakes'

/** How many characters of the words the take's caption keeps. */
const CAPTION_WORDS = 60

/**
 * One fine-tune on an image's board: a picture beside the board, as big as the picture it was made
 * from. It belongs to that picture, `base`: a take's number, or 0 for the game's own image.
 */
export const FineTuneSchema = z.strictObject({
  /** Per image, never reused. */
  n: z.number().int().positive(),
  base: z.number().int().nonnegative(),
  seed: z.number().int(),
  /** The words it was made from. */
  words: z.string(),
  /** The marked area it was made with; null when the whole picture could change. */
  area: PatchAreaSchema.nullable(),
  /** It has been laid over the picture once; one that has not shows "new". */
  seen: z.boolean().default(false),
  model: z.enum(EDIT_MODEL_IDS),
})

/** A fine-tune on a board. */
export type FineTune = z.infer<typeof FineTuneSchema>

/** An image's fine-tunes, `content-studio/cache/image-fine-tunes/<image>/board.json`. */
export const FineTuneBoardSchema = z.strictObject({
  next: z.number().int().positive().default(1),
  tunes: z.array(FineTuneSchema).default([]),
})

/** An image's board of fine-tunes. */
export type FineTuneBoard = z.infer<typeof FineTuneBoardSchema>

/** The body of making fine-tunes: 1 to 10 of the words and mark, or the failed one again. */
export const MakeFineTunesBody = z.union([
  z.strictObject({
    count: z.number().int().min(1).max(10),
    words: z.string().refine((w) => w.trim() !== '', 'Say what to change.'),
    area: PatchAreaSchema.nullable().meta({ description: 'null for the whole picture' }),
    /** The edit model for the new fine-tunes; the default one when left out. */
    model: z.enum(EDIT_MODEL_IDS).optional(),
  }),
  z.strictObject({ retry: z.number().int().positive() }),
])

/** The body of using a fine-tune. */
export const UseFineTuneBody = z.strictObject({
  n: z.number().int().positive(),
  /** Count the new take as up to date when only its words or styles are behind; true when absent. */
  accept: z.boolean().optional().meta({ description: 'true if left out' }),
})

/** The words as a caption shows them: on one line, shortened with an ellipsis. */
export function shortened(words: string): string {
  const one = words.replace(/\s+/g, ' ').trim()
  return one.length > CAPTION_WORDS ? `${one.slice(0, CAPTION_WORDS).trimEnd()}…` : one
}

/** Where a fine-tuned take says it came from; `from` is the take's number, null for the game's own image. */
export function fineTuneCaption(from: number | null, words: string): string {
  const source = from === null ? "the game's own image" : `Take ${from}`
  return `Fine-tuned from ${source}: “${shortened(words)}”`
}

/**
 * What the green line says after Choose: the new take is in the game, and the named areas and
 * chosen patches that came along, naming only what exists. `from` is the take it was made from,
 * null for the game's own image. A picture of a list of no act (`ownList`) is chosen, not in the
 * game, here and in the words below; nothing comes along with one.
 */
export function cameAlongLine(
  take: number,
  carried: { areas: number; patches: number },
  from: number | null,
  ownList?: boolean,
): string {
  if (ownList) return `Take ${take} is chosen now.`
  if (from === null) return `Take ${take} is in the game now, fine-tuned from the game's own image.`
  const parts = [
    carried.areas > 0 ? `${carried.areas} named area${carried.areas === 1 ? '' : 's'}` : null,
    carried.patches > 0
      ? `${carried.patches} chosen patch${carried.patches === 1 ? '' : 'es'}`
      : null,
  ].filter((p): p is string => p !== null)
  if (parts.length === 0) return `Take ${take} is in the game now.`
  return `Take ${take} is in the game now. Its ${parts.join(' and ')} came along from Take ${from}.`
}

/**
 * What an agent is told about counting a used fine-tune as up to date: that it was, or why it was
 * not. Null when nothing was behind.
 */
export function acceptNote(answer: Extract<UseFineTuneAnswer, { ok: true }>): string | null {
  const { behind, from } = answer
  if (behind.length === 0) return null
  const named = piecesText(
    listPieces(namedChanges(answer.behindChanges, answer.actName, answer.actStyleNames)),
  )
  if (answer.accepted) {
    return `Accepted: counted as up to date with ${named}, which changed after Take ${from} was made.`
  }
  if (behind.includes('the size')) {
    return `Not accepted: out of date for ${named}; bring the image to the game's look to settle a changed size.`
  }
  if (answer.acceptFailed !== undefined) {
    const why = answer.acceptFailed.replace(/\.*$/, '.')
    return `Not accepted: ${why} The image is out of date for ${named}.`
  }
  return `Not accepted as asked: the image is out of date for ${named}.`
}

/** A fine-tune as the page shows it. */
export interface FineTuneView {
  n: number
  words: string
  /** The marked area it was made with, in the picture's pixels; null when the whole picture could change. */
  area: PatchArea | null
  model: EditModelId
  /** Not yet laid over the picture. */
  isNew: boolean
  /** Made with a mark and kept nothing, or only a few specks; absent otherwise (and for a whole-picture fine-tune). */
  changed?: TakeChange
}

/** A fine-tune waiting or being made. */
export interface FineTuneMakingView {
  n: number
  state: 'waiting' | 'making'
  /** Seconds since it started; 0 while it waits. */
  elapsed: number
  /** Seconds an edit is expected to take (a guess until timed). */
  expected: number
  model: EditModelId
}

/** A fine-tune that failed, kept until it is made again or dropped. */
export interface FineTuneFailedView {
  n: number
  message: string
  words: string
  area: PatchArea | null
  model: EditModelId
}

/** The picture in the game that fine-tunes are made from, in the pixels fine-tunes and marks use. */
export type FineTunePicture =
  | { kind: 'take'; n: number; width: number; height: number }
  | { kind: 'game'; width: number; height: number }
  /** `lostTake` is the chosen take, when its picture is gone from the studio or cannot be read. */
  | { kind: 'none'; lostTake?: number }

/** Why there is nothing to fine-tune while the picture of the chosen take `n` is lost. */
export const lostTakeText = (n: number) =>
  `The studio has lost the picture of take ${n}, so it can’t be fine-tuned. In Make, choose another take or make new ones.`

/** What the fine-tune panel of an image shows. */
export interface FineTunesView {
  ok: true
  picture: FineTunePicture
  /** Whether fine-tunes can be made on this computer, and why not if they cannot. */
  maker: { ok: true } | { ok: false; message: string }
  /** How much of each edit model's download is on this computer. */
  models: Record<EditModelId, ImageDownload>
  /** The fine-tunes of the picture, in order. */
  tunes: FineTuneView[]
  making: FineTuneMakingView[]
  failed: FineTuneFailedView[]
  /** The edit models whose last fine-tune or patch take failed. */
  failedModels: EditModelId[]
  /** Fine-tunes of an earlier picture still waiting or being made: not shown, but choosing clears them too. */
  elsewhere?: number[]
  /** The fine-tune being put in the game now. */
  using?: FineTunePutting
  /** The last one that could not be put in the game, until closed or another is chosen. */
  useFailed?: FineTuneNotPut
  /** The last one put in the game since the studio started. */
  used?: FineTuneUsed
}

/** What using a fine-tune answered: the new take and what came along, or why not. */
export type UseFineTuneAnswer =
  | {
      ok: true
      take: number
      from: number | null
      carried: { areas: number; patches: number }
      /** What the new take was behind by when chosen: the words, the size, the styles; none when current. */
      behind: ImageReason[]
      /** The same, each with its old and new value. */
      behindChanges: Change[]
      /** The act style's change for a shared image, as the image's row says it, for naming `behind`. */
      actStyleChange: ImageRow['actStyleChange']
      /** The image's act, and for a shared image the acts its style changed between, by name. */
      actName: string
      actStyleNames: ActStyleNames | null
      /** The take was counted as up to date in the same step. */
      accepted: boolean
      /** Why counting it as up to date failed, the take being in the game all the same. */
      acceptFailed?: string
    }
  | { ok: false; message: string }

/** One step of a picture's history: the game's own image, or a take. */
export type HistoryStep =
  | { kind: 'game' }
  | {
      kind: 'take'
      n: number
      /** The words it was fine-tuned with; null for a take made from the prompt. */
      words: string | null
      /** Made from the prompt, fine-tuned from the game's own image, or fine-tuned from a take. */
      from: 'prompt' | 'game' | 'take'
      /** The picture in the game. */
      inGame: boolean
      /** Comes after the one in the game: choosing it again redoes. */
      after: boolean
    }

/** The chain of the picture in the game, oldest first. */
export interface FineTuneHistory {
  steps: HistoryStep[]
  /** The index of the step in the game. */
  at: number
  /** The take Undo chooses; null when there is no step before. */
  undoTo: number | null
}

/**
 * The history of the picture in the game, read from the takes' "fine-tuned from": the chain from
 * the take made from the prompt (or from the game's own image) to the newest take that descends
 * from the chosen one. The steps after the chosen one are kept so they can be redone; a fine-tune
 * from an earlier step is the newest take, so the history follows its branch. A dropped take ends
 * the chain there. Nothing is stored.
 */
export function fineTuneHistory(
  takes: Pick<ImageTakeView, 'n' | 'fineTunedFrom'>[],
  chosen: number | null,
): FineTuneHistory {
  const byN = new Map(takes.map((t) => [t.n, t]))
  if (chosen === null || !byN.has(chosen)) return { steps: [{ kind: 'game' }], at: 0, undoTo: null }
  /** The takes from `n` back to the oldest still on the board, newest first. */
  const chainOf = (n: number): number[] => {
    const chain = [n]
    for (let t = byN.get(n); t?.fineTunedFrom?.take != null;) {
      t = byN.get(t.fineTunedFrom.take)
      if (!t || chain.includes(t.n)) break
      chain.push(t.n)
    }
    return chain
  }
  const tip = Math.max(...takes.map((t) => t.n).filter((n) => chainOf(n).includes(chosen)))
  const ns = chainOf(tip).reverse()
  const steps = ns.map((n): HistoryStep => {
    const from = byN.get(n)?.fineTunedFrom
    return {
      kind: 'take',
      n,
      words: from?.words ?? null,
      from: !from ? 'prompt' : from.take === null ? 'game' : 'take',
      inGame: n === chosen,
      after: ns.indexOf(n) > ns.indexOf(chosen),
    }
  })
  const at = ns.indexOf(chosen)
  return { steps, at, undoTo: at > 0 ? ns[at - 1]! : null }
}

/** The step of putting a fine-tune in the game that the studio is on. */
export type PutStep =
  { kind: 'saving' } | { kind: 'patch'; patch: number; of: number } | { kind: 'size' }

/** A fine-tune being put in the game; `id` tells one press from another. */
export interface FineTunePutting {
  id: string
  n: number
  step: PutStep
}

/** A fine-tune that could not be put in the game: why, and the picture still there (0: the game's own). */
export interface FineTuneNotPut {
  n: number
  reason: string
  base: number
}

/** A fine-tune that was put in the game: what using it answered, and the picture it was made from. */
export interface FineTuneUsed {
  id: string
  answer: Extract<UseFineTuneAnswer, { ok: true }>
  /** As the page names a picture: `take-3`, or `game`. */
  from: string
}

/** Why a press is refused when a fine-tune went into the game while it was being checked. */
export const PICTURE_CHANGED = 'The picture changed while this was starting. Press it again.'

/** Why a change to an image waits while a fine-tune is put in the game. */
export function beingPutText(n: number, ownList?: boolean): string {
  const doing = ownList ? 'chosen' : 'put in the game'
  return `Fine-tune ${n} is being ${doing}. Wait for it to finish.`
}

/** The line's first sentence while a fine-tune is put in the game. */
export function putLineTitle(n: number, ownList?: boolean): string {
  if (ownList) return `Choosing Fine-tune ${n}…`
  return `Putting Fine-tune ${n} in the game…`
}

/** The first sentence of the line when a fine-tune could not be put in. */
export function notPutTitle(n: number, ownList?: boolean): string {
  return `Fine-tune ${n} could not be ${ownList ? 'chosen' : 'put in the game'}.`
}

/** The line's second sentence: the step, then always what waits. */
export function putStepText(step: PutStep, ownList?: boolean): string {
  const now =
    step.kind === 'saving'
      ? 'Saving it as a new take.'
      : step.kind === 'patch'
        ? `Bringing patch ${step.patch} of ${step.of} along.`
        : ownList
          ? 'Making it the listed size.'
          : 'Making it the size the game uses.'
  return `${now} Making takes and changing this image wait until it is done.`
}

/** What a failure leaves in place. */
export function stillInGameText(n: number, base: number, ownList?: boolean): string {
  if (ownList) {
    const kept = base === 0 ? 'Nothing has changed' : `Take ${base} is still chosen`
    return `${kept}, and Fine-tune ${n} is still here.`
  }
  const what = base === 0 ? "The game's own image" : `Take ${base}`
  return `${what} is still in the game, and Fine-tune ${n} is still here.`
}

/** `Fine-tune 3`, or `Fine-tunes 3, 4 and 5`. */
function named(ns: readonly number[]): string {
  if (ns.length === 1) return `Fine-tune ${ns[0]}`
  return `Fine-tunes ${ns.slice(0, -1).join(', ')} and ${ns.at(-1)}`
}

/**
 * The question before choosing fine-tune `n` stops others: those still being made, those that
 * were being made when it was asked and have finished since, and the other finished ones.
 */
export function chooseNowQuestion(
  n: number,
  {
    making,
    finished,
    others,
  }: { making: readonly number[]; finished: readonly number[]; others: readonly number[] },
): { title: string; text: string; back: string; go: string } {
  const sorted = (ns: readonly number[]) => [...ns].sort((a, b) => a - b)
  const all = making.length === 0
  const lead = sorted(all ? finished : making)
  const one = lead.length === 1
  const goToo = sorted(all ? others : [...others, ...finished])
  const sentences = [
    all
      ? `${named(lead)} ${one ? 'is' : 'are'} finished now. ${one ? 'It' : 'They'} will be lost.`
      : `${named(lead)} ${one ? 'is' : 'are'} still being made. ${one ? 'It' : 'They'} will be stopped and lost.`,
    ...(goToo.length
      ? [
          `${named(goToo)} ${goToo.length === 1 ? 'goes' : 'go'} too: choosing one clears the others.`,
        ]
      : []),
  ]
  const them = one ? 'it' : 'them'
  return {
    title: `Choose Fine-tune ${n} now?`,
    text: sentences.join(' '),
    back: all ? `Keep ${them}` : `Keep making ${them}`,
    go: `Choose Fine-tune ${n}`,
  }
}
