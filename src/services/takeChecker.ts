import { randomUUID } from 'node:crypto'
import { rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { errorText } from '../core/failure'
import { LOCAL_MODELS, type LocalModelName } from '../core/localModels'
import { NO_CARD_WHY } from '../core/pcImages'
import {
  CHECKER_DOWNLOAD,
  CHECKER_REPO,
  PC_CHECK_OUT_OF_MEMORY,
  PC_CHECKER_DOWNLOAD,
  PC_CHECKER_REPO,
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
import { CardError } from './images'
import { createLineWorker, type LineWorker } from './lineWorker'
import { noCard, readCards, type ReadCards } from './nvidia'

/** Looks at a take for lettering, a frame, a fold and what its description names. Behind an interface, so tests use a fake. */
export interface TakeChecker {
  /**
   * Whether takes can be checked: `ok`, or the sentence saying why not. `quiet` when it is not
   * the model that is missing, so the image page says nothing of it (a PC without uv).
   */
  ready(): { ok: true } | { ok: false; message: string; quiet?: true }
  /** What the check finds on `png`, painted from `words`. Rejects with the sentence saying why it cannot. */
  check(png: Uint8Array, words: string): Promise<Finding>
}

/** The worker script, run with uv (which installs mlx-vlm the first time). */
export const CHECK_WORKER = join(import.meta.dir, '../../worker/check_take.py')

/** The worker of a Linux PC with an NVIDIA card (transformers, installed by uv). */
export const PC_CHECK_WORKER = join(import.meta.dir, '../../worker/check_take_cuda.py')

/** What one checking worker needs: its command, its model and how to get it. */
interface CheckerOptions {
  command: string[]
  timeoutMs: number
  hubDir?: string
  hasUv: () => boolean
  model: LocalModelName
  repo: string
  download: string
  keep?: KeepWorker
}

/** Gives the worker to use: the one kept from before, or else the one `make` makes. */
type KeepWorker = (make: () => LineWorker) => LineWorker

/** A checker over one worker, started on first use; the questions are the same on any computer. */
function createWorkerChecker({
  command,
  timeoutMs,
  hubDir,
  hasUv,
  model,
  repo,
  download,
  keep = (make) => make(),
}: CheckerOptions): TakeChecker & { close(): Promise<void> } {
  const worker = keep(() =>
    createLineWorker({
      name: 'The checking model',
      command,
      timeoutMs,
      couldNotStart: (why) => `The checking model could not start (${why}). It needs uv.`,
      killed:
        'The checking model was stopped by the computer, most likely because it ran out of memory.',
    }),
  )
  return {
    ready() {
      if (hubDownload(hubDir, repo, LOCAL_MODELS[model].needs) !== 'whole') {
        return {
          ok: false,
          message: `The checking model is not on this computer. Download it with ${download}.`,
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

/**
 * The checking worker of a Mac (worker/check_take.py), started on first use and closed when an
 * image take needs the memory. The caller holds the GPU's turn (`imageTakes` runs each check on
 * the GPU queue). `command` replaces the worker, `hubDir` the folder of the downloads, `hasUv` the
 * check for uv (tests). `keep` hands in a worker made before.
 */
export function createMlxChecker({
  command = ['uv', 'run', '--quiet', '--script', CHECK_WORKER],
  timeoutMs = 10 * 60_000,
  hubDir,
  hasUv = () => Bun.which('uv') !== null,
  keep,
}: {
  command?: string[]
  timeoutMs?: number
  hubDir?: string
  hasUv?: () => boolean
  keep?: KeepWorker
} = {}): TakeChecker & { close(): Promise<void> } {
  return createWorkerChecker({
    command,
    timeoutMs,
    hubDir,
    hasUv,
    keep,
    model: 'checker',
    repo: CHECKER_REPO,
    download: CHECKER_DOWNLOAD,
  })
}

/**
 * The checking worker of a Linux PC with an NVIDIA card (worker/check_take_cuda.py). A check
 * rejects with a `CardError` when no card answers, before or after it, or when the card ran out
 * of memory. `cards` reads the cards; the rest is as for a Mac.
 */
export function createPcChecker({
  command = ['uv', 'run', '--quiet', '--script', PC_CHECK_WORKER],
  // The first check installs PyTorch, unless image takes already did.
  timeoutMs = 30 * 60_000,
  hubDir,
  hasUv = () => Bun.which('uv') !== null,
  cards = () => readCards(),
  keep,
}: {
  command?: string[]
  timeoutMs?: number
  hubDir?: string
  hasUv?: () => boolean
  cards?: ReadCards
  keep?: KeepWorker
} = {}): TakeChecker & { close(): Promise<void> } {
  const checker = createWorkerChecker({
    command,
    timeoutMs,
    hubDir,
    hasUv,
    keep,
    model: 'checkerCuda',
    repo: PC_CHECKER_REPO,
    download: PC_CHECKER_DOWNLOAD,
  })
  const lost = () => new CardError(NO_CARD_WHY, 'lost')
  return {
    ready() {
      const ready = checker.ready()
      if (ready.ok) return ready
      const here = hubDownload(hubDir, PC_CHECKER_REPO, LOCAL_MODELS.checkerCuda.needs)
      return here === 'whole' ? { ...ready, quiet: true } : ready
    },
    async check(png, words) {
      if (await noCard(cards)) throw lost()
      try {
        return await checker.check(png, words)
      } catch (error) {
        // A card that no longer answers is the reason, however the worker worded its end.
        if (await noCard(cards)) throw lost()
        // PyTorch's own words: a worker the computer killed for want of its memory says neither.
        if (/CUDA out of memory|OutOfMemoryError/.test(errorText(error))) {
          throw new CardError(PC_CHECK_OUT_OF_MEMORY, 'memory')
        }
        throw error
      }
    },
    close: () => checker.close(),
  }
}

/**
 * This computer's checker (a PC's is another worker and model). Only its worker, which holds the
 * model, is kept across `--dev` reloads, and an image take frees its memory; the questions and the
 * reading of the answers are built anew, so a reload runs the current ones.
 */
export function sharedChecker(hubDir: string, pc = false): TakeChecker {
  const state = globalThis as {
    contentStudioCheckerWorkers?: Partial<Record<'mac' | 'pc', { worker: LineWorker }>>
  }
  const kept = (state.contentStudioCheckerWorkers ??= {})
  const kind = pc ? 'pc' : 'mac'
  return (pc ? createPcChecker : createMlxChecker)({
    hubDir,
    keep(make) {
      let held = kept[kind]
      if (!held) {
        const worker = make()
        onGpuFree(() => worker.close())
        held = kept[kind] = { worker }
      }
      return held.worker
    },
  })
}
