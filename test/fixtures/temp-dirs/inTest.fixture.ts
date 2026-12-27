import { expect, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { tempRepo } from '../../helpers'

// Run by test/tempDirs.test.ts only: a folder made inside a test.
test('has its folder', () => expect(existsSync(tempRepo({ 'a.txt': 'a' }))).toBe(true))
