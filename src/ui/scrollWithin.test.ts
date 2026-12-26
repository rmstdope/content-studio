import { describe, expect, it } from 'bun:test'
import { keepTakeInView, scrollWithin } from './scrollWithin'

const at = (left: number, right: number, top = 0, bottom = 10) => ({
  getBoundingClientRect: () => ({ left, right, top, bottom }),
})
const box = () => ({ ...at(0, 300, 0, 100), scrollLeft: 50, scrollTop: 20 })

describe('scrolling one box to an item inside it', () => {
  it('leaves the box alone when the item is in view', () => {
    const b = box()
    scrollWithin(at(10, 150), b)
    expect([b.scrollLeft, b.scrollTop]).toEqual([50, 20])
  })

  it('scrolls back to an item cut off at the start, and on to one cut off at the end', () => {
    const b = box()
    scrollWithin(at(-30, 110), b)
    expect(b.scrollLeft).toBe(20)
    scrollWithin(at(250, 390), b)
    expect(b.scrollLeft).toBe(110)
  })

  it('scrolls down and up in a grid', () => {
    const b = box()
    scrollWithin(at(0, 100, 80, 140), b)
    expect(b.scrollTop).toBe(60)
    scrollWithin(at(0, 100, -15, 45), b)
    expect(b.scrollTop).toBe(45)
  })

  it('lines up the start of an item wider than the box', () => {
    const b = box()
    scrollWithin(at(40, 500), b)
    expect(b.scrollLeft).toBe(90)
  })

  it('does nothing without an item or a box', () => {
    const b = box()
    scrollWithin(undefined, b)
    scrollWithin(at(-30, 110), null)
    expect(b.scrollLeft).toBe(50)
  })
})

// Flush with the strip's edge, a card loses the ring drawn round it (as-8jfz).
describe('keeping a take in view with its ring whole', () => {
  /** A card from 4 to 104 across and `top` to `bottom`, in a strip 100 high, scrolled to 200. */
  function strip(top: number, bottom: number) {
    const box = { ...at(0, 108, 0, 100), scrollLeft: 0, scrollTop: 200 }
    const card = at(4, 104, top, bottom)
    // What is pressed: the card itself, or the Fine-tune button inside it, shorter than the card.
    const pressed = {
      ...at(10, 98, top + 6, bottom - 30),
      closest: (selector: string) =>
        selector === '.patch-thumb' ? card : selector === '.patch-thumbs' ? box : null,
    }
    return { box, pressed: pressed as unknown as Element }
  }

  it('leaves room below a card stepped down to', () => {
    const { box, pressed } = strip(90, 150)
    keepTakeInView(pressed)
    expect(box.scrollTop).toBe(254)
  })

  it('leaves room above a card stepped up to', () => {
    const { box, pressed } = strip(-50, 10)
    keepTakeInView(pressed)
    expect(box.scrollTop).toBe(146)
  })

  it('does nothing without a card', () => {
    expect(() => keepTakeInView(undefined)).not.toThrow()
  })
})
