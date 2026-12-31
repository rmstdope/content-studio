import { dirname } from 'node:path'
import { dialogDiff, type DialogDiff } from '../core/dialogDiff'
import { effectsDiff, type EffectEntry } from '../core/effects'
import { ImageListSchema } from '../core/images'
import {
  loopsDiff,
  LoopListSchema,
  StingerListSchema,
  type Track,
  type TrackRef,
} from '../core/music'
import { partPathFor, type Problem, type Project } from '../core/project'
import { syncImageEntries } from './imageAreas'
import { readImages } from './imageLists'
import { DialogSchema, type Line } from '../core/resources'
import { readResource } from './files'
import { readEffectsList } from './effectsLists'
import { meshesDiff } from '../core/meshes'
import { readMeshList } from './meshRecords'
import { readList } from './musicLists'
import { createSerial } from './serial'
import { killGroup, stopWithStudio } from './stopWithStudio'
import { openProject, type ProjectFailure } from './workspace'

/** What refreshing a part's dialog did, or why it did not. Null for an unknown part. */
export type RefreshResult =
  /**
   * `diff` is null when the dialog could not be read before, so what changed is not known. `loops`
   * is the act's loops added and removed when the project has a `music` section and the command
   * left a loops list that can be read; else null.
   */
  | {
      ok: true
      lines: number
      diff: DialogDiff | null
      loops: (LoopsChange & { total: number }) | null
      output: string
    }
  | { ok: false; reason: 'none' | 'busy'; message: string }
  | { ok: false; reason: 'failed'; message: string; output: string }
  | {
      /** The command ran, but the images manifest could not take the placed named areas (as-qg4.3). */
      ok: false
      reason: 'areas'
      message: string
      detail: string
      output: string
    }
  | { ok: false; problems: Problem[]; output: string }
  | ProjectFailure
  | null

/** The tracks a refresh added to a list the game writes and removed from it. */
export interface LoopsChange {
  added: TrackRef[]
  removed: TrackRef[]
}

/** What refreshing the stingers (with `refresh.shared`) did, or why it did not. */
export type RefreshSharedResult =
  | { ok: true; stingers: number; change: LoopsChange | null; output: string }
  | { ok: false; reason: 'none'; message: string }
  | { ok: false; reason: 'failed'; message: string; output: string }
  | { ok: false; problems: Problem[]; output: string }
  | ProjectFailure

/** What refreshing a list of no act (with `refresh.shared`) did, or why it did not. Null for an unknown list. */
export type RefreshImagesResult =
  | { ok: true; images: number; change: ImagesChange | null; output: string }
  | { ok: false; reason: 'none'; message: string }
  | { ok: false; reason: 'failed'; message: string; output: string }
  | { ok: false; problems: Problem[]; output: string }
  | ProjectFailure
  | null

/** The images a refresh added to a list the game writes and removed from it. */
export interface ImagesChange {
  added: { id: string; title: string }[]
  removed: { id: string; title: string }[]
}

/** What refreshing the meshes (with `refresh.shared`) did, or why it did not. */
export type RefreshMeshesResult =
  | {
      ok: true
      /** How many meshes the list has now (the entries that can be read). */
      meshes: number
      /** What changed; null when the list could not be read before. */
      change: { added: string[]; removed: string[] } | null
      output: string
    }
  | { ok: false; reason: 'none'; message: string }
  | { ok: false; reason: 'failed'; message: string; output: string }
  | { ok: false; problems: Problem[]; output?: string }
  | ProjectFailure

/** What refreshing the sound effects (with `refresh.shared`) did, or why it did not. */
export type RefreshEffectsResult =
  | {
      ok: true
      /** How many effects the list has now (the entries that can be read). */
      effects: number
      /** The ids added and removed; null when the list could not be read before. */
      change: { added: string[]; removed: string[] } | null
      output: string
    }
  | { ok: false; reason: 'none'; message: string }
  | { ok: false; reason: 'failed'; message: string; output: string }
  | { ok: false; problems: Problem[]; output: string }
  | ProjectFailure

/** How long a refresh may run before it is stopped. */
const TIMEOUT_MS = 10 * 60_000

