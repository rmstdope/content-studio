import { describe, expect, it } from 'bun:test'
import { readHubListing } from '../../test/hubListing'
import { judgeHubDownload, type HubCacheView } from './hubDownload'
import { LOCAL_MODELS, type LocalModelName } from './localModels'

/** A cache holding exactly `files`, with nothing broken or unfinished. */
const holding = (files: readonly string[]): HubCacheView => ({
  files,
  broken: false,
  shardIndexes: [],
  modelIndexes: [],
  unfinishedBlob: false,
})

describe.each(Object.keys(LOCAL_MODELS) as LocalModelName[])('the %s model', (name) => {
  const { repo, needs } = LOCAL_MODELS[name]
  const listing = readHubListing(name)

  it('is checked against the recorded list of its own repository', () => {
    expect(listing.repo).toBe(repo)
  })

  it('needs only files the repository publishes', () => {
    expect(needs.files?.length).toBeGreaterThan(0)
    for (const file of needs.files ?? []) expect(listing.files).toContain(file)
    const weights = needs.weights ?? ['.safetensors']
    expect(listing.files.some((file) => weights.some((ending) => file.endsWith(ending)))).toBe(true)
  })

  it('is whole with the whole repository, and not without any one needed file', () => {
    expect(judgeHubDownload(holding(listing.files), needs)).toBe('whole')
    for (const file of needs.files ?? []) {
      const rest = listing.files.filter((other) => other !== file)
      expect([file, judgeHubDownload(holding(rest), needs)]).toEqual([file, 'partial'])
    }
  })
})
