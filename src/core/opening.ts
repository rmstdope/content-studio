/**
 * How far the opening of a project has come (as-4nhv): the events the studio sends while it reads
 * one, the state the page keeps of them, and the words of the checklist. Pure, for the browser too.
 */

/** The steps of an opening, in the order they are loaded. */
export type OpeningStep = 'characters' | 'dialog' | 'music' | 'images' | 'effects' | 'scenes'

/** A step's name on its row, and as a failure says it. */
export const STEP_WORDS: Record<OpeningStep, { title: string; noun: string }> = {
  characters: { title: 'Characters', noun: 'characters' },
  dialog: { title: 'Dialog', noun: 'dialog' },
  music: { title: 'Music', noun: 'music' },
  images: { title: 'Images', noun: 'images' },
  effects: { title: 'Sound effects', noun: 'sound effects' },
  scenes: { title: 'Scenes', noun: 'scenes' },
}

/** A step the project has, with the number of acts it is loaded in (null when it is not). */
export interface PlannedStep {
  step: OpeningStep
  parts: number | null
}

/** Where a step failed, and why. */
export interface OpeningFailure {
  step: OpeningStep
  act?: string
  cause: string
  file?: string
}

/**
 * One line of what the studio sends while it opens a project; `Result` is what it answers with at
 * the end, which is the services' to say.
 */
export type OpeningEvent<Result = unknown> =
  | {
      type: 'plan'
      name: string
      partLabel: string
      /** How many languages the dialog is read in. */
      languages: number
      steps: PlannedStep[]
    }
  | {
      type: 'at'
      step: OpeningStep
      /** The acts loaded so far. */
      done: number
      /** The act being read, when one is. */
      act?: string
      /** The language the dialog is read in, in a project with several. */
      language?: { name: string; index: number }
    }
  | ({ type: 'failed' } & OpeningFailure)
  | { type: 'loaded'; result: Result }

/** What the page knows of an opening. */
export interface Opening {
  /** The project's name; null until the plan has come. */
  name: string | null
  partLabel: string
  languages: number
  steps: PlannedStep[]
  /** The step being loaded, an index into `steps`; -1 before the first. */
  current: number
  done: number
  language: string | null
  /** The index of `language` among the project's languages. */
  languageIndex: number
  /** When the current step started, in the clock of `applyOpening`. */
  since: number
  failed: OpeningFailure | null
}

/** An opening nothing is known of yet. */
export function initialOpening(): Opening {
  return {
    name: null,
    partLabel: 'Part',
    languages: 1,
    steps: [],
    current: -1,
    done: 0,
    language: null,
    languageIndex: 0,
    since: 0,
    failed: null,
  }
}

/** The opening after `event`, which came at `now`. */
export function applyOpening(state: Opening, event: OpeningEvent, now: number): Opening {
  if (event.type === 'plan') {
    const { name, partLabel, languages, steps } = event
    return { ...state, name, partLabel, languages, steps }
  }
  if (event.type === 'failed') {
    const { type: _, ...failed } = event
    return { ...state, failed }
  }
  if (event.type === 'loaded') return state
  const current = state.steps.findIndex((s) => s.step === event.step)
  return {
    ...state,
    current,
    done: event.done,
    language: event.language?.name ?? null,
    languageIndex: event.language?.index ?? 0,
    since: current === state.current ? state.since : now,
  }
}

/** What the row of step `index` shows. */
export function rowState(state: Opening, index: number): 'loaded' | 'loading' | 'failed' | 'todo' {
  if (index < state.current) return 'loaded'
  if (index > state.current) return 'todo'
  return state.failed ? 'failed' : 'loading'
}

/** How full the bar is, in percent: an equal share for each step, filled by the acts read. */
export function barPercent(state: Opening): number {
  const step = state.steps[state.current]
  if (!step) return 0
  const within = step.parts
    ? step.step === 'dialog'
      ? (state.languageIndex * step.parts + state.done) / (state.languages * step.parts)
      : state.done / step.parts
    : 0
  return (100 * (state.current + within)) / state.steps.length
}

/** The count at the right of the row of step `index`, or nothing. */
export function countText(state: Opening, index: number): string {
  const { step, parts } = state.steps[index]!
  const row = rowState(state, index)
  if (parts === null || row === 'todo') return ''
  const acts = `${state.partLabel.toLowerCase()}${parts === 1 ? '' : 's'}`
  const several = step === 'dialog' && state.languages > 1
  if (row === 'loaded') {
    return several
      ? `${state.languages} languages, ${parts} ${acts}`
      : `${parts} of ${parts} ${acts}`
  }
  const count = `${state.done} of ${parts} ${acts}`
  return several && state.language ? `${state.language}, ${count}` : count
}

/** Why the opening stopped, as the failed row says it. */
export function failureText(state: Opening): string {
  if (!state.failed) return ''
  const { step, act, cause, file } = state.failed
  const of = act ? ` of ${act}` : ''
  return `The ${STEP_WORDS[step].noun}${of} could not be loaded: ${cause}${file ? `, ${file}` : ''}`
}
