import { afterAll, beforeEach, describe, expect, it } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import type { ModelsAnswer } from '../../api'
import { LINE, unreached } from '../../../../test/studioStopped'
import { studioAction } from '../../studioStopped'
import { unregisterDom } from '../../../../test/dom'

// A DOM for this file only: React reads `window` when react-dom loads, so it is imported after.
GlobalRegistrator.register()
const { act, createElement } = await import('react')
const { createRoot } = await import('react-dom/client')
const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
const { ModelsPanel } = await import('./ModelsPanel')
const { pressBlankThenEscape } = await import('../../../../test/pressBlank')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const cleanups: (() => void)[] = []
afterAll(async () => {
  cleanups.forEach((c) => c())
  await unregisterDom()
})

const installed = {
  balanced: true,
  quick: true,
  quickest: true,
  careful: true,
  short: true,
  shortest: true,
  eleven: true,
}

type Images = Extract<ModelsAnswer, { ok: true }>['images']
type Effects = Extract<ModelsAnswer, { ok: true }>['effects']

const answer = (
  music: Extract<ModelsAnswer, { ok: true }>['music'],
  images: Images = null,
  effects: Effects = null,
): ModelsAnswer => ({
  ok: true,
  file: 'content-studio.json',
  models: { audition: 's2.1-pro-free', draft: 's2.1-pro-free', final: 's2.1-pro-free' },
  elevenlabs: { audition: 'eleven_v3', draft: 'eleven_v3', final: 'eleven_v3' },
  elevenTts: { stability: 0.5, similarityBoost: 0.75, style: 0 },
  castsEleven: false,
  dialog: { lines: 0, bytes: 0 },
  recorded: {},
  music,
  images,
  effects,
  busy: null,
})

let reply: () => Promise<Response>
const put: unknown[] = []
beforeEach(() => {
  put.length = 0
  reply = async () => new Response(JSON.stringify({ ok: true }))
  globalThis.fetch = (async (url: unknown, init?: RequestInit) => {
    if (init?.method === 'PUT' && String(url) === '/api/music/model') {
      put.push(JSON.parse(String(init.body)))
      return reply()
    }
    return new Response('{}')
  }) as typeof fetch
})

function render(data: ModelsAnswer, props: { section?: 'models' | 'voice' } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } })
  client.setQueryData(['models'], data)
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  cleanups.push(() => act(() => root.unmount()))
  act(() =>
    root.render(createElement(QueryClientProvider, { client }, createElement(ModelsPanel, props))),
  )
  const menu = () => container.querySelector<HTMLSelectElement>('select[aria-label="Music model"]')
  const pick = (value: string) =>
    act(async () => {
      menu()!.value = value
      menu()!.dispatchEvent(new Event('change', { bubbles: true }))
    })
  return { container, menu, pick, client }
}

