import { describe, expect, it } from 'bun:test'
import { FACING_TURN, meshSettings, parseHeight, USUAL_SETTINGS } from './meshSettings'

describe('parseHeight', () => {
  it('understands a point or a comma, with or without the unit', () => {
    expect(parseHeight('0.8')).toBe(0.8)
    expect(parseHeight(' 0,8 ')).toBe(0.8)
    expect(parseHeight('.5')).toBe(0.5)
    expect(parseHeight('2 m')).toBe(2)
  })

  it('refuses what is not a height above 0', () => {
    for (const text of ['', '  ', '0', '0,0', '-1', 'tall', '1e3', '0.8.1', '9'.repeat(400)]) {
      expect(parseHeight(text)).toBeNull()
    }
  })
})

describe('the settings of a mesh', () => {
  it('are the usual ones without an edit', () => {
    expect(meshSettings(undefined)).toEqual(USUAL_SETTINGS)
    expect(meshSettings({})).toEqual(USUAL_SETTINGS)
  })

  it('are what was kept', () => {
    expect(meshSettings({ height: 0.8, colour: 'own' })).toEqual({
      height: 0.8,
      detail: 'normal',
      colour: 'own',
    })
  })

  it('turns the front to face the viewer from where it points, seen from above', () => {
    expect(FACING_TURN).toEqual({ towards: 0, left: 90, away: 180, right: 270 })
  })
})
