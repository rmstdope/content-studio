import { describe, expect, test } from 'bun:test'
import { walkKey, type WalkPress } from './walkKeys'

const press = (key: string, tag = 'BODY', over: Partial<WalkPress['target']> = {}): WalkPress => ({
  key,
  modifier: false,
  target: { tagName: tag, closest: () => null, ...over },
})

describe('the keys of the walk', () => {
  test('Space plays and L plays a line', () => {
    expect(walkKey(press(' '))).toBe('sound')
    expect(walkKey(press('l'))).toBe('line')
    expect(walkKey(press('L'))).toBe('line')
  })

  test('other keys, and any with Cmd, Ctrl or Alt, are not the walk’s', () => {
    expect(walkKey(press('x'))).toBeNull()
    expect(walkKey({ ...press(' '), modifier: true })).toBeNull()
  })

  test('a field keeps both', () => {
    for (const tag of ['INPUT', 'TEXTAREA', 'SELECT']) {
      expect(walkKey(press(' ', tag))).toBeNull()
      expect(walkKey(press('l', tag))).toBeNull()
    }
    expect(walkKey(press('l', 'DIV', { isContentEditable: true }))).toBeNull()
  })

  test('Space on a button or a link acts on that control; L still plays a line', () => {
    expect(walkKey(press(' ', 'BUTTON'))).toBeNull()
    expect(walkKey(press(' ', 'A'))).toBeNull()
    expect(walkKey(press('l', 'BUTTON'))).toBe('line')
    expect(walkKey(press('l', 'A'))).toBe('line')
  })

  test('a dialog or menu keeps its keys', () => {
    expect(walkKey(press(' ', 'DIV', { closest: () => ({}) }))).toBeNull()
    expect(walkKey(press('l', 'DIV', { closest: () => ({}) }))).toBeNull()
  })
})
