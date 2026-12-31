import { describe, expect, it } from 'bun:test'
import { join } from 'node:path'
import { tempRepo } from '../../test/helpers'
import { MESH_MODEL_REPOS, PICTURE_READER } from '../core/meshSetup'
import { meshFacts, meshMakerDir, parseBlenderVersion } from './meshSetup'
import type { Machine } from './setup'

/** The files a set-up mesh maker holds, under its folder. */
const SET_UP: Record<string, string> = {
  '.git/HEAD': 'ref: refs/heads/main\n',
  '.venv/bin/python': '',
  'stubs/o_voxel/convert.py': '',
  'TRELLIS.2/trellis2/modules/image_feature_extractor.py':
    'position_embeddings = self.model.rotary_emb(image)\n',
  ...Object.fromEntries(
    ['mtlbvh', 'mtldiffrast', 'cumesh', 'flex_gemm', 'o_voxel'].map((name) => [
      `.venv/lib/python3.11/site-packages/${name}/__init__.py`,
      '',
    ]),
  ),
}

/** A game folder with the mesh maker's files beside it, without those `leftOut`. */
function game(files: Record<string, string> = SET_UP, leftOut: string[] = []) {
  const parent = tempRepo(
    Object.fromEntries(
      Object.entries(files)
        .filter(([path]) => !leftOut.some((out) => path.startsWith(out)))
        .map(([path, text]) => [`trellis-mac/${path}`, text]),
    ),
  )
  return join(parent, 'game')
}

/** A Mac with every command and the pinned mesh maker. */
const mac: Machine = {
  which: () => true,
  platform: 'darwin',
  arch: 'arm64',
  blenderVersion: async () => '5.3.1',
  commitOf: async () => 'd58628f0123456789012345678901234567890ab',
}

/** A Hugging Face cache holding these files of these repositories. */
function hub(repos: { repo: string; files: readonly string[] }[]) {
  return tempRepo(
    Object.fromEntries(
      repos.flatMap(({ repo, files }) => {
        const folder = `models--${repo.replace('/', '--')}`
        return [
          [`${folder}/refs/main`, 'abc'],
          ...files.map((file) => [`${folder}/snapshots/abc/${file}`, '']),
        ]
      }),
    ),
  )
}

const facts = (root: string, machine: Machine = mac, environment = {}, hubDir?: string) =>
  meshFacts({ root, machine, environment, hub: hubDir, picture: () => 'whole' })

describe('meshFacts', () => {
  it('finds a whole mesh pipeline', async () => {
    const found = await facts(game(), mac, {}, hub([...MESH_MODEL_REPOS, PICTURE_READER]))
    expect(found).toEqual({
      blender: '5.3.1',
      maker: 'ok',
      dir: '../trellis-mac',
      model: { 'microsoft/TRELLIS.2-4B': 'whole', 'microsoft/TRELLIS-image-large': 'whole' },
      reader: 'whole',
      mflux: true,
      picture: 'whole',
    })
  })

  it('finds nothing on a new computer', async () => {
    const bare: Machine = { which: () => false, platform: 'darwin', arch: 'arm64' }
    const root = join(tempRepo({}), 'game')
    const found = await meshFacts({
      root,
      machine: bare,
      environment: {},
      hub: undefined,
      picture: () => 'absent',
    })
    expect(found).toMatchObject({
      blender: null,
      maker: 'absent',
      reader: 'absent',
      mflux: false,
      picture: 'absent',
    })
  })

  it('sees a download that stopped part way', async () => {
    const some = hub([{ repo: PICTURE_READER.repo, files: ['config.json'] }])
    expect((await facts(game(), mac, {}, some)).reader).toBe('partial')
  })

  it('counts a reader Meta refused as not there, whatever else the attempt left', async () => {
    const refused = hub([{ repo: PICTURE_READER.repo, files: ['README.md', 'LICENSE.md'] }])
    expect((await facts(game(), mac, {}, refused)).reader).toBe('absent')
  })

  it('asks for Blender’s version only when there is a blender', async () => {
    let asked = 0
    const none: Machine = {
      ...mac,
      which: (command) => command !== 'blender',
      blenderVersion: async () => {
        asked++
        return '5.3.1'
      },
    }
    expect((await facts(game(), none)).blender).toBeNull()
    expect(asked).toBe(0)
  })

  it('tells another version of the mesh maker', async () => {
    const other: Machine = { ...mac, commitOf: async () => 'abcdef0' }
    expect((await facts(game(), other)).maker).toBe('version')
  })

  it('counts a folder that is no git checkout as not there', async () => {
    expect((await facts(game(SET_UP, ['.git']))).maker).toBe('absent')
  })

  it.each([
    '.venv/bin',
    'stubs',
    'TRELLIS.2',
    '.venv/lib/python3.11/site-packages/flex_gemm',
    '.venv/lib/python3.11/site-packages/o_voxel',
  ])('tells a set-up that stopped short of %s', async (missing) => {
    expect((await facts(game(SET_UP, [missing]))).maker).toBe('unfinished')
  })

  it('tells a set-up with the old call still in it', async () => {
    const old = {
      ...SET_UP,
      'TRELLIS.2/trellis2/modules/image_feature_extractor.py':
        '        position_embeddings = self.model.rope_embeddings(image)\n',
    }
    expect((await facts(game(old))).maker).toBe('unfinished')
  })
})

describe('meshMakerDir', () => {
  it('is beside the game’s folder, unless TRELLIS_MAC names another', () => {
    expect(meshMakerDir('/repos/game', {})).toEqual({
      path: '/repos/trellis-mac',
      shown: '../trellis-mac',
    })
    expect(meshMakerDir('/repos/game', { TRELLIS_MAC: '/tools/port' })).toEqual({
      path: '/tools/port',
      shown: '/tools/port',
    })
  })
})

describe('meshMakerDir with a home folder', () => {
  it('looks where the shell would go for a TRELLIS_MAC starting with ~', () => {
    expect(meshMakerDir('/repos/game', { TRELLIS_MAC: '~/port' }, '/Users/me')).toEqual({
      path: '/Users/me/port',
      shown: '~/port',
    })
  })
})

describe('parseBlenderVersion', () => {
  it('reads the version of what blender prints', () => {
    expect(parseBlenderVersion('Blender 5.3.1\n\tbuild date: 2026-12-08\n')).toBe('5.3.1')
    expect(parseBlenderVersion('Color management: x\nBlender 4.5.2 LTS\n')).toBe('4.5.2')
    expect(parseBlenderVersion('not a version')).toBeNull()
  })
})