describe('the Music row of the Models panel', () => {
  it('on a PC leaves out what it can’t run, and says what the shown model waits for', () => {
    const cannotRun = ['quick', 'quickest', 'short', 'shortest'] as const
    const pc = {
      model: 'careful' as const,
      installed,
      loops: [],
      cannotRun: [...cannotRun],
      noCard: ['balanced' as const, 'careful' as const],
      times: { careful: { seconds: 200, perSecond: 1 } },
    }
    const page = render(answer(pc))
    expect([...page.menu()!.options].map((o) => o.value)).toEqual(['balanced', 'careful', 'eleven'])
    expect(page.menu()!.options[1]!.textContent).toBe('Careful · XL sft · 4B — about 3¼ min a take')
    expect(page.container.querySelector('.mrow .warnline')!.textContent).toBe(
      'needs the NVIDIA card',
    )
    const noGit = render(answer({ ...pc, noCard: [], noGit: ['balanced', 'careful'] }))
    expect(noGit.container.querySelector('.mrow .warnline')!.textContent).toBe('needs git')
    const named = render(answer({ ...pc, model: 'quick', noCard: [] }))
    expect(named.menu()!.value).toBe('quick')
    expect(named.menu()!.selectedOptions[0]!.textContent).toBe('Quick · XL turbo · 1.7B')
    expect(named.container.querySelector('.mrow .warnline')!.textContent).toBe(
      "can't run on this computer",
    )
  })

  it('is a fourth row with its purpose, one menu of whole recipes, and Free', () => {
    const page = render(answer({ model: 'balanced', installed, loops: [90, 25] }))
    const rows = [...page.container.querySelectorAll('.mrow .mname')].map((n) => n.textContent)
    expect(rows).toEqual(['Audition', 'Draft', 'Final', 'Music'])
    const text = page.container.textContent!
    expect(text).toContain(
      "Loops and stingers, made on this computer. A track's takes can use another.",
    )
    expect(text).toContain(
      'Which model records each stage of the voices, and which makes the music.',
    )
    expect(page.menu()!.value).toBe('balanced')
    expect([...page.menu()!.options].map((o) => o.textContent)).toEqual([
      'Balanced · XL turbo · 4B — about 2¼ min a take',
      'Quick · XL turbo · 1.7B — about 1 min a take',
      'Quickest · Turbo · 1.7B — about 40 s a take',
      'Careful · XL sft · 4B — about 4 min a take',
      'Short · Stable Audio Open 1.0 — about 105 s a take',
      'Shortest · Stable Audio Open Small — about 1 s a take',
      'Eleven Music · ElevenLabs, in the cloud — about 1 min a take, $0.15 a minute of music',
    ])
    expect([...page.menu()!.querySelectorAll('optgroup')].map((g) => g.label)).toEqual([
      'ACE-Step · any length',
      'Stable Audio · short music only',
      'ElevenLabs · in the cloud, paid',
    ])
    expect(page.menu()!.closest('.mmenu')!.textContent).toContain('Free')
  })

  it('says whose time the menu states, only for a model whose time follows the length', () => {
    const line = 'Times are for a loop that plays 1:00. A longer one takes longer.'
    for (const model of ['balanced', 'quick', 'quickest', 'careful'] as const) {
      const page = render(answer({ model, installed, loops: [90] }))
      expect(page.container.querySelector('.mshort')!.textContent).toBe(line)
    }
    for (const model of ['short', 'shortest', 'eleven'] as const) {
      const page = render(answer({ model, installed, loops: [90] }))
      expect(page.container.textContent).not.toContain(line)
    }
  })

  it('says Eleven Music is made in the cloud and paid, and that it needs a key when there is none', () => {
    const page = render(answer({ model: 'eleven', installed, loops: [90] }))
    const text = page.container.textContent!
    expect(text).toContain(
      "Loops and stingers, made by ElevenLabs in the cloud. A track's takes can use another.",
    )
    expect(page.menu()!.closest('.mmenu')!.querySelector('.price')!.textContent).toBe(
      '$0.15 a minute',
    )
    expect(page.menu()!.closest('.mmenu')!.querySelector('.free')).toBeNull()
    expect(page.container.querySelector('.warnline')).toBeNull()
    const keyless = render(
      answer({ model: 'eleven', installed: { ...installed, eleven: false }, loops: [90] }),
    )
    expect(keyless.container.querySelector('.warnline')!.textContent).toBe(
      'needs an ElevenLabs key',
    )
  })

  it('wraps its closed words in a face, so its longest entry cannot widen the page', () => {
    // A native select is as wide as its longest option (Eleven Music's), which pushed Setup
    // sideways in a narrow window; the face shows the chosen entry and wraps it instead.
    const page = render(answer({ model: 'balanced', installed, loops: [90, 25] }))
    const face = page.menu()!.closest('.menu-face')
    expect(face).not.toBeNull()
    expect(face!.firstElementChild!.textContent).toBe(
      'Balanced · XL turbo · 4B — about 2¼ min a take',
    )
    const eleven = render(answer({ model: 'eleven', installed, loops: [90] }))
    expect(eleven.menu()!.closest('.menu-face')!.firstElementChild!.textContent).toBe(
      'Eleven Music · ElevenLabs, in the cloud — about 1 min a take, $0.15 a minute of music',
    )
  })

  it('is not shown, with the old introduction, in a project without music', () => {
    const page = render(answer(null))
    expect(page.menu()).toBeNull()
    expect(page.container.textContent).toContain('Which Fish model records each stage.')
  })

  it('saves a pick at once, with no question, and says Saving… while it does', async () => {
    let finish: (r: Response) => void = () => {}
    reply = () => new Promise((resolve) => (finish = resolve))
    const page = render(answer({ model: 'balanced', installed, loops: [90, 25] }))
    await page.pick('quick')
    expect(put).toEqual([{ model: 'quick', was: 'balanced' }])
    expect(page.menu()!.value).toBe('quick')
    expect(page.menu()!.getAttribute('aria-disabled')).toBe('true')
    expect(page.menu()!.getAttribute('data-why')).toBe('Wait for the save to finish.')
    expect(page.container.textContent).toContain('Saving…')
    await act(async () => finish(new Response(JSON.stringify({ ok: true }))))
    expect(page.container.textContent).not.toContain('Saving…')
  })

  it('says a save failed, goes back to the saved model, and offers Keep and Try again', async () => {
    reply = async () =>
      new Response(
        JSON.stringify({
          ok: false,
          problems: [{ file: 'a', path: 'music.model', message: 'disk full' }],
        }),
        { status: 409 },
      )
    const page = render(answer({ model: 'balanced', installed, loops: [90, 25] }))
    await page.pick('quick')
    const box = page.container.querySelector('[role="alert"]')!
    expect(box.textContent).toContain('Quick could not be saved as the music model.')
    expect(box.textContent).toContain(
      'content-studio.json could not be saved: disk full. Nothing was changed.',
    )
    expect(page.menu()!.value).toBe('balanced')
    const buttons = [...box.querySelectorAll('button')].map((b) => b.textContent)
    expect(buttons).toEqual(['Keep Balanced', 'Try again'])
    expect(document.activeElement).toBe(box.querySelectorAll('button')[1] ?? null)
    await act(async () => box.querySelectorAll('button')[1]!.click())
    expect(put).toHaveLength(2)
  })

  it('shows the studio line alone when no studio answers the music model save', async () => {
    reply = () => unreached('')
    const page = render(answer({ model: 'balanced', installed, loops: [90, 25] }))
    await page.pick('quick')
    for (let i = 0; i < 50 && !page.container.querySelector('[role="alert"]'); i++) {
      await act(() => new Promise((resolve) => setTimeout(resolve, 10)))
    }
    const box = page.container.querySelector('[role="alert"]')!
    expect(box.querySelector('.notice-text')!.textContent).toBe(LINE)
    expect([...box.querySelectorAll('button')].map((b) => b.textContent)).toContain('Try again')
    // The person is elsewhere by then: dropping the notice takes no focus from there.
    const elsewhere = document.createElement('button')
    page.container.append(elsewhere)
    elsewhere.focus()
    await act(async () => studioAction())
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
    expect(document.activeElement === elsewhere).toBe(true)
    expect(page.container.textContent).not.toContain(LINE)
  })

  it('marks a model this computer lacks, which can still be the project’s default', async () => {
    const page = render(
      answer({ model: 'careful', installed: { ...installed, careful: false }, loops: [] }),
    )
    const careful = [...page.menu()!.options].find((o) => o.value === 'careful')!
    expect(careful.textContent).toBe(
      'Careful · XL sft · 4B — about 4 min a take — not on this computer',
    )
    expect(careful.getAttribute('aria-disabled')).toBe(null)
    expect(page.container.querySelector('.warnline')!.textContent).toBe('not on this computer')
    await page.pick('quick')
    expect(put).toEqual([{ model: 'quick', was: 'careful' }])
  })

  it('says what a Stable Audio default means, and how many loops it leaves out', () => {
    const short = render(answer({ model: 'short', installed, loops: [90, 10, 130] }))
    expect(short.container.querySelector('.mshort')!.textContent).toBe(
      'Short makes stingers, and loops up to 12 s. 2 loops are longer: their takes will need another model, picked on their page.',
    )
    const shortest = render(answer({ model: 'shortest', installed, loops: [90] }))
    expect(shortest.container.querySelector('.mshort')!.textContent).toBe(
      'Shortest makes stingers, and no loops. 1 loop will need another model, picked on their page.',
    )
  })

  it('says nothing about lengths it cannot make for an ACE-Step model, and greys nothing for length', () => {
    const page = render(answer({ model: 'balanced', installed, loops: [90] }))
    expect(page.container.textContent).not.toContain('Balanced makes')
    expect([...page.menu()!.options].every((o) => !o.disabled)).toBe(true)
  })

  it('marks Stable Audio missing here, and it can still be the default', async () => {
    const page = render(
      answer({ model: 'balanced', installed: { ...installed, short: false }, loops: [] }),
    )
    const short = [...page.menu()!.options].find((o) => o.value === 'short')!
    expect(short.textContent).toBe(
      'Short · Stable Audio Open 1.0 — about 105 s a take — not on this computer',
    )
    expect(short.getAttribute('aria-disabled')).toBe(null)
    await page.pick('short')
    expect(put).toEqual([{ model: 'short', was: 'balanced' }])
  })
})

