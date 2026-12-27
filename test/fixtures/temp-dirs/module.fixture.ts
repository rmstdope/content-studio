import { expect, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { tempRepo } from '../../helpers'

// Run by test/tempDirs.test.ts only: a folder made as the file loads, as most test files do.
const root = tempRepo({ 'a.txt': 'a' })

test('has its folder', () => expect(existsSync(root)).toBe(true))
