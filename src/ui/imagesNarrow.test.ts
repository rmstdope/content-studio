import { describe, expect, it } from 'bun:test'
import { readFileSync } from 'node:fs'
import { PATCH_LIST_GAP, PATCH_LIST_WIDTH, WINDOW_SHARE } from './imageJobs'

const css = readFileSync(new URL('./styles.css', import.meta.url), 'utf8')

/** The body of the first rule for `selector` in `from`, or nothing when there is none. */
const rule = (selector: string, from = css) => {
  const at = from.indexOf(`${selector} {`)
  return at < 0 ? '' : from.slice(at, from.indexOf('}', at))
}

describe('the images list in a narrow window', () => {
  it('drops the table’s minimum width, or each card is wider than the window and its status is off the edge', () => {
    const narrow = css.slice(css.indexOf('@container panel (max-width: 700px) {\n  .images-cmp'))
    const block = narrow.slice(0, narrow.indexOf('\n}\n'))
    // The minimum width is dropped by the shared stack-table rule, which the table opts into.
    expect(css).toMatch(
      /\.stack-table,\n\s*\.stack-table tbody[^{]*\{\n\s*display: block;\n\s*min-width: 0;/,
    )
    expect(block).toContain('minmax(0, 1fr) auto')
  })
})

describe('the two sides of an image’s takes', () => {
  it('always sit side by side, each half the width, however narrow the window', () => {
    expect(rule('.image-stage')).toMatch(/grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\)/)
    const narrow = css.slice(css.indexOf('@container panel (max-width: 1000px) {\n  .image-band'))
    expect(narrow.slice(0, narrow.indexOf('\n}\n'))).not.toContain('.image-stage')
  })
})

describe('the two heading lines of the stage', () => {
  it('share one row, so a heading that wraps in one half moves both pictures down together', () => {
    expect(rule('.image-stage')).toMatch(/grid-template-rows:\s*auto auto auto/)
    const side = rule('.image-side')
    expect(side).toMatch(/display:\s*grid/)
    expect(side).toMatch(/grid-row:\s*span 3/)
    expect(side).toMatch(/grid-template-rows:\s*subgrid/)
    // A side that is one panel (a question being asked, the lock unreadable) spans both rows, or it
    // would fill the heading row and push the other side's picture far down.
    // What stands under a picture (the game's file name, a note) is one block in the third row, so
    // it is read beneath the picture and not drawn over it.
    expect(rule('.image-notes')).toMatch(/grid-row:\s*3/)
    expect(rule('.image-side > :only-child')).toMatch(/grid-row:\s*1 \/ span 3/)
  })
})

describe('the pictures on the stage', () => {
  it('are centred in their halves and drawn smooth', () => {
    expect(css).toMatch(
      /\.image-stage \.image-take-picture,\s*\.image-stage \.image-take-empty \{[^}]*margin-inline:\s*auto/,
    )
    expect(rule('.look-side')).toMatch(/align-items:\s*center/)
    expect(rule('.image-stage .image-take-picture')).toMatch(/image-rendering:\s*auto/)
  })
})

describe('an image’s workbench', () => {
  it('is a column: the band, a Make takes box of 360 px beside Prompt, the stage, the strip', () => {
    expect(rule('.image-workbench')).toMatch(/flex-direction:\s*column/)
    expect(rule('.image-band')).toMatch(/grid-template-columns:\s*minmax\(0, 1fr\) 360px/)
    // The page scrolls for the pictures: the frame takes no height of the window's.
    expect(rule('.image-workbench')).not.toMatch(/height/)
    expect(rule('.image-stage-panel')).not.toMatch(/overflow/)
    expect(rule('.image-thumbs')).toMatch(/overflow-x:\s*auto/)
  })

  it('puts Prompt above Make takes in a narrow window', () => {
    const narrow = css.slice(css.indexOf('@container panel (max-width: 1000px) {\n  .image-band'))
    const block = narrow.slice(0, narrow.indexOf('\n}\n'))
    expect(rule('.image-band', block)).toMatch(/grid-template-columns:\s*minmax\(0, 1fr\)/)
  })
})

describe('the Patches workbench frame (as-uucl.3)', () => {
  it('stands the band, the picture and the takes one above the other, as wide as the panel', () => {
    expect(rule('.patch-bench')).toMatch(/flex-direction:\s*column/)
    expect(rule('.patch-band')).toMatch(/grid-template-columns:\s*minmax\(0, 1fr\) auto/)
  })

  it('gives the picture’s box no height of its own and no measured frame', () => {
    expect(rule('.patch-picture')).not.toMatch(/cqh|height:|width:/)
    expect(css).not.toMatch(/\.patch-bench[^{]*\{[^}]*--fill-height/)
  })

  it('pushes Patch off, Drop and Choose to the right end of the take’s row', () => {
    expect(rule('.patch-row .patch-controls')).toMatch(/margin-left:\s*auto/)
  })
})

describe('the Patches tab in a narrow window', () => {
  it('puts the stage’s words and tools one above the other', () => {
    const narrow = css.slice(css.indexOf('@container panel (max-width: 700px) {\n  .patch-band {'))
    const block = narrow.slice(0, narrow.indexOf('\n}\n'))
    // The list is moved by the panel itself, which knows the room the picture needs (as-fuaz).
    expect(block).not.toMatch(/\.patches-lefty/)
    expect(block).toMatch(/\.patch-band/)
    expect(block).toMatch(/grid-template-columns:\s*1fr/)
  })

  it('wraps the chips, and lets the list scroll inside itself', () => {
    expect(rule('.patches-chips')).toMatch(/flex-wrap:\s*wrap/)
    expect(rule('.patches-list')).toMatch(/overflow-y:\s*auto/)
  })
})

describe('the Patches picture’s width (as-fuaz)', () => {
  it('takes none of it for the open patch: its box has no padding at the sides', () => {
    expect(rule('.game-patch-body')).toMatch(/padding:\s*0 0 14px;/)
  })

  it('judges the list’s room with the figures the stylesheet lays it out with', () => {
    expect(rule('.patches-lefty')).toContain(
      `grid-template-columns: ${PATCH_LIST_WIDTH}px minmax(0, 1fr);`,
    )
    expect(rule('.patches-lefty')).toContain(`gap: ${PATCH_LIST_GAP}px;`)
    expect(rule('.whole-in-view')).toContain(`${WINDOW_SHARE * 100}dvh`)
  })
})

describe('the named areas bar and picture (as-uucl.4)', () => {
  it('pins the bar at the window’s top on an opaque panel colour', () => {
    const bar = rule('.named-areas-bar')
    expect(bar).toMatch(/position:\s*sticky/)
    expect(bar).toMatch(/top:\s*0;/)
    expect(bar).toMatch(/background:\s*var\(--panel\)/)
  })

  it('wraps the row of areas and never scrolls it', () => {
    expect(rule('.named-area-list')).toMatch(/flex-wrap:\s*wrap/)
    expect(rule('.named-area-list')).not.toMatch(/overflow/)
  })

  it('puts the chosen area’s buttons at the row’s end', () => {
    expect(rule('.named-area-actions')).toMatch(/margin-left:\s*auto/)
  })

  it('has no column, no stacked layout and no measured frame for the picture', () => {
    expect(css).not.toMatch(/named-areas-(body|side)/)
    expect(css).not.toMatch(/fit-shape|fit-picture|--fill-height/)
    expect(rule('.named-areas-picture')).not.toMatch(/vh|cqh|height:/)
  })
})

describe('the patch list beside a portrait image (as-sgou)', () => {
  it('makes each patch a box as wide as the list, whatever its name', () => {
    expect(rule('.patch-pick-row')).toMatch(/width:\s*100%/)
    expect(rule('.patch-pick-row')).toMatch(/box-sizing:\s*border-box/)
  })
})

describe('fitting a picture to the window (as-5wln)', () => {
  it('has one width rule for every picture marked on, taking a pinned bar off the window’s height (as-5068)', () => {
    const rules = css.replace(/\/\*[\s\S]*?\*\//g, '')
    expect(rules.match(/var\(--picture-ratio/g)).toHaveLength(1)
    expect(rules.match(/92d?vh/g)).toHaveLength(1)
    expect(rule('.whole-in-view')).toMatch(
      /width:\s*min\(100%, calc\(\(92dvh - var\(--bar-height, 0px\)\) \* var\(--picture-ratio, 1\)\)\);/,
    )
  })

  it('names no pixels of what else is on the page: no image rule subtracts a length from the window’s height', () => {
    // Every rule but the Scenes list's, which is no picture.
    const images = css.replace(/\.scene-list \{[^}]*\}/, '')
    expect(images).not.toMatch(/100d?vh\s*-\s*\d+px/)
  })
})

describe('the Fine-tune tab’s layout (as-uucl.2)', () => {
  it('is a column of the band, the bar, the picture and the strip, with no fitted frame', () => {
    expect(rule('.fine-job')).toMatch(/flex-direction:\s*column/)
    expect(css).not.toMatch(/\.fine-job\s*\{[^}]*--fill-height/)
    expect(rule('.fine-picture')).toMatch(/margin-inline:\s*auto/)
  })

  it('lays the history over the picture, about twelve lines tall, scrolling', () => {
    const pop = rule('.history-popover')
    expect(pop).toMatch(/position:\s*absolute/)
    expect(pop).toMatch(/max-height:\s*calc\(12 \* 1\.6em/)
    expect(pop).toMatch(/overflow-y:\s*auto/)
  })

  it('puts the words box across the full width in a narrow panel', () => {
    const narrow = css.slice(css.indexOf('@container panel (max-width: 820px) {\n  .fine-words'))
    expect(rule('.fine-words', narrow.slice(0, narrow.indexOf('\n}\n')))).toMatch(
      /flex-basis:\s*100%/,
    )
  })
})

describe('the copy window in a narrow window', () => {
  it('has a 16 px gutter, a grid of cells at least 130 px wide, and a body that scrolls between a fixed header and footer', () => {
    expect(css).toMatch(/\.modal-back:has\(\.copy-modal\) \{\s*padding: 16px;/)
    expect(rule('.copy-grid')).toContain('minmax(130px, 1fr)')
    expect(rule('.modal-list')).toContain('overflow-y: auto')
    expect(rule('.modal')).toContain('max-height: 100%')
    expect(rule('.copy-body')).toContain('flex: 1 1 auto')
  })

  it('draws the picked cell outline inside the cell, so the scrolling body never clips it', () => {
    expect(css).toMatch(/\.copy-cell\.sel \{[^}]*outline-offset: -2px/)
  })

  it('keeps "No model, nothing spent" on one line, beside the button when it fits', () => {
    expect(rule('.takes-copy')).toContain('flex-wrap: wrap')
    expect(rule('.takes-copy-hint')).toContain('white-space: nowrap')
  })

  it('gives a reason a basis of 14em, so it wraps across the row under the button rather than into a narrow column', () => {
    expect(rule('.takes-copy-why')).toMatch(/flex:\s*1 1 14em/)
  })
})

describe('the empty box in a side of the stage', () => {
  it('keeps the height of its shape, or a taller row beside it widens it out of its half', () => {
    expect(rule('.image-side > .image-take-empty')).toMatch(/align-self:\s*start/)
  })
})
