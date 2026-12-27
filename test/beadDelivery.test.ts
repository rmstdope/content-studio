import { afterAll, expect, test } from 'bun:test'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const root = join(import.meta.dir, '..')
const conf = join(root, '.cerebro', 'project.conf')
const scripts = join(root, '.cerebro', 'cerebro', 'scripts')

/** A UX stage's mockup is merged before its bead is built, so it must not count as delivery. */
test('the project declares its mockup commits as no delivery', () => {
  expect(readFileSync(conf, 'utf8')).toMatch(
    /^non_delivery_commit_pattern +docs\(\{id\}\): mockup *(#.*)?$/m,
  )
})

const repo = mkdtempSync(join(tmpdir(), 'bead-delivery-'))
afterAll(() => rmSync(repo, { recursive: true, force: true }))

/** Without the fleet's variables, so the scripts answer about the temporary repository. */
const env = Object.fromEntries(
  Object.entries(process.env).filter(([name]) => !/^(CEREBRO|GIT)_/.test(name)),
)

function run(cmd: string[]): number {
  return Bun.spawnSync(cmd, { cwd: repo, env }).exitCode
}

function commit(subject: string): void {
  const identity = ['-c', 'user.name=t', '-c', 'user.email=t@example.com']
  const options = ['-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null']
  expect(
    run(['git', ...identity, ...options, 'commit', '-q', '--allow-empty', '-m', subject]),
  ).toBe(0)
  expect(run(['git', 'update-ref', 'refs/remotes/origin/main', 'HEAD'])).toBe(0)
}

/** The fleet's own answer, from cerebro's script reading this project's declaration. */
function delivered(bead: string): boolean {
  const script =
    'script_dir="$1"; source "$script_dir/bead-delivery.sh"; cerebro_bead_delivered "$2" main "$3"'
  const dir = join(repo, '.cerebro', 'cerebro', 'scripts')
  return run(['bash', '-c', script, '_', dir, repo, bead]) === 0
}

// CI checks out no submodule, so there is no script to ask there.
test.skipIf(!existsSync(join(scripts, 'bead-delivery.sh')))(
  'a bead with only its mockup on main is not delivered',
  () => {
    mkdirSync(join(repo, '.cerebro'), { recursive: true })
    cpSync(conf, join(repo, '.cerebro', 'project.conf'))
    cpSync(scripts, join(repo, '.cerebro', 'cerebro', 'scripts'), { recursive: true })
    expect(run(['git', 'init', '-q'])).toBe(0)

    commit('feat(as-done): the work')
    commit('docs(as-drawn): mockup (#1)')
    expect(delivered('as-done')).toBe(true)
    expect(delivered('as-drawn')).toBe(false)

    commit('feat(as-drawn): the work (#2)')
    expect(delivered('as-drawn')).toBe(true)
  },
)