/** How much of the command's output is kept: its end, where the errors are. */
const OUTPUT_LIMIT = 4000

/** One refresh per part at a time: a second click waits for the first instead of racing it. */
const refreshes = createSerial()

/**
 * Runs the project's `refresh.part` command for a part (with `{part}` replaced by its id) in the
 * project root, the way the game extracts its dialog, then reads the dialog again and says what
 * changed. The command is the project's own (its project file), run only from the studio's page.
 * `graceMs` is how long what it leaves running may hold the output open after it ends.
 */
export function refreshDialog(
  projectFile: string,
  partId: string,
  { timeoutMs = TIMEOUT_MS, graceMs = GRACE_MS }: { timeoutMs?: number; graceMs?: number } = {},
): Promise<RefreshResult> {
  const key = partKey(projectFile, partId)
  // Counted from the click, so a generation is refused while one waits in line too.
  active.set(key, (active.get(key) ?? 0) + 1)
  return refreshes
    .run(key, () => refresh(projectFile, partId, timeoutMs, graceMs))
    .finally(() => {
      const left = (active.get(key) ?? 1) - 1
      if (left) active.set(key, left)
      else active.delete(key)
    })
}

/**
 * The key of the shared command's runs, for the stingers, the effects and the image lists alike:
 * it writes them all, so one runs at a time. No part id holds a NUL, so it cannot be a part's.
 */
function sharedKey(projectFile: string): string {
  return `${projectFile}\0shared`
}

/** One run of the shared command in its turn, counted as refreshing from the click until done. */
function runShared<T>(projectFile: string, run: () => Promise<T>): Promise<T> {
  const key = sharedKey(projectFile)
  active.set(key, (active.get(key) ?? 0) + 1)
  return refreshes.run(key, run).finally(() => {
    const left = (active.get(key) ?? 1) - 1
    if (left) active.set(key, left)
    else active.delete(key)
  })
}

/**
 * Runs the project's `refresh.shared` command in the project root, the way the game lists what
 * belongs to no part, then reads the stingers again and says what changed. Only from the studio's
 * page, one shared command at a time.
 */
export function refreshShared(
  projectFile: string,
  { timeoutMs = TIMEOUT_MS }: { timeoutMs?: number } = {},
): Promise<RefreshSharedResult> {
  return runShared(projectFile, () => refreshStingers(projectFile, timeoutMs))
}

/**
 * Runs the project's `refresh.shared` command in the project root, the way the game lists what
 * belongs to no part, then reads the sound effects again and says what changed. Only from the
 * studio's page, one shared command at a time.
 */
export function refreshEffects(
  projectFile: string,
  { timeoutMs = TIMEOUT_MS }: { timeoutMs?: number } = {},
): Promise<RefreshEffectsResult> {
  return runShared(projectFile, () => refreshEffectsList(projectFile, timeoutMs))
}

/**
 * Runs the project's `refresh.shared` command in the project root, then reads the game's mesh list
 * again and says what changed. Only from the studio's page, one shared command at a time.
 */
export function refreshMeshes(
  projectFile: string,
  { timeoutMs = TIMEOUT_MS }: { timeoutMs?: number } = {},
): Promise<RefreshMeshesResult> {
  return runShared(projectFile, () => refreshMeshList(projectFile, timeoutMs))
}

/**
 * Runs the project's `refresh.shared` command in the project root, then reads the list of no act
 * again and says what changed in it. Only from the studio's page, one shared command at a time.
 */
export function refreshImageList(
  projectFile: string,
  listId: string,
  { timeoutMs = TIMEOUT_MS }: { timeoutMs?: number } = {},
): Promise<RefreshImagesResult> {
  return runShared(projectFile, () => refreshList(projectFile, listId, timeoutMs))
}

/** Refreshes asked for and not finished, per part: a generation waits for none of them. */
const active = new Map<string, number>()

function partKey(projectFile: string, partId: string): string {
  return `${projectFile}\n${partId}`
}

/** Whether a refresh of the part is running or waiting to run. */
export function isRefreshing(projectFile: string, partId: string): boolean {
  return active.has(partKey(projectFile, partId))
}

