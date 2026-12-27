import { describe, expect, it } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fakeHubDownload, readHubListing } from '../../test/hubListing'
import { effectModel } from '../core/effectModels'
import { hubDownload } from './hubCache'

describe('hubDownload of the sound-effect model', () => {
  const { repo, needs } = effectModel('small-sfx')
  it('is partial while a file its listing names (the tokenizer) is missing, whole once back', () => {
    const dir = mkdtempSync(join(tmpdir(), 'hub-'))
    const snapshot = fakeHubDownload(dir, 'effects')
    const { revision, files } = readHubListing('effects')
    const trees = join(snapshot, '..', '..', 'trees')
    mkdirSync(trees)
    const listed = [...files, 'tokenizer/vocab.json']
    writeFileSync(
      join(trees, `${revision}.json`),
      JSON.stringify({ files: Object.fromEntries(listed.map((file) => [file, {}])) }),
    )
    expect(hubDownload(dir, repo, needs)).toBe('partial')
    mkdirSync(join(snapshot, 'tokenizer'))
    writeFileSync(join(snapshot, 'tokenizer', 'vocab.json'), '{}')
    expect(hubDownload(dir, repo, needs)).toBe('whole')
    rmSync(dir, { recursive: true, force: true })
  })
})
