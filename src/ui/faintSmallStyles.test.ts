import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { unregisterDom } from '../../test/dom'
import { valuesInEveryWindow } from '../../test/stylesheet'

beforeAll(() => GlobalRegistrator.register())
afterAll(() => unregisterDom())

/** An element with the classes given (faint and small unless said), inside the parents given. */
function note(parents: string[] = [], classes = 'faint small'): Element {
  let host: Element = document.createElement('div')
  for (const name of parents) {
    const parent = document.createElement('div')
    parent.className = name
    host.append(parent)
    host = parent
  }
  const span = document.createElement('span')
  span.className = classes
  host.append(span)
  return span
}

/**
 * The value of the last rule that gives the element `property`: between rules of equal specificity,
 * the one that wins. Specificity is not weighed, so a more specific rule earlier in the sheet is not seen.
 */
function last(element: Element, property: string): string | undefined {
  return valuesInEveryWindow(element, property).at(-1)?.split(': ')[1]
}

describe('an element with the classes faint and small', () => {
  for (const parents of [[], ['take'], ['patch-pick'], ['image-thumb-label']]) {
    const where = parents.length ? `in .${parents.join(' .')}` : 'standing anywhere'

    it(`is faint ${where}`, () => {
      expect(last(note(parents), 'color')).toBe('var(--faint)')
    })

    it(`is 12px ${where}`, () => {
      expect(last(note(parents), 'font-size')).toBe('12px')
    })
  }
})

describe('a note with only the class faint', () => {
  for (const parents of [
    [],
    ['image-thumb-label'],
    ['scene-panel', 'scene-loud-head'],
    ['scene-panel'],
    ['scene-loud-table'],
  ]) {
    it(`is faint ${parents.length ? `in .${parents.join(' .')}` : 'standing anywhere'}`, () => {
      expect(last(note(parents, 'faint'), 'color')).toBe('var(--faint)')
    })
  }
})

describe('a note with the classes muted and small', () => {
  for (const classes of ['muted small', 'mono muted small', 'setup-notes small muted']) {
    it(`is faint and 12px as ${classes}`, () => {
      expect(last(note([], classes), 'color')).toBe('var(--faint)')
      expect(last(note([], classes), 'font-size')).toBe('12px')
    })
  }
})

describe('a key’s letter on the accent button', () => {
  it('is small and dimmed, in the button’s own colour', () => {
    const button = document.createElement('button')
    button.className = 'btn btn-primary'
    const key = document.createElement('span')
    key.className = 'btn-key'
    button.append(key)

    expect(last(key, 'font-size')).toBe('12px')
    expect(last(key, 'opacity')).toBe('0.7')
    expect(last(key, 'color')).toBeUndefined()
  })
})
