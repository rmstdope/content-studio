import { Glob } from 'bun'
import { describe, expect, it } from 'bun:test'
import { readFileSync } from 'node:fs'

const css = readFileSync(new URL('./styles.css', import.meta.url), 'utf8')

/**
 * The stylesheet's rules as `scope | selector` keys, one per rule block: the scope is the
 * enclosing at-rule (`@media …`) or empty at the top level. Comments are dropped first.
 */
function ruleKeys(source: string): string[] {
  const text = source.replace(/\/\*[\s\S]*?\*\//g, '')
  const keys: string[] = []
  const scopes: string[] = []
  // What each open brace is: an at-rule's name (its scope) or '' for a rule's own block.
  const open: string[] = []
  let prelude = ''
  for (const char of text) {
    if (char === '{') {
      const head = prelude.trim().replace(/\s+/g, ' ')
      const scoped = head.startsWith('@')
      if (scoped) scopes.push(head)
      else if (!open.includes('') && !scopes.some((scope) => scope.startsWith('@keyframes'))) {
        keys.push(`${scopes.join(' > ')} | ${head}`)
      }
      open.push(scoped ? head : '')
      prelude = ''
    } else if (char === '}') {
      if (open.pop()) scopes.pop()
      prelude = ''
    } else if (char === ';') {
      prelude = ''
    } else prelude += char
  }
  return keys
}

/** The one literal kept: a mask reads only the alpha of its colour, so it puts nothing on screen. */
const ringMask =
  'mask: radial-gradient(farthest-side, transparent calc(100% - 8px), #000 calc(100% - 8px));'

/** A colour written out: hex, a colour function, or one of the everyday colour names. */
const colourLiteral =
  /#[0-9a-f]{3,8}\b|(?<![-\w])(?:(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(|(?:black|white|red|green|blue|yellow|orange|purple|pink|gr[ae]y|silver)(?![-\w]))/i

/**
 * The declarations after the first block, the `:root` tokens, that write a colour out, each as
 * `line: value`. Only declaration values are read, so a selector or a property name is never one.
 */
function colourLiterals(source: string): string[] {
  const text = source
    .replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, ' '))
    .replace(ringMask, '')
  const afterTokens = text.indexOf('}') + 1
  return [...text.matchAll(/:([^:;{}]*)(?=[;}])/g)]
    .filter((match) => match.index >= afterTokens && colourLiteral.test(match[1] ?? ''))
    .map((match) => {
      const line = text.slice(0, match.index).split('\n').length
      return `${line}: ${(match[1] ?? '').trim().replace(/\s+/g, ' ')}`
    })
}

describe('the stylesheet', () => {
  it('takes every colour after the tokens from a token', () => {
    expect(colourLiterals(css)).toEqual([])
  })

  it('knows a colour written out from a token, a selector and the ring’s mask', () => {
    const found = (rules: string) => colourLiterals(`:root {\n  --a: #fff;\n}\n${rules}`)
    for (const value of [
      '#fff',
      '#0008',
      '1px solid #6A2A3A',
      'rgb(0 0 0 / 55%)',
      'rgba(0, 0, 0, 0.55)',
      'hsl(0 0% 0%)',
      'oklch(70% 0.1 200)',
      'white',
      'var(--a, #ff8a9b)',
      '0 0 0 2px var(--a),\n    0 0 0 3px black',
    ]) {
      expect(found(`.x {\n  color: ${value};\n}`)).toHaveLength(1)
    }
    expect(found('.x { color: red }')).toEqual(['4: red'])
    expect(
      found(
        `#add:hover .red { white-space: nowrap; color: var(--white); /* #fff */ }\n.y {\n  ${ringMask}\n}`,
      ),
    ).toEqual([])
  })

  it('defines no selector twice in the same scope', () => {
    const seen = new Set<string>()
    const twice = ruleKeys(css).filter((key) => (seen.has(key) ? true : (seen.add(key), false)))
    expect(twice).toEqual([])
  })
})

/** Where the marker line of a stylesheet section begins in `source`, or -1 when there is none. */
const marker = (source: string, name: string) => source.indexOf(`/* ===== ${name} ===== */`)