describe('the Images row of the Models panel', () => {
  const whole = { download: 'whole', failed: false } as const
  const both = { klein: whole, 'z-image-turbo': whole, 'qwen-image': whole }
  const absent = { download: 'absent', failed: false } as const
  const images = (
    model: 'klein' | 'z-image-turbo' | 'qwen-image',
    states: NonNullable<Images>['states'] = both,
  ): Images => ({
    model,
    states,
  })
  const imagePuts: unknown[] = []
  beforeEach(() => {
    imagePuts.length = 0
    reply = async () => new Response(JSON.stringify({ ok: true }))
    globalThis.fetch = (async (url: unknown, init?: RequestInit) => {
      if (init?.method === 'PUT' && String(url) === '/api/image-model') {
        imagePuts.push(JSON.parse(String(init.body)))
        return reply()
      }
      return new Response('{}')
    }) as typeof fetch
  })
  const menuOf = (container: HTMLElement) =>
    container.querySelector<HTMLSelectElement>('select[aria-label="Image model"]')!
  const pickImage = (container: HTMLElement, value: string) =>
    act(async () => {
      menuOf(container).value = value
      menuOf(container).dispatchEvent(new Event('change', { bubbles: true }))
    })

  it('on a PC lists only what it can run, and says so of a project model it cannot', () => {
    const cannotRun = ['z-image-turbo' as const, 'qwen-image' as const]
    const options = (page: { container: HTMLElement }) =>
      [...menuOf(page.container).options].map((o) => o.value)

    const own = render(answer(null, { ...images('klein')!, cannotRun }))
    expect(options(own)).toEqual(['klein'])
    expect(own.container.textContent).not.toContain("can't run on this computer")

    const other = render(answer(null, { ...images('z-image-turbo')!, cannotRun }))
    expect(options(other)).toEqual(['klein', 'z-image-turbo'])
    expect(menuOf(other.container).value).toBe('z-image-turbo')
    expect(other.container.querySelector('.warnline')!.textContent).toBe(
      "can't run on this computer",
    )
  })

  it('is a row after Music with its purpose, a menu of the three models with their times, and Free', () => {
    const page = render(answer(null, images('klein')))
    const rows = [...page.container.querySelectorAll('.mrow .mname')].map((n) => n.textContent)
    expect(rows).toEqual(['Audition', 'Draft', 'Final', 'Images'])
    const text = page.container.textContent!
    expect(text).toContain(
      "The game's images, made on this computer. An image's takes can use another model.",
    )
    expect(text).toContain('Free')
    expect(text).toContain(
      'Which model records each stage of the voices, which makes the music, and which makes the images.',
    )
    expect([...menuOf(page.container).options].map((o) => o.textContent)).toEqual([
      'FLUX.2 klein 4B — a guess: about 20 s a take',
      'Z-Image-Turbo — a guess: about 1 min a take',
      'Qwen-Image — a guess: about 4 min a take',
    ])
    expect(menuOf(page.container).value).toBe('klein')
    // The closed menu is a face that wraps, with the same words as the open list.
    expect(menuOf(page.container).closest('.menu-face')!.firstElementChild!.textContent).toBe(
      'FLUX.2 klein 4B — a guess: about 20 s a take',
    )
    // In a project without music, only this menu wraps; the voices' menus stay native.
    expect(page.container.querySelectorAll('.menu-face')).toHaveLength(1)
    expect(page.container.textContent).not.toContain('not on this computer')
  })

  it('is not shown in a project without images', () => {
    expect(menuOf(render(answer(null)).container)).toBeNull()
  })

  it('lists a missing model as such, which cannot be picked, and warns when it is the chosen one', () => {
    const page = render(
      answer(null, images('klein', { klein: absent, 'z-image-turbo': whole, 'qwen-image': whole })),
    )
    const [klein, z] = [...menuOf(page.container).options]
    expect(klein!.textContent).toBe(
      'FLUX.2 klein 4B — a guess: about 20 s a take — not on this computer',
    )
    expect(klein!.disabled).toBe(true)
    expect(z!.disabled).toBe(false)
    expect(page.container.querySelector('.warnline')!.textContent).toBe('not on this computer')
    const fine = render(
      answer(null, images('klein', { klein: whole, 'z-image-turbo': absent, 'qwen-image': whole })),
    )
    expect(fine.container.querySelector('.warnline')).toBeNull()
  })

  it('marks a model whose last take failed, which can be picked, and warns when it is the chosen one', () => {
    const failed = { download: 'whole', failed: true } as const
    const page = render(
      answer(null, images('klein', { klein: failed, 'z-image-turbo': whole, 'qwen-image': whole })),
    )
    const [klein] = [...menuOf(page.container).options]
    expect(klein!.textContent).toBe(
      'FLUX.2 klein 4B — a guess: about 20 s a take — last take failed',
    )
    expect(klein!.disabled).toBe(false)
    expect(page.container.querySelector('.warnline')!.textContent).toBe('last take failed')
  })

  it('marks a partly downloaded model, which cannot be picked', () => {
    const partial = { download: 'partial', failed: false } as const
    const page = render(
      answer(
        null,
        images('klein', { klein: whole, 'z-image-turbo': partial, 'qwen-image': whole }),
      ),
    )
    const z = [...menuOf(page.container).options][1]!
    expect(z.textContent).toBe('Z-Image-Turbo — a guess: about 1 min a take — download incomplete')
    expect(z.disabled).toBe(true)
  })

  it('lists Qwen-Image missing as such, and saves it as the project’s model when it is whole', async () => {
    const missing = render(
      answer(null, images('klein', { klein: whole, 'z-image-turbo': whole, 'qwen-image': absent })),
    )
    const qwen = [...menuOf(missing.container).options][2]!
    expect(qwen.textContent).toContain('Qwen-Image — a guess: about')
    expect(qwen.textContent).toContain(' — not on this computer')
    expect(qwen.disabled).toBe(true)
    const page = render(answer(null, images('klein')))
    await pickImage(page.container, 'qwen-image')
    expect(imagePuts).toEqual([{ model: 'qwen-image', was: 'klein' }])
  })

  it('saves a pick at once, with no question, and says Saving… while it does', async () => {
    let finish: (r: Response) => void = () => {}
    reply = () => new Promise((resolve) => (finish = resolve))
    const page = render(answer(null, images('klein')))
    await pickImage(page.container, 'z-image-turbo')
    expect(imagePuts).toEqual([{ model: 'z-image-turbo', was: 'klein' }])
    expect(menuOf(page.container).value).toBe('z-image-turbo')
    expect(menuOf(page.container).getAttribute('aria-disabled')).toBe('true')
    expect(page.container.textContent).toContain('Saving…')
    await act(async () => finish(new Response(JSON.stringify({ ok: true }))))
    expect(page.container.textContent).not.toContain('Saving…')
  })

  it('says a save failed, goes back to the saved model, and offers Keep and Try again', async () => {
    reply = async () =>
      new Response(
        JSON.stringify({
          ok: false,
          problems: [{ file: 'a', path: 'images.model', message: 'disk full' }],
        }),
        { status: 409 },
      )
    const page = render(answer(null, images('klein')))
    await pickImage(page.container, 'z-image-turbo')
    const box = page.container.querySelector('[role="alert"]')!
    expect(box.textContent).toContain('Z-Image-Turbo could not be saved as the image model.')
    expect(box.textContent).toContain(
      'content-studio.json could not be written: disk full. Nothing was changed.',
    )
    expect(menuOf(page.container).value).toBe('klein')
    const buttons = [...box.querySelectorAll('button')].map((b) => b.textContent)
    expect(buttons).toEqual(['Keep FLUX.2 klein 4B', 'Try again'])
    expect(document.activeElement).toBe(box.querySelectorAll('button')[1] ?? null)
    await act(async () => box.querySelectorAll('button')[1]!.click())
    expect(imagePuts).toHaveLength(2)
  })

  it('shows the studio line alone when no studio answers the image model save', async () => {
    reply = () => unreached('')
    const page = render(answer(null, images('klein')))
    await pickImage(page.container, 'z-image-turbo')
    for (let i = 0; i < 50 && !page.container.querySelector('[role="alert"]'); i++) {
      await act(() => new Promise((resolve) => setTimeout(resolve, 10)))
    }
    const box = page.container.querySelector('[role="alert"]')!
    expect(box.querySelector('.notice-text')!.textContent).toBe(LINE)
    expect([...box.querySelectorAll('button')].map((b) => b.textContent)).toContain('Try again')
    await act(async () => studioAction())
    expect(page.container.textContent).not.toContain(LINE)
  })
})

