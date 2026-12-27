import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const made = new Set<string>()

/** A new empty temporary folder, which `removeTempDirs` removes. */
export function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'content-studio-test-'))
  made.add(dir)
  return dir
}

/** Removes every folder `tempDir` has made. The test run calls it (`test/cleanup.ts`). */
export function removeTempDirs(): void {
  for (const dir of made) rmSync(dir, { recursive: true, force: true })
  made.clear()
}
