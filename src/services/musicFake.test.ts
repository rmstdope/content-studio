import { describe, expect, it } from 'bun:test'
import { createFakeMusic } from './musicFake'

const request = {
  brief: 'a',
  kind: 'loop',
  seconds: 1,
  bpm: null,
  key: null,
  seed: 1,
  model: 'balanced',
} as const

describe('the fake music generator', () => {
  it('loads a model on its first take, for another model and after close, like the real ones', async () => {
    const fake = createFakeMusic(1)
    const said = async (model: 'balanced' | 'quick') => {
      const heard: boolean[] = []
      await fake.generate({ ...request, model }, undefined, (now) => heard.push(now))
      return heard
    }
    expect(await said('balanced')).toEqual([true, false])
    expect(await said('balanced')).toEqual([])
    expect(await said('quick')).toEqual([true, false])
    await fake.close()
    expect(await said('quick')).toEqual([true, false])
  })
})