const imageStates = {
  klein: { download: 'whole', failed: false },
  'z-image-turbo': { download: 'whole', failed: false },
  'qwen-image': { download: 'whole', failed: false },
} as const

describe('the Sound effects row of the Models panel', () => {
  const whole = { download: 'whole', failed: false } as const
  const absent = { download: 'absent', failed: false } as const
  const both = { 'small-sfx': whole, 'open-1': whole }
  const effects = (
    model: 'small-sfx' | 'open-1',
    states: NonNullable<Effects>['states'] = both,
  ): Effects => ({ model, states })
  const puts: unknown[] = []
  beforeEach(() => {
    puts.length = 0
    reply = async () => new Response(JSON.stringify({ ok: true }))
    globalThis.fetch = (async (url: unknown, init?: RequestInit) => {
      if (init?.method === 'PUT' && String(url) === '/api/effect-model') {
        puts.push(JSON.parse(String(init.body)))
        return reply()
      }
      return new Response('{}')
    }) as typeof fetch
  })
  const menuOf = (container: HTMLElement) =>
    container.querySelector<HTMLSelectElement>('select[aria-label="Sound-effects model"]')!
  const pickEffect = (container: HTMLElement, value: string) =>
    act(async () => {
      menuOf(container).value = value
      menuOf(container).dispatchEvent(new Event('change', { bubbles: true }))
    })

  it('is a row after Images with its purpose, both models by full name with their times, and Free', () => {
    const page = render(answer(null, { model: 'klein', states: imageStates }, effects('small-sfx')))
    const rows = [...page.container.querySelectorAll('.mrow .mname')].map((n) => n.textContent)
    expect(rows).toEqual(['Audition', 'Draft', 'Final', 'Images', 'Sound effects'])
    const text = page.container.textContent!
    expect(text).toContain(
      "The game's sound effects, made on this computer. An effect's takes can use the other model.",
    )
    expect(text).toContain(
      'Which model records each stage of the voices, which makes the music, which makes the images, and which makes the sound effects. Saved in content-studio.json for everyone on the project.',
    )
    expect(text).toContain('Free')
    expect([...menuOf(page.container).options].map((o) => o.textContent)).toEqual([
      'Stable Audio 3 Small SFX — about 2 s a take',
      'Stable Audio Open 1.0 — about 100 s a take',
    ])
    expect(menuOf(page.container).value).toBe('small-sfx')
    expect(page.container.querySelector('.warnline')).toBeNull()
  })

  it('is shown in a project with an effects section and no images or music', () => {
    const page = render(answer(null, null, effects('open-1')))
    expect(menuOf(page.container).value).toBe('open-1')
    expect(
      render(answer(null)).container.querySelector('select[aria-label="Sound-effects model"]'),
    ).toBeNull()
  })

  it('lists a missing model as such, which cannot be picked, and warns when it is the chosen one', () => {
    const page = render(
      answer(null, null, effects('small-sfx', { 'small-sfx': absent, 'open-1': whole })),
    )
    const [small, open] = [...menuOf(page.container).options]
    expect(small!.textContent).toBe(
      'Stable Audio 3 Small SFX — about 2 s a take — not on this computer',
    )
    expect(small!.disabled).toBe(true)
    expect(open!.disabled).toBe(false)
    expect(page.container.querySelector('.warnline')!.textContent).toBe('not on this computer')
  })

  it('says a model needs the NVIDIA card, in amber beside the menu, and it cannot be picked', () => {
    const noCard = { ...whole, onCard: true, noCard: true, seconds: 30 } as const
    const page = render(
      answer(null, null, effects('open-1', { 'small-sfx': whole, 'open-1': noCard })),
    )
    const open = [...menuOf(page.container).options][1]!
    expect(open.textContent).toBe(
      'Stable Audio Open 1.0 — about 30 s a take — needs the NVIDIA card',
    )
    expect(open.disabled).toBe(true)
    expect(page.container.querySelector('.warnline')!.textContent).toBe('needs the NVIDIA card')
  })

  it('says a model needs git, beside the menu, and it cannot be picked', () => {
    const noGit = { ...whole, noGit: true } as const
    const page = render(
      answer(null, null, effects('small-sfx', { 'small-sfx': noGit, 'open-1': whole })),
    )
    const small = [...menuOf(page.container).options][0]!
    expect(small.textContent).toBe('Stable Audio 3 Small SFX — about 2 s a take — needs git')
    expect(small.disabled).toBe(true)
    expect(page.container.querySelector('.warnline')!.textContent).toBe('needs git')
  })

  it('marks a model whose last effect failed, which can be picked', () => {
    const failed = { download: 'whole', failed: true } as const
    const page = render(
      answer(null, null, effects('open-1', { 'small-sfx': whole, 'open-1': failed })),
    )
    const open = [...menuOf(page.container).options][1]!
    expect(open.textContent).toBe('Stable Audio Open 1.0 — about 100 s a take — last effect failed')
    expect(open.disabled).toBe(false)
    expect(page.container.querySelector('.warnline')!.textContent).toBe('last effect failed')
  })

  it('marks a partly downloaded model, which cannot be picked', () => {
    const partial = { download: 'partial', failed: false } as const
    const page = render(
      answer(null, null, effects('open-1', { 'small-sfx': partial, 'open-1': whole })),
    )
    const small = [...menuOf(page.container).options][0]!
    expect(small.textContent).toBe(
      'Stable Audio 3 Small SFX — about 2 s a take — download incomplete',
    )
    expect(small.disabled).toBe(true)
  })

  it('saves a pick at once, and says Saving… while it does', async () => {
    let finish: (r: Response) => void = () => {}
    reply = () => new Promise((resolve) => (finish = resolve))
    const page = render(answer(null, null, effects('small-sfx')))
    await pickEffect(page.container, 'open-1')
    expect(puts).toEqual([{ model: 'open-1', was: 'small-sfx' }])
    expect(menuOf(page.container).getAttribute('aria-disabled')).toBe('true')
    expect(page.container.textContent).toContain('Saving…')
    await act(async () => finish(new Response(JSON.stringify({ ok: true }))))
    expect(page.container.textContent).not.toContain('Saving…')
  })

  it('says a save failed, goes back to the saved model, and offers Keep and Try again', async () => {
    reply = async () =>
      new Response(
        JSON.stringify({
          ok: false,
          problems: [{ file: 'a', path: 'effects.model', message: 'disk full' }],
        }),
        { status: 409 },
      )
    const page = render(answer(null, null, effects('small-sfx')))
    await pickEffect(page.container, 'open-1')
    const box = page.container.querySelector('[role="alert"]')!
    expect(box.textContent).toContain(
      'Stable Audio Open 1.0 could not be saved as the sound-effects model.',
    )
    expect(box.textContent).toContain(
      'content-studio.json could not be written: disk full. Nothing was changed.',
    )
    expect(menuOf(page.container).value).toBe('small-sfx')
    const buttons = [...box.querySelectorAll('button')].map((b) => b.textContent)
    expect(buttons).toEqual(['Keep Stable Audio 3 Small SFX', 'Try again'])
    expect(document.activeElement).toBe(box.querySelectorAll('button')[1] ?? null)
    await act(async () => box.querySelectorAll('button')[1]!.click())
    expect(puts).toHaveLength(2)
  })

  it('shows the studio line alone when no studio answers the effect model save', async () => {
    reply = () => unreached('')
    const page = render(answer(null, null, effects('small-sfx')))
    await pickEffect(page.container, 'open-1')
    for (let i = 0; i < 50 && !page.container.querySelector('[role="alert"]'); i++) {
      await act(() => new Promise((resolve) => setTimeout(resolve, 10)))
    }
    const box = page.container.querySelector('[role="alert"]')!
    expect(box.querySelector('.notice-text')!.textContent).toBe(LINE)
    expect([...box.querySelectorAll('button')].map((b) => b.textContent)).toContain('Try again')
    await act(async () => studioAction())
    expect(page.container.textContent).not.toContain(LINE)
  })
})