/** Whether the shared command, which writes every list of no part, is running or waiting to run. */
export function isRefreshingShared(projectFile: string): boolean {
  return active.has(sharedKey(projectFile))
}

async function refresh(
  projectFile: string,
  partId: string,
  timeoutMs: number,
  graceMs: number,
): Promise<RefreshResult> {
  const opened = await openProject(projectFile)
  if (!opened.ok) return opened
  const { project } = opened
  const { narration } = project
  const part = project.parts.find((p) => p.id === partId)
  if (!part) return null
  const partCommand = project.refresh?.part
  if (!partCommand) {
    return {
      ok: false,
      reason: 'none',
      message: 'The project file names no refresh.part command.',
    }
  }
  const root = dirname(projectFile)
  const dialogPath = partPathFor(narration.from.part, part.id, project.languages[0])
  const before = await readLines(root, dialogPath)
  const loopsTemplate = opened.project.music?.from.part
  const loopsFile = loopsTemplate ? partPathFor(loopsTemplate, part.id) : null
  const loopsBefore = loopsFile ? await readTracks(root, loopsFile, LoopListSchema) : 'invalid'

  const command = partPathFor(partCommand, part.id)
  const run = await shell(command, root, timeoutMs, graceMs)
  if (!run.ok) {
    return { ok: false, reason: 'failed', message: run.message, output: run.output }
  }

  const problems: Problem[] = []
  const read = await readResource(root, dialogPath, DialogSchema, problems)
  if (read === 'missing') {
    problems.push({ file: dialogPath, path: '', message: 'the command wrote no dialog file' })
  }
  if (read === 'missing' || read === 'invalid') return { ok: false, problems, output: run.output }
  const areas = await passAreasToGame(projectFile, project, part.id)
  if (!areas.ok) return { ...areas, output: run.output }
  const diff = before === 'invalid' ? null : dialogDiff(before, read)
  const loopsAfter = loopsFile ? await readTracks(root, loopsFile, LoopListSchema) : 'invalid'
  // What the loops were is unknown when the old list was broken, and there is none to compare when
  // the command wrote none: say nothing then.
  const loops =
    loopsBefore === 'invalid' || loopsAfter === 'invalid' || !loopsAfter.found
      ? null
      : {
          ...loopsDiff(loopsBefore.tracks, loopsAfter.tracks),
          total: loopsAfter.tracks.length,
        }
  return { ok: true, lines: read.length, diff, loops, output: run.output }
}

/**
 * After an act's refresh: brings the placed named areas of the act's images up to date in the
 * images manifest (boxes marked before the game received them included), failing in words the
 * Refresh panel shows.
 */
async function passAreasToGame(
  projectFile: string,
  project: Project,
  partId: string,
): Promise<{ ok: true } | { ok: false; reason: 'areas'; message: string; detail: string }> {
  if (!project.images) return { ok: true }
  const summary = await readImages(dirname(projectFile), project, [])
  const ids = summary?.acts.find((act) => act.id === partId)?.rows.map((row) => row.id) ?? []
  const sync = await syncImageEntries(projectFile, project, ids)
  if (sync.ok) return sync
  // A refused write may be of a patch picture: the manifest is named only when it is the file.
  const file = sync.file === project.images.manifest ? 'The images manifest' : sync.file
  const what =
    sync.reason === 'read'
      ? `${sync.message.charAt(0).toUpperCase()}${sync.message.slice(1).replace(/\.$/, '')}.`
      : `${file} could not be written (${sync.message}).`
  return {
    ok: false,
    reason: 'areas',
    message: 'The command ran, but the named areas could not be passed to the game',
    detail: `${what} Fix it, then Refresh from the game again.`,
  }
}

