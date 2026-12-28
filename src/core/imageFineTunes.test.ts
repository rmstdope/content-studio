import type { Change } from './whatChanged'
import type { ImageReason } from './images'
import { describe, expect, test } from 'bun:test'
import {
  acceptNote,
  FineTuneBoardSchema,
  fineTuneCaption,
  MakeFineTunesBody,
  fineTuneHistory,
  chooseNowQuestion,
} from './imageFineTunes'
import {
  cameAlongLine,
  beingPutText,
  notPutTitle,
  putLineTitle,
  putStepText,
  stillInGameText,
} from './pictureStanding'

describe('fineTuneCaption', () => {
  test('names the take and the words', () => {
    expect(fineTuneCaption(3, 'Add a black cat')).toBe('Fine-tuned from Take 3: “Add a black cat”')
  })
  test("names the game's own image", () => {
    expect(fineTuneCaption(null, 'Add a cat')).toBe(
      "Fine-tuned from the game's own image: “Add a cat”",
    )
  })
  test('shortens long words with an ellipsis', () => {
    const words = 'Add a black cat sleeping on the bed by the window and a candle on the table'
    const line = fineTuneCaption(3, words)
    expect(line).toBe(`Fine-tuned from Take 3: “${words.slice(0, 60).trimEnd()}…”`)
  })
  test('collapses line breaks in the words', () => {
    expect(fineTuneCaption(1, 'Add\n a  cat')).toBe('Fine-tuned from Take 1: “Add a cat”')
  })
  test('names the image it was made to look like', () => {
    expect(fineTuneCaption(27, 'Change the cat by the fountain.', 'Patches')).toBe(
      'Fine-tuned from Take 27, like Patches: “Change the cat by the fountain.”',
    )
  })
})

describe('cameAlongLine', () => {
  test('names the areas and patches that came along', () => {
    expect(cameAlongLine({}, 4, { areas: 3, patches: 1 }, 3)).toBe(
      'Take 4 is in the game now. Its 3 named areas and 1 chosen patch came along from Take 3.',
    )
  })
  test('names only what exists', () => {
    expect(cameAlongLine({}, 4, { areas: 1, patches: 0 }, 3)).toBe(
      'Take 4 is in the game now. Its 1 named area came along from Take 3.',
    )
    expect(cameAlongLine({}, 4, { areas: 0, patches: 2 }, 3)).toBe(
      'Take 4 is in the game now. Its 2 chosen patches came along from Take 3.',
    )
  })
  test('says only what is in the game when nothing came along', () => {
    expect(cameAlongLine({}, 4, { areas: 0, patches: 0 }, 3)).toBe('Take 4 is in the game now.')
  })
  test("from the game's own image", () => {
    expect(cameAlongLine({}, 1, { areas: 0, patches: 0 }, null)).toBe(
      "Take 1 is in the game now, fine-tuned from the game's own image.",
    )
  })
})

describe('MakeFineTunesBody', () => {
  const area = { x: 1, y: 2, width: 30, height: 40 }
  test('takes 1 to 10 with words, a mark or none', () => {
    expect(MakeFineTunesBody.safeParse({ count: 10, words: 'Add a cat', area }).success).toBe(true)
    expect(MakeFineTunesBody.safeParse({ count: 1, words: 'Add a cat', area: null }).success).toBe(
      true,
    )
    expect(MakeFineTunesBody.safeParse({ count: 0, words: 'x', area: null }).success).toBe(false)
    expect(MakeFineTunesBody.safeParse({ count: 11, words: 'x', area: null }).success).toBe(false)
  })
  test('refuses empty words', () => {
    expect(MakeFineTunesBody.safeParse({ count: 2, words: '  ', area: null }).success).toBe(false)
  })
  test('takes a retry', () => {
    expect(MakeFineTunesBody.safeParse({ retry: 3 }).success).toBe(true)
  })
})

describe('FineTuneBoardSchema', () => {
  test('reads an empty board', () => {
    expect(FineTuneBoardSchema.parse({})).toEqual({ next: 1, tunes: [] })
  })
  test("reads a fine-tune of the game's own image", () => {
    const board = FineTuneBoardSchema.parse({
      next: 2,
      tunes: [{ n: 1, base: 0, seed: 5, words: 'x', area: null, model: 'klein' }],
    })
    expect(board.tunes[0]?.seen).toBe(false)
  })
})

