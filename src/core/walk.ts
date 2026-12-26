import type { SceneAct, SceneEffectRow, SceneRow } from './scenes'

/** A place of an act's walk: a scene of the game's list, or (with no scenes) a track of its music list. */
export interface WalkPlace {
  id: string
  name: string
  /** The scene; null for a place made from the music list. */
  scene: SceneRow | null
  /** What plays on entering the place: the scene, or for a track a scene of just that music. */
  sound: SceneRow
}

/**
 * The places of an act, in the order the game's lists give: its scenes, or, when the game names
 * none, its music list. Empty when it lists neither.
 */
export function walkPlaces(act: SceneAct): WalkPlace[] {
  if (act.scenes.length > 0) {
    return act.scenes.map((scene) => ({ id: scene.id, name: scene.name, scene, sound: scene }))
  }
  return act.tracks.map((track) => ({
    id: track.id,
    name: track.title,
    scene: null,
    sound: {
      id: track.id,
      name: track.title,
      states: [],
      triggers: [],
      music: {
        track: track.id,
        name: track.title,
        level: 1,
        playable: track.playable,
        gone: false,
      },
      effects: [],
      entry: null,
      unreadable: false,
      gone: 0,
      silent: 0,
      clips: {},
      loudness: {} as SceneRow['loudness'],
    },
  }))
}

/** A line of the act's narration as the walk offers it. */
export interface WalkLine {
  key: string
  speaker: string
  text: string
  /** The clip's file; null when the line is not recorded. */
  file: string | null
}

/** How the effects of a scene are said: "3 effects, all silent". */
export function effectsText(count: number, silent: number): string {
  if (count === 0) return 'No effects'
  const effects = count === 1 ? '1 effect' : `${count} effects`
  if (silent === 0) return effects
  if (silent < count) return `${effects}, ${silent} silent`
  return `${effects}, ${count === 1 ? 'silent' : count === 2 ? 'both silent' : 'all silent'}`
}

/** How many of a scene's effects can never sound: no take, or gone effect, state or trigger. */
export function silentCount(
  effects: readonly Pick<SceneEffectRow, 'silent' | 'goneEffect' | 'goneState' | 'goneTrigger'>[],
) {
  return effects.filter((e) => e.silent || e.goneEffect || e.goneState || e.goneTrigger).length
}

/**
 * Whether entering a place makes any sound: it has music, or an effect with a clip that plays in
 * the starting state and does not wait for a trigger.
 */
export function somethingSounds(
  heard: {
    music: { url: string | null }
    rows: readonly { url: string | null; state: string | null; play: { mode: string } }[]
  },
  state: string | null,
): boolean {
  return (
    heard.music.url !== null ||
    heard.rows.some(
      (row) =>
        row.url !== null &&
        row.play.mode !== 'trigger' &&
        (row.state === null || row.state === state),
    )
  )
}

/** Whether `text` holds `words` as whole words (both squashed). */
function hasWords(text: string, words: string): boolean {
  const escaped = words.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}($|[^\\p{L}\\p{N}])`, 'u').test(text)
}

const squash = (text: string) => text.toLowerCase().replace(/\s+/g, ' ')

/**
 * The recorded lines a place offers: those whose words name it (its name, case and spacing
 * aside), else the act's other recorded lines, with `named` false.
 */
export function linesNaming(
  name: string,
  lines: readonly WalkLine[],
): { named: boolean; lines: WalkLine[] } {
  const recorded = lines.filter((line) => line.file !== null)
  const wanted = squash(name).trim()
  const named = recorded.filter((line) => wanted !== '' && hasWords(squash(line.text), wanted))
  return named.length > 0 ? { named: true, lines: named } : { named: false, lines: recorded }
}

/** The line to play after `current` (null: none played yet) of `count`, going round; null for none. */
export function nextLine(count: number, current: number | null): number | null {
  if (count === 0) return null
  return current === null ? 0 : (current + 1) % count
}
