import { cpSync } from 'node:fs'
import { basename, join } from 'node:path'

/** The sample project `bun run dev` runs on. */
export const SAMPLE = join(import.meta.dir, 'fixtures/sample')

/** An env file: where a developer who runs the sample keeps their API keys. */
const ENV_FILE = /^\.env(\..*)?$/

/**
 * Copies the sample project, or the one at `from`, into `to`, without its env files: a studio
 * started on the copy has no key, so it never calls a live service.
 */
export function copySample(to: string, from: string = SAMPLE): void {
  cpSync(from, to, { recursive: true, filter: (source) => !ENV_FILE.test(basename(source)) })
}
