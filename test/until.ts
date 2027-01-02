/**
 * Waits in a component test until `check` passes (no longer throws), letting the page draw between
 * the tries, so a slow machine cannot make a test look too early as a fixed wait can. After
 * `timeout` the check's own error is thrown: by default later than `bun test`'s limit for a test
 * and sooner than the 20 s of `bun run test`.
 */
export async function until(check: () => void, timeout = 15_000): Promise<void> {
  // Imported here, so that loading this helper never loads React before a test file's DOM is there.
  const { act } = await import('react')
  const deadline = Date.now() + timeout
  for (;;) {
    try {
      return check()
    } catch (error) {
      if (Date.now() >= deadline) throw error
    }
    await act(async () => await new Promise((r) => setTimeout(r, 1)))
  }
}
