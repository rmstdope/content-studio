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

const marked = ".mark-card[data-marked='true']"
const focused = '.mark-card:focus-visible,\n.mark-card:has(> :focus-visible)'

// One mark for "this is the one you're on", written once: it was written strip by strip, and each
// ring defect was fixed strip by strip (as-u870).
describe('the mark of the card you are on', () => {
  it('is the card’s own border and a tint, with nothing drawn outside it', () => {
    expect(rule(marked)).toContain('border-color: var(--accent);')
    expect(rule(marked)).toContain('background: var(--accent-soft-bg);')
    expect(rule(marked)).not.toContain('outline')
    for (const card of ['.image-thumb', '.patch-thumb', '.patch-pick'])
      expect(rule(card)).toContain('border: 1px solid')
  })

  it('keeps the “new” chip a pill, though the tint is its own colour', () => {
    expect(rule(`${marked} .chip-new`)).toContain(
      'box-shadow: inset 0 0 0 1px var(--accent-soft-line);',
    )
  })

  it('has one ring for the keyboard, laid inside the card’s edge', () => {
    // As far in as the ring is wide, so a strip that scrolls cuts none of it off.
    expect(rule(focused)).toContain('outline: 2px solid var(--accent);')
    expect(px(focused, 'outline-offset')).toBe(-px(focused, 'outline'))
  })

  it('is drawn by no strip for itself', () => {
    const own =
      /\.(image-thumb|patch-thumb|patch-pick|fine-card)[\w-]*(\[aria-|\[data-|:focus|:has)/
    expect(css.split('\n').filter((line) => own.test(line))).toEqual([])
  })

  it('rings a Fine-tune card, not the button inside it', () => {
    expect(rule('.fine-card-pick')).toContain('all: unset;')
  })

  it('brings a focused Fine-tune card wholly into view, not only the button inside it', () => {
    // The button sits inside the card's padding and border.
    const inset = px('.patch-thumb', 'padding') + px('.patch-thumb', 'border')
    expect(px('.fine-card-pick', 'scroll-margin')).toBe(inset)
  })

  it('needs no room round the cards of the strip that scrolls', () => {
    expect(rule('.patch-thumbs')).not.toMatch(/(^|\s)(margin|padding|scroll-padding):/)
    expect(px('.patch-thumbs', 'max-height')).toBe(360)
  })
})
