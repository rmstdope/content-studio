import { describe, expect, it } from 'bun:test'
import {
  earlierLike,
  likeCardText,
  likeLookingText,
  likeGroups,
  NAMED_IN_WORDS,
  promptWithLike,
  type PatchLike,
} from './imagePatchLike'
import { likeMakeOff, likeNotice, likeSubline } from './pictureStanding'
import type { CopyGroup, CopySource } from './imageCopy'

const image = (id: string, title: string): CopySource => ({
  id,
  title,
  take: 5,
  size: '64 × 64',
  cropped: false,
  scaled: false,
})
const groups: CopyGroup[] = [
  { id: 'a', title: 'Act I', images: [image('hut', 'Hut'), image('cat', 'Patches')] },
  { id: 'b', title: 'Act II', images: [image('rod', 'Rod'), image('item-cat', 'Patches')] },
]
const titles = (g: CopyGroup[]) => g.map((x) => [x.title, x.images.map((i) => i.id)])

describe('the words the model gets with a picture to look like', () => {
  it('adds the sentence after the words', () => {
    expect(promptWithLike('Add a black cat.')).toBe(
      'Add a black cat. It looks the same as in the second picture.',
    )
  })
  it('ends the words with a full stop first', () => {
    expect(promptWithLike('Add a black cat ')).toBe(
      'Add a black cat. It looks the same as in the second picture.',
    )
  })
})

describe('the images of the window', () => {
  it('puts those named in the title or words first, and not again under their act', () => {
    expect(titles(likeGroups(groups, 'patches appears', 'Add a cat.', ''))).toEqual([
      ['Named in this patch', ['cat', 'item-cat']],
      ['Act I', ['hut']],
      ['Act II', ['rod']],
    ])
  })
  it('counts whole words only, and leaves the group out when none is named', () => {
    expect(titles(likeGroups(groups, 'A rodent', 'at the Hutch', ''))).toEqual(titles(groups))
  })
  it('heads the first group as Fine-tune does, going by the words alone', () => {
    expect(
      titles(likeGroups(groups, '', 'Change the cat to Patches.', '', NAMED_IN_WORDS))[0],
    ).toEqual(['Named in your words', ['cat', 'item-cat']])
  })
  it('narrows both with the search', () => {
    expect(titles(likeGroups(groups, 'Patches appears', '', 'rod'))).toEqual([['Act II', ['rod']]])
  })
})

const like = (state: PatchLike['state'], take: number | null = 5): PatchLike => ({
  image: 'cat',
  title: 'Patches',
  state,
  take,
})

describe('what a picked image says', () => {
  it('names the take in the game, or what is wrong', () => {
    expect(likeSubline(like('ready'))).toBe('Take 5, in the game')
    expect(likeSubline(like('none', null))).toBe('no take in the game')
    expect(likeSubline(like('missing'))).toBe('Take 5, picture missing')
    expect(likeSubline(like('gone', null))).toBe('no longer in the game')
    expect(likeSubline(like('unknown', null))).toBe('')
  })
  it('never says a picture of a list of no act is in the game', () => {
    const own = (state: PatchLike['state'], take: number | null = 5) => ({
      ...like(state, take),
      ownList: true as const,
    })
    expect(likeSubline(own('ready'))).toBe('Take 5, chosen')
    expect(likeSubline(own('none', null))).toBe('no take chosen')
    expect(likeNotice(own('none', null))).toBe(
      'Patches has no chosen take now. Choose one there, change the image, or remove it.',
    )
    expect(likeMakeOff(own('none', null))).toBe(
      'Patches has no chosen take, so there is nothing to look like. Change the image, or remove it.',
    )
  })
  it('warns, and keeps Make off, only when there is no picture', () => {
    for (const state of ['ready', 'unknown'] as const) {
      expect(likeNotice(like(state))).toBeNull()
      expect(likeMakeOff(like(state))).toBeNull()
    }
    expect(likeNotice(like('none', null))).toBe(
      'Patches has no take in the game now. Choose one there, change the image, or remove it.',
    )
    expect(likeMakeOff(like('none', null))).toBe(
      'Patches has no take in the game, so there is nothing to look like. Change the image, or remove it.',
    )
    expect(likeNotice(like('missing'))).toBe(
      'The picture of Patches, Take 5, is missing or cannot be read. Choose another take there, change the image, or remove it.',
    )
    expect(likeMakeOff(like('missing'))).toBe(
      'The picture of Patches is missing, so there is nothing to look like. Change the image, or remove it.',
    )
    expect(likeNotice(like('gone', null))).toBe(
      'The game no longer lists Patches. Change the image, or remove it.',
    )
    expect(likeMakeOff(like('gone', null))).toBe(
      'The game no longer lists Patches, so there is nothing to look like. Change the image, or remove it.',
    )
  })
  it('counts a take made from another take of it than the one in the game as earlier', () => {
    expect(earlierLike(5, like('ready', 8))).toBe(true)
    expect(earlierLike(5, like('missing', 8))).toBe(true)
    expect(earlierLike(5, like('ready', 5))).toBe(false)
    expect(earlierLike(5, like('none', null))).toBe(false)
  })
})

describe('what a take says of a picture it took the layout of (as-6qpr.3)', () => {
  it('adds “same layout” to the card and beside the take looked at', () => {
    expect(likeCardText('Patches', false, true)).toBe('like Patches, same layout')
    expect(likeCardText('Patches', true, true)).toBe(
      'like Patches, same layout · an earlier take of it',
    )
    expect(likeLookingText('Patches', 5, true)).toBe('Patches · Take 5, same layout')
    expect(likeCardText('Patches')).toBe('like Patches')
  })
})
