import { NEEDS_GIT } from './computer'
import { LOCAL_MODELS } from './localModels'
import { WEIGHTS_ONLY_NEEDS, type HubNeeds } from './hubDownload'
import type { ImageDownload } from './imageModels'

/** The ids of the sound-effect models the studio makes takes with. */
export const EFFECT_MODEL_IDS = ['small-sfx', 'open-1'] as const

/** One of the local sound-effect models (§12, decision 9). */
export type EffectModelId = (typeof EFFECT_MODEL_IDS)[number]

/** The project's main effects model unless its file names another. */
export const DEFAULT_EFFECT_MODEL: EffectModelId = 'small-sfx'

/** Where a model's weights are looked for: the Hugging Face cache, or a folder in the Stable Audio folder. */
export type EffectModelSource = { kind: 'hub' } | { kind: 'folder'; folder: string }

/** A sound-effect model: its plain name and where its weights are downloaded from. */
export interface EffectModel {
  id: EffectModelId
  name: string
  /** A shorter name. */
  short: string
  /** The gated Hugging Face repository the weights are downloaded from. */
  repo: string
  /** What the model fetches from the repository besides its weights. */
  needs: HubNeeds
  /** About how many GB the weights take on disk. */
  gigabytes: number
  /** About how long one take takes, in seconds (§12, decision 9). */
  seconds: number
  /** Where the studio looks for the weights. */
  source: EffectModelSource
}

/** The sound-effect models, by id. */
export const EFFECT_MODELS: Record<EffectModelId, EffectModel> = {
  'small-sfx': {
    id: 'small-sfx',
    name: 'Stable Audio 3 Small SFX',
    short: 'Small SFX',
    repo: LOCAL_MODELS.effects.repo,
    needs: LOCAL_MODELS.effects.needs,
    gigabytes: 6.5,
    seconds: 2,
    source: { kind: 'hub' },
  },
  'open-1': {
    id: 'open-1',
    name: 'Stable Audio Open 1.0',
    short: 'Open 1.0',
    repo: 'stabilityai/stable-audio-open-1.0',
    needs: WEIGHTS_ONLY_NEEDS,
    gigabytes: 5,
    seconds: 100,
    source: { kind: 'folder', folder: 'stable-audio-open-1.0' },
  },
}

/** The sound-effect model with this id. */
export function effectModel(id: EffectModelId): EffectModel {
  return EFFECT_MODELS[id]
}

/**
 * About how long a take of Stable Audio Open 1.0 takes on a Linux PC's NVIDIA card. An estimate,
 * not yet measured on one (as-wr82).
 */
export const PC_OPEN_SECONDS = 30

/** How long a take takes on this computer, in seconds: `seconds` where it differs from a Mac's. */
export function effectSecondsOf(id: EffectModelId, seconds?: number): number {
  return seconds ?? EFFECT_MODELS[id].seconds
}

/** How long a take takes, as a person reads it: "about 2 s a take", "about 100 s a take". */
export function effectPerTake(id: EffectModelId, seconds?: number): string {
  return `about ${effectSecondsOf(id, seconds)} s a take`
}

/** What a model's menu entry needs to know: its download, and whether its last effect failed. */
export interface EffectModelState {
  download: ImageDownload
  failed: boolean
  /** The model runs on a Linux PC's NVIDIA card. */
  onCard?: true
  /** A model of the card, and none was found. */
  noCard?: true
  /** Its library is installed with git, which is not there. */
  noGit?: true
  /** About how long a take takes on this computer, where it is not the model's own figure. */
  seconds?: number
}

/**
 * The warning beside a model: "needs the NVIDIA card", "needs git", "not on this computer", "download
 * incomplete", "last effect failed"; null when well.
 */
export function effectWarning(state: EffectModelState): string | null {
  if (state.noCard) return 'needs the NVIDIA card'
  if (state.noGit) return NEEDS_GIT
  if (state.download === 'absent') return 'not on this computer'
  if (state.download === 'partial') return 'download incomplete'
  return state.failed ? 'last effect failed' : null
}

/** A model's entry in a menu, closed or open: its full name and time, then what is wrong with it, if anything. */
export function effectMenuEntry(id: EffectModelId, state: EffectModelState): string {
  const entry = `${EFFECT_MODELS[id].name} — ${effectPerTake(id, state.seconds)}`
  const warning = effectWarning(state)
  return warning ? `${entry} — ${warning}` : entry
}

/** Whether takes can be picked for a model: all of it is here, and it lacks no card and no git. */
export function effectPickable(state: EffectModelState): boolean {
  return state.download === 'whole' && !state.noCard && !state.noGit
}

/**
 * The model an effect's new takes start on: the project's when it can run and its last effect did
 * not fail; else the other when that is in place and well; else a whole model even if its last
 * effect failed (the project's first); else the project's. Without uv nothing can run: the project's.
 */
export function defaultEffectModel(
  main: EffectModelId,
  states: Record<EffectModelId, EffectModelState>,
  uv: boolean,
): EffectModelId {
  if (!uv) return main
  const order = [main, ...EFFECT_MODEL_IDS.filter((id) => id !== main)]
  const whole = order.filter((id) => effectPickable(states[id]))
  return whole.find((id) => !states[id].failed) ?? whole[0] ?? main
}

/** Why new takes use another model than the project's: the card or git is missing, or its own trouble. */
export type EffectSwitchReason = 'card' | 'git' | 'absent' | 'partial' | 'failed'

/** Why the project's model is not what new takes start on. */
export function effectSwitchReason(main: EffectModelState): EffectSwitchReason {
  if (main.noCard) return 'card'
  if (main.noGit) return 'git'
  if (main.download === 'absent') return 'absent'
  return main.download === 'partial' ? 'partial' : 'failed'
}

/** What the sentence about a switch says is wrong, and what Setup says about it. */
export function effectSwitchWords(reason: EffectSwitchReason): { what: string; then: string } {
  return {
    card: { what: 'needs the NVIDIA card, and none was found', then: 'what is missing' },
    git: { what: 'needs git, which was not found', then: 'what is missing' },
    absent: { what: "isn't on this computer", then: 'how to download it' },
    partial: { what: 'is only partly downloaded', then: 'how to finish it' },
    failed: { what: 'failed on its last effect', then: 'what went wrong' },
  }[reason]
}

/** The faint line on an effect's page when new takes start on the other model, and why. */
export function effectSwitchedLine(
  main: EffectModelId,
  to: EffectModelId,
  reason: EffectSwitchReason,
): string {
  const { what, then } = effectSwitchWords(reason)
  return `${EFFECT_MODELS[main].name}, the project's sound-effects model, ${what}, so these takes use ${EFFECT_MODELS[to].name}. Setup says ${then}.`
}

/** The heading of the box shown when saving the project's effects model failed. */
export function effectSaveFailureHeading(id: EffectModelId): string {
  return `${EFFECT_MODELS[id].name} could not be saved as the sound-effects model.`
}
