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
  'Setup',
  'Settings',
  'End of the sections',
]

/** What `source` holds after the line that ends the sections, white space aside. */
function afterTheSections(source: string): string {
  const end = '/* ===== End of the sections ===== */'
  const at = source.indexOf(end)
  return at < 0 ? source : source.slice(at + end.length).trim()
}

/**
 * The class prefixes that name one feature, by the section its rules go in. A class is a prefix's
 * when it is the word itself or starts with it and a hyphen.
 */
const featurePrefixes: Record<string, string[]> = {
  Music: ['music'],
  Images: [
    'image',
    'images',
    'patch',
    'patches',
    'named-area',
    'named-areas',
    'game-patch',
    'game-patches',
    'job-tab',
    'job-tabs',
    'fine',
    'history',
  ],
  'Sound effects': ['effect', 'effects'],
  Scenes: ['scene', 'scenes'],
  'Walk through': ['walk'],
  Setup: ['setup'],
  Settings: ['setting', 'settings'],
}

/** Classes that carry one feature's prefix but that several features draw with. */
const sharedClasses = new Set([
  'music-play',
  'music-stop',
  'music-notice',
  'music-example',
  'music-orphans',
  'music-orphan-action',
  'music-id',
  'music-track-link',
  'music-subnav',
  'scene-level',
  'setup-problems',
  'setup-fix',
])

/** The feature whose prefix a selector carries in one of its classes, or undefined. */
function featureOf(selector: string): string | undefined {
  const classes = [...selector.replace(/:not\([^)]*\)/g, '').matchAll(/\.([a-z][\w-]*)/gi)]
    .map((match) => match[1] ?? '')
    .filter((name) => !sharedClasses.has(name))
  return Object.keys(featurePrefixes).find((section) =>
    classes.some((name) =>
      featurePrefixes[section]?.some((word) => name === word || name.startsWith(`${word}-`)),
    ),
  )
}

/**
 * The rules above the sections that belong to one feature by their prefix, as `scope | selector`
 * keys. A list shared by two features, or with a selector of none, is a shared rule.
 */
function strayFeatureRules(source: string): string[] {
  const above = source.slice(0, marker(source, sectionNames[0] ?? ''))
  return ruleKeys(above).filter((key) => {
    const list = key.slice(key.indexOf(' | ') + 3).split(/,(?![^(]*\))/)
    const owners = new Set(list.map(featureOf))
    return owners.size === 1 && !owners.has(undefined)
  })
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

  it('has no rule of one feature’s prefix above the sections', () => {
    expect(strayFeatureRules(css)).toEqual([])
  })

  it('knows one feature’s prefix from a shared rule', () => {
    const above = (rules: string) => strayFeatureRules(`${rules}\n/* ===== Narration ===== */\n`)
    for (const selector of [
      '.image-new',
      '.images-new td',
      '.table .patch-new',
      '.music-new:hover',
      '.effects-new, .effect-other',
      '.scenes-new',
      '.setup-new',
    ]) {
      expect(above(`${selector} {\n  margin: 0;\n}`)).toHaveLength(1)
    }
    expect(above('@media (max-width: 1px) {\n  .image-new {\n    margin: 0;\n  }\n}')).toHaveLength(
      1,
    )
    for (const selector of [
      '.imagery',
      '.btn',
      '.music-play',
      '.effects-new td, .music-new td',
      '.effects-new td, .btn',
      '.btn:not(.image-new)',
    ]) {
      expect(above(`${selector} {\n  margin: 0;\n}`)).toEqual([])
    }
  })

  it('keeps a feature’s rules in its section', () => {
    const homes: Record<string, string[]> = {
      Narration: ['.clean-up', '.clean-ask', '.level'],
      Images: ['.movement', '.spot-bar', '.copy-modal'],
      'Sound effects': ['.effect-level', '.wave i.over'],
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
})
