import { afterAll, describe, expect, it } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { cpSync } from 'node:fs'
import { join } from 'node:path'
import type { ProjectSummary } from '../../../core/summary'
import { tempRepo } from '../../../../test/helpers'
import { startServer } from '../../../server/index'
import { unregisterDom } from '../../../../test/dom'

// The studio itself, on a copy of the sample: the two editors in a line's row are the page's own.
const root = tempRepo({})
cpSync(join(import.meta.dir, '../../../../test/fixtures/sample'), root, { recursive: true })
const server = startServer({
  projectFile: join(root, 'content-studio.json'),
  port: 0,
  fish: null,
  transcriber: null,
  elevenlabs: null,
})
const realFetch = globalThis.fetch

// A DOM for this file only: React reads `window` when react-dom loads, so it is imported after.
// The studio runs in this process, so it keeps Bun's own fetch classes, not the DOM's.
const { Request, Response, Headers } = globalThis
GlobalRegistrator.register()
Object.assign(globalThis, { Request, Response, Headers })
const { act, createElement } = await import('react')
const { createRoot } = await import('react-dom/client')
const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
const { LinesView } = await import('./LinesView')
const { pressBlankThenEscape } = await import('../../../../test/pressBlank')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const container = document.createElement('div')
document.body.append(container)
const page = createRoot(container)
globalThis.fetch = ((input: string, init?: RequestInit) =>
  realFetch(new URL(input, server.url), init)) as typeof fetch

afterAll(async () => {
  await act(() => page.unmount())
  globalThis.fetch = realFetch
  server.stop(true)
  await unregisterDom()
})

const { summary } = (await (await fetch('/api/project')).json()) as { summary: ProjectSummary }
await act(() =>
  page.render(
    createElement(
      QueryClientProvider,
      { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) },
      createElement(LinesView, {
        summary,
        part: summary.parts.find((p) => p.id === 'act1')!,
        language: 'en',
      }),
    ),
  ),
)
for (let i = 0; i < 200 && !container.querySelector('tr[data-key]'); i++) {
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
}

const q = (selector: string) => container.querySelector<HTMLElement>(selector)

for (const [name, opener, editor, hint] of [
  ['a line’s cue', 'tr[data-key] .cue-button', '.cue-edit', '.cue-actions'],
  ['a line’s note', 'tr[data-key] .note-add', '.note-edit', '.cue-actions'],
] as const) {
  describe(`the editor of ${name}, on Escape`, () => {
    for (const [from, spot] of [
      ['a blank spot', hint],
      ['Cancel', 'Cancel'],
    ] as const) {
      it(`closes after a press on ${from}`, async () => {
        await act(async () => q(opener)!.click())
        expect(q(editor) !== null).toBe(true)
        const found =
          spot === 'Cancel'
            ? [...q(editor)!.querySelectorAll('button')].find((b) => b.textContent === spot)!
            : q(`${editor} ${spot}`)!
        let heard = false
        const hear = () => (heard = true)
        document.addEventListener('keydown', hear)
        await act(async () => pressBlankThenEscape(found))
        document.removeEventListener('keydown', hear)
        expect(heard).toBe(false)
        expect(q(editor) !== null).toBe(false)
      })
    }
  })
}
