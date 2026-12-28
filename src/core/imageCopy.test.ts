import { chosenOf } from './lockRead'
import { describe, expect, it } from 'bun:test'
import { START_FIT } from './imageFit'
import {
  CopyImageBody,
  copyFitBody,
  fitOfBody,
  NO_COPY_MATCH,
  otherShapeLine,
  copiedLine,
  copyFailure,
  copyRefusal,
  copyFooter,
  copySources,
  copyWindowTitle,
  filterCopySources,
  type CopySourceRow,
} from './imageCopy'

const row = (
  id: string,
  chosenTake: number | null,
  width = 320,
  height = 200,
  title = id,
): CopySourceRow => ({ id, title, chosen: chosenOf(true, chosenTake), width, height })

const acts = [
  {
    id: 'a1',
    title: 'Act One',
    rows: [row('lantern', 3), row('lantern-lit', null), row('door', 1)],
  },
  { id: 'a2', title: 'Act Two', rows: [row('lantern', 3), row('tiny', null)] },
  { id: 'a3', title: 'Act Three', rows: [row('wide', 2, 640, 200, 'Wide hall')] },
]

describe('copySources', () => {
  it('lists the images with a chosen take, by act in the game order, never the image itself', () => {
    const groups = copySources(acts, 'lantern-lit', { width: 320, height: 200 })
    expect(groups.map((g) => [g.title, g.images.map((i) => i.id)])).toEqual([
      ['Act One', ['lantern', 'door']],
      ['Act Three', ['wide']],
    ])
  })
  it('leaves the image itself out and an act with nothing to copy', () => {
    expect(copySources(acts, 'lantern', { width: 320, height: 200 }).map((g) => g.title)).toEqual([
      'Act One',
      'Act Three',
    ])
    expect(
      copySources(acts, 'lantern', { width: 320, height: 200 })[0]!.images.map((i) => i.id),
    ).toEqual(['door'])
  })
  it('lists a shared image once, under the first act that lists it', () => {
    const all = copySources(acts, 'x', { width: 320, height: 200 }).flatMap((g) =>
      g.images.map((i) => i.id),
    )
    expect(all.filter((id) => id === 'lantern')).toHaveLength(1)
  })
  it('marks the images of a list of no act', () => {
    const row = (id: string) => ({
      id,
      title: id,
      chosen: { known: true as const, take: 1 },
      width: 64,
      height: 64,
    })
    const groups = copySources(
      [
        { id: 'a', title: 'Act I', rows: [row('hut')] },
        { id: 'steam', title: 'Steam', rows: [{ ...row('capsule'), ownList: true }] },
      ],
      'inn',
      { width: 64, height: 64 },
    )
    expect(groups.map((g) => g.images.map((i) => i.ownList))).toEqual([[undefined], [true]])
  })

  it('says which take is in the game and marks another shape as cropped', () => {
    const wide = copySources(acts, 'lantern-lit', { width: 320, height: 200 })[1]!.images[0]!
    expect(wide).toMatchObject({ id: 'wide', take: 2, cropped: true, size: '640 × 200' })
    expect(
      copySources(acts, 'lantern-lit', { width: 320, height: 200 })[0]!.images[0]!.cropped,
    ).toBe(false)
  })
})

describe('scaled sources', () => {
  const into = { width: 320, height: 200 }
  const one = (w: number, h: number) =>
    copySources([{ id: 'a', title: 'A', rows: [row('s', 1, w, h)] }], 'x', into)[0]!.images[0]!
  it('marks a same-shape source of another size as scaled, not cropped', () => {
    expect(one(160, 100)).toMatchObject({ scaled: true, cropped: false })
  })
  it('marks another shape as cropped only, and the same size as neither', () => {
    expect(one(640, 200)).toMatchObject({ scaled: false, cropped: true })
    expect(one(320, 200)).toMatchObject({ scaled: false, cropped: false })
  })
  it('words the line of another shape', () => {
    expect(otherShapeLine('640 × 200')).toBe('640 × 200 · another shape')
  })
})

describe('filterCopySources', () => {
  const groups = copySources(acts, 'lantern-lit', { width: 320, height: 200 })
  it('narrows by title, case-insensitively, and drops acts left with no match', () => {
    expect(filterCopySources(groups, 'WIDE').map((g) => g.title)).toEqual(['Act Three'])
    expect(filterCopySources(groups, '  ').length).toBe(2)
    expect(filterCopySources(groups, 'zzz')).toEqual([])
  })
})