async function refreshStingers(
  projectFile: string,
  timeoutMs: number,
): Promise<RefreshSharedResult> {
  const opened = await openProject(projectFile)
  if (!opened.ok) return opened
  const { music, refresh } = opened.project
  const command = refresh?.shared
  const stingers = music?.from.shared
  if (!stingers || !command) {
    return {
      ok: false,
      reason: 'none',
      message: command
        ? 'The project file names no music.from.shared list.'
        : 'The project file names no refresh.shared command.',
    }
  }
  const root = dirname(projectFile)
  const before = await readTracks(root, stingers, StingerListSchema)
  const run = await shell(command, root, timeoutMs)
  if (!run.ok) return { ok: false, reason: 'failed', message: run.message, output: run.output }

  const problems: Problem[] = []
  const read = await readResource(root, stingers, StingerListSchema, problems)
  if (read === 'missing') {
    problems.push({
      file: stingers,
      path: '',
      message: 'the command wrote no stingers file',
    })
  }
  if (read === 'missing' || read === 'invalid') return { ok: false, problems, output: run.output }
  const change = before === 'invalid' ? null : loopsDiff(before.tracks, read)
  return { ok: true, stingers: read.length, change, output: run.output }
}

async function refreshList(
  projectFile: string,
  listId: string,
  timeoutMs: number,
): Promise<RefreshImagesResult> {
  const opened = await openProject(projectFile)
  if (!opened.ok) return opened
  const list = opened.project.images?.from.lists?.find((l) => l.id === listId)
  if (!list) return null
  const command = opened.project.refresh?.shared
  if (!command) {
    return {
      ok: false,
      reason: 'none',
      message: 'The project file names no refresh.shared command.',
    }
  }
  const root = dirname(projectFile)
  const before = await readResource(root, list.file, ImageListSchema, [])
  const run = await shell(command, root, timeoutMs)
  if (!run.ok) return { ok: false, reason: 'failed', message: run.message, output: run.output }

  const problems: Problem[] = []
  const read = await readResource(root, list.file, ImageListSchema, problems)
  if (read === 'missing') {
    problems.push({ file: list.file, path: '', message: 'the command wrote no images file' })
  }
  if (read === 'missing' || read === 'invalid') return { ok: false, problems, output: run.output }
  const was = before === 'missing' ? [] : before
  const change = was === 'invalid' ? null : imagesDiff(was, read)
  return { ok: true, images: read.length, change, output: run.output }
}

/** The images added and removed, by id. */
function imagesDiff(
  before: { id: string; title: string }[],
  after: { id: string; title: string }[],
): ImagesChange {
  const had = new Set(before.map((image) => image.id))
  const has = new Set(after.map((image) => image.id))
  const ref = ({ id, title }: { id: string; title: string }) => ({ id, title })
  return {
    added: after.filter((image) => !had.has(image.id)).map(ref),
    removed: before.filter((image) => !has.has(image.id)).map(ref),
  }
}

async function refreshEffectsList(
  projectFile: string,
  timeoutMs: number,
): Promise<RefreshEffectsResult> {
  const opened = await openProject(projectFile)
  if (!opened.ok) return opened
  const { effects, refresh } = opened.project
  const command = refresh?.shared
  if (!effects || !command) {
    return {
      ok: false,
      reason: 'none',
      message: 'The project file names no refresh.shared command.',
    }
  }
  const root = dirname(projectFile)
  const before = await readEffectsList(root, effects.from.shared)
  const run = await shell(command, root, timeoutMs)
  if (!run.ok) return { ok: false, reason: 'failed', message: run.message, output: run.output }

  const after = await readEffectsList(root, effects.from.shared)
  if (after.status !== 'ok') {
    const problems =
      after.status === 'invalid'
        ? after.problems
        : [{ file: effects.from.shared, path: '', message: 'the command wrote no effects file' }]
    return { ok: false, problems, output: run.output }
  }
  const was: EffectEntry[] | null =
    before.status === 'ok' ? before.effects : before.status === 'missing' ? [] : null
  return {
    ok: true,
    effects: after.effects.length,
    change: was ? effectsDiff(was, after.effects) : null,
    output: run.output,
  }
}

