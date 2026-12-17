import { describe, expect, it } from 'bun:test'
import { readFileSync } from 'node:fs'

const css = readFileSync(new URL('./styles.css', import.meta.url), 'utf8')

/** The block of the query that stacks a notice's buttons under its text. */
const from = css.slice(css.indexOf('@container panel (max-width: 720px) {\n  .notice {'))
const narrow = from.slice(0, from.indexOf('\n}\n'))

// The narrow panel's column rule for notices also put the ring alone above the words (as-bypv).
describe('the line saying a fine-tune is being put in', () => {
  it('keeps the ring beside the words in a narrow panel', () => {
    expect(narrow).toMatch(
      /\n {2}\.put-line-working \{\s*flex-direction: row;\s*align-items: center;\s*\}/,
    )
    // It comes after the rule it overrides, at the same specificity.
    expect(narrow.indexOf('.put-line-working')).toBeGreaterThan(narrow.indexOf('.notice {'))
  })

  it('wraps the words there, never dropping them under the ring', () => {
    expect(css).toMatch(/\n\.put-line-working \{[^}]*flex-wrap: nowrap;/)
    expect(css).toMatch(/\n\.put-line-working \.notice-text \{\s*min-width: 0;\s*\}/)
    // Both override the shared `.put-line` rules, so they come after them.
    expect(css.indexOf('\n.put-line-working {')).toBeGreaterThan(
      css.indexOf('\n.put-line .notice-text {'),
    )
  })

  it('leaves the red line stacking Close under its text', () => {
    expect(narrow).not.toContain('.notice-err')
    expect(narrow).toMatch(/\.notice \{\s*flex-direction: column;/)
  })
})
