/** A key press as far as the Walk through page cares. */
export interface WalkPress {
  key: string
  /** Cmd, Ctrl or Alt held: the browser's shortcut. */
  modifier: boolean
  target: {
    tagName: string
    isContentEditable?: boolean
    /** The closest ancestor (or itself) matching a selector. */
    closest: (selector: string) => unknown
  }
}

/** What keeps its keys: dialogs, menus and lists. */
const KEEPERS =
  '.modal-back, [role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [role="slider"]'

/**
 * What a key does on the page: Space plays and stops the place's sound, L plays the next line or
 * stops the one playing. Nothing while typing in a field, inside a dialog or menu, and Space on a
 * button or a link, which it activates itself.
 */
export function walkKey({ key, modifier, target }: WalkPress): 'sound' | 'line' | null {
  if (modifier) return null
  const tag = target.tagName.toUpperCase()
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag) || target.isContentEditable) return null
  if (target.closest(KEEPERS)) return null
  if (key === ' ') return tag === 'BUTTON' || tag === 'A' ? null : 'sound'
  if (key === 'l' || key === 'L') return 'line'
  return null
}
