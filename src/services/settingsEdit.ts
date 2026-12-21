/**
 * A change of one setting from the Settings page: what it would affect, counted without writing,
 * and the save of it in the project file.
 */
import { basename } from 'node:path'
import { planPart, type LineStatus, type PlanInput, type PartState } from '../core/planner'
import { ProjectSchema, problemsFrom, type Problem, type Project } from '../core/project'
import { listVerdict } from '../core/sceneLoudness'
import {
  CLIP_WORDINGS,
  editField,
  sameValue,
  settingProblem,
  withSetting,
  type ClipWording,
  type EditField,
} from '../core/settingsEdit'
import type { SchemaNode } from '../core/settingsPage'
import { projectJsonSchema } from '../core/projectSchema'
import { openProject, projectJson, projectWrites, saveProject } from './projectFile'
import type { OpenedProject } from './projectFile'
import { loadWorkspace, readPart, type ProjectFailure } from './workspace'

/** How many clips, in how many voices and in which parts (their places in play order, from 1). */
export interface ClipTally {
  count: number
  voices: number
  parts: number[]
}

/** What saving a setting affects. */
export type SettingEffect =
  /** The clips that were up to date and would not be, and those (`back`) that would be again. */
  | ({ kind: 'clips'; wording: ClipWording; back: ClipTally } & ClipTally)
  | { kind: 'lines'; why?: 'voice' | 'pace'; after: number; now: number }
  | { kind: 'scenes'; after: number; now: number }
  | { kind: 'none' }

/** What a setting affects, or why that cannot be said. */
export type EffectResult =
  { ok: true; effect: SettingEffect } | { ok: false; problems: Problem[] } | ProjectFailure

/** A change that can be made: the field, the file as read and as it would be, and the project. */
interface Change {
  ok: true
  field: EditField
  opened: OpenedProject
  raw: unknown
  project: Project
}

/** The change of `key` to `value`, or why the file cannot hold it. */
async function changeOf(
  projectFile: string,
  key: string,
  value: unknown,
): Promise<Change | { ok: false; problems: Problem[] } | ProjectFailure> {
  const opened = await openProject(projectFile)
  if (!opened.ok) return opened
  const file = basename(projectFile)
  const refuse = (message: string) => ({
    ok: false as const,
    problems: [{ file, path: key, message }],
  })
  const field = editField(opened.raw, JSON.parse(projectJsonSchema()) as SchemaNode, key)
  if (!field) return refuse('this setting cannot be changed here')
  const problem = settingProblem(opened.raw, field, value)
  if (problem) return refuse(problem)
  const raw = withSetting(opened.raw, key, value)
  const parsed = ProjectSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, problems: problemsFrom(file, parsed.error) }
  return { ok: true, field, opened, raw, project: parsed.data }
}

/** Every part's narration in every language, planned as it is and as it would be. */
async function plans(
  projectFile: string,
  change: Change,
  visit: (part: number, input: PlanInput, now: PartState, after: PartState) => void,
): Promise<void> {
  const { project } = change.opened
  for (const [index, part] of project.parts.entries()) {
    for (const language of project.languages) {
      const read = await readPart(projectFile, part.id, language)
      if (!read?.ok || read.dialog.status !== 'ok') continue
      const after = planPart({ ...read.input, narration: change.project.narration })
      visit(index + 1, read.input, planPart(read.input), after)
    }
  }
}

/** Counts the lines of one tally as they are found. */
function tally() {
  let count = 0
  const voices = new Set<string>()
  const parts = new Set<number>()
  return {
    add(part: number, voice: string) {
      count++
      voices.add(voice)
      parts.add(part)
    },
    total: (): ClipTally => ({ count, voices: voices.size, parts: [...parts] }),
  }
}

/** Whether a line's clip is up to date, heard well or not. */
const upToDate = (status: LineStatus) => status === 'ok' || status === 'weak'

