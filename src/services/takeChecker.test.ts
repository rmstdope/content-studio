import { afterAll, describe, expect, it } from 'bun:test'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fakeHubDownload } from '../../test/hubListing'
import { CHECKER_REPO, PC_CHECK_OUT_OF_MEMORY, PC_CHECKER_REPO } from '../core/takeChecks'
import { NO_CARD_WHY } from '../core/pcImages'
import { CardError } from './images'
import { createMlxChecker, createPcChecker } from './takeChecker'
import { createFakeChecker } from './takeCheckerFake'

const fake = join(import.meta.dir, '../../test/fixtures/fake-checker.ts')
const hub = mkdtempSync(join(tmpdir(), 'cs-checker-'))
afterAll(() => rmSync(hub, { recursive: true, force: true }))

/** Puts a whole download of the checking model in `hubDir`. */
function download(hubDir: string): void {
  if (!existsSync(join(hubDir, `models--${CHECKER_REPO.replace('/', '--')}`)))
    fakeHubDownload(hubDir, 'checker')
}

describe('createMlxChecker', () => {
  it('says the model is not on this computer, and how to download it', async () => {
    const empty = mkdtempSync(join(tmpdir(), 'cs-checker-empty-'))
    const checker = createMlxChecker({
      command: [process.execPath, fake],
      hubDir: empty,
      hasUv: () => true,
    })
    const ready = checker.ready()
    expect(ready.ok).toBe(false)
    expect(!ready.ok && ready.message).toContain(`hf download ${CHECKER_REPO}`)
    await expect(checker.check(new Uint8Array([1]), 'an inn')).rejects.toThrow(
      'not on this computer',
    )
    rmSync(empty, { recursive: true, force: true })
  })

  it('gives the worker the picture and the question and reads the answer', async () => {
    download(hub)
    const checker = createMlxChecker({
      command: [process.execPath, fake],
      hubDir: hub,
      hasUv: () => true,
    })
    expect(checker.ready()).toEqual({ ok: true })
    expect(await checker.check(new Uint8Array([1, 2]), 'An inn with an egg')).toEqual({
      lettering: 'THE INN',
      missing: ['the egg'],
    })
    await checker.close()
  })

  it('marks lettering only when the second question, about the writing alone, finds it', async () => {
    download(hub)
    const checker = createMlxChecker({
      command: [process.execPath, fake],
      hubDir: hub,
      hasUv: () => true,
    })
    expect(await checker.check(new Uint8Array([1]), 'A blank wall')).toEqual({})
    await expect(checker.check(new Uint8Array([1]), 'A smudge')).rejects.toThrow(
      'answer could not be read',
    )
    // Its one key off its shape says nothing about the writing, whatever else the answer holds.
    await expect(checker.check(new Uint8Array([1]), 'A scrawl')).rejects.toThrow(
      'answer could not be read',
    )
    // The first question's lettering is not used, so it alone is no reading of that answer.
    await expect(checker.check(new Uint8Array([1]), 'A muddle')).rejects.toThrow(
      'answer could not be read',
    )
    await checker.close()
  })

  it('leaves out a thing the model sees when asked about it on its own', async () => {
    download(hub)
    const checker = createMlxChecker({
      command: [process.execPath, fake],
      hubDir: hub,
      hasUv: () => true,
    })
    expect(await checker.check(new Uint8Array([1]), 'A hall with lanterns and an egg')).toEqual({
      lettering: 'THE INN',
      missing: ['the egg'],
    })
    expect(await checker.check(new Uint8Array([1]), 'A hall with lanterns')).toEqual({
      lettering: 'THE INN',
    })
    await checker.close()
  })

  it('asks about a thing named twice once, and lists it once', async () => {
    download(hub)
    const checker = createMlxChecker({
      command: [process.execPath, fake],
      hubDir: hub,
      hasUv: () => true,
    })
    expect(await checker.check(new Uint8Array([1]), 'Named twice')).toEqual({
      lettering: 'THE INN',
      missing: ['the egg'],
    })
    await checker.close()
  })

  it('fails the whole check when a follow-up question cannot be answered', async () => {
    download(hub)
    const checker = createMlxChecker({
      command: [process.execPath, fake],
      hubDir: hub,
      hasUv: () => true,
    })
    await expect(checker.check(new Uint8Array([1]), 'A hall with a ghost')).rejects.toThrow(
      'no memory',
    )
    await checker.close()
  })

  it('rejects with the worker’s error, and with a sentence for an answer it cannot read', async () => {
    download(hub)
    const checker = createMlxChecker({
      command: [process.execPath, fake],
      hubDir: hub,
      hasUv: () => true,
    })
    await expect(checker.check(new Uint8Array([1]), 'fail')).rejects.toThrow('no memory')
    await expect(checker.check(new Uint8Array([1]), 'garbage')).rejects.toThrow(
      'answer could not be read',
    )
    await checker.close()
  })

  it('marks the lettering of an answer cut off after it was read', async () => {
    download(hub)
    const checker = createMlxChecker({
      command: [process.execPath, fake],
      hubDir: hub,
      hasUv: () => true,
    })
    expect(await checker.check(new Uint8Array([1]), 'A dense shop front')).toEqual({
      lettering: 'APOTHECHIURIS',
    })
    await checker.close()
  })

  it('keeps the lettering of a cut-off first answer when the second look sees none', async () => {
    download(hub)
    const checker = createMlxChecker({
      command: [process.execPath, fake],
      hubDir: hub,
      hasUv: () => true,
    })
    expect(await checker.check(new Uint8Array([1]), 'A crowded shop front')).toEqual({
      lettering: 'APOTHECA',
    })
    await checker.close()
  })

  it('needs uv', async () => {
    download(hub)
    const checker = createMlxChecker({
      command: [process.execPath, fake],
      hubDir: hub,
      hasUv: () => false,
    })
    expect(checker.ready().ok).toBe(false)
  })
})

