import { afterAll } from 'bun:test'
import { removeTempDirs } from './tempDirs'

// Preloaded into every test run (bunfig.toml). The hook runs after the test files' own `afterAll`:
// after each file with `--parallel`, and once after the last file without it.
afterAll(removeTempDirs)
