/** A test run never uses the developer's API keys (as-elhb). */
import { describe, expect, it } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ELEVENLABS_KEY, FISH_KEY } from '../src/services/env'
import { tempRepo } from './helpers'
import { LIVE_ELEVENLABS_KEY, withholdKeys } from './keys'
import { copySample } from './sample'
import { tempDir } from './tempDirs'

const ROOT = join(import.meta.dir, '..')

describe('copySample', () => {
  it('leaves the env files, and so the developer’s keys, behind', () => {
    const from = tempRepo({
      'content-studio.json': '{}',
      '.env': `${FISH_KEY}=developers-own\n`,
      '.env.local': `${ELEVENLABS_KEY}=developers-own\n`,
      'web/.gitkeep': '',
    })
    const to = tempDir()
    copySample(to, from)
    expect(existsSync(join(to, 'content-studio.json'))).toBe(true)
    expect(existsSync(join(to, 'web/.gitkeep'))).toBe(true)
    expect(existsSync(join(to, '.env'))).toBe(false)
    expect(existsSync(join(to, '.env.local'))).toBe(false)
  })

  it('is the only way a test copies the sample', () => {
    const files = [...new Bun.Glob('{src,test}/**/*.{ts,tsx}').scanSync(ROOT)]
    const copying = files.filter((file) =>
      /cpSync\(\s*(join\(\s*import\.meta\.dir,\s*)?['"][^'"]*fixtures\/sample/.test(
        readFileSync(join(ROOT, file), 'utf8'),
      ),
    )
    expect(copying).toEqual([])
  })
})

describe('withholdKeys', () => {
  const developers = () => ({ [FISH_KEY]: 'fish', [ELEVENLABS_KEY]: 'eleven' })

  it('takes both keys out of the environment', () => {
    const environment: Record<string, string | undefined> = developers()
    withholdKeys(environment)
    expect(environment).toEqual({})
  })

  it('keeps the ElevenLabs key for the live test alone, when that is opted in to', () => {
    const environment: Record<string, string | undefined> = {
      ...developers(),
      CONTENT_STUDIO_LIVE_ELEVENLABS: '1',
    }
    withholdKeys(environment)
    expect(environment).toEqual({
      CONTENT_STUDIO_LIVE_ELEVENLABS: '1',
      [LIVE_ELEVENLABS_KEY]: 'eleven',
    })
  })
})

describe('the test run', () => {
  it('holds no API key from the environment', () => {
    expect(process.env[FISH_KEY]).toBeUndefined()
    expect(process.env[ELEVENLABS_KEY]).toBeUndefined()
  })
})