describe('createPcChecker', () => {
  const card = { name: 'GeForce RTX 5060 Ti', memoryMiB: 16311 }
  const pcHub = mkdtempSync(join(tmpdir(), 'cs-checker-pc-'))
  fakeHubDownload(pcHub, 'checkerCuda')
  afterAll(() => rmSync(pcHub, { recursive: true, force: true }))

  /** A PC whose card answers while `pc.there`, over the fake worker. */
  function pcChecker(options: { hubDir?: string; hasUv?: boolean; command?: string[] } = {}) {
    const pc = { there: true }
    const checker = createPcChecker({
      command: options.command ?? [process.execPath, fake],
      hubDir: options.hubDir ?? pcHub,
      hasUv: () => options.hasUv ?? true,
      cards: async () => (pc.there ? [card] : []),
    })
    return { checker, pc }
  }
  const failure = async (check: Promise<unknown>) => {
    const error = await check.then(
      () => null,
      (e: unknown) => e,
    )
    return error instanceof CardError ? [error.kind, error.message] : String(error)
  }

  it('looks with the model of a Linux PC, and names its download when that is missing', async () => {
    const { checker } = pcChecker()
    expect(checker.ready()).toEqual({ ok: true })
    expect(await checker.check(new Uint8Array([1]), 'A blank wall')).toEqual({})
    await checker.close()

    const without = pcChecker({ hubDir: hub }).checker
    download(hub)
    const ready = without.ready()
    expect(!ready.ok && ready.message).toContain(`hf download ${PC_CHECKER_REPO}`)
    expect(!ready.ok && ready.quiet).toBeFalsy()
  })

  it('says nothing about the model when it is uv that is missing', () => {
    expect(pcChecker({ hasUv: false }).checker.ready()).toMatchObject({ ok: false, quiet: true })
  })

  it('calls the card lost, without starting the worker, when none answers', async () => {
    const { checker, pc } = pcChecker({ command: ['/no/such/worker'] })
    pc.there = false
    expect(await failure(checker.check(new Uint8Array([1]), 'an inn'))).toEqual([
      'lost',
      NO_CARD_WHY,
    ])
  })

  it('calls the card lost when it stops answering during a check', async () => {
    // It answers when asked before the request, and never after.
    let asked = 0
    const checker = createPcChecker({
      command: [process.execPath, fake],
      hubDir: pcHub,
      hasUv: () => true,
      cards: async () => (asked++ ? [] : [card]),
    })
    expect(await failure(checker.check(new Uint8Array([1]), 'fail'))).toEqual(['lost', NO_CARD_WHY])
    await checker.close()
  })

  it('does not blame the card for a worker the computer stopped', async () => {
    const { checker } = pcChecker()
    expect(await failure(checker.check(new Uint8Array([1]), 'A starved computer'))).toBe(
      'Error: The checking model was stopped by the computer, most likely because it ran out of memory.',
    )
    await checker.close()
  })

  it('says a card ran out of memory in the words of the page', async () => {
    const { checker } = pcChecker()
    expect(await failure(checker.check(new Uint8Array([1]), 'A crammed card'))).toEqual([
      'memory',
      PC_CHECK_OUT_OF_MEMORY,
    ])
    await checker.close()
  })

  it('keeps any other reason as it is', async () => {
    const { checker } = pcChecker()
    await expect(checker.check(new Uint8Array([1]), 'garbage')).rejects.toThrow(
      'answer could not be read',
    )
    await checker.close()
  })
})

describe('createFakeChecker', () => {
  it('finds what the words say', async () => {
    const checker = createFakeChecker()
    expect(await checker.check(new Uint8Array(), 'a plain inn')).toEqual({})
    expect(
      await checker.check(new Uint8Array(), 'lettering, a frame; missing: the egg, the feather'),
    ).toEqual({
      lettering: 'THE INN',
      frame: true,
      missing: ['the egg', 'the feather'],
    })
    await expect(checker.check(new Uint8Array(), 'this will fail')).rejects.toThrow('exit code 1')
  })
})
