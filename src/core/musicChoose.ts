import { z } from 'zod'
import type { TakeInputs } from './musicTake'
import { StyleWordsSchema } from './musicStyle'
import type { TrackRow } from './music'
import { changedAdviceText, lengthsText, type Change } from './whatChanged'

/**
 * What a chosen take was made from, as the lock file holds it: the brief as `text`. Read as the
 * take's `TakeInputs`.
 */
const LockInputsSchema = z
  .object({
    text: z.string(),
    kind: z.enum(['loop', 'stinger']),
    seconds: z.number(),
    bpm: z.number().nullable(),
    key: z.string().nullable(),
    style: StyleWordsSchema.optional(),
  })
  .transform(({ text, ...rest }): TakeInputs => ({ brief: text, ...rest }))

/** The list a lock entry names for a stinger; inside the studio that list is `stingers`. */
const SHARED_LIST = 'shared'

/** One track in the music lock: the take the game plays, and what it was made from. */
export const LockEntrySchema = z.object({
  /** A hash of what went into the take (brief, kind, seconds, bpm, key, style). */
  fp: z.string(),
  model: z.string(),
  /** The seed the take was made from; absent when its model takes none. */
  seed: z.number().optional(),
  /** Which list the track came from: an act's id, or `stingers` (`shared` in the file). */
  list: z.string().transform((list) => (list === SHARED_LIST ? 'stingers' : list)),
  /** The number of the take on the track's board. */
  take: z.number().int().positive(),
  /**
   * What the chosen take counts as made from, which the track's inputs are compared with: its own
   * inputs, with a brief, tempo or key accepted since (Accept) in place of what it was made from.
   */
  inputs: LockInputsSchema,
  /** When it was chosen (ISO time). */
  at: z.string(),
})

/** `content-studio/music/lock.json`: the chosen take of each track, by track id. */
export const MusicLockSchema = z.record(z.string(), LockEntrySchema)

/**
 * The lock file's text: one entry per line in id order, each entry's brief written as `text` and a
 * stinger's list as `shared`.
 */
export function formatMusicLock(lock: MusicLock): string {
  const ids = Object.keys(lock).sort()
  if (!ids.length) return '{}\n'
  const lines = ids.map((id) => {
    const entry = lock[id]!
    const { brief, ...rest } = entry.inputs
    const written = {
      ...entry,
      list: entry.list === 'stingers' ? SHARED_LIST : entry.list,
      inputs: { text: brief, ...rest },
    }
    return ` ${JSON.stringify(id)}: ${JSON.stringify(written)}`
  })
  return `{\n${lines.join(',\n')}\n}\n`
}

/** `manifest.json` of the music clips folder, which the game reads: `{ track: { file, duration } }`. */
export const MusicManifestSchema = z.record(
  z.string(),
  z.object({ file: z.string(), duration: z.number() }),
)

/** A track's entry in the lock. */
export type LockEntry = z.infer<typeof LockEntrySchema>

/** The music lock. */
export type MusicLock = z.infer<typeof MusicLockSchema>

/** The music manifest. */
export type MusicManifest = z.infer<typeof MusicManifestSchema>

/** Where a track stands: no take chosen, the chosen one is current, changed since, or its file is gone. */
/** `unknown` while the music lock cannot be read: the lock is what says a take is chosen. */
export type TrackStatus = 'not-chosen' | 'chosen' | 'changed' | 'missing' | 'unknown'

/** What can have changed since a take was chosen. */
export type ChangedField = 'brief' | 'length' | 'tempo' | 'key' | 'style' | 'act style'

/**
 * What differs between the chosen take's own inputs and the track's now, in a fixed order. The
 * style words are left out with `compareStyle` false, while the style cannot be read.
 */
export function changedFields(
  lock: LockEntry,
  now: TakeInputs,
  compareStyle = true,
): ChangedField[] {
  const then = lock.inputs
  const changed: ChangedField[] = []
  if (then.brief !== now.brief) changed.push('brief')
  if (then.seconds !== now.seconds) changed.push('length')
  if (then.bpm !== now.bpm) changed.push('tempo')
  if (then.key !== now.key) changed.push('key')
  if (compareStyle) changed.push(...changedStyle(then, now))
  return changed
}

/** Which style words differ between two takes' inputs; none at all is the same as empty words. */
export function changedStyle(then: TakeInputs, now: TakeInputs): ChangedField[] {
  const changed: ChangedField[] = []
  if ((then.style?.game ?? '') !== (now.style?.game ?? '')) changed.push('style')
  if ((then.style?.act ?? '') !== (now.style?.act ?? '')) changed.push('act style')
  return changed
}

/** Whether a change is of the style's words. */
export function isStyleField(field: ChangedField): boolean {
  return field === 'style' || field === 'act style'
}

/** The status of a track from its lock entry, its inputs now and whether its music file is there. */
export function trackStatus({
  lock,
  current,
  fileExists,
  compareStyle = true,
}: {
  lock: LockEntry | undefined
  current: TakeInputs
  fileExists: boolean
  compareStyle?: boolean
}): TrackStatus {
  if (!lock) return 'not-chosen'
  // The file is the more urgent fact: the game has nothing to play.
  if (!fileExists) return 'missing'
  return changedFields(lock, current, compareStyle).length ? 'changed' : 'chosen'
}

const NAMES: Record<ChangedField, string> = {
  brief: 'the brief',
  length: 'the length',
  tempo: 'the tempo',
  key: 'the key',
  style: 'the music style',
  'act style': 'the act’s style',
}

/**
 * Whether what changed since a take was chosen can be accepted (the take kept as it is): a change
 * of the brief, tempo or key; a changed length needs a new take.
 */
