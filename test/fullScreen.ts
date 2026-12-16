/**
 * The browser's full screen for a component test, which the test's DOM has not: an element that
 * asks gets it, `exitFullscreen` and `leaveByEsc` give it up, and each tells the page.
 */
export function fakeFullScreen(): {
  /** The element in full screen, or null. */
  element(): Element | null
  /** Leaves as the browser's own Esc does: the page only hears that full screen changed. */
  leaveByEsc(): Promise<void>
  /** Makes the next requests fail, as a browser that refuses full screen. */
  refuse(): void
  /** Makes `exitFullscreen` fail, as when the browser is leaving already. */
  refuseExit(): void
  /** Takes the stubs away again. */
  restore(): void
} {
  let current: Element | null = null
  let refused = false
  let exitRefused = false
  const change = () => document.dispatchEvent(new Event('fullscreenchange'))
  const doc = document as unknown as { exitFullscreen?: () => Promise<void> }
  const proto = HTMLElement.prototype as unknown as { requestFullscreen?: () => Promise<void> }
  Object.defineProperty(document, 'fullscreenElement', { get: () => current, configurable: true })
  doc.exitFullscreen = async () => {
    if (exitRefused) throw new TypeError('Document not active')
    current = null
    change()
  }
  proto.requestFullscreen = async function (this: Element) {
    if (refused) throw new TypeError('Permissions check failed')
    current = this
    change()
  }
  return {
    element: () => current,
    async leaveByEsc() {
      const { act } = await import('react')
      current = null
      await act(async () => void change())
    },
    refuse: () => {
      refused = true
    },
    refuseExit: () => {
      exitRefused = true
    },
    restore() {
      current = null
      delete proto.requestFullscreen
      delete doc.exitFullscreen
      delete (document as unknown as { fullscreenElement?: Element }).fullscreenElement
    },
  }
}
