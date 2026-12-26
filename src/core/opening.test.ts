import { describe, expect, it } from 'bun:test'
import {
  applyOpening,
  barPercent,
  countText,
  failureText,
  initialOpening,
  rowState,
  type Opening,
  type OpeningEvent,
} from './opening'

const plan: OpeningEvent = {
  type: 'plan',
  name: 'RetroQuest',
  partLabel: 'Act',
  languages: 1,
  steps: [
    { step: 'characters', parts: null },
    { step: 'dialog', parts: 4 },
    { step: 'music', parts: 4 },
    { step: 'images', parts: 4 },
    { step: 'effects', parts: null },
    { step: 'scenes', parts: 4 },
  ],
}

const after = (...events: OpeningEvent[]): Opening =>
  events.reduce((state, event) => applyOpening(state, event, 0), initialOpening())

describe('the opening state', () => {
  it('knows nothing before the plan, with an empty bar', () => {
    const state = initialOpening()
    expect(state.name).toBeNull()
    expect(state.steps).toEqual([])
    expect(barPercent(state)).toBe(0)
  })

  it('marks the steps before the one being loaded as loaded and those after it as to come', () => {
    const state = after(plan, { type: 'at', step: 'images', done: 2 })
    expect(state.steps.map((_, i) => rowState(state, i))).toEqual([
      'loaded',
      'loaded',
      'loaded',
      'loading',
      'todo',
      'todo',
    ])
  })

  it('fills an equal share of the bar for each step, moving inside one by its acts', () => {
    expect(Math.round(barPercent(after(plan, { type: 'at', step: 'images', done: 2 })))).toBe(58)
    expect(barPercent(after(plan, { type: 'at', step: 'characters', done: 0 }))).toBe(0)
  })

  it('counts from when a step started, not from each act', () => {
    let state = applyOpening(initialOpening(), plan, 0)
    state = applyOpening(state, { type: 'at', step: 'images', done: 0 }, 1000)
    state = applyOpening(state, { type: 'at', step: 'images', done: 1 }, 9000)
    expect(state.since).toBe(1000)
    state = applyOpening(state, { type: 'at', step: 'effects', done: 0 }, 9500)
    expect(state.since).toBe(9500)
  })

  it('counts the acts of a step, and of a loaded one', () => {
    const state = after(plan, { type: 'at', step: 'images', done: 2 })
    expect(countText(state, 0)).toBe('')
    expect(countText(state, 1)).toBe('4 of 4 acts')
    expect(countText(state, 3)).toBe('2 of 4 acts')
    expect(countText(state, 5)).toBe('')
  })

  it('says one act in the singular', () => {
    const state = after(
      { ...plan, partLabel: 'Chapter', steps: [{ step: 'dialog', parts: 1 }] },
      { type: 'at', step: 'dialog', done: 0 },
    )
    expect(countText(state, 0)).toBe('0 of 1 chapter')
  })

  it('counts the dialog one language at a time, and both once it is loaded', () => {
    const several: OpeningEvent = { ...plan, languages: 2 }
    const loading = after(several, {
      type: 'at',
      step: 'dialog',
      done: 2,
      language: { name: 'Swedish', index: 1 },
    })
    expect(countText(loading, 1)).toBe('Swedish, 2 of 4 acts')
    // The second of two languages, half way: three quarters of the dialog's sixth.
    expect(barPercent(loading)).toBeCloseTo((100 * (1 + 0.75)) / 6)
    const loaded = applyOpening(loading, { type: 'at', step: 'music', done: 0 }, 0)
    expect(countText(loaded, 1)).toBe('2 languages, 4 acts')
  })

  it('keeps a failed step where it was', () => {
    const state = after(
      plan,
      { type: 'at', step: 'images', done: 2, act: 'Act III' },
      {
        type: 'failed',
        step: 'images',
        act: 'Act III',
        cause: 'permission denied',
        file: 'a.json',
      },
    )
    expect(rowState(state, 3)).toBe('failed')
    expect(countText(state, 3)).toBe('2 of 4 acts')
    expect(Math.round(barPercent(state))).toBe(58)
    expect(failureText(state)).toBe(
      'The images of Act III could not be loaded: permission denied, a.json',
    )
  })

  it('leaves out the act and the file where they are not known', () => {
    const state = after(plan, { type: 'failed', step: 'effects', cause: 'broken' })
    expect(failureText(state)).toBe('The sound effects could not be loaded: broken')
  })
})
