import { describe, expect, it } from 'bun:test'
import {
  drawOrder,
  enterFull,
  flipPatch,
  goToPatch,
  shownTake,
  stepTakes,
  takeCount,
  type FullPatch,
} from './patchFull'

const patch = (id: string, takes: number[], chosen: number | null = null, over?: string) =>
  ({ id, takes, chosen, ...(over && { over }) }) satisfies FullPatch

const vines = patch('vines', [1, 2, 3, 4], 1)
const door = patch('door', [1, 2])
const lamp = patch('lamp', [1, 2, 3], 3)
const empty = patch('empty', [])
const patches = [vines, door, lamp, empty]

describe('the patches in full screen at opening (as-mrxj)', () => {
  it('keeps the tab’s patch at its take and on or off, the chosen ones on, the others off', () => {
    const state = enterFull(patches, { patch: 'vines', n: 2, on: false })
    expect(state.pick).toBe('vines')
    expect(patches.map((p) => [shownTake(p, state), !!state.on[p.id]])).toEqual([
      [2, false],
      // No chosen take: off, at its newest.
      [2, false],
      [3, true],
      [null, false],
    ])
  })

  it('has a patch without takes off even where the tab had it on', () => {
    expect(enterFull(patches, { patch: 'empty', n: null, on: true }).on['empty']).toBe(false)
  })
})

describe('stepping and moving', () => {
  const open = () => enterFull(patches, { patch: 'vines', n: 4, on: false })

  it('wraps over all takes, chosen or not, and switches the patch on', () => {
    let state = stepTakes(patches, open(), 1)
    expect(shownTake(vines, state)).toBe(1)
    expect(state.on['vines']).toBe(true)
    state = stepTakes(patches, state, -1)
    expect(shownTake(vines, state)).toBe(4)
  })

  it('does nothing with one take or none, not even switching on', () => {
    const one = [patch('one', [3]), empty]
    const state = enterFull(one, { patch: 'one', n: 3, on: false })
    expect(stepTakes(one, state, 1)).toBe(state)
    const none = goToPatch(one, state, 'empty')
    expect(stepTakes(one, none, 1)).toBe(none)
    expect(flipPatch(one, none, 'empty')).toBe(none)
  })

  it('puts the patch moved away from back on its chosen take, on or off as it was', () => {
    const state = goToPatch(patches, stepTakes(patches, open(), 1), 'door')
    expect(state.pick).toBe('door')
    expect(shownTake(vines, stepTakes(patches, state, 1))).toBe(1)
    expect(state.on['vines']).toBe(true)
  })

  it('leaves a patch with no chosen take on the take the user left', () => {
    let state = goToPatch(patches, open(), 'door')
    state = stepTakes(patches, state, 1)
    expect(shownTake(door, state)).toBe(1)
    state = goToPatch(patches, state, 'lamp')
    expect(shownTake(door, state)).toBe(1)
    expect(shownTake(door, goToPatch(patches, state, 'door'))).toBe(1)
  })

  it('shows the newest of the takes when the one remembered is gone', () => {
    expect(shownTake(patch('vines', [2, 5]), open())).toBe(5)
  })

  it('counts up to the newest take’s number', () => {
    expect(takeCount(patch('a', [2, 5]))).toBe(5)
    expect(takeCount(empty)).toBe(0)
  })
})

describe('the order the patches are laid in', () => {
  it('is the game’s, a patch on top of another after it', () => {
    const listed = [patch('a', [1], 1, 'c'), patch('b', [1]), patch('c', [1], 1, 'b')]
    expect(drawOrder(listed).map((p) => p.id)).toEqual(['b', 'c', 'a'])
    expect(drawOrder(patches).map((p) => p.id)).toEqual(['vines', 'door', 'lamp', 'empty'])
  })

  it('survives a loop and an unknown patch underneath', () => {
    const loop = [patch('a', [], null, 'b'), patch('b', [], null, 'a'), patch('c', [], null, 'x')]
    expect(
      drawOrder(loop)
        .map((p) => p.id)
        .sort(),
    ).toEqual(['a', 'b', 'c'])
  })
})
