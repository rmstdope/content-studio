import { describe, expect, it } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const css = readFileSync(join(import.meta.dir, 'styles.css'), 'utf8')
const walk = css.slice(css.indexOf('===== Walk through ====='), css.indexOf('===== Setup ====='))
const narrow = walk.slice(walk.indexOf('@container panel'))

/** The declarations of the first rule in `text` whose selector is exactly `selector`. */
function rule(selector: string, text = css): string {
  const at = text.indexOf('\n' + selector + ' {')
  expect(at).toBeGreaterThanOrEqual(0)
  return text.slice(at, text.indexOf('}', at))
}

describe('Walk through’s styles (as-d596)', () => {
  it('greys an icon button that is off', () => {
    expect(rule(".icon-btn[aria-disabled='true']")).toContain('opacity: 0.45')
  })

  it('draws the first ▶ in the accent colour', () => {
    expect(rule('.walk-play .icon-btn.walk-go', walk)).toContain('var(--accent-grad)')
  })

  it('draws the row as a bordered panel of five cells', () => {
    const row = rule('.walk-row', walk)
    expect(row).toContain('border: 1px solid var(--line)')
    expect(row).toMatch(/grid-template-columns: auto( minmax\(0, [\d.]+fr\)){4};/)
  })

  it('narrow: Picture and Music share a line; ▶, Scene and the line take their own', () => {
    expect(narrow).toContain('grid-template-columns: minmax(0, 1fr) minmax(0, 1fr)')
    expect(narrow).toMatch(/\.walk-play,\s*\.walk-scene,\s*\.walk-line \{\s*grid-column: 1 \/ -1/)
    expect(narrow).not.toMatch(/\.walk-(picture|music)\b/)
  })
})
