import { describe, expect, it } from 'bun:test'
import { existsSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tempDir } from '../../test/tempDirs'
import { GPU } from './gpu'
import {
  createMeshJobs,
  PAINTED_KINDS,
  pythonStepRunner,
  type MeshJobs,
  type MeshProgress,
  type MeshRequest,
} from './meshJob'
import { createFakeMeshJobs } from './meshJobFake'
import { createSerial } from './serial'

/**
 * A stand-in for `make_mesh.py --only <step>`: it writes down what it was asked, then writes the
 * step's files. The request's prompt, or for a mesh the chosen picture's bytes, says what goes
 * wrong, as `<how>:<step>`.
 */
const STAND_IN = `
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
const given = Object.fromEntries(
  process.argv.slice(2).join('\\n').split(/\\n?^--/m).filter(Boolean)
    .map((part) => [part.split(/[=\\n]/)[0], part.slice(part.search(/[=\\n]/) + 1)]),
)
const { only: step, folder } = given
appendFileSync(folder + '/asked.jsonl', JSON.stringify(given) + '\\n')
const cutout = folder + '/work/cutout.png'
const told = given.text || (existsSync(cutout) ? readFileSync(cutout, 'utf8') : '')
const [how, at] = told.split(':')
if (at === step && how === 'refuse') {
  console.error('The mesh does not line up with its picture.')
  process.exit(3)
}
if (at === step && how === 'fail') {
  console.error('noise\\nIt broke here.')
  process.exit(1)
}
if (at === step && how === 'hang') {
  const child = Bun.spawn(['sleep', '60'])
  writeFileSync(folder + '/child.pid', String(child.pid))
  await child.exited
}
const files = {
  concept: ['concept.png'], cutout: ['cutout.png'], mesh: ['mesh.glb'], colour: ['coloured.glb'],
  solid: ['solid.ply'], clean: ['clean.glb'], views: ['sheet_mesh_2.png', 'sheet_clean_2.png'],
  'uncoloured-views': ['sheet_mesh_2.png'], rig: ['rigged.glb'], poses: ['sheet_poses_6.png'],
}
for (const file of files[step]) writeFileSync(folder + '/work/' + file, step)
`

/** Jobs run by the stand-in, with queues of their own and a note of the GPU being freed. */
function standIn(options: Partial<Parameters<typeof createMeshJobs>[0]> = {}) {
  const script = join(tempDir(), 'stand-in.ts')
  writeFileSync(script, STAND_IN)
  const freed: string[] = []
  const jobs = createMeshJobs({
    runStep: pythonStepRunner({ command: [process.execPath, script] }),
    queue: createSerial(),
    free: () => void freed.push('freed'),
    ...options,
  })
  return { jobs, freed }
}

const asset = { id: 'chest', kind: 'prop', height: 0.7 } as const

const picture = (folder: string, prompt = 'A chest.'): MeshRequest => ({
  ...asset,
  folder,
  stage: 'picture',
  prompt,
  seed: 31,
})

/** A mesh request from a cut-out made here; `how` goes wrong as the stand-in reads it. */
function mesh(folder: string, how = ''): MeshRequest {
  const cutout = join(tempDir(), 'cutout.png')
  writeFileSync(cutout, how || 'the chosen picture')
  return { ...asset, folder, stage: 'mesh', picture: cutout, seed: 52 }
}

