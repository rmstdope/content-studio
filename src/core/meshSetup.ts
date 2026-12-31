import { installCommand } from './computer'
import { imageModel, type ImageDownload } from './imageModels'
import type { SetupCheck, SetupPart, SetupStep } from './setup'

/** The commit of the TRELLIS.2 Mac port the studio works with. */
export const MESH_MAKER_COMMIT = 'd58628f'

/** Where the TRELLIS.2 Mac port is cloned from. */
const MESH_MAKER_REPO = 'https://github.com/shivampkumar/trellis-mac.git'

/** The oldest Blender whose scripts the studio runs. */
const BLENDER_OLDEST = [5, 3] as const

/** A repository of the mesh model: about how big it is, and the files the mesh maker loads of it. */
export interface MeshRepo {
  repo: string
  gigabytes: number
  files: readonly string[]
}

/** The checkpoints of TRELLIS.2-4B that its `pipeline.json` names. */
const MESH_CHECKPOINTS = [
  'ss_flow_img_dit_1_3B_64_bf16',
  'shape_dec_next_dc_f16c32_fp16',
  'slat_flow_img2shape_dit_1_3B_512_bf16',
  'slat_flow_img2shape_dit_1_3B_1024_bf16',
  'tex_dec_next_dc_f16c32_fp16',
  'slat_flow_imgshape2tex_dit_1_3B_512_bf16',
  'slat_flow_imgshape2tex_dit_1_3B_1024_bf16',
]

/** The files of one checkpoint: its settings and its weights. */
const checkpoint = (name: string) => [`ckpts/${name}.json`, `ckpts/${name}.safetensors`]

/** The mesh model: TRELLIS.2-4B, and the one decoder it takes from the first TRELLIS. */
export const MESH_MODEL_REPOS: readonly MeshRepo[] = [
  {
    repo: 'microsoft/TRELLIS.2-4B',
    gigabytes: 16.2,
    files: ['pipeline.json', ...MESH_CHECKPOINTS.flatMap(checkpoint)],
  },
  {
    repo: 'microsoft/TRELLIS-image-large',
    gigabytes: 3.3,
    files: checkpoint('ss_dec_conv3d_16l8_fp16'),
  },
]

/** The gated model the mesh maker reads the picture through. */
export const PICTURE_READER = {
  repo: 'facebook/dinov3-vitl16-pretrain-lvd1689m',
  files: ['config.json', 'model.safetensors'],
} as const

/** The image model that makes the picture a mesh is made from. */
export const PICTURE_MODEL = imageModel('klein')

/** What was found of the mesh pipeline on a Mac with Apple silicon. */
export interface MeshFacts {
  /** The version `blender` reports, or null when there is none. */
  blender: string | null
  /** The mesh maker: not there, another commit, set up only part of the way, or in place. */
  maker: 'absent' | 'version' | 'unfinished' | 'ok'
  /** The mesh maker's folder, as the commands name it. */
  dir: string
  /** How much of each of the mesh model's repositories is downloaded. */
  model: Record<string, ImageDownload>
  /** How much of the picture reader is downloaded. */
  reader: ImageDownload
  /** Whether mflux's command for the picture model is on the PATH. */
  mflux: boolean
  /** How much of the picture model is downloaded. */
  picture: ImageDownload
}

const NOTE = 'Then press Check again.'
const TOKEN_NOTE = 'The studio never asks for or keeps your token.'
const INCOMPLETE = 'The download is incomplete.'

/** A step of one sentence and the commands after it. */
const step = (words: string, ...commands: string[]): SetupStep => ({ parts: [words], commands })

/** The command that downloads a repository from Hugging Face. */
const download = (repo: string) => `uvx --from huggingface_hub hf download ${repo}`

/** The step that finishes a download that stopped; the same command picks up where it did. */
const finish = (...commands: string[]) =>
  step('Finish the download (it picks up where it stopped):', ...commands)

/** A thing in place. */
const have = (name: string, detail: string): SetupPart => ({ name, ok: true, detail })

/** A thing to put right. */
const lack = (name: string, detail: string, steps: SetupStep[]): SetupPart => ({
  name,
  ok: false,
  detail,
  steps,
})

