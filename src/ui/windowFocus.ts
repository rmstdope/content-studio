/** What counts as coming back to the window, which a box about a failed read promises (as-5ior). */
import { focusManager } from '@tanstack/react-query'

/**
 * Counts the window getting focus as coming back, beside the tab becoming visible: a window
 * brought forward that was never hidden, from the terminal say, is then read again too.
 */
export function countWindowFocus(): void {
  focusManager.setEventListener((onFocus) => {
    const listener = () => onFocus()
    window.addEventListener('visibilitychange', listener)
    window.addEventListener('focus', listener)
    return () => {
      window.removeEventListener('visibilitychange', listener)
      window.removeEventListener('focus', listener)
    }
  })
}

/** `refetchOnWindowFocus` for a read that is not asked again there unless it failed. */
export function refetchIfFailed(query: { state: { status: string } }): 'always' | false {
  return query.state.status === 'error' ? 'always' : false
}
