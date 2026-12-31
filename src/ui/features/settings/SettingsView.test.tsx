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
  "Every setting in this game's project file, content-studio.json. Change one where it says Change; the rest are changed in the file."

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
    const names = ['Project', 'Narration', 'Music', 'Images', 'Meshes', 'Sound effects', 'Scenes']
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

const editable = {
  version: 2,
  name: 'Sample Quest',
  partLabel: 'Act',
  parts: [{ id: 'act1', title: 'Act I' }],
  languages: ['en', 'sv'],
  narration: { generate: { soundAlike: { en: [['read', 'red']] } } },
  music: {},
  scenes: {},
}

/** The studio as the editing tests answer it, and what it was sent. */
const studio = {
  file: editable as Record<string, unknown>,
  effect: {
    ok: true,
    effect: {
      kind: 'clips',
      wording: 'fish',
      count: 162,
      voices: 4,
      parts: [1, 2],
      back: { count: 0, voices: 0, parts: [] },
    },
  } as unknown,
  saved: null as unknown,
  asked: [] as string[],
  put: [] as unknown[],
}

/** Renders the page against `studio`, whose save writes into its file unless it refuses. */
async function open(file: Record<string, unknown> = editable) {
  Object.assign(studio, { file, asked: [], put: [], saved: null })
  studio.effect = {
    ok: true,
    effect: {
      kind: 'clips',
      wording: 'fish',
      count: 162,
      voices: 4,
      parts: [1, 2],
      back: { count: 0, voices: 0, parts: [] },
    },
  }
  const container = await render(undefined)
  cleanups.splice(0).forEach((c) => c())
  container.remove()
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    if (init?.method === 'PUT') {
      studio.put.push(JSON.parse(String(init.body)))
      return Response.json(studio.saved ?? studio.effect)
    }
    if (url.startsWith('/api/settings/effect')) {
      studio.asked.push(url)
      return Response.json(studio.effect)
    }
    return Response.json({ ok: true, file: studio.file, schema })
  }) as unknown as typeof fetch
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const page = document.createElement('div')
  document.body.append(page)
  const root = createRoot(page)
  cleanups.push(() => {
    act(() => root.unmount())
    page.remove()
  })
  act(() =>
    root.render(createElement(QueryClientProvider, { client }, createElement(SettingsView, {}))),
  )
  await until(() => page.querySelector('.setting'))
  return page
}

/** Waits for `done` to be truthy. */
async function until(done: () => unknown) {
  for (let i = 0; i < 200 && !done(); i++) {
    await act(() => new Promise<void>((r) => setTimeout(r, 10)))
  }
  expect(Boolean(done())).toBe(true)
}

const TEMPERATURE = 'narration.generate.fish.temperature'

/** An answer where 4 clips come back, and `out` go out of date. */
const back = (out: { count: number; voices: number; parts: number[] }) => ({
  ok: true,
  effect: {
    kind: 'clips',
    wording: 'fish',
    ...out,
    back: { count: 4, voices: 2, parts: [1] },
  },
})

const change = (page: Element, key: string) =>
  row(page, key).querySelector<HTMLButtonElement>('button.setting-change')!

const panel = (page: Element) => page.querySelector<HTMLFormElement>('form.setting-editor')

const press = (page: Element, name: string) =>
  act(async () =>
    [...panel(page)!.querySelectorAll<HTMLButtonElement>('button')]
      .find((b) => b.textContent === name)!
      .click(),
  )

const saveButton = (page: Element) =>
  [...panel(page)!.querySelectorAll('button')].find((b) => b.type === 'submit')!

/** Types into a field of the panel, as React hears it. */
const type = (page: Element, label: string, value: string) =>
  act(async () => {
    const input = panel(page)!.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })

const box = (page: Element) => panel(page)!.querySelector('.setting-fx')?.textContent

