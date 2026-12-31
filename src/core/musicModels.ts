import { NEEDS_GIT } from './computer'

/** The ids of the music models, as the project file's `music.model` names them. */
export const MUSIC_MODEL_IDS = [
  'balanced',
  'quick',
  'quickest',
  'careful',
  'short',
  'shortest',
  'eleven',
] as const

/** One of the music models the studio can make takes with. */
export type MusicModelId = (typeof MUSIC_MODEL_IDS)[number]

/**
 * How much longer than it plays a loop is generated: every take opens on a quiet intro, which the
 * loop starts past (`LOOP_START_SECONDS`), and closes as a song does, which it ends before.
 */
export const LOOP_EXTRA_SECONDS = 35

/**
 * How far into its take a loop starts: past the intro, so its first and last seconds are about
 * equally intense (§8.5).
 */
export const LOOP_START_SECONDS = 20

/** ACE-Step's shortest take, which every stinger is generated at. */
export const STINGER_GENERATED_SECONDS = 10

/** The length a model is asked for, for a track of this kind that should play `seconds`. */
export function generatedSeconds(kind: 'loop' | 'stinger', seconds: number): number {
  return kind === 'loop' ? seconds + LOOP_EXTRA_SECONDS : STINGER_GENERATED_SECONDS
}

/** The generators the models run on. */
export type MusicFamily = 'acestep' | 'stable-audio' | 'elevenlabs'

/**
 * A music model: ACE-Step's diffusion model with a planning language model, a Stable Audio Open
 * model, or ElevenLabs' Eleven Music in the cloud.
 */
export interface MusicModel {
  id: MusicModelId
  /** The generator it runs on. */
  family: MusicFamily
  /** The longest piece it can make, in seconds; null when it has no limit. */
  longest: number | null
  /** The plain name a person reads first. */
  name: string
  /** The generator's own names, set faint beside the plain name. */
  generator: string
  /** What a take records as the model that made it, and the lock keeps. */
  recipe: string
  /**
   * The folders it needs: in ACE-Step's checkpoints the diffusion model, then the language model;
   * for Stable Audio the one folder of the model, in its own folder; none for ElevenLabs.
   */
  folders: readonly string[]
  /**
   * The diffusion steps ACE-Step makes a take in (the turbo models allow no more than 8); null
   * for the other families, which the studio does not tell.
   */
  steps: number | null
  /**
   * About how long a take takes, in seconds: for ACE-Step a take of a loop that plays 60 s (95 s
   * generated), for the others a take of any length. For the local models it is measured with the
   * models already loaded and nothing else on the GPU, on the M5 Pro (48 GB). The ACE-Step figures
   * follow the medians of takes of a stinger and of loops that play 1:00 and 1:20 (and, for Careful,
   * 3:00; §8.5 gives them); single takes scatter widely there, as the Mac swaps.
   */
  seconds: number
  /**
   * How many seconds more (or less) a take takes for each second generated more (or less) than the
   * 95 of a loop that plays 60 s; null when the time does not follow the length.
   */
  perSecond: number | null
  /** The words after "about" for a time that does not follow the length; null when it does. */
  fixedWords: string | null
  /** About how much the folders download, when it has been measured. */
  download: string | null
  /** What a minute of the music it makes costs, in US dollars; null when it is free. */
  perMinute: number | null
}

