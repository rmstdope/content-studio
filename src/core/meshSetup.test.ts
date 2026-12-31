import { describe, expect, it } from 'bun:test'
import { meshesRow, type MeshFacts } from './meshSetup'

const DIR = '../trellis-mac'
const HF = 'uvx --from huggingface_hub hf download'

/** A Mac with everything in place, with these changes. */
function facts(change: Partial<MeshFacts> = {}): MeshFacts {
  return {
    blender: '5.3.1',
    maker: 'ok',
    dir: DIR,
    model: { 'microsoft/TRELLIS.2-4B': 'whole', 'microsoft/TRELLIS-image-large': 'whole' },
    reader: 'whole',
    mflux: true,
    picture: 'whole',
    ...change,
  }
}

const NOTHING: Partial<MeshFacts> = {
  blender: null,
  maker: 'absent',
  model: { 'microsoft/TRELLIS.2-4B': 'absent', 'microsoft/TRELLIS-image-large': 'absent' },
  reader: 'absent',
  mflux: false,
  picture: 'absent',
}

const row = (change: Partial<MeshFacts> = {}, uv = true) =>
  meshesRow({ meshes: facts(change), uv, appleSilicon: true })

const part = (check: ReturnType<typeof meshesRow>, name: string) =>
  check.parts!.list.find((p) => p.name.startsWith(name))!

const commands = (check: ReturnType<typeof meshesRow>, name: string) =>
  part(check, name).steps?.flatMap((s) => s.commands ?? []) ?? []

const words = (check: ReturnType<typeof meshesRow>, name: string) =>
  part(check, name).steps?.map((s) =>
    s.parts.map((p) => (typeof p === 'string' ? p : p.link)).join(''),
  ) ?? []

const SET_UP = [
  `bash ${DIR}/setup.sh`,
  `sed -i '' 's/-std=c++17/-std=c++20/' ${DIR}/deps/*/setup.py ${DIR}/deps/trellis2-apple/o-voxel/setup.py`,
  `git -C ${DIR}/deps/trellis2-apple submodule update --init --depth 1 o-voxel/third_party/eigen`,
  `bash ${DIR}/setup.sh`,
  `sed -i '' 's/self\\.model\\.rope_embeddings(image)/self.model.rotary_emb(image)/' ${DIR}/TRELLIS.2/trellis2/modules/image_feature_extractor.py`,
]

