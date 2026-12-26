import { describe, expect, it } from 'bun:test'
import { readFileSync } from 'node:fs'

const css = readFileSync(new URL('./styles.css', import.meta.url), 'utf8')

/** The declarations of the first rule whose selector is exactly `selector`, outside any media query. */
function rule(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(?:^|\\n)${escaped} \\{([^}]*)\\}`).exec(css)?.[1] ?? ''
}

/** The first length, in px, of `property` in `selector`'s rule. */
function px(selector: string, property: string): number {
  const found = new RegExp(`(?:^|[\\s;])${property}:\\s*(-?[\\d.]+)(?:px)?`).exec(rule(selector))
  return Number(found?.[1] ?? Number.NaN)
}

// The compared take has an accent border, so a focus ring outside it was a second line, and the
// scrolling strip cut it off at its edges (as-ny8d).
describe('the focus ring of a take in Make’s strip', () => {
  const focused = '.image-thumb:focus-visible'

  it('lies over the take’s border, so the compared take has one ring', () => {
    // As far in as the ring is wide: no gap to the border, and nothing outside it.
    expect(px(focused, 'outline-offset')).toBe(-px(':focus-visible', 'outline'))
    expect(rule(':focus-visible')).toContain('var(--accent)')
  })

  it('stays, so a take reached with Tab shows that it has focus', () => {
    expect(rule(focused)).not.toMatch(/outline(-style|-width)?:/)
  })
})