/** The models, in the order the menus list them. */
export const MUSIC_MODELS: readonly MusicModel[] = [
  {
    id: 'balanced',
    family: 'acestep',
    longest: null,
    name: 'Balanced',
    generator: 'XL turbo · 4B',
    recipe: 'acestep-v15-xl-turbo+lm-4B',
    folders: ['acestep-v15-xl-turbo', 'acestep-5Hz-lm-4B'],
    steps: 8,
    seconds: 130,
    perSecond: 0.4,
    fixedWords: null,
    download: 'about 28 GB',
    perMinute: null,
  },
  {
    id: 'quick',
    family: 'acestep',
    longest: null,
    name: 'Quick',
    generator: 'XL turbo · 1.7B',
    recipe: 'acestep-v15-xl-turbo+lm-1.7B',
    folders: ['acestep-v15-xl-turbo', 'acestep-5Hz-lm-1.7B'],
    steps: 8,
    seconds: 65,
    perSecond: 0.25,
    fixedWords: null,
    download: null,
    perMinute: null,
  },
  {
    id: 'quickest',
    family: 'acestep',
    longest: null,
    name: 'Quickest',
    generator: 'Turbo · 1.7B',
    recipe: 'acestep-v15-turbo+lm-1.7B',
    folders: ['acestep-v15-turbo', 'acestep-5Hz-lm-1.7B'],
    steps: 8,
    seconds: 38,
    perSecond: 0.2,
    fixedWords: null,
    download: null,
    perMinute: null,
  },
  {
    id: 'careful',
    family: 'acestep',
    longest: null,
    name: 'Careful',
    generator: 'XL sft · 4B',
    recipe: 'acestep-v15-xl-sft+lm-4B',
    folders: ['acestep-v15-xl-sft', 'acestep-5Hz-lm-4B'],
    steps: 50,
    seconds: 240,
    perSecond: 1.35,
    fixedWords: null,
    download: null,
    perMinute: null,
  },
  {
    id: 'short',
    family: 'stable-audio',
    longest: 47,
    name: 'Short',
    generator: 'Stable Audio Open 1.0',
    recipe: 'stable-audio-open-1.0',
    folders: ['stable-audio-open-1.0'],
    steps: null,
    // It always makes its full 47 s at 100 steps, whatever length is asked.
    seconds: 105,
    perSecond: null,
    fixedWords: '105 s',
    download: null,
    perMinute: null,
  },
  {
    id: 'shortest',
    family: 'stable-audio',
    longest: 11,
    name: 'Shortest',
    generator: 'Stable Audio Open Small',
    recipe: 'stable-audio-open-small',
    folders: ['stable-audio-open-small'],
    steps: null,
    // Measured on a stinger, 10 s asked: it makes no loop the studio's tracks use.
    seconds: 1,
    perSecond: null,
    fixedWords: '1 s',
    download: null,
    perMinute: null,
  },
  {
    id: 'eleven',
    family: 'elevenlabs',
    // ElevenLabs makes up to ten minutes a request.
    longest: 600,
    name: 'Eleven Music',
    generator: 'ElevenLabs, in the cloud',
    recipe: 'eleven-music-v2.5',
    folders: [],
    steps: null,
    // Not measured yet: the user's first takes say.
    seconds: 60,
    perSecond: null,
    fixedWords: '1 min',
    download: null,
    // ElevenLabs' API price for Eleven Music (October 2026).
    perMinute: 0.15,
  },
]

/** The menus' groups: each under its heading, in the order the menus list them. */
export const MUSIC_GROUPS: readonly { heading: string; ids: readonly MusicModelId[] }[] = [
  { heading: 'ACE-Step · any length', ids: ['balanced', 'quick', 'quickest', 'careful'] },
  { heading: 'Stable Audio · short music only', ids: ['short', 'shortest'] },
  { heading: 'ElevenLabs · in the cloud, paid', ids: ['eleven'] },
]

/** Whether a model's takes are made on this computer, and so wait for its one GPU. */
export function onThisComputer(id: MusicModelId): boolean {
  return musicModel(id).family !== 'elevenlabs'
}

/** What a menu says of a model that waits for a PC's card. */
export const NEEDS_CARD = 'needs the NVIDIA card'

/** What a model needs that it lacks, in a menu: its key for ElevenLabs, its files for the others. */
export function lacking(id: MusicModelId): string {
  return musicModel(id).family === 'elevenlabs' ? 'needs an ElevenLabs key' : 'not on this computer'
}

/** The model a project uses when its file names none, and what every earlier take was made with. */
export const DEFAULT_MUSIC_MODEL: MusicModelId = 'balanced'

/** The model with this id. */
export function musicModel(id: MusicModelId): MusicModel {
  return MUSIC_MODELS.find((model) => model.id === id)!
}

/** The model a take's stored recipe names: none stored is Balanced's; one not known is null. */
export function modelOfRecipe(recipe: string | undefined): MusicModel | null {
  return (
    MUSIC_MODELS.find((model) => model.recipe === (recipe ?? musicModel('balanced').recipe)) ?? null
  )
}

/** What a take says it was made with: "Balanced · XL turbo · 4B", or the recipe as stored if not known. */
export function modelLine(recipe: string | undefined): string {
  const model = modelOfRecipe(recipe)
  return model ? `${model.name} · ${model.generator}` : (recipe ?? '')
}

/** A take's time: `seconds` for a loop that plays 60 s, and `perSecond` more for each generated second more. */
export interface TakeTime {
  seconds: number
  perSecond: number
}

/** What this computer changes of a model in a menu: a card it waits for, and its own time. */
export interface HereFacts {
  noCard?: boolean
  noGit?: boolean
  time?: TakeTime
}

/** A track as the menus need it: its kind and the seconds it plays. */
export interface TrackLength {
  kind: 'loop' | 'stinger'
  seconds: number
}

/** An amount in US dollars, to the cent. */
export function cents(amount: number): string {
  return `$${(Math.round(amount * 100) / 100).toFixed(2)}`
}

