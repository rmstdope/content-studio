import { describe, expect, it } from 'bun:test'
import type { Finding } from '../core/takeChecks'
import { GPU } from './gpu'
import { createSerial } from './serial'
import { CardError } from './images'
import { createTakeChecks } from './takeChecks'
import type { TakeChecker } from './takeChecker'

/** Takes checks with a checker that records what it is asked and waits on `hold`. */
function make(options: { hold?: Promise<void>; fail?: string; ready?: boolean } = {}) {
  const asked: string[] = []
  const saved: { n: number; found: Finding }[] = []
  const checker: TakeChecker = {
    ready: () => (options.ready === false ? { ok: false, message: 'gone' } : { ok: true }),
    async check(_png, words) {
      asked.push(words)
      await options.hold
      if (words === options.fail) throw new Error('the checking model stopped with exit code 1')
      return { frame: true }
    },
  }
  const checks = createTakeChecks({
    checker,
    queue: createSerial(),
    look: (source: { png: Uint8Array; words: string }) => checker.check(source.png, source.words),
    load: async (_p, id, n) => (n === 99 ? null : { png: new Uint8Array(), words: `${id}${n}` }),
    save: async (_p, _id, n, found) => void saved.push({ n, found }),
  })
  return { checks, asked, saved }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 20))

describe('createTakeChecks', () => {
  it('leaves a take unfailed when the card is lost, to be listed again', async () => {
    let there = false
    const checks = createTakeChecks({
      checker: { ready: () => ({ ok: true }) },
      queue: createSerial(),
      look: async () => {
        if (!there) throw new CardError('gone', 'lost')
        return { frame: true as const }
      },
      load: async () => ({}),
      save: async () => {},
    })
    checks.schedule('/p/l.json', 'a', 1, true)
    checks.schedule('/p/l.json', 'a', 2, true)
    await settle()
    expect(checks.standing('/p/l.json', 'a', 1)).toBeNull()
    expect(checks.standing('/p/l.json', 'a', 2)).toBeNull()
    there = true
    checks.schedule('/p/l.json', 'a', 1, false)
    expect(checks.standing('/p/l.json', 'a', 1)).toBe('waiting')
  })

  it('checks a take and saves what was found, leaving no standing', async () => {
    const { checks, asked, saved } = make()
    checks.schedule('/p/x.json', 'a', 1, true)
    expect(checks.standing('/p/x.json', 'a', 1)).toBe('waiting')
    await settle()
    expect(asked).toEqual(['a1'])
    expect(saved).toEqual([{ n: 1, found: { frame: true } }])
    expect(checks.standing('/p/x.json', 'a', 1)).toBeNull()
  })

  it('says checking while the model looks', async () => {
    let release = () => {}
    const { checks } = make({ hold: new Promise((resolve) => (release = resolve)) })
    checks.schedule('/p/y.json', 'a', 1, true)
    await settle()
    expect(checks.standing('/p/y.json', 'a', 1)).toBe('checking')
    release()
    await settle()
    expect(checks.standing('/p/y.json', 'a', 1)).toBeNull()
  })

  it('checks a take made later before the earlier ones waiting', async () => {
    let release = () => {}
    const { checks, asked } = make({ hold: new Promise((resolve) => (release = resolve)) })
    checks.schedule('/p/z.json', 'a', 1, false)
    await settle()
    checks.schedule('/p/z.json', 'a', 2, false)
    checks.schedule('/p/z.json', 'a', 3, false)
    checks.schedule('/p/z.json', 'a', 4, true)
    release()
    await settle()
    expect(asked).toEqual(['a1', 'a4', 'a2', 'a3'])
  })

  it('moves a take already waiting to the front when it is made fresh', async () => {
    let release = () => {}
    const { checks, asked } = make({ hold: new Promise((resolve) => (release = resolve)) })
    checks.schedule('/p/m.json', 'a', 1, false)
    await settle()
    checks.schedule('/p/m.json', 'a', 2, false)
    checks.schedule('/p/m.json', 'a', 3, false)
    checks.schedule('/p/m.json', 'a', 3, true)
    release()
    await settle()
    expect(asked).toEqual(['a1', 'a3', 'a2'])
  })

  it('keeps a failed check until it is asked again, and does not queue it twice', async () => {
    const { checks, asked } = make({ fail: 'a1' })
    checks.schedule('/p/f.json', 'a', 1, false)
    await settle()
    expect(checks.standing('/p/f.json', 'a', 1)).toEqual({
      failed: 'the checking model stopped with exit code 1',
    })
    checks.schedule('/p/f.json', 'a', 1, false)
    await settle()
    expect(asked).toEqual(['a1'])
    checks.again('/p/f.json', 'a', 1)
    await settle()
    expect(asked).toEqual(['a1', 'a1'])
  })

  it('forgets a take that is gone, and one whose picture is', async () => {
    const { checks, asked } = make()
    checks.schedule('/p/g.json', 'a', 99, false)
    await settle()
    expect(checks.standing('/p/g.json', 'a', 99)).toBeNull()
    expect(asked).toEqual([])
  })

  it('checks nothing while the model is not on this computer', async () => {
    const { checks, asked } = make({ ready: false })
    checks.schedule('/p/h.json', 'a', 1, true)
    await settle()
    expect(asked).toEqual([])
    expect(checks.standing('/p/h.json', 'a', 1)).toBeNull()
    expect(checks.unavailable()).toBe('gone')
  })

  it('saves after its turn is given back, so a save may wait for the queue', async () => {
    const queue = createSerial()
    let saved = false
    const checks = createTakeChecks({
      checker: { ready: () => ({ ok: true }) },
      queue,
      look: async () => 'seen',
      load: async () => 'take',
      async save() {
        await queue.run(GPU, async () => {})
        saved = true
      },
    })
    checks.schedule('/p/s.json', 'a', 1, true)
    await settle()
    expect(saved).toBe(true)
    expect(checks.standing('/p/s.json', 'a', 1)).toBeNull()
  })
})
