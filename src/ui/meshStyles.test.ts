import { describe, expect, it } from 'bun:test'
import { readFileSync } from 'node:fs'

const read = (file: string) => readFileSync(new URL(file, import.meta.url), 'utf8')
const css = read('./styles.css')

/** The declarations of the first rule whose selector is exactly `selector`, in a query or not. */
function rule(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(?:^|\\n)\\s*${escaped} \\{([^}]*)\\}`).exec(css)?.[1] ?? ''
}

// The Meshes pages look as they were drawn (as-05ky, docs/ui/as-hbbz.6-*.html).
describe('the Meshes pages’ look', () => {
  it('draws the progress bar in the studio’s orange, not the browser’s own', () => {
    expect(rule('.mesh-bar')).toContain('appearance: none;')
    expect(rule('.mesh-bar')).toContain('border: 0;')
    expect(rule('.mesh-bar::-webkit-progress-bar')).toContain('background: var(--chip);')
    expect(rule('.mesh-bar::-webkit-progress-value')).toContain('background: var(--accent);')
    expect(rule('.mesh-bar::-moz-progress-bar')).toContain('background: var(--accent);')
  })

  it('draws every number-of-takes menu as a button', () => {
    for (const file of ['MeshPieces', 'LikePanel', 'ChangePicture'])
      expect(read(`./features/meshes/${file}.tsx`)).toMatch(
        /<select\s+className="btn mesh-count"\s+aria-label=/,
      )
    expect(rule('.mesh-count')).toContain('appearance: none;')
    // The ▾, said for the hover too.
    expect(css).toMatch(
      /\n\.btn\.mesh-count:hover:not\(\[aria-disabled='true'\]\),\n\.mesh-count \{\s+background-image:/,
    )
  })

  it('gives the side panel room for the menu beside Make, as drawn', () => {
    expect(rule('.mesh-cols')).toContain('grid-template-columns: minmax(0, 1fr) 280px;')
    expect(rule('.mesh-side')).toContain('padding: 14px;')
  })

  it('draws a take that could not be made red', () => {
    expect(rule('.mesh-failed')).toContain('background: var(--danger-bg);')
    expect(rule('.mesh-failed')).toContain('color: var(--danger-ink);')
    expect(rule('.mesh-part-failed')).toContain('color: var(--danger-ink);')
    expect(rule('.mesh-thumb-bad')).toContain('border-color: var(--danger-line);')
    // Red also while it is the one looked at.
    expect(css.indexOf('\n.mesh-thumb-bad {')).toBeGreaterThan(
      css.indexOf('\n.mesh-thumb-looked {'),
    )
  })

  it('keeps a mesh’s lines close together in the narrow list', () => {
    expect(rule('.mesh-table td')).toContain('padding: 1px 12px;')
    expect(rule('.mesh-table tr')).toContain('padding: 6px 0;')
    // In a narrow panel only, so the wide table keeps its own spacing.
    const section = css.slice(css.indexOf('/* ===== Meshes ===== */'))
    const narrow = section.slice(section.indexOf('@container panel (max-width: 700px)'))
    expect(narrow.slice(0, narrow.indexOf('\n}\n'))).toContain('.mesh-table td')
  })

  it('leaves the gap of its other notices under a box of problems (as-dh4h)', () => {
    expect(rule('.mesh-notice,\n.mesh-notice-bad')).toContain('margin-bottom: 10px;')
    expect(rule('.mesh-stage > .problems')).toContain('margin-bottom: 10px;')
  })
})