/** The row of `uv`, listed only while it is missing: the other steps need it. */
const UV = lack(
  'uv',
  "Not on this computer. It runs the downloads below and the studio's mesh tools.",
  [step('Install it:', installCommand('uv', 'mac'))],
)

/** Whether a version like `5.3.1` is at least the oldest Blender. */
function newEnough(version: string): boolean {
  const [major = 0, minor = 0] = version.split('.').map(Number)
  const [oldestMajor, oldestMinor] = BLENDER_OLDEST
  return major > oldestMajor || (major === oldestMajor && minor >= oldestMinor)
}

/** Blender: any version from 5.3 on. */
function blender(version: string | null): SetupPart {
  const name = 'Blender'
  if (version === null) {
    return lack(name, 'Not on this computer. It cleans up a mesh and takes its views.', [
      step('Install it:', 'brew install --cask blender'),
    ])
  }
  if (newEnough(version)) return have(name, `${version} is installed.`)
  return lack(name, `${version} is installed; meshes need ${BLENDER_OLDEST.join('.')} or newer.`, [
    step('Update it:', 'brew upgrade --cask blender'),
  ])
}

/** A folder as a shell takes it: quoted when it holds a character a shell reads. */
function shellPath(path: string): string {
  return /^[\w./~-]+$/.test(path) ? path : `'${path.replaceAll("'", "'\\''")}'`
}

/**
 * The mesh maker. Its own `setup.sh` reports success with its fast parts unbuilt and one call the
 * current libraries no longer have, so every way of setting it up goes on to fix both (as-hbbz.4).
 */
function meshMaker(state: MeshFacts['maker'], folder: string): SetupPart {
  const name = 'Mesh maker (TRELLIS.2 for Mac)'
  if (state === 'ok') return have(name, 'In place.')
  const dir = shellPath(folder)
  const setUp = `bash ${dir}/setup.sh`
  const metal = step(
    "Get Apple's Metal tools, once (about 840 MB; needs Xcode):",
    'xcodebuild -downloadComponent MetalToolchain',
  )
  const fixes = [
    step(
      'Its set-up skips the fast parts. Let them build, and set it up again:',
      `sed -i '' 's/-std=c++17/-std=c++20/' ${dir}/deps/*/setup.py ${dir}/deps/trellis2-apple/o-voxel/setup.py`,
      `git -C ${dir}/deps/trellis2-apple submodule update --init --depth 1 o-voxel/third_party/eigen`,
      setUp,
    ),
    step(
      'Rename one call it makes to what the current libraries call it:',
      `sed -i '' 's/self\\.model\\.rope_embeddings(image)/self.model.rotary_emb(image)/' ${dir}/TRELLIS.2/trellis2/modules/image_feature_extractor.py`,
    ),
  ]
  if (state === 'absent') {
    return lack(name, 'Not on this computer. It shapes a mesh from its picture.', [
      metal,
      step(
        "Get the mesh maker, beside the game's folder:",
        `git clone ${MESH_MAKER_REPO} ${dir}`,
        `git -C ${dir} checkout ${MESH_MAKER_COMMIT}`,
      ),
      step('Set it up:', setUp),
      ...fixes,
    ])
  }
  if (state === 'version') {
    return lack(name, 'Found, but not the version the studio works with.', [
      metal,
      step(
        'Get the version it works with, and set it up again:',
        `git -C ${dir} fetch`,
        `git -C ${dir} checkout ${MESH_MAKER_COMMIT}`,
        setUp,
      ),
      ...fixes,
    ])
  }
  return lack(name, 'Found, but its setup did not finish.', [
    metal,
    step('Set it up:', setUp),
    ...fixes,
  ])
}

