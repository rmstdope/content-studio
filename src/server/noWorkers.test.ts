import { describe, expect, it } from 'bun:test'
import { createContext } from './context'

describe('a studio started without naming a local worker or model folder', () => {
  const context = createContext({ projectFile: '/no/such/content-studio.json', port: 0 })

  it('has no generator', async () => {
    expect((await context.imageGenerator.ready()).ok).toBe(false)
    expect(await context.imageGenerator.installed('klein')).toBe(false)
    expect((await context.musicGenerator.ready('short')).ok).toBe(false)
    expect((await context.effectGenerator.ready('small-sfx')).ok).toBe(false)
  })

  it('has no checker, meter, matcher or transcriber, and no model folder', async () => {
    expect(context.takeChecker).toBeUndefined()
    expect(context.musicMeter).toBeUndefined()
    expect(context.effectMatcher).toBeUndefined()
    expect(await context.transcriberFor()).toBeNull()
    expect(context.folders).toEqual({})
  })
})
