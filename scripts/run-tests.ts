import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** The `bun` arguments of `bun run test`: every file, side by side. */
export const testCommand = ['test', '--parallel', '--timeout=20000']

/**
 * `bun run test`: runs the tests with a temporary folder of their own and removes it once their
 * process has ended. `test/cleanup.ts` removes each file's folders sooner, but work a test leaves
 * running can make one again after that.
 */
async function runTests(args: string[]): Promise<number> {
  const temp = mkdtempSync(join(tmpdir(), 'content-studio-test-'))
  const child = Bun.spawn([process.execPath, ...testCommand, ...args], {
    env: { ...process.env, TMPDIR: temp },
    stdio: ['inherit', 'inherit', 'inherit'],
  })
  // A stopped run is waited for, so its folder goes too.
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const)
    process.on(signal, () => child.kill(signal))
  try {
    return await child.exited
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
}

if (import.meta.main) process.exit(await runTests(process.argv.slice(2)))
