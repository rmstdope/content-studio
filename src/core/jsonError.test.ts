import { describe, expect, it } from 'bun:test'
import { invalidJson, jsonErrorAt } from './jsonError'

/** Broken JSON, with where it breaks: `^` in front of the character that cannot stand there. */
const BROKEN = [
  // Objects
  '{^name: 1}',
  '{"a": 1, ^}',
  '{"a" ^1}',
  '{"a": 1 ^"b": 2}',
  '{"a": 1^]',
  '{^]',
  // Arrays
  '[1, ^]',
  '[1 ^2]',
  '[^,1]',
  '[1^}',
  // Strings
  '["a\tb"]'.replace('\t', '^\t'),
  '["a^\nb"]',
  '["a^\\x"]',
  '["^\\u12G4"]',
  '^"never closed',
  "[^'a']",
  // Numbers and words
  '[0^1]',
  '[1^.]',
  '[1^e+]',
  '[^-]',
  '[^.5]',
  '[^+1]',
  '[^tru]',
  '[^NaN]',
  '[^undefined]',
  // Around the value
  '{} ^{}',
  '^// a comment\n{}',
  '^',
  '^﻿{}',
  '{"a": [1, 2]^',
  '{"a": 1^\n\n',
]

describe('where JSON breaks', () => {
  it.each(BROKEN)('%j', (marked) => {
    const at = marked.indexOf('^')
    const text = marked.slice(0, at) + marked.slice(at + 1)
    expect(() => JSON.parse(text)).toThrow()
    expect(jsonErrorAt(text)).toBe(at)
  })

  it('finds nothing in JSON that parses', () => {
    const text = ' {"a": [1, -0.5e+3, 0, true, false, null, {}, []], "b\\n\\u00e5": "c\\\\"} \n'
    expect(() => JSON.parse(text)).not.toThrow()
    expect(jsonErrorAt(text)).toBeNull()
  })

  it('takes any depth of nesting', () => {
    expect(jsonErrorAt('['.repeat(200_000))).toBe(200_000)
  })
})

describe('the sentence for a file that is not JSON', () => {
  const error = new Error('the engine says')
  const of = (text: string) => invalidJson(text, error)

  it('gives the line and column, both counted from 1', () => {
    expect(of('{a}')).toBe('not valid JSON at line 1, column 2: the engine says')
    expect(of('{\n  "a": 1,\n}')).toBe('not valid JSON at line 3, column 1: the engine says')
  })

  it('counts Windows and old Mac line endings once each', () => {
    expect(of('{\r\n"a": 1,\r\n}')).toStartWith('not valid JSON at line 3, column 1: ')
    expect(of('{\r"a": 1,\r}')).toStartWith('not valid JSON at line 3, column 1: ')
  })

  it('counts a character outside the basic plane as one column', () => {
    expect(of('["🎲" x]')).toStartWith('not valid JSON at line 1, column 6: ')
  })

  it('leaves the position out when none is found', () => {
    expect(of('{}')).toBe('not valid JSON: the engine says')
  })
})