/**
 * What one take of this track costs with the model, in US dollars: everything it is asked to make
 * (a loop's 35 seconds more included), at its price a minute; null for a free model.
 */
export function takePrice(id: MusicModelId, track: TrackLength): number | null {
  const { perMinute } = musicModel(id)
  if (perMinute === null) return null
  return (perMinute * generatedSeconds(track.kind, track.seconds)) / 60
}

/** A paid model's price a minute, as Setup shows it: "$0.15 a minute"; null for a free model. */
export function perMinuteWords(id: MusicModelId): string | null {
  const { perMinute } = musicModel(id)
  return perMinute === null ? null : `${cents(perMinute)} a minute`
}

/**
 * A button that makes `count` takes, with what they cost when the model is paid: "Make 2 more
 * takes · $0.62", the price of one take as the menu shows it, times `count`, so the two always agree.
 */
export function takesButton(
  words: string,
  id: MusicModelId,
  track: TrackLength,
  count: number,
): string {
  const price = takePrice(id, track)
  return price === null ? words : `${words} · ${cents((Math.round(price * 100) / 100) * count)}`
}

/** "3 takes", or "1 take": a number of takes in words. */
export function takesCount(count: number): string {
  return `${count} ${count === 1 ? 'take' : 'takes'}`
}

/**
 * An entry of the count menu: "3 takes", and for a paid model its total as the make button says
 * it: "3 takes · $0.93".
 */
export function takeCountEntry(count: number, id: MusicModelId, track: TrackLength): string {
  return takesButton(takesCount(count), id, track, count)
}

/** The make button's words for a number of takes: "Make 3 takes", later batches "Make 3 more takes". */
export function makeTakesWords(count: number, later: boolean): string {
  return `Make ${takesCount(count).replace(' ', later ? ' more ' : ' ')}`
}

/** The track whose times are stated where there is none: a loop that plays 1:00. */
const USUAL_TRACK: TrackLength = { kind: 'loop', seconds: 60 }

/**
 * About how long a take of this track takes with the model, in seconds; `time` replaces the
 * model's own where another computer has a time of its own.
 */
export function takeSeconds(
  id: MusicModelId,
  track: TrackLength = USUAL_TRACK,
  time?: TakeTime,
): number {
  const { seconds, perSecond } = time ?? musicModel(id)
  if (perSecond === null) return seconds
  const more =
    generatedSeconds(track.kind, track.seconds) -
    generatedSeconds(USUAL_TRACK.kind, USUAL_TRACK.seconds)
  return seconds + perSecond * more
}

/**
 * A time as it is stated for one take: under a minute in steps of 5 seconds ("50 s"), from 1 to 5
 * minutes in quarter minutes ("3¼ min"), from 5 minutes in whole minutes ("7 min").
 */
export function takeTimeWords(seconds: number): string {
  const fives = Math.max(5, Math.round(seconds / 5) * 5)
  if (fives < 60) return `${fives} s`
  const quarters = Math.round(seconds / 15)
  if (quarters >= 20) return `${Math.round(seconds / 60)} min`
  const fraction = ['', '¼', '½', '¾'][quarters % 4]
  return `${Math.floor(quarters / 4)}${fraction} min`
}

/** The words after "about" for a take of this track: "3¼ min". */
function timeFor(id: MusicModelId, track?: TrackLength, time?: TakeTime): string {
  return musicModel(id).fixedWords ?? takeTimeWords(takeSeconds(id, track, time))
}

/** How long a take takes, and for a paid model what it costs: "about 1 min and $0.31 a take". */
function perTake(id: MusicModelId, track?: TrackLength, time?: TakeTime): string {
  const minutes = timeFor(id, track, time)
  const price = track ? takePrice(id, track) : null
  if (price !== null) return `about ${minutes} and ${cents(price)} a take`
  const perMinute = perMinuteWords(id)
  return perMinute ? `about ${minutes} a take, ${perMinute} of music` : `about ${minutes} a take`
}

