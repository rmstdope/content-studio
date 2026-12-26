import { describe, expect, it } from 'bun:test'
import {
  actEarlierLine,
  bothSentence,
  fromChip,
  keepFailed,
  keepLabel,
  openEarlierLine,
  paintedSentence,
  remakeProgress,
  remakeSummary,
  usedEarlierButton,
  usedEarlierSentence,
  waitingSentence,
} from './remakeText'

describe('the remake press progress line', () => {
  it('rounds the time left up in steps of seconds, then whole minutes', () => {
    expect(remakeProgress(2, 1, 700, 'qwen-edit')).toBe(
      'Making 2 takes for 1 patch with Qwen Image Edit · about 12 min left',
    )
    expect(remakeProgress(4, 2, 700, 'qwen-edit', true)).toContain(
      'for 2 patches with Qwen Image Edit and FLUX.2 klein · about',
    )
    expect(remakeProgress(1, 1, 11, 'klein')).toBe(
      'Making 1 take for 1 patch with FLUX.2 klein · about 15 s left',
    )
  })
})

describe('the words about patches painted on an earlier take (as-v0bh)', () => {
  it('says so under the green line, for all that came along or by name', () => {
    expect(usedEarlierSentence(['A', 'B'], 2, [1, 1])).toBe(
      'They were painted on Take 1, so their own colours may not match the new picture.',
    )
    expect(usedEarlierSentence(['A'], 1, [1])).toBe(
      'It was painted on Take 1, so its own colours may not match the new picture.',
    )
    expect(usedEarlierSentence(['Bread taken'], 2, [1])).toBe(
      'Bread taken was painted on Take 1, so its own colours may not match the new picture.',
    )
    expect(usedEarlierSentence(['Bread taken', 'Fire out'], 3, [1, 1])).toBe(
      'Bread taken and Fire out were painted on Take 1, so their own colours may not match the new picture.',
    )
    expect(usedEarlierSentence(['A', 'B'], 2, [1, 3])).toBe(
      'They were painted on earlier takes, so their own colours may not match the new picture.',
    )
    expect([usedEarlierButton(1), usedEarlierButton(2)]).toEqual([
      'Make it again…',
      'Make them again…',
    ])
  })

  it('words the Patches line', () => {
    expect(paintedSentence(2, [1, 1])).toBe('2 patches were painted on Take 1')
    expect(paintedSentence(1, [1])).toBe('1 patch was painted on Take 1')
    expect(paintedSentence(2, [1, 3])).toBe('2 patches were painted on earlier takes')
    expect(bothSentence(1, [1, 1], 2)).toBe(
      '3 patches to make again on take 2: 1 is not in the game, 2 were painted on Take 1',
    )
    expect(bothSentence(2, [1], 2)).toBe(
      '3 patches to make again on take 2: 2 are not in the game, 1 was painted on Take 1',
    )
    expect(waitingSentence([1, 1])).toBe(
      '2 patches were painted on Take 1. Choose a new take for each, or keep them.',
    )
    expect(waitingSentence([1])).toBe(
      '1 patch was painted on Take 1. Choose a new take for it, or keep it.',
    )
  })

  it('words Keep, the chip, the open patch and the act’s list', () => {
    expect(keepLabel([1], false)).toBe('Keep it as it is')
    expect(keepLabel([1, 1], false)).toBe('Keep them as they are')
    expect(keepLabel([1, 1], true)).toBe('Keep the 2 from Take 1')
    expect(keepLabel([1, 3], true)).toBe('Keep the 2 from earlier takes')
    expect(fromChip(1)).toBe('From Take 1')
    expect(openEarlierLine(1)).toBe(
      'In the game, but painted on Take 1: its own colours may not match this picture.',
    )
    expect(actEarlierLine(['Bread taken', 'Fire out'])).toBe(
      'painted on an earlier take: Bread taken, Fire out',
    )
    expect(keepFailed('a.json could not be written: permission denied', 2)).toBe(
      'Not saved: a.json could not be written: permission denied. The patches are still marked.',
    )
    expect(keepFailed('No.', 1)).toBe('Not saved: No. The patch is still marked.')
  })

  it('says what the new takes replace once they are made', () => {
    const press = { total: 4, made: 4, stopped: 0, failedTakes: 0, patches: 2 }
    const lead = (over: object) => remakeSummary({ ...press, ...over }).lead
    expect(lead({ replaces: { from: [1], all: true } })).toBe(
      'Made 4 of 4 takes. Choose one for each patch to replace the one from Take 1.',
    )
    expect(lead({ patches: 1, replaces: { from: [1], all: true } })).toBe(
      'Made 4 of 4 takes. Choose one to replace the one from Take 1.',
    )
    expect(lead({ replaces: { from: [1, 3], all: true } })).toBe(
      'Made 4 of 4 takes. Choose one for each patch to replace the one from an earlier take.',
    )
    expect(lead({ replaces: { from: [1], all: false } })).toBe(
      'Made 4 of 4 takes. Choose one for each patch to put it in the game.',
    )
  })
})
