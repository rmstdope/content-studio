import type { ImageTakeView } from '../core/imageTakes'
import { tag } from './features/images/TakePicture'

/** Why the game has no picture of a take to show. */
export type GameGap = 'bringing' | 'upscaler' | 'never' | 'lost' | 'reshaped'

/** The game's picture of a take as Named areas and Movement show it, or why they cannot. */
export type GameState =
  { kind: 'shown'; src: string; old: boolean } | { kind: GameGap } | { kind: 'style'; text: string }

/**
 * What stands in place of a take's old game picture that was made for another shape than the image
 * now has, since boxes, spots and marks would lie on other things than they are saved on; null for
 * a picture that may be shown.
 */
export function otherShape(
  take: Pick<ImageTakeView, 'look' | 'held' | 'reshaped'> | undefined,
): { kind: 'bringing' | 'reshaped' } | null {
  if (!take?.reshaped || !(take.look === 'old' || take.held === 'old')) return null
  return { kind: take.look === 'bringing' ? 'bringing' : 'reshaped' }
}

/**
 * Where take `n`'s game picture stands. `base` is the take's route (its picture is `<base>/game`),
 * `take` what the view says of it (undefined: it says nothing, so the picture is asked for and
 * loading it tells), `unreadable` the pictures that failed to load and `epoch` a count that makes
 * them asked for afresh. The address changes with the look, with the worn edges cut or kept, and between an old picture and the
 * new one, but not while an old one is being brought again, so it stays up until the new one lands.
 */
export function gameState(
  base: string,
  n: number,
  take: Pick<ImageTakeView, 'look' | 'held' | 'why' | 'reshaped' | 'edges'> | undefined,
  {
    lookKey,
    lookError,
    unreadable,
    epoch,
    jpeg = false,
  }: {
    lookKey: string | null
    lookError: string | null
    unreadable: ReadonlySet<string>
    epoch: number
    /** The picture is served as a JPEG (as-lnbi): a patch never is. */
    jpeg?: boolean
  },
): GameState {
  if (lookError !== null) return { kind: 'style', text: lookError }
  if (take?.look === 'bringing' && !take.held) return { kind: 'bringing' }
  if (take?.look === 'missing') {
    return { kind: take.why === 'lost' ? 'lost' : take.why === 'upscaler' ? 'upscaler' : 'never' }
  }
  const gone = otherShape(take)
  if (gone) return gone
  const old = take?.look === 'old' || take?.held === 'old'
  const edges = take?.edges?.state ?? ''
  const version = tag(
    `${lookKey ?? ''}/${n}/${old ? 'old' : 'now'}/${edges}/${epoch}${jpeg ? '/jpg' : ''}`,
  )
  const src = `${base}/game?v=${version}`
  return unreadable.has(src) ? { kind: 'lost' } : { kind: 'shown', src, old }
}

/** The message that stands in the picture's place; its title is also why controls on it are off. */
export function gameWords(state: Exclude<GameState, { kind: 'shown' }>): {
  title: string
  detail?: string
  error: boolean
} {
  switch (state.kind) {
    case 'bringing':
      return {
        title: "Bringing to the game's look…",
        detail: "The game's picture shows here by itself when it is ready.",
        error: false,
      }
    case 'upscaler':
      return {
        title: 'Waiting for the upscaler.',
        detail:
          "The game's picture can't be made until the upscaler is on this computer. The download is at the top of the page.",
        error: false,
      }
    case 'never':
      return {
        title: "Not brought to the game's look yet.",
        detail: 'Bring it with the button at the top of the page.',
        error: false,
      }
    case 'reshaped':
      return {
        title: "The game's picture was made for another size.",
        detail: 'Bring it with the button at the top of the page.',
        error: false,
      }
    case 'lost':
      return {
        title: "The game's picture of this take is missing or cannot be read.",
        detail: 'Un-choose the take on Make, then choose it again.',
        error: true,
      }
    case 'style':
      return { title: state.text, error: true }
  }
}

/** The amber line above the picture for a patch that is switched on and not on it. */
export function patchGapText(kind: GameGap, title: string): { lead: string; rest: string } {
  const rest = {
    bringing: "It is still being brought to the game's look, and shows by itself when it is ready.",
    upscaler:
      'It is waiting for the upscaler, which is not on this computer. The download is at the top of the page.',
    never:
      "It has not been brought to the game's look yet. Bring it with the button at the top of the page.",
    reshaped:
      'Its picture was made for another size. Bring it with the button at the top of the page.',
    lost: 'Its picture is missing or cannot be read. Un-choose its take on Patches, then choose it again.',
  }[kind]
  return { lead: `${title} is not on this picture.`, rest }
}

/** The small amber mark beside a patch's switch; none for a patch that is on the picture as it should be. */
export function patchMarkText(state: GameState): string | null {
  if (state.kind === 'shown') return state.old ? 'Old look' : null
  if (state.kind === 'style') return null
  return {
    bringing: 'Bringing…',
    upscaler: 'No upscaler',
    never: 'Not brought',
    lost: 'Missing',
    reshaped: 'Other size',
  }[state.kind]
}
