import { randomUUID } from 'node:crypto'
import { rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { LOCAL_MODELS } from '../core/localModels'
import {
  CHECKER_DOWNLOAD,
  CHECKER_REPO,
  checkPrompt,
  isCutOff,
  letteringPrompt,
  parseFinding,
  seesThing,
  thingPrompt,
  withLettering,
  type Finding,
} from '../core/takeChecks'
import { onGpuFree } from './gpu'
import { hubDownload } from './hubCache'
import { createLineWorker } from './lineWorker'

/** Looks at a take for lettering, a frame, a fold and what its description names. Behind an interface, so tests use a fake. */
export interface TakeChecker {
  /** Whether the checking model is on this computer: `ok`, or the sentence saying it is not. */
  ready(): { ok: true } | { ok: false; message: string }
  /** What the check finds on `png`, painted from `words`. Rejects with the sentence saying why it cannot. */
  check(png: Uint8Array, words: string): Promise<Finding>
}

/** The worker script, run with uv (which installs mlx-vlm the first time). */
export const CHECK_WORKER = join(import.meta.dir, '../../worker/check_take.py')

/**
 * The checking worker (worker/check_take.py), started on first use and closed when an image take
 * needs the memory. The caller holds the GPU's turn (`imageTakes` runs each check on the GPU queue). `command` replaces the worker, `hubDir`
 * the folder of the downloads, `hasUv` the check for uv (tests).
 */
export function createMlxChecker({
  command = ['uv', 'run', '--quiet', '--script', CHECK_WORKER],
  timeoutMs = 10 * 60_000,
  hubDir,
  hasUv = () => Bun.which('uv') !== null,
}: {
  command?: string[]
  timeoutMs?: number
  hubDir?: string
  hasUv?: () => boolean
} = {}): TakeChecker & { close(): Promise<void> } {
  const worker = createLineWorker({
    name: 'The checking model',
    command,
    timeoutMs,
    couldNotStart: (why) => `The checking model could not start (${why}). It needs uv.`,
    killed:
      'The checking model was stopped by the computer, most likely because it ran out of memory.',
  })
  return {
    ready() {
      if (hubDownload(hubDir, CHECKER_REPO, LOCAL_MODELS.checker.needs) !== 'whole') {
        return {
          ok: false,
          message: `The checking model is not on this computer. Download it with ${CHECKER_DOWNLOAD}.`,
        }
      }
      return hasUv()
        ? { ok: true }
        : { ok: false, message: 'uv is not on the PATH; it runs the checking model.' }
    },
    async check(png, words) {
      const ready = this.ready()
      if (!ready.ok) throw new Error(ready.message)
      const image = join(tmpdir(), `content-studio-check-${randomUUID()}.png`)
      try {
        await writeFile(image, png)
        const ask = async (prompt: string) =>
          String((await worker.request({ image, prompt })).text ?? '')
        const look = async (prompt: string, uses: (keyof Finding)[]) => {
          const answer = await ask(prompt)
          const finding = parseFinding(answer, uses)
          if (!finding) throw new Error('the checking model’s answer could not be read')
          return { finding, cut: isCutOff(answer) }
        }
        // The first answer's lettering is not used (`withLettering`).
        const first = await look(checkPrompt(words), ['frame', 'fold', 'missing'])
        const second = await look(letteringPrompt(words), ['lettering'])
        const { missing, ...found } = withLettering(first.finding, second.finding, first.cut)
        const unseen: string[] = []
        for (const thing of new Set(missing)) {
          if (!seesThing(await ask(thingPrompt(thing)))) unseen.push(thing)
        }
        return unseen.length ? { ...found, missing: unseen } : found
      } finally {
        await rm(image, { force: true })
      }
    },
    close: () => worker.close(),
  }
}

/** The process's one checker, kept across `--dev` reloads; an image take frees its memory. */
export function sharedChecker(hubDir: string): TakeChecker {
  const state = globalThis as { contentStudioChecker?: TakeChecker }
  if (!state.contentStudioChecker) {
    const checker = createMlxChecker({ hubDir })
    onGpuFree(() => checker.close())
    state.contentStudioChecker = checker
  }
  return state.contentStudioChecker
}
