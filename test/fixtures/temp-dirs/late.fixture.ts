import { expect, test } from 'bun:test'
import { existsSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Run by test/tempDirs.test.ts only: a folder no hook removes, as one is that a background write
// makes again after `removeTempDirs` (the system tests' take measuring did).
const late = mkdtempSync(join(tmpdir(), 'content-studio-test-'))

test('has its folder', () => expect(existsSync(late)).toBe(true))