describe('meshesRow', () => {
  it('is grey with no meshes section, on any computer', () => {
    for (const appleSilicon of [true, false]) {
      expect(meshesRow({ meshes: null, uv: false, appleSilicon })).toEqual({
        id: 'meshes',
        title: 'Meshes',
        state: 'off',
        label: 'Not used',
        detail: 'The project has no meshes section.',
      })
    }
  })

  it('is grey and lists nothing on another computer', () => {
    expect(meshesRow({ meshes: 'unprobed', uv: true, appleSilicon: false })).toEqual({
      id: 'meshes',
      title: 'Meshes',
      state: 'off',
      label: 'Not yet',
      detail: "Meshes can't be made on this computer yet.",
    })
  })

  it('is Ready in one sentence, with nothing listed', () => {
    expect(row()).toEqual({
      id: 'meshes',
      title: 'Meshes',
      state: 'ok',
      detail:
        'Blender, the mesh maker and the models are in place; the models load on the first take.',
    })
  })

  it('lists uv first and then the five on a new computer', () => {
    const check = row(NOTHING, false)
    expect(check.state).toBe('problem')
    expect(check.detail).toBe("Meshes can't be made yet: 6 things to put right.")
    expect(check.parts!.list.map((p) => [p.name, p.ok, p.detail])).toEqual([
      [
        'uv',
        false,
        "Not on this computer. It runs the downloads below and the studio's mesh tools.",
      ],
      ['Blender', false, 'Not on this computer. It cleans up a mesh and takes its views.'],
      [
        'Mesh maker (TRELLIS.2 for Mac)',
        false,
        'Not on this computer. It shapes a mesh from its picture.',
      ],
      ['Mesh model (TRELLIS.2-4B)', false, 'Not on this computer. The mesh maker runs it.'],
      [
        'Picture reader (DINOv3)',
        false,
        'Not on this computer. The mesh maker sees the picture through it.',
      ],
      [
        'Picture model (FLUX.2 klein 4B)',
        false,
        'Not on this computer. It makes the picture a mesh is made from.',
      ],
    ])
    expect(check.parts!.note).toBe(
      'Then press Check again. The studio never asks for or keeps your token.',
    )
  })

  it('gives each thing its steps', () => {
    const check = row(NOTHING, false)
    expect(words(check, 'uv')).toEqual(['Install it:'])
    expect(commands(check, 'uv')).toEqual(['brew install uv'])
    expect(commands(check, 'Blender')).toEqual(['brew install --cask blender'])
    expect(words(check, 'Mesh maker')).toEqual([
      "Get Apple's Metal tools, once (about 840 MB; needs Xcode):",
      "Get the mesh maker, beside the game's folder:",
      'Set it up:',
      'Its set-up skips the fast parts. Let them build, and set it up again:',
      'Rename one call it makes to what the current libraries call it:',
    ])
    expect(commands(check, 'Mesh maker')).toEqual([
      'xcodebuild -downloadComponent MetalToolchain',
      `git clone https://github.com/shivampkumar/trellis-mac.git ${DIR}`,
      `git -C ${DIR} checkout d58628f`,
      ...SET_UP,
    ])
    expect(words(check, 'Mesh model')).toEqual(['Download it, once (about 20 GB):'])
    expect(commands(check, 'Mesh model')).toEqual([
      `${HF} microsoft/TRELLIS.2-4B`,
      `${HF} microsoft/TRELLIS-image-large`,
    ])
    expect(words(check, 'Picture reader')).toEqual([
      'Sign in to Hugging Face and ask for access on facebook/dinov3-vitl16-pretrain-lvd1689m. Meta answers by email, often within a few hours.',
      'Make a read token at huggingface.co/settings/tokens.',
      'When you have access, download it:',
    ])
    expect(commands(check, 'Picture reader')).toEqual([
      `HF_TOKEN=… ${HF} facebook/dinov3-vitl16-pretrain-lvd1689m`,
    ])
    expect(part(check, 'Picture reader').steps![0]!.parts[1]).toEqual({
      link: 'facebook/dinov3-vitl16-pretrain-lvd1689m',
      href: 'https://huggingface.co/facebook/dinov3-vitl16-pretrain-lvd1689m',
    })
    expect(words(check, 'Picture model')).toEqual([
      'Install mflux:',
      'Download it, once (about 24 GB):',
    ])
    expect(commands(check, 'Picture model')).toEqual([
      'uv tool install --upgrade mflux',
      `${HF} black-forest-labs/FLUX.2-klein-4B`,
    ])
  })

  it('ticks what is in place and counts the rest', () => {
    const check = row({ blender: null })
    expect(check.detail).toBe("Meshes can't be made yet: 1 thing to put right.")
    expect(check.parts!.list.map((p) => [p.name, p.ok, p.detail])).toEqual([
      ['Blender', false, 'Not on this computer. It cleans up a mesh and takes its views.'],
      ['Mesh maker (TRELLIS.2 for Mac)', true, 'In place.'],
      ['Mesh model (TRELLIS.2-4B)', true, 'Fully downloaded.'],
      ['Picture reader (DINOv3)', true, 'Fully downloaded.'],
      ['Picture model (FLUX.2 klein 4B)', true, 'Fully downloaded.'],
    ])
    expect(part(check, 'Mesh maker').steps).toBeUndefined()
    // No token line when the picture reader needs nothing.
    expect(check.parts!.note).toBe('Then press Check again.')
  })

  it('takes Blender 5.3 or newer, and asks to update an older one', () => {
    for (const blender of ['5.3', '5.4.0', '6.0']) expect(row({ blender }).state).toBe('ok')
    const check = row({ blender: '4.5.2' })
    expect(part(check, 'Blender').detail).toBe('4.5.2 is installed; meshes need 5.3 or newer.')
    expect(words(check, 'Blender')).toEqual(['Update it:'])
    expect(commands(check, 'Blender')).toEqual(['brew upgrade --cask blender'])
  })

  it('says the version of Blender found when something else is missing', () => {
    expect(part(row({ reader: 'absent' }), 'Blender').detail).toBe('5.3.1 is installed.')
  })

  it('asks for the version of the mesh maker the studio works with', () => {
    const check = row({ maker: 'version' })
    expect(part(check, 'Mesh maker').detail).toBe(
      'Found, but not the version the studio works with.',
    )
    expect(words(check, 'Mesh maker')[1]).toBe(
      'Get the version it works with, and set it up again:',
    )
    expect(commands(check, 'Mesh maker')).toEqual([
      'xcodebuild -downloadComponent MetalToolchain',
      `git -C ${DIR} fetch`,
      `git -C ${DIR} checkout d58628f`,
      ...SET_UP,
    ])
  })

  it('finishes a set-up that stopped', () => {
    const check = row({ maker: 'unfinished' })
    expect(part(check, 'Mesh maker').detail).toBe('Found, but its setup did not finish.')
    expect(commands(check, 'Mesh maker')).toEqual([
      'xcodebuild -downloadComponent MetalToolchain',
      ...SET_UP,
    ])
  })

  it('finishes a download that stopped, with only the commands still needed', () => {
    const check = row({
      model: { 'microsoft/TRELLIS.2-4B': 'partial', 'microsoft/TRELLIS-image-large': 'whole' },
      reader: 'partial',
      picture: 'partial',
    })
    for (const name of ['Mesh model', 'Picture reader', 'Picture model']) {
      expect(part(check, name).detail).toBe('The download is incomplete.')
    }
    expect(words(check, 'Mesh model')).toEqual([
      'Finish the download (it picks up where it stopped):',
    ])
    expect(commands(check, 'Mesh model')).toEqual([`${HF} microsoft/TRELLIS.2-4B`])
    expect(commands(check, 'Picture reader')).toEqual([
      `HF_TOKEN=… ${HF} facebook/dinov3-vitl16-pretrain-lvd1689m`,
    ])
    expect(commands(check, 'Picture model')).toEqual([`${HF} black-forest-labs/FLUX.2-klein-4B`])
    // Permission is proved only by the whole download, so the sign-in steps stay.
    expect(words(check, 'Picture reader')).toHaveLength(3)
  })

  it('calls a mesh model with one of its two repositories incomplete', () => {
    const check = row({
      model: { 'microsoft/TRELLIS.2-4B': 'whole', 'microsoft/TRELLIS-image-large': 'absent' },
    })
    expect(part(check, 'Mesh model').detail).toBe('The download is incomplete.')
    expect(commands(check, 'Mesh model')).toEqual([`${HF} microsoft/TRELLIS-image-large`])
  })

  it('shows only the picture model step that is needed', () => {
    expect(words(row({ mflux: false }), 'Picture model')).toEqual(['Install mflux:'])
    expect(words(row({ picture: 'absent' }), 'Picture model')).toEqual([
      'Download it, once (about 24 GB):',
    ])
  })

  it('names the folder it looked in, quoted when a shell needs it', () => {
    const check = meshesRow({
      meshes: facts({ maker: 'unfinished', dir: '/my tools/trellis' }),
      uv: true,
      appleSilicon: true,
    })
    expect(commands(check, 'Mesh maker')).toContain("bash '/my tools/trellis'/setup.sh")
  })
})