describe('fineTuneHistory', () => {
  test('keeps the title of the image a step was made to look like', () => {
    const like = { image: 'cat', title: 'Patches', take: 5 }
    const history = fineTuneHistory(
      [
        { n: 1, fineTunedFrom: undefined },
        { n: 2, fineTunedFrom: { take: 1, words: 'Change the cat.', like } },
      ],
      2,
    )
    expect(history.steps[1]).toMatchObject({ n: 2, like: 'Patches' })
    expect(history.steps[0]).not.toHaveProperty('like')
  })

  const take = (n: number, from?: { take: number | null; words: string }) => ({
    n,
    fineTunedFrom: from,
  })

  test('is the game’s own image alone when no take is chosen', () => {
    expect(fineTuneHistory([take(1)], null)).toEqual({
      steps: [{ kind: 'game' }],
      at: 0,
      undoTo: null,
    })
  })

  test('is one step for a take made from the prompt, with no undo', () => {
    const h = fineTuneHistory([take(3), take(4)], 3)
    expect(h.steps).toEqual([
      { kind: 'take', n: 3, words: null, from: 'prompt', inGame: true, after: false },
    ])
    expect(h.undoTo).toBeNull()
  })

  test('lists the chain oldest first and undoes to the step before', () => {
    const takes = [
      take(3),
      take(7, { take: 3, words: 'Add a rowing boat' }),
      take(8, { take: 7, words: 'Light the lamp' }),
    ]
    const h = fineTuneHistory(takes, 8)
    expect(h.steps.map((s) => (s.kind === 'take' ? s.n : 0))).toEqual([3, 7, 8])
    expect(h.steps[2]).toMatchObject({ inGame: true, words: 'Light the lamp', from: 'take' })
    expect(h.at).toBe(2)
    expect(h.undoTo).toBe(7)
  })

  test('keeps the steps after the one in the game, dimmed, so they can be redone', () => {
    const takes = [take(3), take(7, { take: 3, words: 'a' }), take(8, { take: 7, words: 'b' })]
    const h = fineTuneHistory(takes, 7)
    expect(h.steps.map((s) => s.kind === 'take' && [s.n, s.inGame, s.after])).toEqual([
      [3, false, false],
      [7, true, false],
      [8, false, true],
    ])
    expect(h.undoTo).toBe(3)
  })

  test('follows the newest branch from an earlier step', () => {
    const takes = [
      take(3),
      take(7, { take: 3, words: 'a' }),
      take(8, { take: 7, words: 'b' }),
      take(9, { take: 3, words: 'c' }),
    ]
    expect(fineTuneHistory(takes, 9).steps.map((s) => s.kind === 'take' && s.n)).toEqual([3, 9])
    expect(fineTuneHistory(takes, 3).steps.map((s) => s.kind === 'take' && s.n)).toEqual([3, 9])
    expect(fineTuneHistory(takes, 7).steps.map((s) => s.kind === 'take' && s.n)).toEqual([3, 7, 8])
  })

  test('ends the chain at a take that was dropped', () => {
    const takes = [take(7, { take: 3, words: 'a' }), take(8, { take: 7, words: 'b' })]
    const h = fineTuneHistory(takes, 8)
    expect(h.steps.map((s) => s.kind === 'take' && s.n)).toEqual([7, 8])
    expect(h.steps[0]).toMatchObject({ from: 'take' })
  })

  test('starts at a fine-tune of the game’s own image', () => {
    const takes = [take(5, { take: null, words: 'Add a lamp' })]
    expect(fineTuneHistory(takes, 5).steps).toEqual([
      { kind: 'take', n: 5, words: 'Add a lamp', from: 'game', inGame: true, after: false },
    ])
  })
})

describe('acceptNote', () => {
  const ok = { ok: true as const, take: 7, from: 6, carried: { areas: 0, patches: 0 } }
  const changes: Record<string, object> = {
    'the words': { name: 'the words', was: 'calm', now: 'stormy', wording: true },
    'the style': { name: 'the style', was: 'muted', now: 'bright', wording: true },
    'the size': { name: 'the size', was: '1280×720', now: '1920×1080' },
  }
  const answer = ({ behind = [], ...rest }: { behind?: string[]; [key: string]: unknown }) => ({
    ...ok,
    behind: behind as ImageReason[],
    behindChanges: behind.map((b) => changes[b]) as Change[],
    actStyleChange: null,
    actName: 'Act I',
    actStyleNames: null,
    accepted: false,
    ...rest,
  })
  const WORDS = 'the words, “calm” → “stormy”'
  const STYLE = 'the image style, “muted” → “bright”'
  const SIZE = 'the size, 1280×720 → 1920×1080'
  test('says what was accepted, and what it was behind', () => {
    expect(acceptNote(answer({ accepted: true, behind: ['the words', 'the style'] }))).toBe(
      `Accepted: counted as up to date with ${WORDS}, and ${STYLE}, which changed after Take 6 was made.`,
    )
  })
  test('names every change when a style and the size are behind', () => {
    expect(acceptNote(answer({ behind: ['the style', 'the size'] }))).toBe(
      `Not accepted: out of date for ${STYLE}, and ${SIZE}; bring the image to the game's look to settle a changed size.`,
    )
  })
  test('names the act’s style with the act’s name, as the page does', () => {
    const given = answer({})
    const change = { name: 'the act style', was: 'fog', now: 'sun', wording: true }
    expect(acceptNote({ ...given, behind: ['the act style'], behindChanges: [change] })).toBe(
      "Not accepted as asked: the image is out of date for Act I's style, “fog” → “sun”.",
    )
  })
  test('says nothing was accepted when the size is behind', () => {
    expect(acceptNote(answer({ behind: ['the size'] }))).toBe(
      `Not accepted: out of date for ${SIZE}; bring the image to the game's look to settle a changed size.`,
    )
  })
  test('says it was not accepted as asked', () => {
    expect(acceptNote(answer({ behind: ['the style'] }))).toBe(
      `Not accepted as asked: the image is out of date for ${STYLE}.`,
    )
  })
  test('says why the accept failed, ending it with a full stop', () => {
    expect(acceptNote(answer({ behind: ['the style'], acceptFailed: 'The lock is broken' }))).toBe(
      `Not accepted: The lock is broken. The image is out of date for ${STYLE}.`,
    )
  })
  test('has nothing to say when nothing was behind', () => {
    expect(acceptNote(answer({}))).toBeNull()
  })
})

