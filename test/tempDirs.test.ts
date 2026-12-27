import { afterAll, describe, expect, it } from 'bun:test'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const temp = mkdtempSync(join(tmpdir(), 'temp-dirs-'))
afterAll(() => rmSync(temp, { recursive: true, force: true }))

/** Runs the fixture files in a `bun test` of their own, whose temp folder is `temp`. */
async function run(...flags: string[]) {
  const child = Bun.spawn(
    [
      process.execPath,
      'test',
      ...flags,
      './test/fixtures/temp-dirs/module.fixture.ts',
      './test/fixtures/temp-dirs/inTest.fixture.ts',
    ],
    {
      cwd: join(import.meta.dir, '..'),
      env: { ...process.env, TMPDIR: temp },
      stdout: 'pipe',
      stderr: 'pipe',
    },
  )
  const output = await new Response(child.stderr).text()
  return { code: await child.exited, output }
}

describe('the temporary repositories of a test run', () => {
  for (const flags of [[], ['--parallel']]) {
    it(`are removed by bun test ${flags.join(' ')}`, async () => {
      const { code, output } = await run(...flags)

      expect(output).toContain('2 pass')
      expect(code).toBe(0)
      expect(readdirSync(temp).filter((name) => name.startsWith('content-studio-test-'))).toEqual(
        [],
      )
    })
  }
})
