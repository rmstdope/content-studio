import { afterAll, afterEach, describe, expect, it } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { projectJsonSchema } from '../../../core/projectSchema'
import { unregisterDom } from '../../../../test/dom'

// A DOM for this file only: React reads `window` when react-dom loads, so it is imported after.
GlobalRegistrator.register()
const { act, createElement } = await import('react')
const { createRoot } = await import('react-dom/client')
const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
const { SettingsView } = await import('./SettingsView')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const realFetch = globalThis.fetch
const cleanups: (() => void)[] = []
afterEach(() => {
  globalThis.fetch = realFetch
  cleanups.splice(0).forEach((c) => c())
})
afterAll(unregisterDom)

const schema: unknown = JSON.parse(projectJsonSchema())

const file = {
  version: 2,
  name: 'Sample Quest',
  parts: [{ id: 'act1', title: 'Act I' }],
  narration: { output: { channels: 2, colour: 'red' } },
  voices: { narrator: 'warm' },
}

/** Renders the page with the studio answering `answer`; with none, it never answers. */
async function render(answer: unknown, props: { section?: string; unfit?: string } = {}) {
  globalThis.fetch = (() =>
    answer === undefined
      ? new Promise(() => {})
      : Promise.resolve(Response.json(answer))) as unknown as typeof fetch
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  cleanups.push(() => {
    act(() => root.unmount())
    container.remove()
  })
  act(() =>
    root.render(createElement(QueryClientProvider, { client }, createElement(SettingsView, props))),
  )
  await act(() => new Promise<void>((r) => setTimeout(r, 10)))
  return container
}

const read = { ok: true, file, schema }

const row = (container: Element, key: string) =>
  [...container.querySelectorAll('.setting')].find(
    (r) => r.querySelector('.setting-key')?.textContent === key,
  )!

const textOf = (element: Element, selector: string) =>
  [...element.querySelectorAll(selector)].map((e) => e.textContent)

const LEAD =
  "Every setting in this game's project file, content-studio.json. To change one, edit the file."

describe('the Settings page', () => {
  it('has its heading and lead line, and says it is reading until the file is here', async () => {
    const container = await render(undefined)
    expect(container.querySelector('.crumbs')!.textContent).toBe('Project')
    expect(container.querySelector('h1')!.textContent).toBe('Settings')
    expect(container.textContent).toContain(LEAD)
    expect(textOf(container, '.panel')).toEqual(['Reading the project file…'])
  })

  it('links to each section, and has a card for each, the unknown one last', async () => {
    const container = await render(read)
    const names = ['Project', 'Narration', 'Music', 'Images', 'Sound effects', 'Scenes']
    expect(textOf(container, '.settings-jumps a')).toEqual(names)
    expect(textOf(container, 'h2')).toEqual([...names, 'Not known to the studio'])
    expect(container.textContent).toContain("Settings in the file that the studio doesn't know.")
    expect(textOf(container, 'h3')).toContain('Making takes · Fish Audio')
  })

  it('reads a setting: name, explanation, file name, value, chips and default', async () => {
    const channels = row(await render(read), 'narration.output.channels')
    expect(textOf(channels, 'strong')).toEqual(['Channels'])
    expect(textOf(channels, '.setting-about')).toEqual(['Mono (1) or stereo (2).'])
    expect(textOf(channels, '.setting-text')).toEqual(['2'])
    expect(textOf(channels, '.setting-choices span')).toEqual(['1', '2'])
    expect(textOf(channels, '.setting-choices .chosen')).toEqual(['2'])
    expect(textOf(channels, '.setting-meta')).toEqual(['Default 1'])
    expect(textOf(channels, '.setting-tag')).toEqual([])
  })

  it('dims a left-out setting and tags it, and tags an unknown one', async () => {
    const container = await render(read)
    const speed = row(container, 'narration.generate.fish.speed')
    expect(speed.classList.contains('left-out')).toBe(true)
    expect(textOf(speed, '.setting-tag')).toEqual(['Default'])
    expect(textOf(speed, '.setting-meta')).toEqual(['Not in the file · more than 0'])
    const colour = row(container, 'narration.output.colour')
    expect(colour.classList.contains('left-out')).toBe(false)
    expect(textOf(colour, '.setting-tag')).toEqual(['Not a setting the studio knows'])
    expect(textOf(colour, '.setting-text')).toEqual(['"red"'])
    expect(textOf(colour, '.setting-about')).toEqual([])
  })

  it('puts a list in the box, a line each, with its count', async () => {
    const parts = row(await render(read), 'parts')
    expect(textOf(parts, '.setting-box li')).toEqual(['act1Act I'])
    expect(textOf(parts, '.setting-meta')).toEqual(['1 part'])
  })

  it('moves the view and focus to a card from its link, and leaves the address', async () => {
    window.location.hash = '#/settings'
    const container = await render(read)
    const links = [...container.querySelectorAll<HTMLAnchorElement>('.settings-jumps a')]
    expect(links[2]!.getAttribute('href')).toBe('#/settings?section=music')
    act(() => links[2]!.click())
    expect(document.activeElement!.textContent).toBe('Music')
    expect(window.location.hash).toBe('#/settings')
  })

  it('goes to the section its address names once the file is read', async () => {
    await render(read, { section: 'scenes' })
    expect(document.activeElement!.textContent).toBe('Scenes')
  })

  it('says why the file could not be read, with no cards', async () => {
    const container = await render({ ok: false, reason: 'not valid JSON: oh' })
    const alert = container.querySelector('[role="alert"]')!
    expect(textOf(alert, 'strong')).toEqual(["Couldn't read the project file."])
    expect(textOf(alert, 'span')).toEqual(['not valid JSON: oh', 'content-studio.json'])
    expect(container.querySelector('h2')).toBeNull()
  })

  it('gives way to what it is told to show when the file reads but the studio refuses it', async () => {
    expect((await render(read, { unfit: 'Fix the file' })).textContent).toBe('Fix the file')
    const broken = await render({ ok: false, reason: 'gone' }, { unfit: 'Fix the file' })
    expect(broken.textContent).not.toContain('Fix the file')
    expect(broken.querySelector('[role="alert"]')).not.toBeNull()
  })
})