/** The mesh model's two repositories, as one thing. */
function meshModel(downloads: MeshFacts['model']): SetupPart {
  const name = 'Mesh model (TRELLIS.2-4B)'
  const needed = MESH_MODEL_REPOS.filter(({ repo }) => downloads[repo] !== 'whole')
  if (!needed.length) return have(name, 'Fully downloaded.')
  const commands = needed.map(({ repo }) => download(repo))
  if (MESH_MODEL_REPOS.every(({ repo }) => downloads[repo] === 'absent')) {
    const gigabytes = Math.round(MESH_MODEL_REPOS.reduce((sum, r) => sum + r.gigabytes, 0))
    return lack(name, 'Not on this computer. The mesh maker runs it.', [
      step(`Download it, once (about ${gigabytes} GB):`, ...commands),
    ])
  }
  return lack(name, INCOMPLETE, [finish(...commands)])
}

/**
 * The gated picture reader. Only its download is looked for: having it proves Meta gave permission,
 * so the three steps show until it is whole.
 */
function pictureReader(state: ImageDownload): SetupPart {
  const name = 'Picture reader (DINOv3)'
  if (state === 'whole') return have(name, 'Fully downloaded.')
  const { repo } = PICTURE_READER
  return lack(
    name,
    state === 'partial'
      ? INCOMPLETE
      : 'Not on this computer. The mesh maker sees the picture through it.',
    [
      {
        parts: [
          'Sign in to Hugging Face and ask for access on ',
          { link: repo, href: `https://huggingface.co/${repo}` },
          '. Meta answers by email, often within a few hours.',
        ],
      },
      {
        parts: [
          'Make a read token at ',
          {
            link: 'huggingface.co/settings/tokens',
            href: 'https://huggingface.co/settings/tokens',
          },
          '.',
        ],
      },
      step('When you have access, download it:', `HF_TOKEN=… ${download(repo)}`),
    ],
  )
}

/** The picture model and the program that runs it; only the step that is needed shows. */
function pictureModel(mflux: boolean, state: ImageDownload): SetupPart {
  const { name: model, repo, gigabytes } = PICTURE_MODEL
  const name = `Picture model (${model})`
  if (mflux && state === 'whole') return have(name, 'Fully downloaded.')
  const steps: SetupStep[] = [
    ...(mflux ? [] : [step('Install mflux:', 'uv tool install --upgrade mflux')]),
    ...(state === 'absent'
      ? [step(`Download it, once (about ${gigabytes} GB):`, download(repo))]
      : state === 'partial'
        ? [finish(download(repo))]
        : []),
  ]
  return lack(
    name,
    state === 'partial'
      ? INCOMPLETE
      : 'Not on this computer. It makes the picture a mesh is made from.',
    steps,
  )
}

/** What the Meshes row reads of the setup facts. */
export interface MeshRowFacts {
  /** Null with no meshes section; `unprobed` on a computer meshes are not made on. */
  meshes: MeshFacts | 'unprobed' | null
  uv: boolean
  appleSilicon: boolean
}

/**
 * The Meshes row: whether this computer has what making meshes needs, and how to put right what is
 * missing. While anything is, every thing is listed in the order a job uses them.
 */
export function meshesRow({ meshes, uv, appleSilicon }: MeshRowFacts): SetupCheck {
  const base = { id: 'meshes' as const, title: 'Meshes' }
  if (meshes === null) {
    return {
      ...base,
      state: 'off',
      label: 'Not used',
      detail: 'The project has no meshes section.',
    }
  }
  if (!appleSilicon || meshes === 'unprobed') {
    return {
      ...base,
      state: 'off',
      label: 'Not yet',
      detail: "Meshes can't be made on this computer yet.",
    }
  }
  const list = [
    ...(uv ? [] : [UV]),
    blender(meshes.blender),
    meshMaker(meshes.maker, meshes.dir),
    meshModel(meshes.model),
    pictureReader(meshes.reader),
    pictureModel(meshes.mflux, meshes.picture),
  ]
  const wrong = list.filter((thing) => !thing.ok).length
  if (!wrong) {
    return {
      ...base,
      state: 'ok',
      detail:
        'Blender, the mesh maker and the models are in place; the models load on the first take.',
    }
  }
  return {
    ...base,
    state: 'problem',
    detail: `Meshes can't be made yet: ${wrong} ${wrong > 1 ? 'things' : 'thing'} to put right.`,
    parts: {
      list,
      note: meshes.reader === 'whole' ? NOTE : `${NOTE} ${TOKEN_NOTE}`,
    },
  }
}