export function acceptable(changed: ChangedField[]): boolean {
  return changed.length > 0 && !changed.includes('length')
}

/**
 * How far a list's tracks are: those chosen and up to date (`done`) out of all, and the ids of the
 * rest, which need attention.
 */
export function tracksDone(tracks: readonly { id: string; status: TrackStatus }[]): {
  done: number
  total: number
  needs: string[]
} {
  const needs = tracks.filter((t) => t.status !== 'chosen').map((t) => t.id)
  return { done: tracks.length - needs.length, total: tracks.length, needs }
}

/** A track's length as `m:ss`. */
export function lengthText(seconds: number): string {
  const whole = Math.round(seconds)
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}

/**
 * What `changedFields` names, each with its old and new value, in the same order. `act` is the
 * short name of the track's act ("Act I"), for a change of its style.
 */
export function trackChanges(
  lock: LockEntry,
  now: TakeInputs,
  act = 'the act',
  compareStyle = true,
): Change[] {
  const then = lock.inputs
  return changedFields(lock, now, compareStyle).map((field): Change => {
    const name = field === 'act style' ? `${act}'s style` : NAMES[field]
    switch (field) {
      case 'brief':
        return { name, was: then.brief, now: now.brief, wording: true }
      case 'length':
        return { name, ...lengthsText(then.seconds, now.seconds, lengthText) }
      case 'tempo':
        return {
          name,
          was: then.bpm === null ? 'none' : String(then.bpm),
          now: now.bpm === null ? 'none' : `${now.bpm} BPM`,
        }
      case 'key':
        return { name, was: then.key ?? 'none', now: now.key ?? 'none' }
      case 'style':
        return { name, was: then.style?.game ?? '', now: now.style?.game ?? '', wording: true }
      case 'act style':
        return { name, was: then.style?.act ?? '', now: now.style?.act ?? '', wording: true }
    }
  })
}

/**
 * The rest of that box: what the game plays meanwhile, and what to do. With `changes` (the box's
 * own) an act is named, and style words only taken away are heard "without".
 */
export function changedAdvice(fields: ChangedField[], changes: Change[] = []): string {
  const without =
    changes.length > 0 &&
    fields.every(isStyleField) &&
    changes.every((change) => 'now' in change && change.now === '')
  if (without) return changedAdviceText(null, true)
  const named = changes.flatMap((change) => ('name' in change ? [change.name] : []))
  const names = (named.length ? named : fields.map((field) => NAMES[field])).map((name) =>
    name.replace(/^the /, ''),
  )
  const heard =
    names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : (names[0] ?? '')
  return changedAdviceText(heard, acceptable(fields))
}

/** The words of a status chip. */
export const STATUS_LABEL: Record<TrackStatus, string> = {
  'not-chosen': 'not chosen',
  chosen: 'chosen',
  changed: 'changed since chosen',
  missing: 'music file missing',
  unknown: 'not known',
}

/** How many of a list's tracks are chosen, and how many of those have lost their music file. */
export function chosenLine({
  chosen,
  total,
  missing,
}: {
  chosen: number
  total: number
  missing: number
}): string {
  const base = `${chosen} of ${total} chosen`
  if (!missing) return `${base}.`
  return missing === 1
    ? `${base}; one's music file is missing.`
    : `${base}; ${missing} music files are missing.`
}

/** What a track's "In the game" block shows. */
export type InTheGameState =
  | { kind: 'take'; take: number; missing: boolean; hint: string }
  | { kind: 'game'; file: string; exists: boolean; hint: string }
  | { kind: 'nothing'; hint: string }
  | { kind: 'unknown'; hint: string }

/**
 * What the game plays for a track, singled out on its page: the chosen take (its music file gone
 * or not), else the game's own file (there or not), else nothing; each with the faint line saying
 * what comes next. Not known while the music lock cannot be read: the lock says what is chosen.
 */
export function inTheGame(track: Pick<TrackRow, 'current' | 'gameFile'>): InTheGameState {
  const { current, gameFile } = track
  if (current.kind === 'unknown') {
    return {
      kind: 'unknown',
      hint: 'Which take the game plays is not known until the lock can be read; fix it, then reload.',
    }
  }
  if (current.kind === 'take') {
    return {
      kind: 'take',
      take: current.take,
      missing: !current.exists,
      hint: gameFile
        ? 'Un-choose and the game goes back to its own file.'
        : 'Un-choose and the game plays nothing here.',
    }
  }
  if (current.kind === 'game') {
    return {
      kind: 'game',
      file: current.file,
      exists: current.exists,
      hint: 'Choose a take below and the game plays it instead.',
    }
  }
  return { kind: 'nothing', hint: 'Choose a take below and the game plays it.' }
}

/** The question before un-choosing take `take`: where the game goes, and what is deleted. */
export function unchooseQuestion(take: number, gameFile: string | null): string {
  const goes = gameFile
    ? `The game goes back to its own file (${gameFile}).`
    : 'The game plays nothing here until another take is chosen.'
  return `${goes} Take ${take}'s music file is deleted from the game; Take ${take} stays with the other takes, to be chosen again.`
}

/**
 * The red line when un-choosing failed: that nothing was changed, unless `gameChanged` says part
 * of it reached the game's files and could not be put back, which `reason` then says.
 */
export function unchooseFailure(take: number, reason: string, gameChanged = false): string {
  const plain = reason.replace(/\.$/, '')
  // A reason that opens with a path keeps it as it is written.
  const path = /^\S*[/.]\S*:/.test(plain)
  const said = path ? plain : plain.charAt(0).toLowerCase() + plain.slice(1)
  return `Take ${take} could not be un-chosen: ${said}.${gameChanged ? '' : ' Nothing was changed.'}`
}