async function refreshMeshList(
  projectFile: string,
  timeoutMs: number,
): Promise<RefreshMeshesResult> {
  const opened = await openProject(projectFile)
  if (!opened.ok) return opened
  const { meshes, refresh } = opened.project
  const command = refresh?.shared
  if (!meshes || !command) {
    return {
      ok: false,
      reason: 'none',
      message: 'The project file names no refresh.shared command.',
    }
  }
  const root = dirname(projectFile)
  const before = await readMeshList(root, meshes.from.shared)
  const run = await shell(command, root, timeoutMs)
  if (!run.ok) return { ok: false, reason: 'failed', message: run.message, output: run.output }

  const after = await readMeshList(root, meshes.from.shared)
  if (after.status !== 'ok') {
    const problems =
      after.status === 'invalid'
        ? after.problems
        : [{ file: meshes.from.shared, path: '', message: 'the command wrote no meshes file' }]
    return { ok: false, problems, output: run.output }
  }
  const was = before.status === 'ok' ? before.meshes : before.status === 'missing' ? [] : null
  return {
    ok: true,
    meshes: after.meshes.length,
    change: was ? meshesDiff(was, after.meshes) : null,
    output: run.output,
  }
}

/** A track list as it is now: none if there is no file yet (`found` false), 'invalid' if broken. */
async function readTracks(
  root: string,
  path: string,
  schema: typeof LoopListSchema | typeof StingerListSchema,
): Promise<{ tracks: Track[]; found: boolean } | 'invalid'> {
  const state = await readList(root, path, schema, [])
  return state.status === 'invalid'
    ? 'invalid'
    : { tracks: state.status === 'ok' ? state.tracks : [], found: state.status === 'ok' }
}

/** The dialog's lines as they are now: none if there is no file yet, 'invalid' if it is broken. */
async function readLines(root: string, path: string): Promise<Line[] | 'invalid'> {
  const read = await readResource(root, path, DialogSchema, [])
  return read === 'missing' ? [] : read
}

/** How long the output may stay open after the command itself has ended (a background helper). */
const GRACE_MS = 1500

/**
 * Runs a command with the shell in `cwd`, in its own process group so that a timeout stops
 * everything it started (the game's `npx` and `node` too, which would otherwise keep the output
 * open): whether it worked, and the end of what it said. It is judged by the shell's exit: what it
 * leaves running in the background is stopped, after a moment to finish its output if it holds
 * it.
 */
async function shell(
  command: string,
  cwd: string,
  timeoutMs: number,
  graceMs = GRACE_MS,
): Promise<{ ok: true; output: string } | { ok: false; message: string; output: string }> {
  const { proc: child, forget } = stopWithStudio(() =>
    Bun.spawn(['sh', '-c', command], { cwd, stdout: 'pipe', stderr: 'pipe', detached: true }),
  )
  let timedOut = false
  let ended = false
  let grace: ReturnType<typeof setTimeout> | undefined
  const timer = setTimeout(() => {
    if (ended) return
    timedOut = true
    killGroup(child.pid)
  }, timeoutMs)
  const exit = child.exited.then((code) => {
    ended = true
    clearTimeout(timer)
    grace = setTimeout(() => killGroup(child.pid), graceMs)
    grace.unref()
    return code
  })
  try {
    const [out, err, code] = await Promise.all([tail(child.stdout), tail(child.stderr), exit])
    const output = [out.trim(), err.trim()].filter(Boolean).join('\n').slice(-OUTPUT_LIMIT)
    if (code === 0 && !timedOut) return { ok: true, output }
    const message = timedOut
      ? `The command took longer than ${minutes(timeoutMs)} and was stopped.`
      : child.signalCode
        ? `The command was stopped by ${child.signalCode}.`
        : `The command failed (exit code ${code}).`
    return { ok: false, message, output }
  } finally {
    clearTimeout(timer)
    clearTimeout(grace)
    // Whatever happened (a stream error too), nothing of it is left running.
    killGroup(child.pid)
    forget()
  }
}

/** The end of a stream's text, at most OUTPUT_LIMIT characters, however much it says. */
async function tail(stream: ReadableStream<Uint8Array>): Promise<string> {
  const decoder = new TextDecoder()
  let kept = ''
  for await (const chunk of stream) {
    kept = (kept + decoder.decode(chunk, { stream: true })).slice(-OUTPUT_LIMIT)
  }
  return (kept + decoder.decode()).slice(-OUTPUT_LIMIT)
}

/** A duration as the message says it: minutes, or seconds when short. */
function minutes(ms: number): string {
  return ms >= 60_000 ? `${ms / 60_000} minutes` : `${ms / 1000} s`
}
