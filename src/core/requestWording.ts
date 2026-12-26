/**
 * How a brief is worded for the model that reads it (§8.5): each maker documents its own caption
 * style. Only the request is worded; the brief itself is kept as written.
 */

import type { EffectModelId } from './effectModels'
import type { MusicFamily } from './musicModels'
import type { StyleWords } from './musicStyle'

/** What a track's request is worded from. */
export interface WordedTrack {
  brief: string
  kind: 'loop' | 'stinger'
  bpm: number | null
  key: string | null
  /** The music style's words for this track; absent without a style. */
  style?: StyleWords
}

/**
 * The brief without a closing full stop or a "no vocals" clause: every model is told that another
 * way, and a model reading a caption can take a "no" for the thing named.
 */
function bare(brief: string): string {
  return brief
    .replace(/,\s*no vocals(?=\s*([.,;]|$))/gi, '')
    .trim()
    .replace(/\.$/, '')
}

/** The prompt (or, for ACE-Step, the caption) a music model is asked with. */
export function musicPrompt(
  family: MusicFamily,
  { brief, kind, bpm, key, style }: WordedTrack,
): string {
  const stinger = kind === 'stinger'
  // The act's words, then the game's, as an image's prompt has them.
  const styled = [style?.act, style?.game].flatMap((words) => (words ? [bare(words)] : []))
  switch (family) {
    // ACE-Step takes tempo and key as fields of their own, and its guide keeps them out of here.
    case 'acestep':
      return [
        `instrumental video game ${stinger ? 'stinger' : 'soundtrack'}`,
        bare(brief),
        ...styled,
      ].join(', ')
    case 'stable-audio':
      return [
        'Soundtrack',
        `instrumental video game ${stinger ? 'stinger' : 'music'}`,
        bare(brief),
        ...styled,
        ...(key ? [key] : []),
        ...(bpm ? [`${bpm} BPM`] : []),
      ].join(', ')
    // Not tested (the free plan has no Music API): the brief as before, with its tempo and key added.
    case 'elevenlabs':
      return [brief, ...styled, ...(bpm ? [`${bpm} BPM`] : []), ...(key ? [key] : [])].join(', ')
  }
}

/**
 * The prompt a sound-effect model is asked with. Open 1.0 is asked for a high-quality sound effect,
 * which the blind listen found as good as the plain description; Small SFX gets the description
 * as written, since its "TrackType: SFX" mark did better on one effect and worse on another.
 */
export function effectPrompt(model: EffectModelId, description: string): string {
  return model === 'small-sfx' ? description : `${bare(description)}, high-quality sound effect`
}