describe('the words', () => {
  it('are the ones agreed', () => {
    expect(copyWindowTitle('Lit lantern')).toBe('Copy another image into Lit lantern')
    expect(copyFooter('Lantern', 3)).toBe(
      'Lantern · Take 3 — its picture only. Its patches and named areas stay with it.',
    )
    expect(copiedLine('Lantern', 4)).toBe(
      "Copied Lantern's picture as Take 4. Choose it, then fine-tune it on the Fine-tune tab.",
    )
    expect(copyFailure('Lantern', 'the picture is gone')).toBe(
      "Lantern's picture could not be copied: the picture is gone. Nothing was added; try again.",
    )
    expect(copyRefusal('Lantern', 'Lantern’s picture is gone from this computer.')).toBe(
      'Lantern’s picture is gone from this computer. Nothing was added; try again.',
    )
    expect(copyRefusal('Lantern', 'x/y.json could not be written: disk full.')).toBe(
      "Lantern's picture could not be copied: x/y.json could not be written: disk full. Nothing was added; try again.",
    )
    expect(NO_COPY_MATCH('cat')).toBe('No image matches “cat”.')
  })
})

describe('CopyImageBody', () => {
  it('takes a fit of one of the three ways', () => {
    for (const body of [
      { from: 'a', way: 'crop', x: 0, y: 1, closer: 4 },
      { from: 'a', closer: 2 },
      { from: 'a', way: 'whole', colour: '#0a1B2c' },
      { from: 'a', way: 'stretch' },
    ])
      expect(CopyImageBody.safeParse(body).success).toBe(true)
  })

  it('says what is wrong with a fit that does not go with its way or is out of range', () => {
    const why = (body: object) =>
      CopyImageBody.safeParse({ from: 'a', ...body }).error?.issues[0]?.message
    expect(why({ way: 'squash' })).toBe('way must be crop, whole or stretch.')
    expect(why({ closer: 5 })).toBe('closer must be between 1 and 4.')
    expect(why({ closer: 0.5 })).toBe('closer must be between 1 and 4.')
    expect(why({ x: 1.5 })).toBe('x must be between 0 and 1.')
    expect(why({ y: -1 })).toBe('y must be between 0 and 1.')
    expect(why({ way: 'whole', colour: 'red' })).toBe('colour must be written #rrggbb.')
    expect(why({ way: 'whole', closer: 2 })).toBe('x, y and closer go with way crop only.')
    expect(why({ way: 'stretch', x: 0 })).toBe('x, y and closer go with way crop only.')
    expect(why({ colour: '#000000' })).toBe('colour goes with way whole only.')
    expect(why({ way: 'stretch', colour: '#000000' })).toBe('colour goes with way whole only.')
  })

  it('writes a fit as the body, leaving out what is as the window starts, and reads it back', () => {
    expect(copyFitBody('door', START_FIT)).toEqual({ from: 'door' })
    const crop = { way: 'crop' as const, x: 0.2, y: 0.5, closer: 2 }
    expect(copyFitBody('door', crop)).toEqual({ from: 'door', x: 0.2, closer: 2 })
    // What belongs to another way is kept for the window, not sent.
    expect(copyFitBody('door', { ...crop, way: 'whole', colour: '#102030' })).toEqual({
      from: 'door',
      way: 'whole',
      colour: '#102030',
    })
    expect(copyFitBody('door', { ...crop, way: 'stretch', colour: '#102030' })).toEqual({
      from: 'door',
      way: 'stretch',
    })
    expect(fitOfBody({ from: 'door' })).toEqual(START_FIT)
    expect(fitOfBody({ from: 'door', way: 'whole' })).toEqual({ ...START_FIT, way: 'whole' })
    expect(fitOfBody({ from: 'door', closer: 3 })).toEqual({ ...START_FIT, closer: 3 })
  })

  it('wants the source image and nothing else unknown', () => {
    expect(CopyImageBody.safeParse({ from: 'door' }).success).toBe(true)
    expect(CopyImageBody.safeParse({ from: '' }).success).toBe(false)
    expect(CopyImageBody.safeParse({ from: 'a', extra: 1 }).success).toBe(false)
  })
})
