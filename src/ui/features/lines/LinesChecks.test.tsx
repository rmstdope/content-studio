import { afterAll, describe, expect, it } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ProjectSummary } from '../../../core/summary'
import { projectJson, tempRepo } from '../../../../test/helpers'
import { createLimiter } from '../../../services/limit'
import { recordLine } from '../../../services/narration'
import { startServer } from '../../../server/index'
import { encode, fish } from '../../../server/test-support'
import { unregisterDom } from '../../../../test/dom'
import { valuesInEveryWindow } from '../../../../test/stylesheet'

// The studio itself, on a part with a clip that does not sound like its cast voice.
const root = tempRepo({
  'content-studio.json': projectJson(),
  'content-studio/narration/cast.json': { speakers: { narrator: { voice: 'v1' } } },
  'tts/act1/script.json': [
    { id: 'a', speaker: 'narrator', text: 'Once upon a time.' },
    { id: 'b', speaker: 'narrator', text: 'Twice.' },
  ],
})
const projectFile = join(root, 'content-studio.json')
for (const key of ['a', 'b']) {
  await recordLine(projectFile, 'act1', key, async () => fish, { encode, limiter: createLimiter() })
}
const lockFile = join(root, 'content-studio/narration/act1.lock.json')
const lock = JSON.parse(readFileSync(lockFile, 'utf8'))
lock.a.alike = 0.1
lock.b.alike = 0.9
// Both lines were heard in full; only `a` is weak, for its voice.
lock.a.heard = 1
lock.b.heard = 1
writeFileSync(lockFile, JSON.stringify(lock))
const server = startServer({
  projectFile,
  port: 0,
  fish: null,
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

async function until(ready: () => boolean) {
  for (let i = 0; i < 200 && !ready(); i++) {
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
  }
  expect(ready()).toBe(true)
}

describe('the checks on the lines page', () => {
  it('opens and closes under a line from the reason, the Heard number, h and Esc', async () => {
    globalThis.fetch = ((input: string, init?: RequestInit) =>
      realFetch(new URL(input, server.url), init)) as typeof fetch
    try {
      const { summary } = (await (await fetch('/api/project')).json()) as {
        summary: ProjectSummary
      }
      const container = document.createElement('div')
      document.body.append(container)
      const page = createRoot(container)
      await act(() =>
        page.render(
          createElement(
            QueryClientProvider,
            { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) },
            createElement(LinesView, { summary, part: summary.parts[0]! }),
          ),
        ),
      )
      await until(() => container.querySelector('.reason-btn') !== null)
      const reason = () => container.querySelector<HTMLButtonElement>('.reason-btn')!
      expect(reason().textContent).toBe("doesn't sound like Narrator's cast voice")
      const checks = () => container.querySelector('.line-checks')
      expect(checks()).toBeNull()

      // The reason opens the checks, pressing it again closes them.
      await act(() => reason().click())
      expect(checks()!.textContent).toContain("Doesn't sound like Narrator's cast voice.")
      await act(() => reason().click())
      expect(checks()).toBeNull()

      // Esc closes them, and focus returns to what was pressed.
      reason().focus()
      await act(() => reason().click())
      await act(() => {
        reason().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      })
      expect(checks()).toBeNull()
      expect(document.activeElement).toBe(reason())

      // The Heard number opens the checks of a line that passes too, so it is heard beside its cast voice.
      const rows = [...container.querySelectorAll<HTMLTableRowElement>('tr[data-key]')]
      expect(rows.map((r) => r.dataset.key)).toContain('a')
      const heardOf = (key: string) =>
        container.querySelector<HTMLButtonElement>(`tr[data-key="${key}"] .heard-btn`)
      expect(heardOf('a')).not.toBeNull()
      await act(() => heardOf('a')!.click())
      expect(checks()).not.toBeNull()
      await act(() => heardOf('a')!.click())
      expect(checks()).toBeNull()

      // h on a row opens them, and Esc gives focus back to the row.
      const row = container.querySelector<HTMLTableRowElement>('tr[data-key="a"]')!
      row.focus()
      await act(() => {
        row.dispatchEvent(new KeyboardEvent('keydown', { key: 'h', bubbles: true }))
      })
      expect(checks()).not.toBeNull()
      await act(() => {
        row.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      })
      expect(checks()).toBeNull()
      expect(document.activeElement).toBe(row)
      expect(container.querySelector('.keys-hint')!.textContent).toContain('h the checks')

      // Only the weak line shows its share in the weak colour; a line that passes can still be pressed.
      const all = [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
      await act(() => all.find((t) => t.textContent!.startsWith('All'))!.click())
      const colour = (key: string) => valuesInEveryWindow(heardOf(key)!, 'color').at(-1)
      expect(heardOf('a')!.textContent).toBe('100%')
      expect(heardOf('b')!.textContent).toBe('100%')
      expect(colour('a')).toEndWith('var(--status-weak)')
      expect(colour('b')).not.toContain('var(--status-weak)')
      await act(() => heardOf('b')!.click())
      expect(checks()).not.toBeNull()
      await act(() => page.unmount())
    } finally {
      globalThis.fetch = realFetch
      document.body.innerHTML = ''
    }
  })
})
