import { describe, expect, it } from 'bun:test'
import { until } from './until'

describe('until', () => {
  it('waits for a check that passes only well after a fixed wait would have looked', async () => {
    let drawn = false
    const timer = setTimeout(() => (drawn = true), 100)
    await until(() => expect(drawn).toBe(true))
    clearTimeout(timer)
    expect(drawn).toBe(true)
  })

  it("fails with the check's own error once its time is up", async () => {
    await expect(until(() => expect('Loading…').toBe('Ready'), 20)).rejects.toThrow('Ready')
  })
})
