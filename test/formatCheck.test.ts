import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'

const project = resolve(import.meta.dir, '..')
const { scripts } = JSON.parse(readFileSync(join(project, 'package.json'), 'utf8')) as {
  scripts: { 'format:check': string }
}
const messy = 'const a = {b:"c"};\n'

/** Files `format:check` must name when they are unformatted. */
const checked = [
  'src/a.ts',
  '.hidden/b.ts',
  // Named by the classic CLI, which reads only the ignore files at the root.
  'nested/ignored-here.ts',
]
/** Files the root ignore files keep out of the check. */
const ignored = ['schema/s.ts', 'kept-out/c.ts', 'node_modules/p/d.ts']

// Prettier starts a process and its workers, which takes seconds on a busy machine.
setDefaultTimeout(60_000)

let tree: string

/** Writes a file in the temporary tree, making its folders. */
function put(path: string, content: string) {
  mkdirSync(dirname(join(tree, path)), { recursive: true })
  writeFileSync(join(tree, path), content)
}

/** Runs a shell command in the temporary tree, with this project's prettier on the path. */
function run(command: string) {
  const done = Bun.spawnSync(['sh', '-c', command], {
    cwd: tree,
    env: {
      ...process.env,
      PATH: `${join(project, 'node_modules', '.bin')}${delimiter}${process.env.PATH}`,
    },
  })
  return { code: done.exitCode, output: done.stdout.toString() + done.stderr.toString() }
}

/** Every file a check named, without the colour prettier adds in CI and without its summary. */
function named(output: string): string[] {
  return Bun.stripANSI(output)
    .split('\n')
    .filter((line) => line.startsWith('[warn] ') && !line.includes('Code style issues'))
    .map((line) => line.slice('[warn] '.length))
    .sort()
}

beforeAll(() => {
  tree = mkdtempSync(join(tmpdir(), 'format-check-'))
  for (const file of ['.prettierrc.json', '.prettierignore'])
    copyFileSync(join(project, file), join(tree, file))
  put('package.json', '{}\n')
  put('.gitignore', 'kept-out\n')
  put('nested/.gitignore', 'ignored-here.ts\n')
  for (const path of [...checked, ...ignored]) put(path, messy)
})

afterAll(() => rmSync(tree, { recursive: true, force: true }))

/**
 * `format:check` runs prettier's experimental CLI, which checks files side by side. Its flags keep
 * it to the classic CLI's answer: `--ignore-path` (its default also reads nested ignore files).
 * Its cache is keyed on each file's content and on the version, config and ignore files, and CI
 * restores it: on a runner's few cores the threads alone saved little.
 */
describe('format:check', () => {
  test('uses the multi-threaded checker', () => {
    expect(scripts['format:check']).toContain('--experimental-cli')
  })

  test('fails on, and names, the unformatted files the classic CLI names', () => {
    const classic = run('prettier --check .')
    const ours = run(scripts['format:check'])
    expect(named(classic.output)).toEqual([...checked].sort())
    expect(named(ours.output)).toEqual(named(classic.output))
    expect(ours.code).not.toBe(0)
  })

  // The second run answers from the cache the first one wrote, which CI carries between runs.
  test('names them again when it answers from its cache', () => {
    expect(named(run(scripts['format:check']).output)).toEqual([...checked].sort())
    expect(existsSync(join(tree, 'node_modules', '.cache', 'prettier'))).toBe(true)
  })

  test("passes once those files are formatted by the project's rules", () => {
    expect(run(`prettier --write ${checked.join(' ')}`).code).toBe(0)
    // The project's `.prettierrc.json` asks for single quotes and no semicolons.
    expect(readFileSync(join(tree, 'src/a.ts'), 'utf8')).toBe("const a = { b: 'c' }\n")
    expect(run(scripts['format:check'])).toMatchObject({ code: 0 })
  })

  test('names a file that changed after the cache saw it formatted', () => {
    put('src/a.ts', messy)
    const again = run(scripts['format:check'])
    expect(named(again.output)).toEqual(['src/a.ts'])
    expect(again.code).not.toBe(0)
  })
})
