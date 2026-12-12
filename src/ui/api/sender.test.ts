import { afterEach, describe, expect, it } from 'bun:test'
import { Glob } from 'bun'
import { join } from 'node:path'
import { StudioStopped } from '../studioStopped'
import { fetchStudio, getJson, postJson } from './core'

const realFetch = globalThis.fetch
afterEach(() => {
  globalThis.fetch = realFetch
})

/** Every request rejects, as with the studio stopped in the terminal. */
function stopTheStudio() {
  globalThis.fetch = (() =>
    Promise.reject(new TypeError('Failed to fetch'))) as unknown as typeof fetch
}

describe('the one sender to the studio', () => {
  it('says the studio is not running for a read and a save that reach none', async () => {
    stopTheStudio()
    for (const request of [() => getJson('/a'), () => postJson('/b'), () => fetchStudio('/c')]) {
      await expect(request()).rejects.toThrow(
        'The studio is not running. Start content-studio again in the terminal.',
      )
    }
    await expect(getJson('/a')).rejects.toBeInstanceOf(StudioStopped)
  })

  it('is the only thing in the page that calls fetch', async () => {
    const ui = join(import.meta.dir, '..')
    const calls: string[] = []
    for await (const file of new Glob('**/*.{ts,tsx}').scan(ui)) {
      if (/\.test\.tsx?$/.test(file)) continue
      const source = await Bun.file(join(ui, file)).text()
      // Not `refetch(` or `own.fetch(`: only the browser's own function, by any of its names.
      const browsers = /(?<![.\w])fetch\(|\b(?:window|globalThis|self)\.fetch\b/g
      for (const _call of source.matchAll(browsers)) calls.push(file)
    }
    expect(calls).toEqual(['api/core.ts'])
  })
})