describe('changing a setting', () => {
  it('has a Change link on the changeable rows only, and links elsewhere for the rest', async () => {
    const page = await open()
    expect(change(page, TEMPERATURE).textContent).toBe('Change')
    expect(change(page, 'name')).toBeNull()
    expect(change(page, 'narration.output.lufs')).toBeNull()
    expect(change(page, 'scenes.output.lufs')).toBeNull()
    const link = (key: string) =>
      [...row(page, key).querySelectorAll('a')].map((a) => [a.textContent, a.getAttribute('href')])
    expect(link('narration.models.fish.draft')).toEqual([
      ['Change on Setup', '#/setup?section=models'],
    ])
    expect(link('narration.generate.elevenlabs.style')).toEqual([
      ['Change on Setup', '#/setup?section=voice'],
    ])
    expect(link('narration.generate.soundAlike')).toEqual([
      ['Change on Characters', '#/characters?language=en&section=sound-alike'],
      ['Change on Characters', '#/characters?language=sv&section=sound-alike'],
    ])
    expect(textOf(row(page, 'narration.generate.soundAlike'), '.setting-text')).toEqual([
      'read = red',
      'none',
    ])
  })

  it('opens one row at a time under it, with the focus in its control', async () => {
    const page = await open()
    await act(async () => change(page, TEMPERATURE).click())
    expect(panel(page)!.querySelector('.setting-editor-title')!.textContent).toBe('New temperature')
    expect(panel(page)!.textContent).toContain('Now 0.7 · from 0 to 1')
    expect(document.activeElement!.getAttribute('aria-label')).toBe('New temperature')
    expect(change(page, TEMPERATURE)).toBeNull()
    expect(box(page)).toBe('That’s the value it has now.'.replace('’', "'"))
    expect(saveButton(page).getAttribute('aria-disabled')).toBe('true')

    await act(async () => change(page, 'narration.generate.takes').click())
    expect(page.querySelectorAll('form.setting-editor').length).toBe(1)
    expect(panel(page)!.querySelector('.setting-editor-title')!.textContent).toBe('New takes')
  })

  it('works out what the value affects, and saves it', async () => {
    const page = await open()
    await act(async () => change(page, TEMPERATURE).click())
    await type(page, 'New temperature', '0.8')
    expect(box(page)).toBe('Working out what this affects…')
    expect(saveButton(page).getAttribute('aria-disabled')).toBe('true')
    await until(() => box(page)!.startsWith('162 narration clips will be out of date.'))
    expect(panel(page)!.querySelector('.setting-fx')!.classList.contains('warm')).toBe(true)
    studio.file = { ...editable, description: 'saved' }
    await act(async () => saveButton(page).click())
    await until(() => !panel(page))
    expect(studio.put).toEqual([{ key: TEMPERATURE, value: 0.8, was: 0.7 }])
    expect(row(page, TEMPERATURE).textContent).toContain('Saved · 162 clips now out of date')
    expect(document.activeElement).toBe(change(page, TEMPERATURE))
    // Opening another row drops the line.
    await act(async () => change(page, 'description').click())
    expect(page.textContent).not.toContain('Saved ·')
  })

  it('says in green what comes back up to date, before and after the save', async () => {
    const page = await open()
    studio.effect = back({ count: 0, voices: 0, parts: [] })
    await act(async () => change(page, TEMPERATURE).click())
    await type(page, 'New temperature', '0.8')
    await until(() => box(page)!.startsWith('4 narration clips will be up to date again.'))
    expect(panel(page)!.querySelector('.setting-fx')!.classList.contains('good')).toBe(true)
    await act(async () => saveButton(page).click())
    await until(() => !panel(page))
    expect(row(page, TEMPERATURE).textContent).toContain('Saved · 4 clips up to date again')
  })

  it('says both in one box when the value does both', async () => {
    const page = await open()
    studio.effect = back({ count: 3, voices: 2, parts: [2] })
    await act(async () => change(page, TEMPERATURE).click())
    await type(page, 'New temperature', '0.8')
    await until(() => box(page)!.startsWith('3 narration clips'))
    expect(box(page)).toContain('until you make it. 4 others will be up to date again. They')
    expect(
      [...panel(page)!.querySelectorAll('.setting-fx strong')].map((s) => s.textContent),
    ).toEqual(['3 narration clips will be out of date.', '4 others will be up to date again.'])
  })

  it('says a value is not allowed, and offers the default', async () => {
    const page = await open()
    await act(async () => change(page, TEMPERATURE).click())
    await type(page, 'New temperature', '1.4')
    expect(panel(page)!.querySelector('.setting-problem')!.textContent).toBe('Must be from 0 to 1.')
    expect(box(page)).toBeUndefined()
    expect(saveButton(page).getAttribute('aria-disabled')).toBe('true')
    await type(page, 'New temperature', '')
    expect(panel(page)!.querySelector('.setting-problem')!.textContent).toBe('Must be from 0 to 1.')
    await press(page, 'Use default (0.7)')
    expect(panel(page)!.querySelector('.setting-problem')).toBeNull()
    expect(box(page)).toBe("That's the value it has now.")
    expect(studio.asked).toEqual([])
  })

  it('says what changes from now on without asking the studio', async () => {
    const page = await open()
    await act(async () => change(page, 'narration.generate.transcriber').click())
    await press(page, 'none')
    expect(box(page)).toBe(
      'Nothing already made is affected. Takes made from now on are checked with it.',
    )
    expect(studio.asked).toEqual([])
    expect(saveButton(page).getAttribute('aria-disabled')).toBeNull()
  })

  it('has a phrase field for each language', async () => {
    const page = await open()
    await act(async () => change(page, 'narration.audition.phrase').click())
    await type(page, 'New audition phrase, sv', 'Hej.')
    await act(async () => saveButton(page).click())
    await until(() => studio.put.length)
    expect(studio.put).toEqual([
      { key: 'narration.audition.phrase', value: { sv: 'Hej.' }, was: {} },
    ])
  })

  it('closes on Cancel and Escape without writing, and gives the focus back', async () => {
    const page = await open()
    await act(async () => change(page, TEMPERATURE).click())
    await press(page, 'Cancel')
    expect(panel(page)).toBeNull()
    expect(document.activeElement).toBe(change(page, TEMPERATURE))
    await act(async () => change(page, TEMPERATURE).click())
    await act(async () => {
      panel(page)!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(panel(page)).toBeNull()
    expect(studio.put).toEqual([])
  })

  it('keeps the value and says why when the file could not be written', async () => {
    const page = await open()
    studio.saved = { ok: false, problems: [{ message: 'permission denied' }] }
    await act(async () => change(page, TEMPERATURE).click())
    await type(page, 'New temperature', '0.8')
    await until(() => box(page)!.startsWith('162'))
    await act(async () => saveButton(page).click())
    await until(() => panel(page)!.querySelector('[role="alert"]'))
    const alert = panel(page)!.querySelector('[role="alert"]')!
    expect(textOf(alert, 'strong')).toEqual(["Couldn't save the project file."])
    expect(textOf(alert, 'span')).toEqual(['permission denied'])
    expect(panel(page)!.querySelector('.setting-fx.warm')!.textContent).toStartWith('162')
    expect(saveButton(page).getAttribute('aria-disabled')).toBeNull()
  })

  it('stays refused after the file changed under the panel, however often Save is pressed', async () => {
    const page = await open()
    studio.saved = { ok: false, problems: [{ message: 'changed since the page was read' }] }
    await act(async () => change(page, TEMPERATURE).click())
    await type(page, 'New temperature', '0.8')
    await until(() => box(page)!.startsWith('162'))
    // Somebody writes another value by hand, which the refused save brings to the page.
    studio.file = { ...editable, narration: { generate: { fish: { temperature: 0.2 } } } }
    await act(async () => saveButton(page).click())
    await until(() => panel(page)!.textContent!.includes('Now 0.2'))
    await act(async () => saveButton(page).click())
    await until(() => studio.put.length === 2)
    expect(studio.put.map((p) => (p as { was: unknown }).was)).toEqual([0.7, 0.7])
  })

  it('says why when what a value affects cannot be worked out', async () => {
    const page = await open()
    studio.effect = { ok: false, problems: [{ message: 'the file is gone' }] }
    await act(async () => change(page, TEMPERATURE).click())
    await type(page, 'New temperature', '0.8')
    await until(() => panel(page)!.querySelector('[role="alert"]'))
    expect(panel(page)!.querySelector('[role="alert"]')!.textContent).toBe(
      "Couldn't work out what this affects.the file is gone",
    )
    expect(saveButton(page).getAttribute('aria-disabled')).toBe('true')
  })

  it('names the folder when what a value affects cannot be read (as-5ior)', async () => {
    const page = await open()
    const answer = globalThis.fetch
    globalThis.fetch = (async (url: string, init?: RequestInit) =>
      url.startsWith('/api/settings/effect')
        ? Response.json(
            { error: { cause: 'permission denied', file: 'audio/act1' } },
            { status: 500 },
          )
        : answer(url, init)) as unknown as typeof fetch
    await act(async () => change(page, TEMPERATURE).click())
    await type(page, 'New temperature', '0.8')
    await until(() => panel(page)!.querySelector('[role="alert"]'))
    expect(panel(page)!.querySelector('[role="alert"]')!.textContent).toBe(
      "Couldn't work out what this affects.audio/act1: permission denied",
    )
  })
})
