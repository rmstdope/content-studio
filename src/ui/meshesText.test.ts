import { describe, expect, it } from 'bun:test'
import {
  makeEstimate,
  meshNotice,
  meshesRefreshSummary,
  notRedrawnLine,
  rowStatus,
  timeLeftLine,
  waitingLine,
} from './meshesText'
import type { ChosenMeshState } from '../core/meshTakes'

describe('the meshes words', () => {
  it('say what a refresh changed', () => {
    expect(meshesRefreshSummary(6, { added: ['hay-cart'], removed: ['old-lamp'] }).headline).toBe(
      '6 meshes · 1 added · 1 removed',
    )
    expect(meshesRefreshSummary(6, { added: [], removed: [] }).headline).toBe(
      '6 meshes · no changes',
    )
  })

  it('say how long takes take', () => {
    expect(makeEstimate('picture', 20, 4)).toBe('about 1 min 20 s for 4')
    expect(makeEstimate('mesh', 240, 1)).toBe('about 4 min')
    expect(makeEstimate('mesh', 240, 2)).toBe('about 8 min for 2')
    expect(timeLeftLine(120, 1)).toBe('about 2 min left. You can leave this page; it keeps going.')
    expect(timeLeftLine(420, 2)).toBe(
      'about 7 min left for all 2. You can leave this page; they keep going.',
    )
  })

  it('name the takes waiting', () => {
    expect(waitingLine([5])).toBe('Take 5 · Waiting for another take to finish')
    expect(waitingLine([3, 4])).toBe('Takes 3 and 4 · Waiting for another take to finish')
  })

  it('say what is amiss with the chosen mesh', () => {
    const mesh = {
      n: 1,
      here: true,
      inGame: true,
      fileExists: true,
      changed: false,
      anotherPicture: 3,
      madeFrom: 2,
    }
    expect(meshNotice(mesh)).toBe(
      'Take 1 is in the game. Made from picture 2, not the chosen picture 3.',
    )
    expect(meshNotice({ ...mesh, anotherPicture: null })).toBeNull()
  })
})

describe('a status in the list', () => {
  const chip = (mesh: ChosenMeshState | null) =>
    rowStatus({
      id: 'oak-chest',
      name: 'Oak chest',
      words: 'An oak chest',
      kind: 'prop',
      height: 0.6,
      standing: { chosen: { picture: { n: 1, here: true }, mesh }, takes: true },
    })

  it('is amber while a choice is only part of the way to the game', () => {
    expect(chip(null)).toEqual({ text: 'Picture chosen', chip: 'chip chip-warn' })
    const waiting = {
      n: 1,
      here: true,
      inGame: false,
      fileExists: true,
      changed: false,
      anotherPicture: null,
      madeFrom: 1,
    }
    expect(chip(waiting)).toEqual({ text: 'Mesh chosen', chip: 'chip chip-warn' })
  })
})

describe('takes that could not be drawn again', () => {
  it('are named, one or several', () => {
    const tail = 'could not be drawn again, so they are darker than in the game.'
    expect(notRedrawnLine([1])).toBe(`The views of take 1 ${tail}`)
    expect(notRedrawnLine([1, 2, 3])).toBe(`The views of takes 1, 2 and 3 ${tail}`)
  })
})
