import { describe, expect, it } from 'bun:test'
import { readFileSync } from 'node:fs'

const css = readFileSync(new URL('./styles.css', import.meta.url), 'utf8')

describe('why a take could not be deleted (as-je02)', () => {
  const at = css.indexOf('\n.drop-failed {')
  const rule = css.slice(at, css.indexOf('}', at))

  it('stays at the foot of the window while the strip it stands under is below it', () => {
    expect(at).toBeGreaterThanOrEqual(0)
    expect(rule).toContain('position: sticky')
    expect(rule).toMatch(/\n {2}bottom: \d+px;/)
  })

  it('breaks a long path rather than run out of its box', () => {
    expect(rule).toContain('overflow-wrap: anywhere')
  })

  it('has a ground of its own, to be read over what it lies on', () => {
    expect(rule).toContain('background: var(--panel)')
  })
})
