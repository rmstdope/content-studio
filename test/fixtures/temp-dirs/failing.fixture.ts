import { expect, test } from 'bun:test'

// Run by test/tempDirs.test.ts only: a run that fails.
test('fails', () => expect(1).toBe(2))