const asked = (folder: string) =>
  readFileSync(join(folder, 'asked.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as Record<string, string>)

async function run(jobs: MeshJobs, request: MeshRequest, signal?: AbortSignal) {
  const heard: MeshProgress[] = []
  const result = await jobs.run(request, { signal, onProgress: (event) => heard.push(event) })
  return { result, heard, done: heard.filter((e) => e.state === 'done').map((e) => e.step) }
}

describe('a mesh job', () => {
  it('makes a picture, telling each step as it starts and ends', async () => {
    const folder = tempDir()
    const { jobs, freed } = standIn()
    const { result, heard } = await run(jobs, picture(folder, '-A chest, "old".'))

    expect(result).toEqual({
      status: 'done',
      files: {
        concept: join(folder, 'work/concept.png'),
        cutout: join(folder, 'work/cutout.png'),
      },
    })
    expect(heard.map((e) => `${e.step} ${e.state}`)).toEqual([
      'concept started',
      'concept done',
      'cutout started',
      'cutout done',
    ])
    expect(asked(folder)[0]).toMatchObject({
      only: 'concept',
      id: 'chest',
      kind: 'prop',
      height: '0.7',
      seed: '31',
      text: '-A chest, "old".',
      folder,
    })
    // Only the concept runs a model.
    expect(freed).toEqual(['freed'])
  })

  it('tells the program the detail, colour and turn of a mesh', async () => {
    const folder = tempDir()
    const { jobs } = standIn()
    const request = mesh(folder)
    await run(jobs, {
      ...request,
      stage: 'mesh',
      detail: 'high',
      texture: 1024,
      colour: 'own',
      turn: 90,
    } as MeshRequest)

    expect(asked(folder).at(-1)).toMatchObject({
      detail: 'high',
      texture: '1024',
      colour: 'own',
      turn: '90',
    })
  })

  it('makes a mesh from the chosen picture', async () => {
    const folder = tempDir()
    const { jobs, freed } = standIn()
    const { result, done } = await run(jobs, mesh(folder))

    expect(done).toEqual(['mesh', 'colour', 'solid', 'clean', 'views'])
    expect(result.status).toBe('done')
    if (result.status !== 'done') return
    expect(Object.keys(result.files).sort()).toEqual(
      ['clean', 'coloured', 'mesh', 'meshViews', 'solid', 'views'].sort(),
    )
    expect(readFileSync(join(folder, 'work/cutout.png'), 'utf8')).toBe('the chosen picture')
    expect(asked(folder)[0]!.seed).toBe('52')
    // Of its steps only the shaping runs a model.
    expect(freed).toEqual(['freed'])
  })

  it('tries the poses of a chosen mesh', async () => {
    const folder = tempDir()
    const chosen = join(tempDir(), 'clean.glb')
    writeFileSync(chosen, 'the chosen mesh')
    const { result } = await run(standIn().jobs, {
      ...asset,
      kind: 'humanoid',
      folder,
      stage: 'poses',
      mesh: chosen,
    })
    expect(result).toEqual({
      status: 'done',
      files: {
        rigged: join(folder, 'work/rigged.glb'),
        poseViews: join(folder, 'work/sheet_poses_6.png'),
      },
    })
    expect(readFileSync(join(folder, 'work/clean.glb'), 'utf8')).toBe('the chosen mesh')
  })

  it('tells the skeleton that the clothes are long, and only it', async () => {
    const folder = tempDir()
    const chosen = join(tempDir(), 'clean.glb')
    writeFileSync(chosen, 'the chosen mesh')
    const request: MeshRequest = {
      ...asset,
      kind: 'humanoid',
      folder,
      stage: 'poses',
      mesh: chosen,
    }
    await run(standIn().jobs, { ...request, longClothes: true })
    expect(asked(folder).map((a) => [a.only, 'long-clothes' in a])).toEqual([
      ['rig', true],
      ['poses', false],
    ])
    rmSync(join(folder, 'asked.jsonl'))
    await run(standIn().jobs, request)
    expect(asked(folder).some((a) => 'long-clothes' in a)).toBe(false)
  })

  it('says no skeleton fits as a refusal, with nothing else run', async () => {
    const folder = tempDir()
    const chosen = join(tempDir(), 'clean.glb')
    writeFileSync(chosen, 'refuse:rig')
    const jobs = createMeshJobs({
      queue: createSerial(),
      free: () => {},
      runStep: async ({ step }) => ({ status: step === 'rig' ? 3 : 0, said: 'No foot.' }),
    })
    const { result, heard } = await run(jobs, { ...asset, folder, stage: 'poses', mesh: chosen })
    expect(result).toEqual({ status: 'refused', reason: 'No foot.', files: {} })
    expect(heard.map((h) => h.step)).toEqual(['rig'])
  })

  it('tries poses without waiting for the meshes being made', async () => {
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    const started: string[] = []
    let begun = () => {}
    const atWork = new Promise<void>((resolve) => (begun = resolve))
    const jobs = createMeshJobs({
      queue: createSerial(),
      // Freeing the GPU can take a while; only the picture waits for it.
      free: () => Bun.sleep(20),
      runStep: async ({ request }) => {
        started.push(request.stage)
        if (request.stage !== 'poses') {
          begun()
          await held
        }
        return { status: 1, said: 'enough' }
      },
    })
    const chosen = join(tempDir(), 'clean.glb')
    writeFileSync(chosen, 'a mesh')
    const making = run(jobs, picture(tempDir()))
    await atWork
    const posed = await run(jobs, { ...asset, folder: tempDir(), stage: 'poses', mesh: chosen })

    expect(posed.result).toMatchObject({ status: 'failed', step: 'rig' })
    expect(started).toEqual(['picture', 'poses'])
    release()
    await making
  })

  it('answers a refused mesh with the reason and the views of it uncoloured', async () => {
    const folder = tempDir()
    const { result, done } = await run(standIn().jobs, mesh(folder, 'refuse:colour'))

    expect(result).toEqual({
      status: 'refused',
      reason: 'The mesh does not line up with its picture.',
      files: {
        mesh: join(folder, 'work/mesh.glb'),
        meshViews: join(folder, 'work/sheet_mesh_2.png'),
      },
    })
    expect(done).toEqual(['mesh'])
    expect(asked(folder).map((a) => a.only)).toEqual(['mesh', 'colour', 'uncoloured-views'])
  })

  it('answers a failed step with it, its reason and the files made so far', async () => {
    const folder = tempDir()
    const { result } = await run(standIn().jobs, mesh(folder, 'fail:solid'))
    expect(result).toMatchObject({ status: 'failed', step: 'solid', reason: 'It broke here.' })
    if (result.status !== 'failed') return
    expect(Object.keys(result.files).sort()).toEqual(['coloured', 'mesh'])
  })

  it('starts again at a step, keeping the files already made and dropping the later ones', async () => {
    const folder = tempDir()
    const { jobs } = standIn()
    await run(jobs, mesh(folder))
    writeFileSync(join(folder, 'asked.jsonl'), '')

    const { result } = await run(jobs, { ...mesh(folder, 'fail:solid'), from: 'solid' })

    expect(asked(folder).map((a) => a.only)).toEqual(['solid'])
    if (result.status !== 'failed') throw new Error(result.status)
    expect(Object.keys(result.files).sort()).toEqual(['coloured', 'mesh'])
    expect(existsSync(join(folder, 'work/clean.glb'))).toBe(false)
  })

  it('fails, saying why, when what it is made from is not there', async () => {
    const { result } = await run(standIn().jobs, {
      ...asset,
      folder: tempDir(),
      stage: 'mesh',
      picture: '/nowhere/cutout.png',
      seed: 1,
    })
    expect(result).toMatchObject({ status: 'failed', step: 'mesh' })
  })

  it('fails when the program cannot be started', async () => {
    const { jobs } = standIn({ runStep: pythonStepRunner({ command: ['no-such-program'] }) })
    const { result } = await run(jobs, picture(tempDir()))
    expect(result).toMatchObject({ status: 'failed', step: 'concept' })
  })

  it('stops a step that takes too long', async () => {
    const script = join(tempDir(), 'stand-in.ts')
    writeFileSync(script, STAND_IN)
    const { jobs } = standIn({
      runStep: pythonStepRunner({ command: [process.execPath, script], timeoutMs: 500 }),
    })
    const { result } = await run(jobs, picture(tempDir(), 'hang:concept'))
    expect(result).toMatchObject({ status: 'failed', reason: expect.stringContaining('longer') })
  })

  it('is cancelled by ending the running step and everything it started', async () => {
    const folder = tempDir()
    const stop = new AbortController()
    const running = run(standIn().jobs, mesh(folder, 'hang:colour'), stop.signal)
    const pid = join(folder, 'child.pid')
    // The file is there a moment before its number is.
    while (!existsSync(pid) || !readFileSync(pid, 'utf8')) await Bun.sleep(10)
    stop.abort()

    expect((await running).result).toEqual({ status: 'cancelled' })
    const child = Number(readFileSync(pid, 'utf8'))
    // The child is gone once the system has collected it.
    const alive = () => {
      try {
        process.kill(child, 0)
        return true
      } catch {
        return false
      }
    }
    for (let i = 0; alive() && i < 200; i++) await Bun.sleep(10)
    expect(alive()).toBe(false)
    expect(asked(folder).map((a) => a.only)).toEqual(['mesh', 'colour'])
  })

  it('runs one job after another, and a waiting one is cancelled at once', async () => {
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    const started: string[] = []
    const jobs = createMeshJobs({
      queue: createSerial(),
      free: () => {},
      runStep: async ({ request }) => {
        started.push(request.id)
        await held
        return { status: 1, said: 'enough' }
      },
    })
    const first = run(jobs, picture(tempDir()))
    const stop = new AbortController()
    const second = run(jobs, { ...picture(tempDir()), id: 'second' }, stop.signal)
    const third = run(jobs, { ...picture(tempDir()), id: 'third' })
    await Bun.sleep(20)
    stop.abort()

    expect((await second).result).toEqual({ status: 'cancelled' })
    expect(started).toEqual(['chest'])
    release()
    await Promise.all([first, third])
    expect(started).toEqual(['chest', 'third'])
  })

  it('waits its turn on the graphics chip for the steps that run a model', async () => {
    const queue = createSerial()
    let release = () => {}
    void queue.run(GPU, () => new Promise<void>((resolve) => (release = resolve)))
    const { jobs, freed } = standIn({ queue })
    const stop = new AbortController()
    const waiting = run(jobs, picture(tempDir()), stop.signal)
    await Bun.sleep(20)
    stop.abort()

    const { result, heard } = await waiting
    expect(result).toEqual({ status: 'cancelled' })
    expect(heard).toEqual([])
    expect(freed).toEqual([])
    release()
  })

  it('cleans a humanoid in its turn on the graphics chip, where its sides are drawn', async () => {
    const order: string[] = []
    const jobs = createMeshJobs({
      queue: createSerial(),
      free: () => void order.push('freed'),
      runStep: async ({ step }) => {
        order.push(step)
        return { status: 0, said: '' }
      },
    })
    const chosen = join(tempDir(), 'cutout.png')
    writeFileSync(chosen, 'a picture')
    const mesh = { folder: tempDir(), stage: 'mesh', picture: chosen, seed: 31 } as const
    await run(jobs, { id: 'person', kind: 'humanoid', height: 1.8, ...mesh })
    expect(order).toEqual(['freed', 'mesh', 'colour', 'solid', 'freed', 'clean', 'views'])

    order.length = 0
    await run(jobs, { ...asset, ...mesh, folder: tempDir() })
    expect(order).toEqual(['freed', 'mesh', 'colour', 'solid', 'clean', 'views'])

    // In its own colours a humanoid is not painted, and nothing is drawn.
    order.length = 0
    await run(jobs, { id: 'person', kind: 'humanoid', height: 1.8, ...mesh, colour: 'own' })
    expect(order).toEqual(['freed', 'mesh', 'colour', 'solid', 'clean', 'views'])
  })

  it('takes the kinds that are painted to be those the pipeline paints', async () => {
    const program = await Bun.file(join(import.meta.dir, '../../worker/mesh/make_mesh.py')).text()
    const painted = /^PAINTED: tuple\[str, \.\.\.\] = \((.*)\)$/m.exec(program)?.[1] ?? ''
    expect(painted.split(',').flatMap((kind) => kind.trim().replaceAll('"', '') || [])).toEqual([
      ...PAINTED_KINDS,
    ])
  })

  it('runs the program of the mesh pipeline', async () => {
    // A prop has no rig step, which the program says without any model or library.
    const chosen = join(tempDir(), 'clean.glb')
    writeFileSync(chosen, 'a mesh')
    const jobs = createMeshJobs({ queue: createSerial(), free: () => {} })
    const { result } = await run(jobs, {
      ...asset,
      folder: tempDir(),
      stage: 'poses',
      mesh: chosen,
    })
    expect(result).toMatchObject({
      status: 'failed',
      step: 'rig',
      reason: expect.stringContaining('Unknown step rig'),
    })
  })
})

describe('the stand-in mesh jobs', () => {
  it('make the files and tell the steps without running anything', async () => {
    const folder = tempDir()
    const { result, done } = await run(createFakeMeshJobs(), mesh(folder))
    expect(done).toEqual(['mesh', 'colour', 'solid', 'clean', 'views'])
    if (result.status !== 'done') throw new Error(result.status)
    for (const file of Object.values(result.files)) expect(existsSync(file)).toBe(true)
  })

  it('refuse or fail when asked to', async () => {
    const refused = createFakeMeshJobs({ refuse: 'Does not line up.' })
    expect((await run(refused, mesh(tempDir()))).result).toMatchObject({
      status: 'refused',
      reason: 'Does not line up.',
    })
    const failed = createFakeMeshJobs({ failAt: 'clean' })
    expect((await run(failed, mesh(tempDir()))).result).toMatchObject({
      status: 'failed',
      step: 'clean',
    })
  })
})

describe('a picture made from another', () => {
  it('gives the program the picture to start from and how much of it stays', async () => {
    const folder = tempDir()
    const { jobs } = standIn()
    await run(jobs, {
      ...picture(folder),
      stage: 'picture',
      start: { file: '/takes/source.png', strength: 0.5 },
    } as MeshRequest)
    expect(asked(folder)[0]).toMatchObject({ 'start-from': '/takes/source.png', strength: '0.5' })
    expect(asked(folder)[1]).not.toHaveProperty('start-from', 'x')
  })

  it('draws the picture itself in place of the picture model, then cuts it out', async () => {
    const folder = tempDir()
    const { jobs, freed } = standIn()
    const drawn: string[] = []
    const { result, done } = await run(jobs, {
      ...picture(folder),
      stage: 'picture',
      draw: async () => {
        drawn.push('drawn')
        writeFileSync(join(folder, 'work/concept.png'), 'drawn')
      },
    } as MeshRequest)
    expect(result.status).toBe('done')
    expect(drawn).toEqual(['drawn'])
    expect(freed).toEqual(['freed'])
    expect(done).toEqual(['concept', 'cutout'])
    expect(asked(folder).map((a) => a.only)).toEqual(['cutout'])
    expect(readFileSync(join(folder, 'work/concept.png'), 'utf8')).toBe('drawn')
  })

  it('fails at the picture step when drawing throws', async () => {
    const { jobs } = standIn()
    const { result } = await run(jobs, {
      ...picture(tempDir()),
      stage: 'picture',
      draw: async () => {
        throw new Error('It ran out of memory.')
      },
    } as MeshRequest)
    expect(result).toMatchObject({
      status: 'failed',
      step: 'concept',
      reason: 'It ran out of memory.',
    })
  })
})

describe('drawing a mesh again', () => {
  /** A stand-in for Blender: writes what it was given to the target, or fails as the source says. */
  const DRAW = `
import { readFileSync, writeFileSync } from 'node:fs'
const args = process.argv.slice(2)
const [source, target] = args.slice(args.indexOf('--') + 1)
if (readFileSync(source, 'utf8') === 'broken') {
  console.error('noise\\nNo mesh in it.')
  process.exit(1)
}
writeFileSync(target, [args[args.indexOf('--python') + 1], ...args.slice(args.indexOf('--') + 3)].join(' '))
`

  const drawing = () => {
    const script = join(tempDir(), 'draw.ts')
    writeFileSync(script, DRAW)
    const folder = tempDir()
    const source = join(folder, 'mesh.glb')
    writeFileSync(source, 'a mesh')
    const jobs = createMeshJobs({ blender: [process.execPath, script] })
    return { jobs, source, target: join(folder, 'sheet.png') }
  }

  it('runs the script of the views or of the poses', async () => {
    const { jobs, source, target } = drawing()
    expect(await jobs.draw('views', source, target)).toEqual({ ok: true })
    expect(readFileSync(target, 'utf8')).toEndWith('render_views.py')
    await jobs.draw('poses', source, target)
    expect(readFileSync(target, 'utf8')).toEndWith('pose_views.py')
  })

  it('gives a robe its skeleton again, with its clothes held together', async () => {
    const { jobs, source, target } = drawing()
    expect(await jobs.draw('held-rig', source, target)).toEqual({ ok: true })
    expect(readFileSync(target, 'utf8')).toEndWith('rig_humanoid.py --long-clothes')
  })

  it('says why it could not', async () => {
    const { jobs, source, target } = drawing()
    writeFileSync(source, 'broken')
    expect(await jobs.draw('views', source, target)).toEqual({
      ok: false,
      reason: 'No mesh in it.',
    })
  })
})
