import { afterAll, describe, expect, it } from 'bun:test'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const temp = mkdtempSync(join(tmpdir(), 'temp-dirs-'))
afterAll(() => rmSync(temp, { recursive: true, force: true }))

/** The path of a fixture file, as `bun test` takes it. */
const fixture = (name: string) => `./test/fixtures/temp-dirs/${name}.fixture.ts`

/** Runs `bun` on `args` as a process of its own, whose temp folder is `temp`. */
async function run(...args: string[]) {
  const child = Bun.spawn([process.execPath, ...args], {
    cwd: join(import.meta.dir, '..'),
    env: { ...process.env, TMPDIR: temp },
    stdout: 'pipe',
    stderr: 'pipe',
  })
  const output = await new Response(child.stderr).text()
  return { code: await child.exited, output }
}

/** The folders a run has left in `temp`. */
const left = () => readdirSync(temp).filter((name) => name.startsWith('content-studio-test-'))

describe('the temporary repositories of a test run', () => {
  for (const flags of [[], ['--parallel']]) {
    it(`are removed by bun test ${flags.join(' ')}`, async () => {
      const { code, output } = await run('test', ...flags, fixture('module'), fixture('inTest'))

      expect(output).toContain('2 pass')
      expect(code).toBe(0)
      expect(left()).toEqual([])
    })
  }

  it('are all gone after bun run test, one made again after its hook too', async () => {
    const { code, output } = await run('scripts/run-tests.ts', fixture('late'))

    expect(output).toContain('1 pass')
    expect(code).toBe(0)
    expect(left()).toEqual([])
  })

  it('leave a failing bun run test failing', async () => {
    const { code, output } = await run('scripts/run-tests.ts', fixture('failing'))

    expect(output).toContain('1 fail')
    expect(code).toBe(1)
    expect(left()).toEqual([])
  })
})