const sectionNames = [
  'Narration',
  'Music',
  'Images',
  'Sound effects',
  'Scenes',
  'Walk through',
  'Changes',
  'Spending',
  'Setup',
  'Settings',
  'Meshes',
  'End of the sections',
]

/** What `source` holds after the line that ends the sections, white space aside. */
function afterTheSections(source: string): string {
  const end = '/* ===== End of the sections ===== */'
  const at = source.indexOf(end)
  return at < 0 ? source : source.slice(at + end.length).trim()
}

/** The section each folder of `features/` puts its rules in. */
const sectionOfFolder: Record<string, string> = {
  audition: 'Narration',
  characters: 'Narration',
  lines: 'Narration',
  overview: 'Narration',
  music: 'Music',
  images: 'Images',
  effects: 'Sound effects',
  scenes: 'Scenes',
  walk: 'Walk through',
  changes: 'Changes',
  spending: 'Spending',
  setup: 'Setup',
  settings: 'Settings',
  meshes: 'Meshes',
}

/** The UI's source files that are not tests, by their path from `src/ui/`. */
function uiSources(): Record<string, string> {
  const root = new URL('./', import.meta.url).pathname
  return Object.fromEntries(
    [...new Glob('**/*.{ts,tsx}').scanSync(root)]
      .filter((path) => !/\.test\.tsx?$/.test(path))
      .map((path) => [path, readFileSync(`${root}${path}`, 'utf8')]),
  )
}

/** A string that could be a list of class names: lower-case words and nothing else. */
const classList = /^\s*[a-z][a-z0-9-]*(\s+[a-z][a-z0-9-]*)*\s*$/

/**
 * The expressions in `code` that give an element its classes (`className: …`, `titleClass: …`,
 * `classList.add(…)`), each up to the comma or bracket that ends it.
 */
