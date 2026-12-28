import { describe, expect, it } from 'bun:test'
import { readFileSync } from 'node:fs'

const css = readFileSync(new URL('./styles.css', import.meta.url), 'utf8')

/** The declarations of the first rule whose selector is exactly `selector`, outside any media query. */
function rule(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(?:^|\\n)${escaped} \\{([^}]*)\\}`).exec(css)?.[1] ?? ''
}

describe('a long image title beside a take (as-egps)', () => {
  it('leaves Take N on one line in the card of the row of takes', () => {
    expect(rule('.image-thumb-label .grow')).toContain('white-space: nowrap')
  })

  it('breaks a very long word inside that card rather than running out of it', () => {
    expect(rule('.image-thumb-label')).toContain('overflow-wrap: anywhere')
  })

  it('is shown whole on its card in the window that picks an image', () => {
    const title = rule('.copy-title')
    expect(title).not.toContain('line-clamp')
    expect(title).not.toContain('overflow: hidden')
    expect(title).toContain('overflow-wrap: anywhere')
  })
})
