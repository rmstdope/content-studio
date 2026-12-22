import { describe, expect, it } from 'bun:test'
import { readThroughRecuts, startRecut } from './recuts'

describe('the takes being cut or kept', () => {
  it('include a press that began and ended while the read went on, in its repository only', async () => {
    const before = startRecut('/recuts/a', 'inn', 1)
    const seen = await readThroughRecuts('/recuts/a', async (recuts) => {
      before()
      startRecut('/recuts/a', 'barn', 2)()
      startRecut('/recuts/b', 'mill', 3)()
      return [...recuts]
    })
    expect(seen).toEqual([
      ['inn', 1],
      ['barn', 2],
    ])
    expect(await readThroughRecuts('/recuts/a', async (recuts) => recuts.size)).toBe(0)
  })
})