function classExpressions(code: string): string[] {
  return [...code.matchAll(/\b\w*[cC]lass(?:Name)?\s*(?::|=(?!=))|\bclassList\.\w+\(/g)].map(
    (match) => {
      const from = match.index + match[0].length
      let depth = 0
      let quote = ''
      let at = from
      for (; at < code.length; at++) {
        const char = code[at] ?? ''
        if (quote) {
          if (char === '\\') at++
          else if (char === quote) quote = ''
        } else if (`"'\``.includes(char)) quote = char
        else if ('([{'.includes(char)) depth++
        else if (')]}'.includes(char)) {
          if (!depth--) break
        } else if (!depth && (char === ',' || char === ';')) break
      }
      return code.slice(from, at)
    },
  )
}

/** The strings written in quotes in `code` that could be lists of class names. */
const quotedLists = (code: string): string[] =>
  [...code.matchAll(/(["'])((?:\\.|(?!\1).)*)\1/g)]
    .map((match) => match[2] ?? '')
    .filter((text) => classList.test(text))

/**
 * The class names in the template literals of `code` that hold at least `least` words beside their
 * `${…}` parts, and the starts of the names they build (`match-${word}`).
 */
function templates(code: string, least: number): { names: string[]; starts: string[] } {
  const names: string[] = []
  const starts: string[] = []
  for (const [, template = ''] of code.matchAll(/`((?:\\.|[^`\\])*)`/g)) {
    const parts = template.split(/\$\{[^}]*\}/)
    const words = parts.join(' ').trim().split(/\s+/).filter(Boolean)
    if (words.length < least || !words.every((word) => classList.test(word))) continue
    parts.forEach((part, at) => {
      const found = part.split(/\s+/).filter(Boolean)
      const last = at < parts.length - 1 && part.endsWith('-') ? found.pop() : undefined
      if (last) starts.push(last)
      names.push(...found)
    })
  }
  return { names, starts }
}

/**
 * The class names a source file names, and the starts of the names it builds. What gives an element
 * its classes counts whole. Elsewhere only a string with a hyphen counts, or a template of two
 * words, so a class chosen in a variable is found and a state such as `'playing'` is not taken for
 * the class of that name. A bare word kept in a variable is what this cannot see.
 */
function namedClasses(source: string): { names: string[]; starts: string[] } {
  // Transpiled first: comments go, and JSX text and attributes become ordinary strings.
  const code = new Bun.Transpiler({ loader: 'tsx', autoImportJSX: true }).transformSync(source)
  const given = classExpressions(code)
  // A lone `effect-${id}` outside them is an element's id or a key, not a class.
  const built = [...given.map((expression) => templates(expression, 1)), templates(code, 2)]
  const lists = [
    ...given.flatMap(quotedLists),
    ...quotedLists(code).filter((text) => text.includes('-')),
  ]
  return {
    names: [
      ...lists.flatMap((text) => text.trim().split(/\s+/)),
      ...built.flatMap((template) => template.names),
    ],
    starts: built.flatMap((template) => template.starts),
  }
}

/**
 * The section a class belongs in by where `sources` names it, or undefined when it is shared:
 * named under the folders of two sections or outside `features/`, or named nowhere.
 */
function classHomes(sources: Record<string, string>): (name: string) => string | undefined {
  // The API's hooks draw nothing: a query key that reads like a class is not one.
  const drawing = Object.entries(sources).filter(([path]) => !/^api(\/|\.ts$)/.test(path))
  const files = drawing.map(([path, source]) => {
    const folder = /^features\/([^/]+)\//.exec(path)?.[1]
    const { names, starts } = namedClasses(source)
    return { home: sectionOfFolder[folder ?? ''], names: new Set(names), starts }
  })
  return (name) => {
    const homes = new Set(
      files
        .filter((f) => f.names.has(name) || f.starts.some((start) => name.startsWith(start)))
        .map((f) => f.home),
    )
    return homes.size === 1 ? [...homes][0] : undefined
  }
}

/** The section of the first of a selector's classes that one feature uses, or undefined. */
function featureOf(selector: string, homeOf: ReturnType<typeof classHomes>): string | undefined {
  return [...selector.replace(/:not\([^)]*\)/g, '').matchAll(/\.([a-z][\w-]*)/gi)]
    .map((match) => homeOf(match[1] ?? ''))
    .find((home) => home !== undefined)
}

/**
 * The rules that belong to one feature and stand outside its section, above the sections or in
 * another one, as `section: scope | selector`. A list shared by two features, or with a selector
 * of none, is a shared rule.
 */
function strayFeatureRules(source: string, homeOf: ReturnType<typeof classHomes>): string[] {
  const starts = sectionNames.map((name) => ({ name, at: marker(source, name) }))
  const chunks = [{ name: '', at: 0 }, ...starts.filter((chunk) => chunk.at >= 0)]
  return chunks.flatMap(({ name, at }, index) =>
    ruleKeys(source.slice(at, chunks[index + 1]?.at))
      .filter((key) => {
        const list = key.slice(key.indexOf(' | ') + 3).split(/,(?![^(]*\))/)
        const owners = new Set(list.map((selector) => featureOf(selector, homeOf)))
        const [owner] = owners
        return owners.size === 1 && owner !== undefined && owner !== name
      })
      .map((key) => `${name || 'above the sections'}: ${key}`),
  )
}

describe('the stylesheet’s feature sections', () => {
  it('has one named section per feature at its end, closed by the line that ends them', () => {
    const found = [...css.matchAll(/^\/\* ===== (.+) ===== \*\/$/gm)].map((match) => match[1])
    expect(found).toEqual(sectionNames)
  })

  it('has nothing after the line that ends the sections', () => {
    expect(afterTheSections(css)).toBe('')
    expect(afterTheSections(`${css}\n.new-rule {\n  margin: 0;\n}\n`)).toContain('.new-rule')
  })

  it('has no rule of one feature outside that feature’s section', () => {
    expect(strayFeatureRules(css, classHomes(uiSources()))).toEqual([])
  })

  it('has a section for every folder of features', () => {
    const folders = [...new Set(Object.keys(uiSources()).map((path) => path.split('/')))]
      .filter(([top, , file]) => top === 'features' && file)
      .map(([, folder = '']) => folder)
    for (const folder of folders) {
      expect({ folder, section: sectionNames.includes(sectionOfFolder[folder] ?? '') }).toEqual({
        folder,
        section: true,
      })
    }
  })

  it('knows a class’s feature from the files that name it', () => {
    const homeOf = classHomes({
      'features/images/A.tsx': `
        export const A = ({ on, kind }: { on: boolean; kind: string }) => (
          <div className={on ? 'take-check on' : 'put-line'}>
            <span className={\`chg chg-\${kind}\`} id={\`effect-\${kind}\`}>A table</span>
          </div>
        )`,
      'features/images/b.ts': `export const name = () => ['style-tick'].join(' ') // 'btn'`,
      'features/images/c.tsx': `export const C = () => <p className="tried">{'playing'}</p>`,
      'features/scenes/d.ts': `export const state = 'tried'`,
      'features/music/e.tsx': `export const E = ({ on }: { on: boolean }) => (
          <p className={\`dest\${on ? ' sel' : ''}\`} />
        )`,
      'api/f.ts': `export const key = ['put-line', 'style-off']`,
      'features/music/C.tsx': `export const C = () => <p className="style-off shared-one">btn</p>`,
      'features/effects/D.tsx': `export const D = () => <p className="shared-one">effect-level</p>`,
      'components/E.tsx': `export const E = () => <button className="btn take-check-shell" />`,
    })
    for (const name of ['take-check', 'put-line', 'chg', 'chg-new', 'style-tick']) {
      expect({ name, home: homeOf(name) }).toEqual({ name, home: 'Images' })
    }
    // A bare word is a class only where classes are given: a state of the same name is not one.
    expect(homeOf('tried')).toBe('Images')
    expect(homeOf('playing')).toBeUndefined()
    // A template that gives classes counts with one word; a query key in `api/` draws nothing.
    expect(homeOf('dest')).toBe('Music')
    expect(homeOf('style-off')).toBe('Music')
    expect(homeOf('effect-level')).toBe('Sound effects')
    expect(homeOf('effect-panel')).toBeUndefined()
    for (const name of ['shared-one', 'take-check-shell', 'named-nowhere']) {
      expect({ name, home: homeOf(name) }).toEqual({ name, home: undefined })
    }
  })

  it('knows a stray rule from a shared one', () => {
    const homes: Record<string, string> = { new: 'Images', tune: 'Music' }
    const strays = (above: string, images = '') =>
      strayFeatureRules(
        `${above}\n/* ===== Narration ===== */\n/* ===== Images ===== */\n${images}\n`,
        (name) => homes[name],
      )
    for (const selector of ['.new', '.new td', '.table .new', '.new:hover', '.new, .btn .new']) {
      expect(strays(`${selector} {\n  margin: 0;\n}`)).toHaveLength(1)
    }
    expect(strays('@media (max-width: 1px) {\n  .new {\n    margin: 0;\n  }\n}')).toHaveLength(1)
    for (const selector of ['.btn', '.new td, .tune td', '.new td, .btn', '.btn:not(.new)']) {
      expect(strays(`${selector} {\n  margin: 0;\n}`)).toEqual([])
    }
    expect(strays('', '.new {\n  margin: 0;\n}')).toEqual([])
    expect(strays('', '.tune {\n  margin: 0;\n}')).toEqual(['Images:  | .tune'])
  })

  it('keeps a feature’s rules in its section', () => {
    const homes: Record<string, string[]> = {
      Narration: ['.clean-up', '.clean-ask', '.level'],
      Images: ['.movement', '.spot-bar', '.copy-modal'],
      'Sound effects': ['.effect-level'],
    }
    for (const [name, selectors] of Object.entries(homes)) {
      const from = marker(css, name)
      const to = marker(css, sectionNames[sectionNames.indexOf(name) + 1] ?? '')
      expect(to).toBeGreaterThan(from)
      for (const selector of selectors) {
        const at = css.indexOf(`\n${selector} {`)
        expect({ selector, inSection: at > from && at < to }).toEqual({ selector, inSection: true })
      }
    }
  })

  // A menu behind its face (`.mmenu .menu-face select`) is unseen; Setup's rules come after that one.
  it('greys a model menu without showing the one behind a face', () => {
    expect(ruleKeys(css)).toContain(" | .mmenu > select[aria-disabled='true']")
    expect(ruleKeys(css)).not.toContain(" | .mmenu select[aria-disabled='true']")
  })

  it('draws the dot of the picked way to look like an image in the accent', () => {
    expect(css).toMatch(/\n\.make-like-ways input \{[^}]*accent-color: var\(--accent\);/)
  })
})
