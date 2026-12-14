/**
 * A change of one setting from the Settings page: what it would affect, counted without writing,
 * and the save of it in the project file.
 */
import { basename } from 'node:path'
import { planPart, type PlanInput, type PartState } from '../core/planner'
import { ProjectSchema, problemsFrom, type Problem, type Project } from '../core/project'
import { offLoudness } from '../core/sceneLoudness'
import {
  editField,
  sameValue,
  settingProblem,
  withSetting,
  type EditField,
} from '../core/settingsEdit'
import type { SchemaNode } from '../core/settingsPage'
import { projectJsonSchema } from '../core/projectSchema'
import { openProject, projectJson, projectWrites, saveProject } from './projectFile'
import type { OpenedProject } from './projectFile'
import { loadWorkspace, readPart, type ProjectFailure } from './workspace'

/** Which voices' clips a setting puts out of date, for the words that say so. */
export type ClipWording = 'fish' | 'speed' | 'all'

/** What saving a setting affects. */
export type SettingEffect =
  | {
      kind: 'clips'
      wording: ClipWording
      /** Clips that were up to date and would not be. */
      count: number
      /** How many voices they are in. */
      voices: number
      /** The parts they are in, by their place in play order, from 1. */
      parts: number[]
    }
  | { kind: 'lines'; after: number; now: number }
  | { kind: 'scenes'; after: number; now: number }
  | { kind: 'none' }

/** What a setting affects, or why that cannot be said. */
export type EffectResult =
  { ok: true; effect: SettingEffect } | { ok: false; problems: Problem[] } | ProjectFailure

const CLIPS: Record<string, ClipWording> = {
  'narration.generate.fish.temperature': 'fish',
  'narration.generate.fish.topP': 'fish',
  'narration.generate.fish.speed': 'speed',
  'narration.generate.chunkLimit': 'all',
  'narration.output.bitrate': 'all',
  'narration.output.channels': 'all',
}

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

/** The clips that are up to date now and would be stale after the change. */
async function staleClips(
  projectFile: string,
  change: Change,
  wording: ClipWording,
): Promise<SettingEffect> {
  let count = 0
  const voices = new Set<string>()
  const parts = new Set<number>()
  await plans(projectFile, change, (part, input, now, after) => {
    const current = new Set(
      now.lines.filter((l) => l.status === 'ok' || l.status === 'weak').map((l) => l.key),
    )
    for (const line of after.lines) {
      if (line.status !== 'stale' || !current.has(line.key)) continue
      count++
      parts.add(part)
      voices.add(input.cast.speakers[line.speaker]!.voice!)
    }
  })
  return { kind: 'clips', wording, count, voices: voices.size, parts: [...parts] }
}

/** The lines not heard well, as they are and as they would be. */
async function weakLines(projectFile: string, change: Change): Promise<SettingEffect> {
  let now = 0
  let after = 0
  await plans(projectFile, change, (_, __, before, then) => {
    now += before.counts.weak
    after += then.counts.weak
  })
  return { kind: 'lines', after, now }
}

/** The scenes off their loudness, against the file's target and against the new one. */
async function offScenes(projectFile: string, change: Change): Promise<SettingEffect> {
  const loaded = await loadWorkspace(projectFile)
  const scenes = loaded.ok ? (loaded.summary.scenes?.acts.flatMap((a) => a.scenes) ?? []) : []
  const count = ({ scenes: config }: Project) => {
    const { lufs, tolerance } = config!.output!
    return scenes.filter((scene) => offLoudness(scene, { target: lufs, tolerance })).length
  }
  return { kind: 'scenes', after: count(change.project), now: count(change.opened.project) }
}

/** What the change affects. */
function affected(projectFile: string, key: string, change: Change): Promise<SettingEffect> {
  const wording = CLIPS[key]
  if (wording) return staleClips(projectFile, change, wording)
  if (key === 'narration.generate.minHeard') return weakLines(projectFile, change)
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
