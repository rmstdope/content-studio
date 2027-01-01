import { describe, expect, it } from 'bun:test'
import { join } from 'node:path'
import { WORKERS_DIR, createLineWorker } from './lineWorker'

const fake = join(import.meta.dir, '../../test/fixtures/fake-whisper.ts')
const make = (options: Partial<Parameters<typeof createLineWorker>[0]> = {}) =>
  createLineWorker({
    name: 'The fake',
    command: [process.execPath, fake],
    timeoutMs: 5000,
    couldNotStart: (why) => `could not start: ${why}`,
    ...options,
  })

describe('createLineWorker', () => {
  it('answers each request by its id, several at once', async () => {
    const worker = make()
    const [a, b] = await Promise.all([
      worker.request({ path: '/c/one.wav', model: 'm' }),
      worker.request({ path: '/c/two-three.wav', model: 'm' }),
    ])
    expect(JSON.stringify(a)).toContain('"one"')
    expect(JSON.stringify(b)).toContain('"three"')
    worker.close()
  })

  it('names the worker in an error answer and in the message of one that died', async () => {
    const worker = make()
    await expect(worker.request({ path: '/c/fail.wav' })).rejects.toThrow(
      'The fake: RuntimeError: bad audio',
    )
    await expect(worker.request({ path: '/c/crash.wav' })).rejects.toThrow(
      'The fake stopped (exit code 3)',
    )
    expect(JSON.stringify(await worker.request({ path: '/c/after.wav' }))).toContain('"after"')
    worker.close()
  })

  it('says what it was told to, not its log, when the system kills it', async () => {
    const script = `console.error('noisy log line'); process.kill(process.pid, 'SIGKILL')`
    const command = [process.execPath, '-e', script]
    await expect(make({ command }).request({})).rejects.toThrow(
      /^The fake stopped \(exit code 137\)/,
    )
    const told = make({ command, killed: 'The system stopped it.' })
    await expect(told.request({})).rejects.toThrow(/^The system stopped it\.$/)
    told.close()
  })

  it('still ends, and waits for, a worker that said it is going but has not', async () => {
    const script = `console.log(JSON.stringify({ id: '1', error: 'broken', restart: true })); setInterval(() => {}, 1000)`
    const worker = make({ command: [process.execPath, '-e', script] })
    const answer = worker.request({})
    const going = worker.process() as Bun.Subprocess
    await expect(answer).rejects.toThrow('broken')
    await worker.close()
    expect(going.signalCode).toBe('SIGTERM')
  })

  it('says why it stopped, not the broken pipe, when a request is written to a worker that is going', async () => {
    // The worker answers its first request and closes its input, then the system kills it: the
    // second request is written to a pipe nobody reads (EPIPE), which must not be what it says.
    const script = `require('node:fs').closeSync(0); console.log(JSON.stringify({ id: '1' })); setTimeout(() => process.kill(process.pid, 'SIGKILL'), 300)`
    const worker = make({
      command: [process.execPath, '-e', script],
      killed: 'The system stopped it.',
    })
    expect(await worker.request({})).toEqual({})
    await expect(worker.request({})).rejects.toThrow(/^The system stopped it\.$/)
    worker.close()
  })

  // A child that holds the worker's pipes and writes after it has exited: what the worker printed
  // is then always read after its exit is known, which otherwise happens only now and then.
  const late = (print: string) => ['sh', '-c', `read request; (sleep 0.2; ${print}) & exit 1`]

  it('says what a worker that exits at once printed in its log', async () => {
    const worker = make({ command: late('echo no card here >&2') })
    await expect(worker.request({})).rejects.toThrow('The fake stopped (exit code 1): no card here')
  })

  it('gives the answer a worker printed just before it exited', async () => {
    const worker = make({ command: late(`echo '{"id":"1","error":"no card here"}'`) })
    await expect(worker.request({})).rejects.toThrow('The fake: no card here')
  })

  it('says why it exited, not that it took too long, when the limit runs out as it is read', async () => {
    let runOut = () => {}
    const worker = make({
      command: late(':'),
      after: (_ms, run) => {
        runOut = run
        return () => {}
      },
    })
    const answer = worker.request({})
    await (worker.process() as Bun.Subprocess).exited
    runOut()
    await expect(answer).rejects.toThrow('The fake stopped (exit code 1)')
  })

  it('leaves no timer behind that holds its own process open', async () => {
    const script = `
      import { createLineWorker } from ${JSON.stringify(join(import.meta.dir, 'lineWorker.ts'))}
      const worker = createLineWorker({ name: 'W', command: ['sh', '-c', 'read request; exit 1'], timeoutMs: 20000, couldNotStart: String })
      await worker.request({}).catch(() => {})
      const failed = Date.now()
      process.on('exit', () => console.log(Date.now() - failed))
    `
    const run = Bun.spawn([process.execPath, '-e', script], { stdout: 'pipe' })
    // Well under the two seconds the pipes are given to end.
    expect(Number(await new Response(run.stdout).text())).toBeLessThan(1500)
  })

  // The child's sleep is longer than the test may take, so waiting for the pipes to end fails it.
  it('does not wait for a child that keeps the pipes open', async () => {
    const worker = make({ command: ['sh', '-c', 'read request; sleep 8 & exit 3'] })
    await expect(worker.request({})).rejects.toThrow('The fake stopped (exit code 3)')
  })

  it('names the worker when it takes too long', async () => {
    const worker = make({ timeoutMs: 300 })
    await expect(worker.request({ path: '/c/hang.wav' })).rejects.toThrow(
      'The fake took longer than 0.3 s; it was stopped',
    )
    worker.close()
  })

  it('gives the process the environment it was asked for', async () => {
    const script = `for await (const line of console) { const { id } = JSON.parse(line); console.log(JSON.stringify({ id, said: process.env.LINE_WORKER_TEST })) }`
    const worker = make({
      command: [process.execPath, '-e', script],
      env: { LINE_WORKER_TEST: 'hello' },
    })
    expect(await worker.request({})).toEqual({ said: 'hello' })
    worker.close()
  })

  it("runs the worker in the studio's worker folder, not in the game's repository", async () => {
    // ACE-Step writes ./.cache/acestep/progress_estimates.json; the studio runs from the game's repo.
    const script = `for await (const line of console) { const { id } = JSON.parse(line); console.log(JSON.stringify({ id, cwd: process.cwd() })) }`
    const worker = make({ command: [process.execPath, '-e', script] })
    const { cwd } = await worker.request({})
    expect(cwd).not.toBe(process.cwd())
    expect(cwd).toBe(WORKERS_DIR)
    worker.close()
  })

  it('says why when the process cannot start', async () => {
    const worker = make({ command: ['no-such-command-xyz'] })
    await expect(worker.request({})).rejects.toThrow('could not start')
    worker.close()
  })
})

describe('a line worker’s stages', () => {
  const script = `for await (const line of console) { const { id } = JSON.parse(line); console.log(JSON.stringify({ id, stage: 'making' })); await Bun.sleep(20); console.log(JSON.stringify({ id, done: true })) }`
  const command = [process.execPath, '-e', script]

  it('are handed on, and do not answer the request', async () => {
    const worker = make({ command })
    const stages: string[] = []
    expect(await worker.request({}, (stage) => stages.push(stage))).toEqual({ done: true })
    expect(stages).toEqual(['making'])
    worker.close()
  })

  it('know the running process, which another takes the place of', async () => {
    const worker = make({ command })
    expect(worker.process()).toBeNull()
    await worker.request({})
    const first = worker.process()
    expect(first).not.toBeNull()
    await worker.request({})
    expect(worker.process()).toBe(first)
    await worker.close()
    expect(worker.process()).toBeNull()
    await worker.request({})
    expect(worker.process()).not.toBe(first)
    worker.close()
  })
})
