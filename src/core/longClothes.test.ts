import { describe, expect, it } from 'bun:test'
import { boxMesh, type Box } from '../../test/boxMesh'
import { hasLongClothes } from './longClothes'

/** Legs from the ground to the crotch, each from `near` to `far` out from the middle. */
const legs = (near: number, far: number): Box[] => [
  { x: [near, far], y: [0, 0.5], z: [-0.06, 0.06] },
  { x: [-far, -near], y: [0, 0.5], z: [-0.06, 0.06] },
]
const torso: Box = { x: [-0.2, 0.2], y: [0.45, 1], z: [-0.1, 0.1] }

describe('hasLongClothes', () => {
  it('is said of a robe to the ankles', () => {
    const robe: Box = { x: [-0.2, 0.2], y: [0.05, 0.6], z: [-0.12, 0.12] }
    expect(hasLongClothes(boxMesh([...legs(0.03, 0.1), robe, torso]))).toBe(true)
  })

  it('is not said of trousers', () => {
    expect(hasLongClothes(boxMesh([...legs(0.03, 0.12), torso]))).toBe(false)
  })

  it('is not said of baggy trousers whose legs touch', () => {
    const touching: Box = { x: [-0.01, 0.01], y: [0.05, 0.5], z: [-0.02, 0.02] }
    expect(hasLongClothes(boxMesh([...legs(0.006, 0.15), touching, torso]))).toBe(false)
  })

  it('is not said of legs that stand far apart', () => {
    expect(hasLongClothes(boxMesh([...legs(0.2, 0.3), torso]))).toBe(false)
  })

  it('is not said of trousers with a cloak down to the ground behind them', () => {
    const cloak: Box = { x: [-0.2, 0.2], y: [0.02, 0.7], z: [-0.14, -0.12] }
    expect(hasLongClothes(boxMesh([...legs(0.03, 0.12), cloak, torso]))).toBe(false)
  })

  it('is not said of a skirt that ends above the shins', () => {
    const skirt: Box = { x: [-0.2, 0.2], y: [0.24, 0.6], z: [-0.12, 0.12] }
    expect(hasLongClothes(boxMesh([...legs(0.03, 0.1), skirt, torso]))).toBe(false)
  })

  it('goes by the height, wherever the mesh stands', () => {
    const robe: Box = { x: [-0.4, 0.4], y: [2.1, 3.2], z: [-0.24, 0.24] }
    const top: Box = { x: [-0.4, 0.4], y: [3.1, 4], z: [-0.2, 0.2] }
    const foot: Box = { x: [-0.1, 0.1], y: [2, 2.1], z: [-0.1, 0.1] }
    expect(hasLongClothes(boxMesh([robe, top, foot]))).toBe(true)
  })
})
