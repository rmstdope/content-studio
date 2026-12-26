import { describe, expect, it } from 'bun:test'
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { applyOpening, barPercent, initialOpening, type OpeningEvent } from '../core/opening'
import { projectJson, tempRepo } from '../../test/helpers'
import { openingEvents } from './opening'
import { loadProject } from './workspace'

/** A copy of the sample project, its project file changed by `change`. */
function sample(change: (project: Record<string, unknown>) => void = () => {}): string {
  const root = mkdtempSync(join(tmpdir(), 'content-studio-test-'))
  cpSync(join(import.meta.dir, '../../test/fixtures/sample'), root, { recursive: true })
  const file = join(root, 'content-studio.json')
  const project = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>
  change(project)
  writeFileSync(file, JSON.stringify(project, null, 2))
  return file
}

async function opened(file: string): Promise<OpeningEvent[]> {
  const events: OpeningEvent[] = []
  await openingEvents(file, (event) => events.push(event))
  return events
}

/** `step done` for each `at` event, in order. */
const steps = (events: OpeningEvent[]) =>
  events.flatMap((e) => (e.type === 'at' ? [`${e.step} ${e.done}`] : []))

describe('opening a project, step by step', () => {
  it('says the plan, then each step and act, then the project', async () => {
    const file = sample()
    const events = await opened(file)

    expect(events[0]).toEqual({
      type: 'plan',
      name: 'Sample Quest',
      partLabel: 'Act',
      languages: 3,
      steps: [
        { step: 'characters', parts: null },
        { step: 'dialog', parts: 3 },
        { step: 'music', parts: 3 },
        { step: 'images', parts: 3 },
        { step: 'effects', parts: null },
        { step: 'scenes', parts: 3 },
      ],
    })
    const acts = (step: string) => [0, 1, 2, 3].map((n) => `${step} ${n}`)
    expect(steps(events)).toEqual([
      'characters 0',
      ...acts('dialog').slice(0, 3),
      ...acts('dialog').slice(0, 3),
      ...acts('dialog'),
      ...acts('music'),
      ...acts('images'),
      'effects 0',
      ...acts('scenes'),
    ])
    expect(events.at(-1)).toEqual({ type: 'loaded', result: await loadProject(file) })
  })

  it.each([[[]], [['effects']], [['effects', 'scenes']], [['music', 'images']]])(
    'names only steps of its plan, the bar never going back, without %p',
    async (left) => {
      const events = await opened(
        sample((project) => {
          for (const section of left) delete project[section]
        }),
      )
      const plan = events[0] as Extract<OpeningEvent, { type: 'plan' }>
      const planned = plan.steps.map((s) => s.step)
      let state = initialOpening()
      let bar = 0
      for (const event of events) {
        if (event.type === 'at') expect(planned).toContain(event.step)
        state = applyOpening(state, event, 0)
        expect(barPercent(state)).toBeGreaterThanOrEqual(bar)
        bar = barPercent(state)
      }
    },
  )

  it('opens a project with a broken file, which fails no step', async () => {
    const file = sample()
    writeFileSync(join(file, '../content-studio/images/edits.json'), '{')
    const events = await opened(file)
    expect(events.at(-1)).toMatchObject({ type: 'loaded', result: { ok: true } })
    expect(events.some((e) => e.type === 'failed')).toBe(false)
  })

  it('names the act and, with several languages, the language being read', async () => {
    const events = await opened(sample())
    expect(events).toContainEqual(
      expect.objectContaining({ language: { name: 'Swedish', index: 1 } }),
    )
    expect(events.find((e) => e.type === 'at' && e.step === 'dialog')).toEqual({
      type: 'at',
      step: 'dialog',
      done: 0,
      act: 'Act I',
      language: { name: 'English', index: 0 },
    })
  })

  it('has no step for a part the project does not have', async () => {
    const root = tempRepo({ 'content-studio.json': projectJson() })
    const events = await opened(join(root, 'content-studio.json'))
    expect(events[0]).toMatchObject({
      languages: 1,
      steps: [{ step: 'characters' }, { step: 'dialog', parts: 2 }],
    })
  })

  it('sends the problems of an unusable project file and no plan', async () => {
    const root = tempRepo({ 'content-studio.json': '{' })
    const events = await opened(join(root, 'content-studio.json'))
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({ type: 'loaded', result: { ok: false } })
  })

  it('stops at the step that cannot be loaded, naming the folder', async () => {
    const file = sample()
    const clips = join(file, '../audio/music')
    mkdirSync(clips, { recursive: true })
    chmodSync(clips, 0o000)
    try {
      const events = await opened(file)
      expect(events.at(-1)).toEqual({
        type: 'failed',
        step: 'music',
        cause: 'permission denied',
        file: 'audio/music',
      })
    } finally {
      chmodSync(clips, 0o755)
    }
  })

  it('stops at the images when their folder cannot be read, naming it', async () => {
    const file = sample()
    const clips = join(file, '../web/public/images/generated')
    mkdirSync(clips, { recursive: true })
    chmodSync(clips, 0o000)
    try {
      const events = await opened(file)
      expect(events.at(-1)).toEqual({
        type: 'failed',
        step: 'images',
        cause: 'permission denied',
        file: 'web/public/images/generated',
      })
    } finally {
      chmodSync(clips, 0o755)
    }
  })

  it('names the act being read when it failed', async () => {
    const events = await opened(
      sample((project) => {
        project.scenes = { ...(project.scenes as object), from: { part: '../{part}.json' } }
      }),
    )
    const failed = events.at(-1)
    expect(failed).toMatchObject({ type: 'failed', step: 'scenes', act: 'Act I' })
  })
})
