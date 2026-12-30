import { createLineChecking, type LineChecking } from '../src/services/lineChecking'

/** A Linux PC's card for tests: there until `lose()`, back after `find()`. */
export function pcCard(): LineChecking & { lose(): void; find(): void } {
  let there = true
  const checking = createLineChecking(async () =>
    there ? [{ name: 'GeForce RTX 5060 Ti', memoryMiB: 16311 }] : [],
  )
  return {
    ...checking,
    lose: () => void (there = false),
    find: () => void (there = true),
  }
}
