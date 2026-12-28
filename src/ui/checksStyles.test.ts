import { describe, expect, it } from 'bun:test'
import { readFileSync } from 'node:fs'

const css = readFileSync(new URL('./styles.css', import.meta.url), 'utf8')

/** The declarations of the first rule whose selector list is exactly `selector`. */
function rule(source: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(?:^|\\n)${escaped} \\{([^}]*)\\}`).exec(source)?.[1] ?? ''
}

describe('the checks under a line (as-fpko)', () => {
  it('keeps a sentence and its numbers, and the compared words, as running text, not flex items', () => {
    expect(rule(css, '.check-row dd')).not.toContain('display')
  })

  it('shows a failing take value in the weak colour over the table number colour', () => {
    expect(rule(css, '.take-weak,\n.table .num.take-weak')).toContain('var(--status-weak)')
  })

  it('puts what could not be read on its own line, apart from the sentence before it (as-wcdn)', () => {
    expect(rule(css, '.check-row .read-failed-line')).toContain('display: block;')
  })
})