describe('the words while a fine-tune is put in the game', () => {
  test('name the step, then what waits', () => {
    const after = ' Making takes and changing this image wait until it is done.'
    expect(putStepText({}, { kind: 'saving' })).toBe(`Saving it as a new take.${after}`)
    expect(putStepText({}, { kind: 'patch', patch: 2, of: 3 })).toBe(
      `Bringing patch 2 of 3 along.${after}`,
    )
    expect(putStepText({}, { kind: 'size' })).toBe(`Making it the size the game uses.${after}`)
    expect(beingPutText({}, 2)).toBe('Fine-tune 2 is being put in the game. Wait for it to finish.')
  })
  test('say what is still in the game after a failure', () => {
    expect(stillInGameText({}, 2, 1)).toBe(
      'Take 1 is still in the game, and Fine-tune 2 is still here.',
    )
    expect(stillInGameText({}, 2, 0)).toBe(
      "The game's own image is still in the game, and Fine-tune 2 is still here.",
    )
  })
})

describe('the words for a picture of a list of no act (as-6v26)', () => {
  test('say it is chosen, never that it is in the game', () => {
    const none = { areas: 0, patches: 0 }
    const own = { ownList: true as const }
    expect(cameAlongLine(own, 5, none, 3)).toBe('Take 5 is chosen now.')
    expect(cameAlongLine(own, 1, none, null)).toBe('Take 1 is chosen now.')
    expect(putLineTitle(own, 1)).toBe('Choosing Fine-tune 1…')
    expect(notPutTitle(own, 1)).toBe('Fine-tune 1 could not be chosen.')
    expect(putStepText(own, { kind: 'size' })).toBe(
      'Making it the listed size. Making takes and changing this image wait until it is done.',
    )
    expect(beingPutText(own, 2)).toBe('Fine-tune 2 is being chosen. Wait for it to finish.')
    expect(stillInGameText(own, 2, 1)).toBe(
      'Take 1 is still chosen, and Fine-tune 2 is still here.',
    )
    expect(stillInGameText(own, 2, 0)).toBe('Nothing has changed, and Fine-tune 2 is still here.')
  })
})

describe('the question before stopping fine-tunes being made', () => {
  test('names several being made', () => {
    expect(chooseNowQuestion(2, { making: [3, 4], finished: [], others: [] })).toEqual({
      title: 'Choose Fine-tune 2 now?',
      text: 'Fine-tunes 3 and 4 are still being made. They will be stopped and lost.',
      back: 'Keep making them',
      go: 'Choose Fine-tune 2',
    })
  })
  test('names one being made, and the finished ones that go too', () => {
    expect(chooseNowQuestion(2, { making: [3], finished: [], others: [1] })).toMatchObject({
      text: 'Fine-tune 3 is still being made. It will be stopped and lost. Fine-tune 1 goes too: choosing one clears the others.',
      back: 'Keep making it',
    })
  })
  test('moves one that finished while it was open to those that go too', () => {
    expect(chooseNowQuestion(2, { making: [4], finished: [3], others: [1, 5] }).text).toBe(
      'Fine-tune 4 is still being made. It will be stopped and lost. Fine-tunes 1, 3 and 5 go too: choosing one clears the others.',
    )
  })
  test('says they are finished once all are', () => {
    expect(chooseNowQuestion(2, { making: [], finished: [3, 4], others: [] })).toMatchObject({
      text: 'Fine-tunes 3 and 4 are finished now. They will be lost.',
      back: 'Keep them',
    })
    expect(chooseNowQuestion(2, { making: [], finished: [3], others: [1] })).toMatchObject({
      text: 'Fine-tune 3 is finished now. It will be lost. Fine-tune 1 goes too: choosing one clears the others.',
      back: 'Keep it',
    })
  })
})
