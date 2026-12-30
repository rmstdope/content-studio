import { describe, expect, it } from 'bun:test'
import { readCards } from './nvidia'

describe('readCards', () => {
  it('reads what nvidia-smi says', async () => {
    const cards = await readCards(['sh', '-c', 'echo "NVIDIA GeForce RTX 5060 Ti, 16311"'])
    expect(cards).toEqual([{ name: 'GeForce RTX 5060 Ti', memoryMiB: 16311 }])
  })

  it('finds no card when nvidia-smi is missing, fails or does not answer', async () => {
    expect(await readCards(['no-such-nvidia-smi'])).toEqual([])
    expect(await readCards(['sh', '-c', 'echo "x, 1"; exit 9'])).toEqual([])
    expect(await readCards(['sleep', '5'], 50)).toEqual([])
  })
})
