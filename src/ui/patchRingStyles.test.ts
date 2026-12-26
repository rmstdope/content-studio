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

// The take strip scrolls, so it clips whatever a card draws outside itself: the ring round the
// selected take showed only on the right (as-8jfz). The strip keeps room for it inside its own box.
describe('the ring round a take is whole inside the scrolling strip of takes', () => {
  /** How far outside its box an outline reaches. */
  const reach = (selector: string) => px(selector, 'outline') + px(selector, 'outline-offset')
  const rings = [
    ".patch-thumb[aria-pressed='true']",
    ".fine-card[data-looking='true']",
    '.fine-card:has(.fine-card-pick:focus-visible)',
    ':focus-visible',
  ]

  it('leaves room on every side for the selected and the focused ring', () => {
    for (const ring of rings)
      expect(px('.patch-thumbs', 'padding')).toBeGreaterThanOrEqual(reach(ring))
  })

  it('takes that room back, so the cards stay where they were', () => {
    const room = px('.patch-thumbs', 'padding')
    expect(px('.patch-thumbs', 'margin')).toBe(-room)
  })

  it('brings a focused Fine-tune card wholly into view, not only the button inside it', () => {
    // The button sits inside the card's padding and border.
    const inset = px('.patch-thumb', 'padding') + px('.patch-thumb', 'border')
    expect(px('.fine-card-pick', 'scroll-margin')).toBe(inset)
  })

  it('keeps the same room when the browser scrolls a focused card into view', () => {
    expect(px('.patch-thumbs', 'scroll-padding')).toBe(px('.patch-thumbs', 'padding'))
  })
})

// A Fine-tune card is a button inside a card: the selected ring is round the card, so a focus ring
// round the button was a second one inside it (as-pwrf).
describe('a focused Fine-tune card has one ring', () => {
  it('draws the focus ring round the card, where the selected ring is, not round its button', () => {
    expect(rule('.fine-card-pick')).toContain('all: unset;')
    expect(rule('.fine-card-pick:focus-visible')).toBe('')
    const focused = rule('.fine-card:has(.fine-card-pick:focus-visible)')
    expect(focused).toContain('outline: 2px solid var(--accent);')
    expect(focused).toContain('outline-offset: 2px;')
  })
})
