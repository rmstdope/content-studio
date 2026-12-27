import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { LOCAL_MODELS, type LocalModelName } from '../src/core/localModels'

/** A repository's file list as Hugging Face published it at `revision`. */
export interface HubListing {
  repo: string
  revision: string
  files: string[]
}

/** The recorded file list of a local model's repository (test/fixtures/hub-listings). */
export function readHubListing(name: LocalModelName): HubListing {
  const path = join(import.meta.dir, 'fixtures/hub-listings', `${name}.json`)
  return JSON.parse(readFileSync(path, 'utf8')) as HubListing
}

/** What a downloaded file holds, as far as the check reads it: a shard index names its shards. */
function contents(file: string, files: readonly string[]): string {
  if (file.endsWith('.safetensors.index.json')) {
    const folder = file.slice(0, file.lastIndexOf('/') + 1)
    const shards = files.filter(
      (other) => other.startsWith(folder) && /-\d+-of-\d+\.safetensors$/.test(other),
    )
    const named = shards.map((shard, index) => [`weight${index}`, shard.slice(folder.length)])
    return JSON.stringify({ weight_map: Object.fromEntries(named) })
  }
  return file.endsWith('.json') ? '{}' : 'x'
}

/**
 * Puts a download of a local model in the Hugging Face cache `hubDir`, with the files its
 * repository publishes, leaving out `without`; returns the snapshot's folder.
 */
export function fakeHubDownload(
  hubDir: string,
  name: LocalModelName,
  without: readonly string[] = [],
): string {
  const { revision, files } = readHubListing(name)
  const folder = join(hubDir, `models--${LOCAL_MODELS[name].repo.replace('/', '--')}`)
  const snapshot = join(folder, 'snapshots', revision)
  mkdirSync(join(folder, 'refs'), { recursive: true })
  mkdirSync(join(folder, 'blobs'), { recursive: true })
  writeFileSync(join(folder, 'refs', 'main'), revision)
  files.forEach((file, index) => {
    if (without.includes(file)) return
    const blob = join(folder, 'blobs', String(index))
    writeFileSync(blob, contents(file, files))
    mkdirSync(dirname(join(snapshot, file)), { recursive: true })
    symlinkSync(blob, join(snapshot, file))
  })
  return snapshot
}
