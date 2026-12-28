import { afterAll } from 'bun:test'
import { withholdKeys } from './keys'
import { removeTempDirs } from './tempDirs'

// Preloaded into every test run (bunfig.toml). The hook runs after the test files' own `afterAll`:
// after each file with `--parallel`, and once after the last file without it.
afterAll(removeTempDirs)

// A key exported in the developer's shell, or read by Bun from an env file in the folder the run
// started in, would win over a test project's own: no test uses it.
withholdKeys(process.env)
