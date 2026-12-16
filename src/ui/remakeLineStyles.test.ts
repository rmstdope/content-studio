import { describe, expect, it } from 'bun:test'
import { readFileSync } from 'node:fs'

const css = readFileSync(new URL('./styles.css', import.meta.url), 'utf8')

// `.btn` alone is aligned to the top and `.btn-primary` to the middle, so in a line whose sentence
// wraps, a plain button (Keep) sat higher than the primary one (Remake) beside it (as-mv5e).
describe('the buttons of the Patches line', () => {
  it('are all centred on it, however many lines the sentence takes', () => {
    expect(css).toMatch(/\n\.remake-line > \.btn \{\s*align-self: center;\s*\}/)
  })
})