describe('the ElevenLabs rows of the Models panel', () => {
  const withEleven = (
    recorded: Record<
      string,
      { lines: number; bytes: number; characters: number; bare: number }
    > = {},
    final = 'eleven_v3',
  ) => ({
    ...(answer(null) as Extract<ModelsAnswer, { ok: true }>),
    elevenlabs: { audition: 'eleven_v3', draft: 'eleven_v3', final },
    castsEleven: true,
    recorded,
  })
  const elevenPut: { url: string; body: unknown }[] = []
  beforeEach(() => {
    elevenPut.length = 0
    globalThis.fetch = (async (url: unknown, init?: RequestInit) => {
      if (init?.method === 'PUT')
        elevenPut.push({ url: String(url), body: JSON.parse(String(init.body)) })
      return new Response(JSON.stringify({ ok: true }))
    }) as typeof fetch
  })
  const elevenMenu = (container: HTMLElement, name: string) =>
    container.querySelector<HTMLSelectElement>(`select[aria-label="ElevenLabs ${name} model"]`)!

  it('shows ElevenLabs’ draft and final only in a project with an ElevenLabs voice', () => {
    const fishOnly = render(answer(null))
    expect(
      [...fishOnly.container.querySelectorAll('.mrow .mname')].map((n) => n.textContent),
    ).toEqual(['Audition', 'Draft', 'Final'])
    const page = render(withEleven())
    expect([...page.container.querySelectorAll('.mrow .mname')].map((n) => n.textContent)).toEqual([
      'Audition',
      'Draft',
      'Final',
      'ElevenLabs audition',
      'ElevenLabs draft',
      'ElevenLabs final',
      'ElevenLabs voice',
    ])
    const menu = elevenMenu(page.container, 'draft')
    expect(menu.value).toBe('eleven_v3')
    expect([...menu.options].map((o) => o.textContent)).toEqual([
      'Eleven v3 · 1 credit a character',
      'Multilingual v2 · 1 credit a character · cues not spoken',
      'Flash v2.5 · 0.5 credits a character · cues not spoken',
    ])
  })

  it('saves a model at once when no line goes out of date', async () => {
    const page = render(withEleven())
    await act(async () => {
      const menu = elevenMenu(page.container, 'draft')
      menu.value = 'eleven_flash_v2_5'
      menu.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(elevenPut).toEqual([
      {
        url: '/api/models/elevenlabs/draft',
        body: { model: 'eleven_flash_v2_5', was: 'eleven_v3' },
      },
    ])
  })

  it('says an audition model that speaks cues sends takes and tries without them', () => {
    const page = render({
      ...withEleven(),
      elevenlabs: { audition: 'eleven_flash_v2_5', draft: 'eleven_v3', final: 'eleven_v3' },
    })
    expect(page.container.textContent).toContain(
      'Flash v2.5 speaks cues aloud, so its takes and tries are sent without them.',
    )
  })

  it('saves the audition model at once, whatever is recorded', async () => {
    const page = render(
      withEleven({ eleven_v3: { lines: 12, bytes: 400, characters: 380, bare: 300 } }),
    )
    expect(page.container.textContent).toContain(
      'Takes, tries and auditions of ElevenLabs voices, on a character’s page, with Hear it and on the audition board.',
    )
    await act(async () => {
      const menu = elevenMenu(page.container, 'audition')
      menu.value = 'eleven_flash_v2_5'
      menu.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(elevenPut).toEqual([
      {
        url: '/api/models/elevenlabs/audition',
        body: { model: 'eleven_flash_v2_5', was: 'eleven_v3' },
      },
    ])
  })

  it('asks first when lines go out of date, naming the credits', async () => {
    const page = render(
      withEleven(
        { eleven_v3: { lines: 12, bytes: 400, characters: 380, bare: 300 } },
        'eleven_multilingual_v2',
      ),
    )
    await act(async () => {
      const menu = elevenMenu(page.container, 'draft')
      menu.value = 'eleven_flash_v2_5'
      menu.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(elevenPut).toEqual([])
    expect(page.container.textContent).toContain('Switch ElevenLabs drafts to Flash v2.5?')
    expect(page.container.textContent).toContain('about 150 credits')
    const confirm = [...page.container.querySelectorAll('button')].find(
      (b) => b.textContent === 'Switch to Flash v2.5',
    )!
    await act(async () => confirm.click())
    expect(elevenPut).toHaveLength(1)
  })

  it('closes either question on Escape after a press on a spot that is not a control', async () => {
    const recorded = { lines: 12, bytes: 400, characters: 380, bare: 300 }
    const page = render({
      ...withEleven({ eleven_v3: recorded, 's2.1-pro': recorded }, 'eleven_multilingual_v2'),
      models: { audition: 's2.1-pro-free', draft: 's2.1-pro', final: 's2.1-pro-free' },
      dialog: { lines: 12, bytes: 400 },
    })
    for (const [label, model] of [
      ['Draft model', 's2.1-pro-free'],
      ['ElevenLabs draft model', 'eleven_flash_v2_5'],
    ] as const) {
      await act(async () => {
        const menu = page.container.querySelector<HTMLSelectElement>(
          `select[aria-label="${label}"]`,
        )!
        menu.value = model
        menu.dispatchEvent(new Event('change', { bubbles: true }))
      })
      const title = () => page.container.querySelector('.confirm h2')
      expect(title()).not.toBeNull()
      await act(async () => pressBlankThenEscape(title()!))
      expect(title() === null).toBe(true)
    }
    expect(elevenPut).toEqual([])
  })

  it('says a switch failed, with Keep and Try again', async () => {
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ ok: false, problems: [{ message: 'Act I is recording' }] }), {
        status: 409,
      })) as unknown as typeof fetch
    const page = render(withEleven())
    await act(async () => {
      const menu = elevenMenu(page.container, 'draft')
      menu.value = 'eleven_flash_v2_5'
      menu.dispatchEvent(new Event('change', { bubbles: true }))
    })
    for (let i = 0; i < 50 && !page.container.querySelector('[role="alert"]'); i++) {
      await act(() => new Promise((resolve) => setTimeout(resolve, 10)))
    }
    const alert = page.container.querySelector('[role="alert"]')!.textContent
    expect(alert).toContain('Could not switch ElevenLabs drafts to Flash v2.5')
    expect(alert).toContain('Keep Eleven v3')
    expect(alert).toContain('Try again')
  })

  it('shows the studio line alone when no studio answers the ElevenLabs model switch', async () => {
    globalThis.fetch = unreached
    const page = render(withEleven())
    await act(async () => {
      const menu = elevenMenu(page.container, 'draft')
      menu.value = 'eleven_flash_v2_5'
      menu.dispatchEvent(new Event('change', { bubbles: true }))
    })
    for (let i = 0; i < 50 && !page.container.querySelector('[role="alert"]'); i++) {
      await act(() => new Promise((resolve) => setTimeout(resolve, 10)))
    }
    const box = page.container.querySelector('[role="alert"]')!
    expect(box.querySelector('.notice-text')!.textContent).toBe(LINE)
    expect([...box.querySelectorAll('button')].map((b) => b.textContent)).toContain('Try again')
    await act(async () => studioAction())
    expect(page.container.textContent).not.toContain(LINE)
  })

  it('says an audition switch failed in its own words, and Try again saves it again', async () => {
    const sent: unknown[] = []
    globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
      if (init?.method === 'PUT') sent.push(JSON.parse(String(init.body)))
      return new Response(
        JSON.stringify({ ok: false, problems: [{ message: 'Act I is recording' }] }),
        { status: 409 },
      )
    }) as unknown as typeof fetch
    const page = render(withEleven())
    await act(async () => {
      const menu = elevenMenu(page.container, 'audition')
      menu.value = 'eleven_flash_v2_5'
      menu.dispatchEvent(new Event('change', { bubbles: true }))
    })
    for (let i = 0; i < 50 && !page.container.querySelector('[role="alert"]'); i++) {
      await act(() => new Promise((resolve) => setTimeout(resolve, 10)))
    }
    const alert = page.container.querySelector('[role="alert"]')!.textContent
    expect(alert).toContain('Could not switch ElevenLabs auditions to Flash v2.5')
    expect(alert).toContain('Keep Eleven v3')
    const retry = [...page.container.querySelectorAll('button')].find(
      (b) => b.textContent === 'Try again',
    )!
    await act(async () => retry.click())
    for (let i = 0; i < 50 && sent.length < 2; i++) {
      await act(() => new Promise((resolve) => setTimeout(resolve, 10)))
    }
    const body = { model: 'eleven_flash_v2_5', was: 'eleven_v3' }
    expect(sent).toEqual([body, body])
    expect(page.container.textContent).not.toContain('Switch ElevenLabs')
  })
})

