import { describe, expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as standing from './pictureStanding'
import type { PatchLike } from './imagePatchLike'
import type { Standing } from './pictureStanding'

const carried = { areas: 1, patches: 1 }
const nothing = { areas: 0, patches: 0 }

const like = (image: Standing, state: PatchLike['state']): PatchLike => ({
  image: 'cat',
  title: 'Cat',
  state,
  take: state === 'ready' || state === 'missing' ? 5 : null,
  ...image,
})

/**
 * Every sentence of the module; a new export does not compile without one. The liked image's `gone`
 * state is left out: an image the game no longer lists has no row, so it is never one of no act.
 */
const SENTENCES: Record<keyof typeof standing, (image: Standing) => (string | null)[]> = {
  standingLabel: (i) => [standing.standingLabel(i)],
  standingMark: (i) => [standing.standingMark(i)],
  writtenLabel: (i) => [standing.writtenLabel(i)],
  takeAlt: (i) => [standing.takeAlt(i, 2)],
  lostTakeAlt: (i) => [standing.lostTakeAlt(i, 2)],
  lostCopyText: (i) => [standing.lostCopyText(i, 2)],
  pictureCaption: (i) => [
    standing.pictureCaption(i, { kind: 'take', n: 2 }),
    standing.pictureCaption(i, { kind: 'game' }),
  ],
  stageCaption: (i) => [
    standing.stageCaption(i, { kind: 'take', n: 2 }, null),
    standing.stageCaption(i, { kind: 'game' }, 3),
  ],
  chooseReplaceHint: (i) => [standing.chooseReplaceHint(i)],
  chooseFinishHint: (i) => [standing.chooseFinishHint(i)],
  chosenStaysLine: (i) => [standing.chosenStaysLine(i, false), standing.chosenStaysLine(i, true)],
  unchooseNote: (i) => [standing.unchooseNote(i, 2)],
  edgesCaption: (i) => [
    standing.edgesCaption(i, 'kept', 'game'),
    standing.edgesCaption(i, 'cut', 'game'),
    standing.edgesCaption(i, 'cut', 'model'),
  ],
  cameAlongLine: (i) => [
    standing.cameAlongLine(i, 4, carried, 3),
    standing.cameAlongLine(i, 4, nothing, 3),
    standing.cameAlongLine(i, 4, nothing, null),
  ],
  beingPutText: (i) => [standing.beingPutText(i, 2)],
  putLineTitle: (i) => [standing.putLineTitle(i, 2)],
  notPutTitle: (i) => [standing.notPutTitle(i, 2)],
  putStepText: (i) => [
    standing.putStepText(i, { kind: 'saving' }),
    standing.putStepText(i, { kind: 'patch', patch: 1, of: 2 }),
    standing.putStepText(i, { kind: 'size' }),
  ],
  stillInGameText: (i) => [standing.stillInGameText(i, 2, 0), standing.stillInGameText(i, 2, 1)],
  takeIsChosenText: (i) => [standing.takeIsChosenText(i)],
  noPictureText: (i) => [standing.noPictureText(i, 'Cat')],
  takeUnknownText: (i) => [standing.takeUnknownText(i)],
  choiceUnreadText: (i) => [standing.choiceUnreadText(i, 'inn', 'lock')],
  notChosenText: (i) => [standing.notChosenText(i, 2, 'why')],
  likeSubline: (i) =>
    (['ready', 'none', 'missing', 'unknown'] as const).map((s) => standing.likeSubline(like(i, s))),
  likeNotice: (i) =>
    (['ready', 'none', 'missing'] as const).map((s) => standing.likeNotice(like(i, s))),
  likeMakeOff: (i) =>
    (['ready', 'none', 'missing'] as const).map((s) => standing.likeMakeOff(like(i, s))),
}

/** What says the game shows or holds a picture. "The game's own image" names a file, not that. */
const IN_GAME =
  /\bin the game\b|\bthe game (shows|gets|has|uses)\b|\bthe game['’]s (edge|copy)\b|\bput .* game\b/i

describe('a picture of a list of no act', () => {
  test.each(Object.entries(SENTENCES))('%s never says it is in the game', (_, say) => {
    for (const sentence of say({ ownList: true })) expect(sentence ?? '').not.toMatch(IN_GAME)
  })
})

describe('a picture of an act', () => {
  test('is said to be in the game', () => {
    const image = {}
    expect(standing.standingLabel(image)).toBe('In the game')
    expect(standing.standingMark(image)).toBe('in the game')
    expect(standing.cameAlongLine(image, 4, nothing, 3)).toBe('Take 4 is in the game now.')
    expect(standing.takeIsChosenText(image)).toBe(
      'That take is the one in the game; choose another first.',
    )
    expect(standing.noPictureText(image, 'Cat')).toBe('Cat has no picture in the game yet.')
  })

  test('has its own words for a picture of no act', () => {
    const own = { ownList: true as const }
    expect(standing.standingLabel(own)).toBe('Chosen')
    expect(standing.takeIsChosenText(own)).toBe(
      'That take is the chosen one; choose another first.',
    )
    expect(standing.noPictureText(own, 'Cat')).toBe('Cat has no chosen picture yet.')
  })
})

/** The sources that speak of a picture: the Images pages, and what words and moves their pictures. */
function imageSources(): string[] {
  const src = join(import.meta.dir, '..')
  return ['core', 'services', 'ui', 'ui/features/images'].flatMap((folder) =>
    readdirSync(join(src, folder))
      .filter((name) => /\.tsx?$/.test(name) && !/\.test\./.test(name))
      .filter((name) => folder.endsWith('images') || /^(image|chosenPicture|gameLook)/i.test(name))
      .map((name) => join(src, folder, name)),
  )
}

/** A file's code on one line, without its comments: what is left of "in the game" is on the page. */
function code(file: string): string {
  return readFileSync(file, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|\s)\/\/.*$/gm, '$1')
    .replace(/\s+/g, ' ')
}

/** "In the game" with what stands round it; "in the game's folder" is something else. */
const SAYS_IN_GAME = /.{0,60}\bin the game\b(?!['’]s\b).{0,30}/gi

/** Sentences that say "in the game" and are not about where a picture of no act stands. */
const ELSEWHERE = [
  // The image is listed nowhere any more, so it has no row to ask.
  'the image is not in the game any more',
  'is not in the game any more.',
  'no longer in the game',
  // About the other images of the project, not this one.
  'No other image in the game has a picture yet. Choose a take on another image first.',
  // "In the game" is the game's code here: where the person has to fix its lists.
  'Fix it in the game, then Refresh from the game.',
  'Fix them in the game, then Refresh from the game.',
  // Lettering is asked for by the game's lists only.
  'in the game still ${count',
  // A log line, not on the page.
  'noting the take last in the game failed',
]

describe('a new sentence about a picture', () => {
  test('is found when quoted, the phrase last', () => {
    expect("own ? 'chosen' : 'in the game'".match(SAYS_IN_GAME)).not.toBeNull()
    expect("the game's lists, in the game's folder".match(SAYS_IN_GAME)).toBeNull()
  })

  test('says "in the game" only through this module', () => {
    const stray = imageSources()
      .filter((file) => !file.endsWith('pictureStanding.ts'))
      .flatMap((file) => {
        const rest = ELSEWHERE.reduce((text, sentence) => text.replaceAll(sentence, ''), code(file))
        const found = rest.match(SAYS_IN_GAME) ?? []
        return found.map((text) => `${file.slice(file.indexOf('/src/') + 1)}: ${text}`)
      })
    expect(stray).toEqual([])
  })
})
