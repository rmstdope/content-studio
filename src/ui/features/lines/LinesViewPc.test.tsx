import { afterAll, describe, expect, it } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { join } from 'node:path'
import type { ProjectSummary } from '../../../core/summary'
import { unregisterDom } from '../../../../test/dom'
import { projectJson, tempRepo } from '../../../../test/helpers'
import { pcCard } from '../../../../test/pcCard'
import { startServer } from '../../../server/index'
import { encode, fish } from '../../../server/test-support'

// The studio itself, as on a Linux PC whose check of a take fails.
const root = tempRepo({
  'content-studio.json': projectJson(),
  'content-studio/narration/cast.json': { speakers: { narrator: { voice: 'v1' } } },
  'tts/act1/script.json': [{ id: 'a', speaker: 'narrator', text: 'Once upon a time.' }],
})
const server = startServer({
  projectFile: join(root, 'content-studio.json'),
  port: 0,
  fish,
  encode,
  transcriber: {
    transcribe: async () => {
      throw new Error('Whisper: OutOfMemoryError: CUDA out of memory.')
    },
    close() {},
  },
  lineChecking: pcCard(),
})
const realFetch = globalThis.fetch
afterAll(() => server.stop(true))

// A DOM for this file only: React reads `window` when react-dom loads, so it is imported after.
// The studio runs in this process, so it keeps Bun's own fetch classes, not the DOM's.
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

describe('a line recorded on a PC whose check fails', () => {
  it('is kept, said under the line, and offered for measuring', async () => {
    globalThis.fetch = ((input: string, init?: RequestInit) =>
      realFetch(new URL(input, server.url), {
        ...init,
        headers: { ...(init?.headers as Record<string, string>), origin: server.url.origin },
      })) as typeof fetch
    const container = document.createElement('div')
    document.body.append(container)
    const rendered = createRoot(container)
    try {
      const { summary } = (await (await fetch('/api/project')).json()) as {
        summary: ProjectSummary
      }
      const part = summary.parts.find((p) => p.id === 'act1')!
      await act(() =>
        rendered.render(
          createElement(
            QueryClientProvider,
            { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) },
            createElement(LinesView, { summary, part }),
          ),
        ),
      )
      const record = () => container.querySelector<HTMLButtonElement>('.row-record')
      await until(() => !!record())
      await act(() => record()!.click())
      for (let i = 0; i < 50 && !container.querySelector('.row-unchecked'); i++) {
        await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
      }
      expect(container.querySelector('table')!.textContent).toContain('Recorded, but not checked')
      expect(container.querySelector('.row-unchecked')!.textContent).toBe(
        'Recorded, but not checked. The NVIDIA card ran out of memory. Close other programs that use it, then measure the clip.Measure the clip',
      )
      const measure = [...container.querySelectorAll('button')].find(
        (b) => b.textContent === 'Measure the clip',
      )!
      // A run that cannot start says why under the line.
      const studio = globalThis.fetch
      globalThis.fetch = ((input: string, init?: RequestInit) =>
        init?.method === 'POST' && input.includes('/jobs')
          ? Promise.resolve(
              Response.json({ error: 'A generation is already running.' }, { status: 409 }),
            )
          : studio(input, init)) as typeof fetch
      await act(() => measure.click())
      await until(() => (container.textContent ?? '').includes('A generation is already running.'))
      globalThis.fetch = studio
      await act(() => measure.click())
      await until(() => (container.textContent ?? '').includes('a: not measured.'))
    } finally {
      await act(() => rendered.unmount())
      globalThis.fetch = realFetch
      document.body.innerHTML = ''
    }
  })
})