/** The clips the change would make stale, and the stale ones it would bring up to date. */
async function changedClips(
  projectFile: string,
  change: Change,
  wording: ClipWording,
): Promise<SettingEffect> {
  const out = tally()
  const back = tally()
  await plans(projectFile, change, (part, input, now, after) => {
    const was = new Map(now.lines.map((l) => [l.key, l.status]))
    for (const line of after.lines) {
      const before = was.get(line.key)!
      const into =
        line.status === 'stale' && upToDate(before)
          ? out
          : before === 'stale' && upToDate(line.status)
            ? back
            : null
      into?.add(part, input.cast.speakers[line.speaker]!.voice!)
    }
  })
  return { kind: 'clips', wording, ...out.total(), back: back.total() }
}

/** The lines not heard well, as they are and as they would be. */
async function weakLines(
  projectFile: string,
  change: Change,
  why?: 'voice' | 'pace',
): Promise<SettingEffect> {
  let now = 0
  let after = 0
  // Lines weak for the one reason, or all the weak ones.
  const weak = (state: PartState) =>
    why
      ? state.lines.filter((line) => line.status === 'weak' && line.weakFor.includes(why)).length
      : state.counts.weak
  await plans(projectFile, change, (_, __, before, then) => {
    now += weak(before)
    after += weak(then)
  })
  return why ? { kind: 'lines', why, after, now } : { kind: 'lines', after, now }
}

/** The scenes off their loudness, against the file's target and against the new one. */
async function offScenes(projectFile: string, change: Change): Promise<SettingEffect> {
  const loaded = await loadWorkspace(projectFile)
  const scenes = loaded.ok ? (loaded.summary.scenes?.acts.flatMap((a) => a.scenes) ?? []) : []
  const count = ({ scenes: config }: Project) => {
    const { lufs, tolerance } = config!.output!
    return scenes.filter((scene) => listVerdict(scene, { target: lufs, tolerance })).length
  }
  return { kind: 'scenes', after: count(change.project), now: count(change.opened.project) }
}

/** What the change affects. */
function affected(projectFile: string, key: string, change: Change): Promise<SettingEffect> {
  const wording = CLIP_WORDINGS[key]
  if (wording) return changedClips(projectFile, change, wording)
  if (key === 'narration.generate.minHeard') return weakLines(projectFile, change)
  if (key === 'narration.generate.minAlike') return weakLines(projectFile, change, 'voice')
  if (key === 'narration.generate.paceLimit') return weakLines(projectFile, change, 'pace')
  if (key.startsWith('scenes.')) return offScenes(projectFile, change)
  return Promise.resolve({ kind: 'none' })
}

/** What saving `value` at `key` would affect. Reads only. */
export async function settingEffect(
  projectFile: string,
  key: string,
  value: unknown,
): Promise<EffectResult> {
  const change = await changeOf(projectFile, key, value)
  if (!change.ok) return change
  return { ok: true, effect: await affected(projectFile, key, change) }
}

/**
 * Saves one setting in the project file, keeping the rest and the file's indentation and line
 * endings, and answers what it affected. `was` is the value the page showed: if the file's is
 * another, someone changed it meanwhile and nothing is written.
 */
export function saveSetting(
  projectFile: string,
  key: string,
  value: unknown,
  was: unknown,
): Promise<EffectResult> {
  return projectWrites.run(projectFile, async () => {
    const change = await changeOf(projectFile, key, value)
    if (!change.ok) return change
    if (!sameValue(change.field.value, was)) {
      return {
        ok: false,
        problems: [
          {
            file: basename(projectFile),
            path: key,
            message: 'the setting in the file changed since the page was read; reload the studio',
          },
        ],
      }
    }
    const effect = await affected(projectFile, key, change)
    const saved = await saveProject(projectFile, change.opened, key, (indent) =>
      projectJson(change.raw, indent),
    )
    return saved.ok ? { ok: true, effect } : saved
  })
}
