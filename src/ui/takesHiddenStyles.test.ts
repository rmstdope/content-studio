import { describe, expect, it } from 'bun:test'
import { readFileSync } from 'node:fs'

const css = readFileSync(new URL('./styles.css', import.meta.url), 'utf8')

/** The declarations of the first rule whose selector is exactly `selector`, outside any media query. */
function rule(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(?:^|\\n)${escaped} \\{([^}]*)\\}`).exec(css)?.[1] ?? ''
}

describe('the line about takes not shown', () => {
  it('is faint', () => {
    expect(rule('.takes-hidden')).toContain('color: var(--faint)')
  })

  it('is small', () => {
    expect(rule('.takes-hidden')).toContain('font-size: 12px')
  })

  it('gives its link the same size', () => {
    expect(rule('.takes-hidden .patch-back')).toContain('font-size: inherit')
  })
})
