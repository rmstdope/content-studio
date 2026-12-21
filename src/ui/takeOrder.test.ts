import { describe, expect, it } from 'bun:test'
import { ORDER_KEY, readOrder, writeOrder } from './takeOrder'

/** A storage in memory. */
function memory() {
  const kept = new Map<string, string>()
  return {
    kept,
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
  }
}

describe('the order of the takes', () => {
  it('is by number until the person chooses best fit first, then it is remembered', () => {
    const storage = memory()
    expect(readOrder(storage)).toBe('number')
    writeOrder('fit', storage)
    expect(storage.kept.get(ORDER_KEY)).toBe('fit')
    expect(readOrder(storage)).toBe('fit')
    writeOrder('number', storage)
    expect(readOrder(storage)).toBe('number')
  })

  it('is by number where the browser keeps nothing or refuses', () => {
    expect(readOrder(undefined)).toBe('number')
    const refusing = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
    }
    expect(readOrder(refusing)).toBe('number')
    expect(() => writeOrder('fit', refusing)).not.toThrow()
  })
})