describe('the ElevenLabs voice row of the Models panel', () => {
  const defaults = { stability: 0.5 as const, similarityBoost: 0.75, style: 0 }
  const withEleven = (
    recorded: Record<
      string,
      { lines: number; bytes: number; characters: number; bare: number }
    > = {},
    elevenTts: Extract<ModelsAnswer, { ok: true }>['elevenTts'] = defaults,
  ) => ({
    ...(answer(null) as Extract<ModelsAnswer, { ok: true }>),
    castsEleven: true,
    recorded,
    elevenTts,
  })
  const sent: { url: string; body: unknown }[] = []
  beforeEach(() => {
    sent.length = 0
    globalThis.fetch = (async (url: unknown, init?: RequestInit) => {
      if (init?.method === 'PUT')
        sent.push({ url: String(url), body: JSON.parse(String(init.body)) })
      return new Response(JSON.stringify({ ok: true }))
    }) as typeof fetch
  })
  const field = <T extends HTMLElement>(container: HTMLElement, name: string) =>
    container.querySelector<T>(`[aria-label="ElevenLabs ${name}"]`)!
  /** Moves a slider as a person does: React only hears a value set through the element's own setter. */
  const slide = (container: HTMLElement, name: string, value: string) =>
    act(async () => {
      const input = field<HTMLInputElement>(container, name)
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
  /** The panel reading the models again; the query tells its readers on the next tick. */
  const reread = (client: InstanceType<typeof QueryClient>, data: ModelsAnswer) =>
    act(async () => {
      client.setQueryData(['models'], data)
      await new Promise((resolve) => setTimeout(resolve, 10))
    })
  const button = (container: HTMLElement, text: string) =>
    [...container.querySelectorAll('button')].find((b) => b.textContent === text)

  it('shows the saved settings: stability by name, similarity and style as numbers, nothing to save', () => {
    const page = render(withEleven())
    const stability = field<HTMLSelectElement>(page.container, 'stability')
    expect(stability.value).toBe('0.5')
    expect([...stability.options].map((o) => o.textContent)).toEqual([
      'Creative · more expressive, less steady',
      "Natural · ElevenLabs' default",
      'Robust · steady, less expressive',
    ])
    expect(field<HTMLInputElement>(page.container, 'similarity').value).toBe('0.75')
    expect(page.container.textContent).toContain(
      'How every ElevenLabs voice speaks, at every stage.',
    )
    expect(page.container.textContent).toContain('0.75')
    expect(button(page.container, 'Save voice settings')).toBeUndefined()
    expect(button(page.container, "Use ElevenLabs' defaults")).toBeUndefined()
  })

  it('saves a change at once when no ElevenLabs line goes out of date, and Undo puts it back', async () => {
    const page = render(withEleven())
    await slide(page.container, 'style', '0.3')
    expect(page.container.textContent).toContain('0.30')
    await act(async () => button(page.container, 'Undo changes')!.click())
    expect(field<HTMLInputElement>(page.container, 'style').value).toBe('0')
    await slide(page.container, 'style', '0.3')
    await act(async () => button(page.container, 'Save voice settings')!.click())
    expect(sent).toEqual([
      { url: '/api/elevenlabs/tts', body: { tts: { ...defaults, style: 0.3 }, was: defaults } },
    ])
  })

  it('asks first when recorded lines go out of date, naming each change and the credits', async () => {
    const page = render(
      withEleven({ eleven_v3: { lines: 12, bytes: 400, characters: 380, bare: 300 } }),
    )
    await act(async () => {
      const stability = field<HTMLSelectElement>(page.container, 'stability')
      stability.value = '0'
      stability.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await act(async () => button(page.container, 'Save voice settings')!.click())
    expect(sent).toEqual([])
    const text = page.container.textContent!
    expect(text).toContain('Change how ElevenLabs voices speak?')
    expect(text).toContain('Stability: Natural → Creative')
    expect(text).toContain('about 380 credits')
    await act(async () => button(page.container, 'Save and put them out of date')!.click())
    expect(sent).toEqual([
      { url: '/api/elevenlabs/tts', body: { tts: { ...defaults, stability: 0 }, was: defaults } },
    ])
  })

  it('offers ElevenLabs’ defaults when the settings are not them', async () => {
    const page = render(withEleven({}, { stability: 1, similarityBoost: 0.4, style: 0.3 }))
    await act(async () => button(page.container, "Use ElevenLabs' defaults")!.click())
    expect(field<HTMLSelectElement>(page.container, 'stability').value).toBe('0.5')
    expect(field<HTMLInputElement>(page.container, 'similarity').value).toBe('0.75')
    expect(button(page.container, "Use ElevenLabs' defaults")).toBeUndefined()
    expect(button(page.container, 'Save voice settings')).toBeDefined()
  })

  it('shows the studio line alone when no studio answers the voice settings save', async () => {
    globalThis.fetch = unreached
    const page = render(withEleven())
    await slide(page.container, 'similarity', '0.4')
    await act(async () => button(page.container, 'Save voice settings')!.click())
    for (let i = 0; i < 50 && !page.container.querySelector('[role="alert"]'); i++) {
      await act(() => new Promise((resolve) => setTimeout(resolve, 10)))
    }
    const box = page.container.querySelector('[role="alert"]')!
    expect(box.querySelector('.notice-text')!.textContent).toBe(LINE)
    expect([...box.querySelectorAll('button')].map((b) => b.textContent)).toContain('Try again')
    await act(async () => studioAction())
    expect(page.container.textContent).not.toContain(LINE)
  })

  it('says a save failed, with Keep the saved settings and Try again', async () => {
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ ok: false, problems: [{ message: 'Act I is recording' }] }), {
        status: 409,
      })) as unknown as typeof fetch
    const page = render(withEleven())
    await slide(page.container, 'similarity', '0.4')
    await act(async () => button(page.container, 'Save voice settings')!.click())
    for (let i = 0; i < 50 && !page.container.querySelector('[role="alert"]'); i++) {
      await act(() => new Promise((resolve) => setTimeout(resolve, 10)))
    }
    const alert = page.container.querySelector('[role="alert"]')!.textContent
    expect(alert).toContain("Could not save ElevenLabs' voice settings")
    expect(alert).toContain('Act I is recording')
    expect(alert).toContain('Try again')
    await act(async () => button(page.container, 'Keep the saved settings')!.click())
    expect(field<HTMLInputElement>(page.container, 'similarity').value).toBe('0.75')
  })

  it('closes its question on Escape after a press on a spot that is not a control', async () => {
    const page = render(
      withEleven({ eleven_v3: { lines: 12, bytes: 400, characters: 380, bare: 300 } }),
    )
    await slide(page.container, 'style', '0.3')
    await act(async () => button(page.container, 'Save voice settings')!.click())
    await act(async () => pressBlankThenEscape(page.container.querySelector('.confirm h2')!))
    expect(page.container.querySelector('.confirm') === null).toBe(true)
  })

  it('keeps its question while the saved settings change under it, and Escape closes it', async () => {
    const page = render(
      withEleven({ eleven_v3: { lines: 12, bytes: 400, characters: 380, bare: 300 } }),
    )
    await slide(page.container, 'style', '0.3')
    await act(async () => button(page.container, 'Save voice settings')!.click())
    // Someone else saves the very same settings meanwhile.
    await reread(page.client, withEleven({}, { ...defaults, style: 0.3 }))
    expect(page.container.textContent).toContain('Change how ElevenLabs voices speak?')
    await act(async () => {
      button(page.container, 'Save and put them out of date')!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      )
    })
    expect(page.container.textContent).not.toContain('Change how ElevenLabs voices speak?')
    const stability = field<HTMLSelectElement>(page.container, 'stability')
    expect(stability.getAttribute('aria-disabled')).toBe(null)
    expect(document.activeElement).toBe(stability)
  })

  it('keeps the change after a refusal, and Try again saves it over the settings now saved', async () => {
    globalThis.fetch = (async (url: unknown, init?: RequestInit) => {
      if (init?.method === 'PUT')
        sent.push({ url: String(url), body: JSON.parse(String(init.body)) })
      return new Response(
        JSON.stringify({ ok: false, problems: [{ message: 'the settings in the file changed' }] }),
        { status: 409 },
      )
    }) as typeof fetch
    const page = render(withEleven())
    await slide(page.container, 'style', '0.3')
    await act(async () => button(page.container, 'Save voice settings')!.click())
    for (let i = 0; i < 50 && !page.container.querySelector('[role="alert"]'); i++) {
      await act(() => new Promise((resolve) => setTimeout(resolve, 10)))
    }
    expect(document.activeElement).toBe(button(page.container, 'Try again')!)
    const elsewhere = { ...defaults, similarityBoost: 0.4 }
    await reread(page.client, withEleven({}, elsewhere))
    expect(field<HTMLInputElement>(page.container, 'style').value).toBe('0.3')
    await act(async () => button(page.container, 'Try again')!.click())
    expect(sent.at(-1)).toEqual({
      url: '/api/elevenlabs/tts',
      body: { tts: { ...defaults, style: 0.3 }, was: elsewhere },
    })
  })

  it('is locked while a part records', () => {
    const page = render({
      ...withEleven(),
      busy: { kind: 'recording', name: 'Act I' },
    } as ModelsAnswer)
    expect(
      field<HTMLSelectElement>(page.container, 'stability').getAttribute('aria-disabled'),
    ).toBe('true')
    expect(field<HTMLInputElement>(page.container, 'style').getAttribute('aria-disabled')).toBe(
      'true',
    )
    expect(field<HTMLSelectElement>(page.container, 'stability').getAttribute('data-why')).toBe(
      'Another model is being saved. Wait for it to finish.',
    )
  })
})

describe('arriving at the Models panel from Settings', () => {
  it('goes to the panel’s heading', () => {
    render(answer(null), { section: 'models' })
    expect(document.activeElement!.textContent).toBe('Models')
  })

  it('goes to the panel when nobody has an ElevenLabs voice', () => {
    render(answer(null), { section: 'voice' })
    expect(document.activeElement!.textContent).toBe('Models')
  })

  it('goes to the ElevenLabs voice row', () => {
    render({ ...answer(null), castsEleven: true } as ModelsAnswer, { section: 'voice' })
    expect(document.activeElement!.querySelector('.mname')!.textContent).toBe('ElevenLabs voice')
  })
})
