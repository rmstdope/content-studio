import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { computerKind } from '../core/computer'
import type { ImageDownload } from '../core/imageModels'
import {
  MESH_MAKER_COMMIT,
  meshesRow,
  MESH_MODEL_REPOS,
  PICTURE_MODEL,
  PICTURE_READER,
  type MeshFacts,
} from '../core/meshSetup'
import { hubDownload, readHubCache } from './hubCache'
import type { Machine } from './setup'

/** The packages of the mesh maker's fast parts, which its set-up builds. */
const FAST_PARTS = ['mtlbvh', 'mtldiffrast', 'cumesh', 'flex_gemm', 'o_voxel']

/** The call of the mesh maker's picture reader that the current libraries no longer have. */
const OLD_CALL = 'self.model.rope_embeddings(image)'

/**
 * The mesh maker's folder: `TRELLIS_MAC`, else `trellis-mac` beside the game's folder. `shown` is how
 * a command run in the game's folder names it.
 */
export function meshMakerDir(
  root: string,
  environment: Record<string, string | undefined>,
  home: string = homedir(),
): { path: string; shown: string } {
  const shown = environment.TRELLIS_MAC || '../trellis-mac'
  // A `~` that reached the variable unexpanded is the home folder, as in the commands.
  return {
    path: resolve(
      root,
      shown.replace(/^~(?=\/|$)/, () => home),
    ),
    shown,
  }
}

/** The version in what `blender --version` prints, or null when it names none. */
export function parseBlenderVersion(printed: string): string | null {
  return /^Blender (\d+\.\d+(?:\.\d+)?)/m.exec(printed)?.[1] ?? null
}

/** Whether the mesh maker in `dir` was set up all the way. */
function setUp(dir: string): boolean {
  if (!existsSync(join(dir, '.venv', 'bin', 'python'))) return false
  if (!existsSync(join(dir, 'stubs', 'o_voxel', 'convert.py'))) return false
  try {
    const lib = join(dir, '.venv', 'lib')
    const built = readdirSync(lib).some((python) =>
      FAST_PARTS.every((name) => existsSync(join(lib, python, 'site-packages', name))),
    )
    const reader = join(dir, 'TRELLIS.2', 'trellis2', 'modules', 'image_feature_extractor.py')
    return built && !readFileSync(reader, 'utf8').includes(OLD_CALL)
  } catch {
    return false
  }
}

/** What is in the mesh maker's folder. */
async function makerState(dir: string, machine: Machine): Promise<MeshFacts['maker']> {
  // Without its own `.git`, git would answer for a repository the folder happens to lie in.
  if (!existsSync(join(dir, '.git'))) return 'absent'
  const commit = await machine.commitOf?.(dir)
  if (!commit?.startsWith(MESH_MAKER_COMMIT)) return 'version'
  return setUp(dir) ? 'ok' : 'unfinished'
}

/**
 * How much of the gated picture reader is downloaded. A refused attempt leaves the repository's open
 * files behind, so with none of the model's own files and none part way there is no download.
 */
function readerDownload(hub: string | undefined): ImageDownload {
  const { repo, files } = PICTURE_READER
  const view = hub === undefined ? undefined : readHubCache(hub, repo)
  if (!view || (!view.unfinishedBlob && !files.some((file) => view.files.includes(file)))) {
    return 'absent'
  }
  return hubDownload(hub, repo, { besideWeights: [], folders: [], files })
}

/** Looks for what making meshes needs on a Mac with Apple silicon. Reads only; runs nothing of the game's. */
export async function meshFacts({
  root,
  machine,
  environment,
  hub,
  picture,
}: {
  /** The game's folder. */
  root: string
  machine: Machine
  environment: Record<string, string | undefined>
  /** The Hugging Face cache. */
  hub: string | undefined
  /** How much of the picture model is downloaded, as the Image models row asks it. */
  picture: (model: typeof PICTURE_MODEL.id) => ImageDownload | Promise<ImageDownload>
}): Promise<MeshFacts> {
  const dir = meshMakerDir(root, environment)
  const [blender, maker, pictureDownload] = await Promise.all([
    machine.which('blender') ? (machine.blenderVersion?.() ?? null) : null,
    makerState(dir.path, machine),
    picture(PICTURE_MODEL.id),
  ])
  const download = ({ repo, files }: { repo: string; files: readonly string[] }) =>
    hubDownload(hub, repo, { besideWeights: [], folders: [], files })
  return {
    blender,
    maker,
    dir: dir.shown,
    model: Object.fromEntries(MESH_MODEL_REPOS.map((model) => [model.repo, download(model)])),
    reader: readerDownload(hub),
    mflux: machine.which(PICTURE_MODEL.command),
    picture: pictureDownload,
  }
}

/**
 * Whether this computer has what making a mesh take needs: exactly when Setup's Meshes row is
 * ready.
 */
export async function meshesReady(of: Parameters<typeof meshFacts>[0]): Promise<boolean> {
  const { platform, arch, which } = of.machine
  if (computerKind(platform, arch) !== 'mac') return false
  const meshes = await meshFacts(of)
  return meshesRow({ meshes, uv: which('uv'), appleSilicon: true }).state === 'ok'
}
