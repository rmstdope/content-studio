import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { readFileSync } from 'node:fs'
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
 * The value of the rule that wins `property` on the element: the last `!important` one, else the last
 * one, which wins between rules of equal specificity. Specificity is not weighed, so a more specific
 * rule earlier in the sheet is not seen.
 */
function last(element: Element, property: string): string | undefined {
  const found = valuesInEveryWindow(element, property)
  const important = found.filter((value) => value.endsWith('!important'))
  return (important.at(-1) ?? found.at(-1))?.split(': ')[1]
}

describe('an element with the classes faint and small', () => {
  for (const parents of [[], ['take'], ['patch-pick'], ['image-thumb-label']]) {
    const where = parents.length ? `in .${parents.join(' .')}` : 'standing anywhere'

    it(`is faint ${where}`, () => {
      expect(last(note(parents), 'color')).toBe('var(--faint)')
    })

    it(`is 12px ${where}`, () => {
      expect(last(note(parents), 'font-size')).toBe('12px !important')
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
      expect(last(note([], classes), 'font-size')).toBe('12px !important')
    })
  }
})

describe('a note with only the class small', () => {
  for (const [parents, classes] of [
    [[], 'small'],
    [['listen-box'], 'small'],
    [['warnbox'], 'small'],
    [[], 'mono small'],
    [[], 'takes-missing small'],
    [[], 'like-origin small'],
    [['setup-steps'], 'small'],
  ] as const) {
    const where = parents.length ? `in .${parents.join(' .')}` : 'standing anywhere'

    it(`is 12px as ${classes} ${where}`, () => {
      expect(last(note([...parents], classes), 'font-size')).toBe('12px !important')
    })
  }

  it('keeps the colour it had', () => {
    expect(last(note([], 'small'), 'color')).toBeUndefined()
  })
})

/** Every rule of the stylesheet, in media blocks too, as its selectors and declarations. */
function rules(): { selectors: string[]; body: string }[] {
  const css = readFileSync(new URL('./styles.css', import.meta.url), 'utf8').replace(
    /\/\*[\s\S]*?\*\//g,
    '',
  )
  return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
    selectors: m[1]!.split(',').map((s) => s.trim()),
    body: m[2]!,
  }))
}

describe('the note classes', () => {
  /** Each class a note is marked with, and the property it stands for. */
  const notes = { faint: 'color', muted: 'color', small: 'font-size' }

  for (const [name, property] of Object.entries(notes)) {
    it(`styles .${name} wherever it stands, not only under a parent`, () => {
      const general = rules().filter((r) => r.selectors.includes(`.${name}`))
      expect(general.some((r) => new RegExp(`(^|[;\\s])${property}:`).test(r.body))).toBe(true)
    })
  }

  it('sizes a small note in that one rule only', () => {
    const sizing = rules()
      .filter((r) => /(^|[;\s])font(-size)?:/.test(r.body))
      .flatMap((r) => r.selectors)
      .filter((selector) => /\.small(?![\w-])/.test(selector.replace(/:not\([^)]*\)/g, '')))

    expect(sizing).toEqual(['.small'])
  })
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