/** A length as m:ss. */
function clock(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

/** The longest track of this kind the model can make, in seconds (0: none); null when unlimited. */
export function longestFor(id: MusicModelId, kind: 'loop' | 'stinger'): number | null {
  const { longest } = musicModel(id)
  if (longest === null || kind === 'stinger') return null
  return Math.max(0, longest - LOOP_EXTRA_SECONDS)
}

/** Whether the model can make a track of this kind and length. */
export function canMake(id: MusicModelId, kind: 'loop' | 'stinger', seconds: number): boolean {
  const longest = longestFor(id, kind)
  return longest === null || seconds <= longest
}

/** What a model's loops come to, for a model that cannot make every loop: "makes loops up to 12 s". */
function makes(id: MusicModelId): string {
  const longest = longestFor(id, 'loop')!
  return longest === 0 ? 'makes no loops' : `makes loops up to ${longest} s`
}

/** Why a model cannot make this track, in a menu entry: what it can make, and how long this is; null if it can. */
export function lengthReason(
  id: MusicModelId,
  kind: 'loop' | 'stinger',
  seconds: number,
): string | null {
  if (canMake(id, kind, seconds)) return null
  return `${makes(id)} · this one is ${clock(seconds)}`
}

/**
 * A menu entry: the name, the generator, and how long a take takes; on a track a model that
 * cannot make its length says why in place of the time (and that wins over its being missing),
 * and a model whose files are missing says so.
 */
export function menuEntry(
  id: MusicModelId,
  installed: boolean,
  track?: TrackLength,
  here?: HereFacts,
): string {
  const model = musicModel(id)
  const heading = `${model.name} · ${model.generator}`
  const reason = track ? lengthReason(id, track.kind, track.seconds) : null
  if (reason) return `${heading} — ${reason}`
  const base = `${heading} — ${perTake(id, track, here?.time)}`
  if (here?.noCard) return `${base} — ${NEEDS_CARD}`
  if (here?.noGit) return `${base} — ${NEEDS_GIT}`
  return installed ? base : `${base} — ${lacking(id)}`
}

/**
 * The closed menu's label: the plain name, then the time, or in its place why the model can't be
 * used (too short for the track wins over missing); the generator's names stay in the opened list.
 */
export function shortMenuLabel(
  id: MusicModelId,
  installed: boolean,
  track?: TrackLength,
  here?: HereFacts,
): string {
  const { name } = musicModel(id)
  if (track && !canMake(id, track.kind, track.seconds)) return `${name} — ${makes(id)}`
  if (here?.noCard) return `${name} — ${NEEDS_CARD}`
  if (here?.noGit) return `${name} — ${NEEDS_GIT}`
  return installed ? `${name} — ${perTake(id, track, here?.time)}` : `${name} — ${lacking(id)}`
}

/** What an empty track says a take takes with this model: "about 1¾ minutes each". */
export function eachWords(id: MusicModelId, track?: TrackLength, time?: TakeTime): string {
  const minutes = timeFor(id, track, time)
  if (minutes === '1 s') return 'about 1 second each'
  if (minutes.endsWith(' s')) return `about ${minutes.replace(' s', ' seconds')} each`
  return `about ${minutes === '1 min' ? '1 minute' : minutes.replace(' min', ' minutes')} each`
}

/** The line under a track's menu when the picked model cannot make the track's length; null if it can. */
export function tooLongOnTrack(
  id: MusicModelId,
  kind: 'loop' | 'stinger',
  seconds: number,
): string | null {
  if (canMake(id, kind, seconds)) return null
  return `${musicModel(id).name} ${makes(id)}, and this one is ${clock(seconds)}. Pick another model for these takes.`
}

/**
 * The faint line under Setup's menu while a Stable Audio model is chosen: what it can make, and
 * how many of the project's loops (their lengths in seconds) are longer; null for any other model.
 */
export function setupShortLine(id: MusicModelId, loopSeconds: readonly number[]): string | null {
  const model = musicModel(id)
  if (model.family !== 'stable-audio') return null
  const longest = longestFor(id, 'loop')!
  const first = `${model.name} makes stingers, and ${longest === 0 ? 'no loops' : `loops up to ${longest} s`}.`
  const longer = loopSeconds.filter((seconds) => seconds > longest).length
  if (!longer) return first
  const rest =
    longest === 0
      ? `${longer} ${longer === 1 ? 'loop' : 'loops'} will need another model, picked on their page.`
      : `${longer} ${longer === 1 ? 'loop is longer: its takes' : 'loops are longer: their takes'} will need another model, picked on their page.`
  return `${first} ${rest}`
}

/**
 * The faint line under Setup's menu, which has no track, while a model whose time follows the
 * length is chosen; null for any other model.
 */
export function setupTimeLine(id: MusicModelId): string | null {
  if (musicModel(id).perSecond === null) return null
  return 'Times are for a loop that plays 1:00. A longer one takes longer.'
}

/** The line under a track's menu when it starts on a model this computer does not have, or has no key for. */
export function missingOnTrack(id: MusicModelId): string {
  const { name, family } = musicModel(id)
  return family === 'elevenlabs'
    ? `${name} needs an ElevenLabs key. Pick another model for these takes, or see Setup for where the key goes.`
    : `${name} isn't on this computer. Pick another model for these takes, or see Setup for how to download it.`
}

/** The heading of the box shown when saving the project's music model failed. */
export function saveFailureHeading(id: MusicModelId): string {
  return `${musicModel(id).name} could not be saved as the music model.`
}
