/**
 * Where a text stops being JSON. `JSON.parse` here says what it met but not where, so a person
 * with a broken file would have to search all of it.
 */

const SPACE = /[ \t\n\r]*/y
const STRING = /"(?:[^"\\\u0000-\u001f]|\\["\\/bfnrt]|\\u[0-9a-fA-F]{4})*/y
const SCALAR = /true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y

/**
 * The index of the first character that cannot stand where it does (the text's length when it ends
 * too early, counted from its last character that is not space); null when the text is JSON.
 */
export function jsonErrorAt(text: string): number | null {
  let at = 0
  /** Takes `pattern` from `at`; false when it does not stand there. */
  const take = (pattern: RegExp): boolean => {
    pattern.lastIndex = at
    if (!pattern.test(text)) return false
    at = pattern.lastIndex
    return true
  }
  const fail = () => (at < text.length ? at : text.trimEnd().length)
  /** Takes a string; false with `at` on what is wrong in it (its start when it never closes). */
  const string = (): boolean => {
    const start = at
    if (!take(STRING)) return false
    if (text[at] === '"') {
      at++
      return true
    }
    if (at === text.length) at = start
    return false
  }

  // The brackets still open, on a list and not on the call stack, so no nesting is too deep.
  const open: ('{' | '[')[] = []
  /** What may come next: a value, an object's key, or what follows a value. */
  let next: 'value' | 'key' | 'after' = 'value'
  /** Whether the bracket just opened may close at once. */
  let empty = false
  for (;;) {
    take(SPACE)
    const char = text[at]
    const inside = open.at(-1)
    const close = inside === '{' ? '}' : inside === '[' ? ']' : undefined
    if (close !== undefined && char === close && (empty || next === 'after')) {
      at++
      open.pop()
      next = 'after'
      empty = false
      continue
    }
    empty = false
    if (next === 'after') {
      if (inside === undefined) return at === text.length ? null : at
      if (char !== ',') return fail()
      at++
      next = inside === '{' ? 'key' : 'value'
    } else if (next === 'key') {
      if (char !== '"' || !string()) return fail()
      take(SPACE)
      if (text[at] !== ':') return fail()
      at++
      next = 'value'
    } else if (char === '{' || char === '[') {
      at++
      open.push(char)
      next = char === '{' ? 'key' : 'value'
      empty = true
    } else {
      if (char === '"' ? !string() : !take(SCALAR)) return fail()
      next = 'after'
    }
  }
}

/** The sentence for a file that did not parse, with the line and column where they are found. */
export function invalidJson(text: string, error: unknown): string {
  const at = jsonErrorAt(text)
  let where = ''
  if (at !== null) {
    const lines = text.slice(0, at).split(/\r\n|\r|\n/)
    where = ` at line ${lines.length}, column ${[...lines.at(-1)!].length + 1}`
  }
  return `not valid JSON${where}: ${(error as Error).message}`
}
