import { afterAll, describe, expect, it } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { copyFileSync, cpSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { clipInputs, fingerprint, madeFrom } from '../../../core/fingerprint'
import type { ProjectSummary } from '../../../core/summary'
import { startServer } from '../../../server/index'
import { readPart } from '../../../services/workspace'
import { tempRepo } from '../../../../test/helpers'
import { unregisterDom } from '../../../../test/dom'

// The studio on a copy of the sample whose first line was recorded with another cue and longer
// words: the line is stale, and its row says what each was.
const root = tempRepo({})
cpSync(join(import.meta.dir, '../../../../test/fixtures/sample'), root, { recursive: true })
const projectFile = join(root, 'content-studio.json')
const read = await readPart(projectFile, 'act1', 'en')
if (!read?.ok) throw new Error('the sample part cannot be read')
const line = read.input.lines[0]!
const inputs = clipInputs(
  line,
  read.input.cast.speakers[line.speaker],
  read.input.cues,
  read.input.cast.pronounce,
  read.project.narration,
)!
const was = {
  ...inputs,
  cue: '[weary]',
  text: `${inputs.text} Truly.`,
  said: `${inputs.said} Truly.`,
}
writeFileSync(
  join(root, 'content-studio/narration/act1.lock.json'),
  JSON.stringify({
    [line.key]: {
      ...fingerprint(was),
      voice: was.voice,
      model: was.model,
      made: madeFrom(was),
      at: '2026-12-01T00:00:00.000Z',
    },
  }),
)
const clips = join(root, 'audio/narration/act1/en')
mkdirSync(clips, { recursive: true })
copyFileSync(join(root, 'audio/game-music/lantern-hall.wav'), join(clips, `${line.key}.mp3`))
writeFileSync(
  join(clips, 'manifest.json'),
  JSON.stringify({
    [line.key]: { file: `${line.key}.mp3`, speaker: line.speaker, duration: 1, words: [] },
  }),
)
const server = startServer({
  projectFile,
  port: 0,
  fish: null,
  transcriber: null,
  elevenlabs: null,
})
const realFetch = globalThis.fetch
afterAll(() => server.stop(true))

const { Request, Response, Headers } = globalThis
GlobalRegistrator.register()
Object.assign(globalThis, { Request, Response, Headers })
const { act, createElement } = await import('react')
const { createRoot } = await import('react-dom/client')
const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
const { LinesView } = await import('./LinesView')
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
afterAll(unregisterDom)

describe('a stale line’s row', () => {
  it('says what changed, old and new, with the changed words marked', async () => {
    globalThis.fetch = ((input: string, init?: RequestInit) =>
      realFetch(new URL(input, server.url), init)) as typeof fetch
    try {
      const { summary } = (await (await fetch('/api/project')).json()) as {
        summary: ProjectSummary
      }
      const container = document.createElement('div')
      document.body.append(container)
      const rendered = createRoot(container)
      await act(() =>
        rendered.render(
          createElement(
            QueryClientProvider,
            { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) },
            createElement(LinesView, {
              summary,
              part: summary.parts.find((p) => p.id === 'act1')!,
            }),
          ),
        ),
      )
      for (let i = 0; i < 200 && !container.querySelector('.line-detail mark'); i++)
        await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
      const detail = container.querySelector('.line-detail')!.textContent
      expect(detail).toMatch(/^the delivery cue, “weary” → “.+”; the wording, “.*Truly\.” → “.+”$/)
      expect(
        [...container.querySelectorAll('.line-detail mark')].map((m) => m.textContent),
      ).toContain('Truly.')
      await act(() => rendered.unmount())
    } finally {
      globalThis.fetch = realFetch
      document.body.innerHTML = ''
    }
  })
})
