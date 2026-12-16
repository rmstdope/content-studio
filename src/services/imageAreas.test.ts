import { describe, expect, it } from 'bun:test'
import { chmodSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { projectJson, tempRepo } from '../../test/helpers'
import { choices } from './musicClips'
import { syncImageEntries } from './imageAreas'
import { setImageAreaBox, setImageEffects } from './imageEdits'
import { openProject } from './workspace'

const images = {
  from: { part: 'tts/{part}/images.json' },
  clips: 'web/public/images/generated',
  manifest: 'web/public/images/generated/manifest.json',
}
const MANIFEST = 'web/public/images/generated/manifest.json'
const EDITS = 'content-studio/images/edits.json'
const box = { x: 80, y: 50, width: 160, height: 100 }
const fountain = { id: 'fountain', title: 'Fountain' }
const inn = { id: 'inn', title: 'Inn', text: 'a low inn', width: 320, height: 200 }
const entry = { file: 'inn.png', width: 320, height: 200 }

function repo(files: Record<string, unknown> = {}) {
  const root = tempRepo({
    'content-studio.json': projectJson({ images }),
    'tts/act1/images.json': [{ ...inn, areas: [fountain] }],
    [EDITS]: { style: { look: 'pixel', keepOut: 'x', palette: ['#000000'] }, images: {} },
    ...files,
  })
  const read = () => JSON.parse(readFileSync(join(root, MANIFEST), 'utf8'))
  const run = async (ids: string[], requireEntry = false) => {
    const opened = await openProject(join(root, 'content-studio.json'))
    if (!opened.ok) throw new Error('project')
    return syncImageEntries(join(root, 'content-studio.json'), opened.project, ids, {
      requireEntry,
    })
  }
  return { root, read, run }
}

describe('syncImageEntries', () => {
  it('writes the placed areas as fractions under the image’s entry', async () => {
    const { run, read } = repo({
      [MANIFEST]: { inn: entry },
      [EDITS]: { images: { inn: { areas: { fountain: box } } } },
    })
    expect(await run(['inn'])).toEqual({ ok: true })
    expect(read()).toEqual({
      inn: { ...entry, areas: { fountain: { x: 0.25, y: 0.25, width: 0.5, height: 0.5 } } },
    })
  })

  it('writes the same fractions whatever size the picture is written at', async () => {
    const inGamePixels = { x: 480, y: 270, width: 960, height: 540, point: { x: 576, y: 324 } }
    const written = async (width: number, height: number) => {
      const { run, read } = repo({
        'tts/act1/images.json': [{ ...inn, width, height, areas: [fountain] }],
        [MANIFEST]: { inn: { file: 'inn.png', width, height } },
        [EDITS]: { images: { inn: { areas: { fountain: inGamePixels } } } },
      })
      expect(await run(['inn'])).toEqual({ ok: true })
      return read().inn.areas
    }
    const fractions = { x: 0.25, y: 0.25, width: 0.5, height: 0.5, mark: { x: 0.3, y: 0.3 } }
    expect(await written(1920, 1080)).toEqual({ fountain: fractions })
    expect(await written(3840, 2160)).toEqual({ fountain: fractions })
  })

  it('writes a placed area’s point as its mark, over an entry that has the box without it', async () => {
    const fractions = { x: 0.25, y: 0.25, width: 0.5, height: 0.5 }
    const { run, read } = repo({
      [MANIFEST]: { inn: { ...entry, areas: { fountain: fractions } } },
      [EDITS]: { images: { inn: { areas: { fountain: { ...box, point: { x: 96, y: 60 } } } } } },
    })
    expect(await run(['inn'])).toEqual({ ok: true })
    expect(read()).toEqual({
      inn: { ...entry, areas: { fountain: { ...fractions, mark: { x: 0.3, y: 0.3 } } } },
    })
  })

  it('takes areas the game no longer asks for out, and the last one takes the key out', async () => {
    const { run, read } = repo({
      'tts/act1/images.json': [inn],
      [MANIFEST]: { inn: { ...entry, areas: { fountain: { x: 0, y: 0, width: 1, height: 1 } } } },
      [EDITS]: { images: { inn: { areas: { fountain: box } } } },
    })
    expect(await run(['inn'])).toEqual({ ok: true })
    expect(read()).toEqual({ inn: entry })
  })

  it('writes nothing when nothing changes', async () => {
    const { run, root } = repo({ [MANIFEST]: { inn: entry } })
    const file = join(root, MANIFEST)
    chmodSync(file, 0o444)
    chmodSync(join(root, 'web/public/images/generated'), 0o555)
    expect(await run(['inn'])).toEqual({ ok: true })
    chmodSync(join(root, 'web/public/images/generated'), 0o755)
  })

  it('leaves an image with no entry alone, or fails when an entry is required', async () => {
    const { run } = repo({
      [MANIFEST]: {},
      [EDITS]: { images: { inn: { areas: { fountain: box } } } },
    })
    expect(await run(['inn'])).toEqual({ ok: true })
    expect(await run(['inn'], true)).toEqual({
      ok: false,
      reason: 'entry',
      file: MANIFEST,
      message: 'the image has no entry in the images manifest',
    })
  })

  it('fails with the reason when the manifest cannot be read or written', async () => {
    const broken = repo({ [MANIFEST]: '{ nope' })
    expect(await broken.run(['inn'])).toEqual({
      ok: false,
      reason: 'read',
      file: MANIFEST,
      message: 'the images manifest could not be read',
    })
    const full = repo({
      [MANIFEST]: { inn: entry },
      [EDITS]: { images: { inn: { areas: { fountain: box } } } },
    })
    chmodSync(join(full.root, 'web/public/images/generated'), 0o555)
    const answer = await full.run(['inn'])
    chmodSync(join(full.root, 'web/public/images/generated'), 0o755)
    expect(answer).toEqual({
      ok: false,
      reason: 'write',
      file: MANIFEST,
      message: 'permission denied',
    })
  })

  it('waits for a take being chosen, which writes the same manifest', async () => {
    const { run, read, root } = repo({
      [MANIFEST]: { inn: entry },
      [EDITS]: { images: { inn: { areas: { fountain: box } } } },
    })
    let release: () => void = () => {}
    const held = choices().run(
      `image-choice\0${join(root, 'content-studio.json')}`,
      () => new Promise<void>((resolve) => (release = resolve)),
    )
    const sync = run(['inn'])
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(read().inn.areas).toBeUndefined()
    release()
    await held
    expect(await sync).toEqual({ ok: true })
    expect(read().inn.areas).toBeDefined()
  })

  it('touches only the images it is asked for, and none that lists disagree on', async () => {
    const { run, read } = repo({
      'tts/act1/images.json': [
        { ...inn, areas: [fountain] },
        { ...inn, id: 'hall', title: 'Hall', areas: [fountain] },
      ],
      [MANIFEST]: { inn: entry, hall: { ...entry, file: 'hall.png' } },
      [EDITS]: {
        images: { inn: { areas: { fountain: box } }, hall: { areas: { fountain: box } } },
      },
    })
    await run(['inn'])
    expect(read().inn.areas).toBeDefined()
    expect(read().hall.areas).toBeUndefined()
  })
})

describe('syncImageEntries and the effects', () => {
  it('writes the effects that are on, beside the areas, and takes them out again', async () => {
    const dust = { on: true, settings: { amount: 1.5 } }
    const { run, read, root } = repo({
      [MANIFEST]: { inn: entry },
      [EDITS]: { images: { inn: { areas: { fountain: box }, effects: { dust } } } },
    })
    expect(await run(['inn'])).toEqual({ ok: true })
    expect(read().inn.effects).toEqual([{ kind: 'dust', settings: { amount: 1.5 } }])
    expect(read().inn.areas).toBeDefined()
    writeFileSync(
      join(root, EDITS),
      JSON.stringify({ images: { inn: { effects: { dust: { ...dust, on: false } } } } }),
    )
    expect(await run(['inn'])).toEqual({ ok: true })
    expect(read()).toEqual({ inn: entry })
  })

  it('passes an effect’s spot to the game while it is on, and not while it is off', async () => {
    const spot = [
      [
        [0.1, 0.1],
        [0.5, 0.1],
        [0.3, 0.6],
      ],
    ]
    const dust = { on: true, settings: { amount: 1 }, spot }
    const { run, read, root } = repo({
      [MANIFEST]: { inn: entry },
      [EDITS]: { images: { inn: { effects: { dust } } } },
    })
    expect(await run(['inn'])).toEqual({ ok: true })
    expect(read().inn.effects).toEqual([{ kind: 'dust', settings: { amount: 1 }, spot }])
    writeFileSync(
      join(root, EDITS),
      JSON.stringify({ images: { inn: { effects: { dust: { ...dust, on: false } } } } }),
    )
    expect(await run(['inn'])).toEqual({ ok: true })
    expect(read()).toEqual({ inn: entry })
  })

  it('passes an effect’s light mark to the game with its spot', async () => {
    const spot = [
      [
        [0.1, 0.1],
        [0.5, 0.1],
        [0.3, 0.6],
      ],
    ]
    const dust = { on: true, settings: { amount: 1 }, spot, mark: [0.8, 0.05] }
    const { run, read } = repo({
      [MANIFEST]: { inn: entry },
      [EDITS]: { images: { inn: { effects: { dust } } } },
    })
    expect(await run(['inn'])).toEqual({ ok: true })
    expect(read().inn.effects).toEqual([
      { kind: 'dust', settings: { amount: 1 }, spot, mark: [0.8, 0.05] },
    ])
  })
})

describe('named areas when the game lists another size for the image', () => {
  // Wholly in the middle rows of 320 × 200, which every shape below keeps.
  const lamp = { x: 40, y: 60, width: 60, height: 40, point: { x: 55, y: 70 } }
  // In the lower half: the wider shape cuts it off.
  const table = { x: 40, y: 130, width: 60, height: 40 }
  const areas = [
    { id: 'lamp', title: 'Lamp' },
    { id: 'table', title: 'Table' },
  ]

  const take = {
    n: 1,
    seed: 1,
    model: 'm',
    width: 1024,
    height: 640,
    madeFrom: { words: 'a low inn', style: '', width: 320, height: 200 },
  }
  const takeInGame = {
    'content-studio/cache/images/inn.json': { next: 2, takes: [take] },
    'content-studio/images/lock.json': {
      inn: { take: 1, inputs: { text: 'a low inn', width: 320, height: 200 } },
    },
  }

  it.each([
    [320, 120],
    [3840, 1440],
  ])(
    'keeps each box on the same things at %d × %d, and none past the edge',
    async (width, height) => {
      const { root, run, read } = repo({
        'tts/act1/images.json': [{ ...inn, areas }],
        [MANIFEST]: { inn: entry },
        ...takeInGame,
      })
      const project = join(root, 'content-studio.json')
      await setImageAreaBox(project, 'inn', 'lamp', lamp)
      await setImageAreaBox(project, 'inn', 'table', table)
      writeFileSync(
        join(root, 'tts/act1/images.json'),
        JSON.stringify([{ ...inn, width, height, areas }]),
      )
      // What Bring all leaves: an entry of the new size.
      writeFileSync(join(root, MANIFEST), JSON.stringify({ inn: { ...entry, width, height } }))
      expect(await run(['inn'])).toEqual({ ok: true })
      expect(read().inn.areas).toEqual({
        lamp: {
          x: 0.125,
          y: 0.166667,
          width: 0.1875,
          height: 0.333333,
          mark: { x: 0.171875, y: 0.25 },
        },
      })
    },
  )

  it('keeps an effect’s spot and light on the same things', async () => {
    const { root, run, read } = repo({
      'tts/act1/images.json': [{ ...inn, height: 120 }],
      [MANIFEST]: { inn: { ...entry, height: 120 } },
      ...takeInGame,
    })
    const project = join(root, 'content-studio.json')
    const embers = {
      on: true,
      settings: {},
      spot: [
        [
          [0.25, 0.75],
          [0.5, 0.75],
          [0.5, 0.875],
        ] as [number, number][],
      ],
      mark: [0.375, 0.75] as [number, number],
    }
    await setImageEffects(project, 'inn', { embers })
    writeFileSync(join(root, 'tts/act1/images.json'), JSON.stringify([inn]))
    // What Bring all leaves: an entry of the new size.
    writeFileSync(join(root, MANIFEST), JSON.stringify({ inn: entry }))
    expect(await run(['inn'])).toEqual({ ok: true })
    // 320 × 120 is the middle 120 rows of 320 × 200: 40 rows down on the new picture.
    expect(read().inn.effects).toEqual([
      {
        kind: 'embers',
        settings: {},
        spot: [
          [
            [0.25, 0.65],
            [0.5, 0.65],
            [0.5, 0.725],
          ],
        ],
        mark: [0.375, 0.65],
      },
    ])
  })

  // At the very top of 320 × 200, which 320 × 120 cuts off.
  const high = [
    [
      [0.25, 0.05],
      [0.5, 0.05],
      [0.5, 0.15],
    ] as [number, number][],
  ]
  const low = [
    [
      [0.25, 0.5],
      [0.5, 0.5],
      [0.5, 0.6],
    ] as [number, number][],
  ]

  it.each([
    ['still fits', low],
    ['no longer fits', high],
  ])(
    'keeps a spot that %s the new shape on the old picture until the new one is in the game',
    async (_, spot) => {
      const { root, run, read } = repo({
        'tts/act1/images.json': [inn],
        [MANIFEST]: { inn: entry },
        ...takeInGame,
      })
      const project = join(root, 'content-studio.json')
      await setImageEffects(project, 'inn', { embers: { on: true, settings: {}, spot } })
      const placed = read().inn.effects
      writeFileSync(join(root, 'tts/act1/images.json'), JSON.stringify([{ ...inn, height: 120 }]))
      expect(await run(['inn'])).toEqual({ ok: true })
      expect(read().inn.effects).toEqual(placed)
    },
  )

  it('asks for a spot again that the new shape cuts into, and keeps it for the old size', async () => {
    const { root, run, read } = repo({
      'tts/act1/images.json': [inn],
      [MANIFEST]: { inn: entry },
      ...takeInGame,
    })
    const project = join(root, 'content-studio.json')
    const embers = { on: true, settings: {}, spot: high }
    await setImageEffects(project, 'inn', { embers })
    const list = (height: number) => {
      writeFileSync(join(root, 'tts/act1/images.json'), JSON.stringify([{ ...inn, height }]))
      writeFileSync(join(root, MANIFEST), JSON.stringify({ inn: { ...entry, height } }))
    }
    list(120)
    expect(await run(['inn'])).toEqual({ ok: true })
    expect(read().inn.effects).toEqual([{ kind: 'embers', settings: {} }])
    // A setting changed meanwhile, from a page that was not shown the spot.
    await setImageEffects(project, 'inn', { embers: { on: true, settings: { amount: 2 } } })
    list(200)
    expect(await run(['inn'])).toEqual({ ok: true })
    expect(read().inn.effects).toEqual([{ kind: 'embers', settings: { amount: 2 }, spot: high }])
  })

  it('keeps the areas of the old picture until the new one is in the game', async () => {
    const { root, run, read } = repo({
      'tts/act1/images.json': [{ ...inn, areas }],
      [MANIFEST]: { inn: entry },
    })
    await setImageAreaBox(join(root, 'content-studio.json'), 'inn', 'table', table)
    const placed = read().inn.areas
    writeFileSync(
      join(root, 'tts/act1/images.json'),
      JSON.stringify([{ ...inn, height: 120, areas }]),
    )
    // Refresh from the game, before Bring all: the entry and its picture are still 320 × 200.
    expect(await run(['inn'])).toEqual({ ok: true })
    expect(read().inn.areas).toEqual(placed)
  })

  it('measures a box saved without its size against the take it is on', async () => {
    const on = async (height: number) => {
      const { run, read } = repo({
        'tts/act1/images.json': [{ ...inn, height, areas }],
        [MANIFEST]: { inn: { ...entry, height } },
        [EDITS]: { images: { inn: { takeAreas: { '1': { lamp } } } } },
        ...takeInGame,
      })
      expect(await run(['inn'])).toEqual({ ok: true })
      return read().inn.areas
    }
    expect(await on(200)).toHaveProperty('lamp')
    expect(await on(120)).toBeUndefined()
  })

  it('reads a box of no take yet against the take it goes with', async () => {
    const { run, read } = repo({
      'tts/act1/images.json': [{ ...inn, height: 120, areas }],
      [MANIFEST]: { inn: { ...entry, height: 120 } },
      [EDITS]: { images: { inn: { areas: { lamp } } } },
      ...takeInGame,
    })
    expect(await run(['inn'])).toEqual({ ok: true })
    expect(read().inn.areas).toBeUndefined()
  })
})
