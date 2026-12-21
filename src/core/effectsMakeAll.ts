import { z } from 'zod'
import { EFFECT_MODELS, type EffectModelId } from './effectModels'
import type { EffectRow } from './effects'
import { takesMade } from './effectMatch'
import { waitOf, type EffectMakingSummary } from './effectTakes'

/** How many takes one press makes for each effect. */
export const MAKE_ALL_TAKES = 4

/** The body of a request to make takes for these effects (the ones the question listed). */
export const MakeAllBody = z.object({ ids: z.array(z.string().min(1)).max(500) }).strict()

/** What the press made, as the batch ledger counts it: takes, not effects. */
export interface EffectBatch {
  /** Takes started by the press. */
  total: number
  /** Takes made and on their boards. */
  made: number
  /** Takes stopped before they were made. */
  stopped: number
  /** Takes that could not be made, by effect (a failed take stays until tried again). */
  failed: { id: string; n: number }[]
  /** Takes of the press are still waiting or being made. */
  running: boolean
}

/**
 * The effects of the page, sorted by what a press does with each; not known while the lock cannot
 * be read, when there are no lists and the panel offers nothing.
 */
export type MakeAllPlan = { known: false } | KnownMakeAllPlan

/** A plan made from a lock that was read. */
export interface KnownMakeAllPlan {
  known: true
  /** No chosen take and not making: they get takes. */
  startable: EffectRow[]
  /** A take is chosen (even one out of date or missing): left out. */
  chosen: EffectRow[]
  /** Already making takes: left out. */
  busy: EffectRow[]
}

/** Sorts every effect, whatever the list is filtered to. */
export function planMakeAll(
  rows: EffectRow[],
  making: Record<string, EffectMakingSummary>,
): MakeAllPlan {
  if (rows.some((row) => row.current.kind === 'unknown')) return { known: false }
  const plan: KnownMakeAllPlan = { known: true, startable: [], chosen: [], busy: [] }
  for (const row of rows) {
    if (making[row.id]) plan.busy.push(row)
    else if (row.current.kind === 'take') plan.chosen.push(row)
    else plan.startable.push(row)
  }
  return plan
}

/** "1 effect" or "4 effects". */
const effectsOf = (n: number) => `${n} ${n === 1 ? 'effect' : 'effects'}`
/** "1 take" or "16 takes". */
const takesOf = (n: number) => `${n} ${n === 1 ? 'take' : 'takes'}`

/** The panel's line: "4 effects have no chosen take". */
export function makeAllLine(n: number): string {
  return `${effectsOf(n)} ${n === 1 ? 'has' : 'have'} no chosen take`
}

/** The panel's button. */
export function makeAllButton(made: number = MAKE_ALL_TAKES): string {
  const line = `Make ${MAKE_ALL_TAKES} takes each`
  return made > MAKE_ALL_TAKES ? `${line} · the best of ${made}` : line
}

/** How many takes the press makes for each effect on `model`: more than shown when the matching model can put them in order. */
export function makeAllPerEffect(model: EffectModelId, matching: boolean): number {
  return takesMade(model, MAKE_ALL_TAKES, matching)
}

/** The question's heading: "Make 16 takes for 4 effects?". */
export function makeAllHeading(takes: number, effects: number): string {
  return `Make ${takesOf(takes)} for ${effectsOf(effects)}?`
}

/** How long the takes take in all: seconds below half a minute, else whole minutes ("About 27 min in all"). */
export function makeAllTime(takes: number, model: EffectModelId): string {
  const seconds = Math.max(1, Math.round(takes * EFFECT_MODELS[model].seconds))
  return `About ${seconds < 30 ? `${seconds} s` : `${Math.max(1, Math.round(seconds / 60))} min`} in all`
}

/** The question's model line: the model, and when it is not Setup's, why. */
export function makeAllModelLine(
  main: EffectModelId,
  model: EffectModelId,
  reason: 'absent' | 'partial' | 'failed' | null,
  takes: number,
): string {
  const tail = `${makeAllTime(takes, model)} — they are made one after another, and you can leave the page.`
  if (model === main || !reason) {
    return `Four takes each, on ${EFFECT_MODELS[main].name}, the sound-effects model on Setup. ${tail}`
  }
  const what = {
    absent: "isn't on this computer",
    partial: 'is only partly downloaded',
    failed: 'failed on its last effect',
  }[reason]
  const then = {
    absent: 'how to download it',
    partial: 'how to finish it',
    failed: 'what went wrong',
  }[reason]
  const to = EFFECT_MODELS[model].name
  return `Four takes each, on ${to}. ${EFFECT_MODELS[main].name}, the project's sound-effects model, ${what}, so these takes use ${to}. Setup says ${then}. ${tail}`
}

/** Names as a person lists them: "A", "A and B", "A, B and C". */
export function joinNames(names: string[]): string {
  if (names.length < 2) return names.join('')
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}

/** The lines saying who is left out of the question, and why; none when nobody is. */
export function leftOutLines(chosen: string[], busy: string[]): string[] {
  const lines: string[] = []
  if (chosen.length) {
    lines.push(
      `${joinNames(chosen)} ${chosen.length === 1 ? 'has' : 'have'} a chosen take and ${chosen.length === 1 ? 'gets' : 'get'} none.`,
    )
  }
  if (busy.length) {
    lines.push(
      `${joinNames(busy)} ${busy.length === 1 ? 'is' : 'are'} already making takes and ${busy.length === 1 ? 'gets' : 'get'} none.`,
    )
  }
  return lines
}

/** The running line: everything being made, hand-started takes included. */
export function runningLine(making: Record<string, EffectMakingSummary>): string {
  const all = Object.values(making)
  const takes = all.reduce((sum, m) => sum + m.takes, 0)
  const left = all.reduce((sum, m) => sum + m.left, 0)
  return `Making ${takesOf(takes)} for ${effectsOf(all.length)} · about ${waitOf(Math.max(1, Math.round(left)))} left`
}

/** What shows when the last take of the press is done: text around the names of effects that failed. */
export interface BatchSummary {
  /** The sentence up to the names of the effects that failed (all of it when none did). */
  before: string
  /** Effects with a failed take, once each, in the order they failed; each links to its page. */
  failed: string[]
  /** What follows the names: "says why.", and the stopped sentence. */
  after: string
}

/** The summary: how many were made, and what failed or was stopped. */
export function batchSummary(batch: Omit<EffectBatch, 'running'>): BatchSummary {
  const head = `Made ${batch.made} of ${batch.total} takes.`
  const stopped =
    batch.stopped > 0 ? `${batch.stopped} ${batch.stopped === 1 ? 'was' : 'were'} stopped.` : ''
  if (!batch.failed.length)
    return { before: [head, stopped].filter(Boolean).join(' '), failed: [], after: '' }
  const ids = [...new Set(batch.failed.map((f) => f.id))]
  return {
    before: `${head} ${batch.failed.length} could not be made — `,
    failed: ids,
    after: ` ${ids.length === 1 ? 'says' : 'say'} why.${stopped ? ` ${stopped}` : ''}`,
  }
}
