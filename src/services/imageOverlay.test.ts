import { afterEach, describe, expect, it } from 'bun:test'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Pixels } from '../core/imagePixels'
import { tempRepo } from '../../test/helpers'
import { layOnPicture, readLettering } from './imageOverlay'
import { decodePng, encodePng, encodeTransparentPng } from './png'

const roots: string[] = []
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

/** A temporary repository, removed after the test. */
function repo(): string {
  const root = tempRepo({})
  roots.push(root)
  mkdirSync(join(root, 'steam'))
  return root
}

const flat = (width: number, height: number, rgba: number[]): Pixels => {
  const data = new Uint8Array(width * height * 4)
  for (let i = 0; i < data.length; i += 4) data.set(rgba, i)
  return { width, height, data }
}

/** A lettering 4 × 2, its left half see-through. */
const lettering = () => {
  const picture = flat(4, 2, [255, 0, 0, 255])
  for (let x = 0; x < 2; x++) picture.data[x * 4 + 3] = 0
  return encodeTransparentPng(picture)
}

const box = { kind: 'lettering' as const, file: 'steam/lettering.png' }
const whole = { ...box, x: 0, y: 0, width: 1, height: 1 }

describe('the supplied lettering', () => {
  it('is missing, unreadable, solid or usable with its own size and a version of its content', async () => {
    const root = repo()
    const file = join(root, 'steam/lettering.png')
    expect(await readLettering(root, box.file)).toEqual({ status: 'missing' })
    writeFileSync(file, 'not a picture')
    expect(await readLettering(root, box.file)).toEqual({ status: 'unreadable' })
    writeFileSync(file, encodePng(flat(4, 2, [1, 2, 3, 255])))
    expect(await readLettering(root, box.file)).toEqual({ status: 'solid' })
    writeFileSync(file, lettering())
    const first = await readLettering(root, box.file)
    expect(first).toMatchObject({ status: 'ok', width: 4, height: 2 })
    writeFileSync(file, encodeTransparentPng(flat(8, 2, [0, 0, 0, 0])))
    const second = await readLettering(root, box.file)
    expect(second).toMatchObject({ status: 'ok', width: 8 })
    expect(second.status === 'ok' && first.status === 'ok' && second.version).not.toBe(
      first.status === 'ok' && first.version,
    )
  })

  it('is missing when the path leaves the project', async () => {
    expect(await readLettering(repo(), '../lettering.png')).toEqual({ status: 'missing' })
  })
})

describe('laying on a picture', () => {
  const painting = encodePng(flat(4, 2, [0, 0, 255, 255]))

  it('lays the name, and says what the picture now carries', async () => {
    const root = repo()
    writeFileSync(join(root, box.file), lettering())
    const laid = await layOnPicture(root, whole, painting)
    if (laid === 'waiting') throw new Error('waiting')
    const pixels = decodePng(laid.png)
    expect([...pixels.data.subarray(0, 4)]).toEqual([0, 0, 255, 255])
    expect([...pixels.data.subarray(12, 16)]).toEqual([255, 0, 0, 255])
    const state = await readLettering(root, box.file)
    expect(laid.laid).toEqual({
      lettering: {
        file: box.file,
        x: 0,
        y: 0,
        width: 1,
        height: 1,
        version: state.status === 'ok' ? state.version : '',
      },
    })
  })

  it('waits while the lettering is not usable, and leaves a picture with nothing on it alone', async () => {
    const root = repo()
    expect(await layOnPicture(root, whole, painting)).toBe('waiting')
    expect(await layOnPicture(root, null, painting)).toEqual({ png: painting })
  })

  it('lays a disc without any file', async () => {
    const laid = await layOnPicture(repo(), { kind: 'disc', colour: '#2f5488' }, painting)
    if (laid === 'waiting') throw new Error('waiting')
    expect(laid.laid).toEqual({ disc: { colour: '#2f5488' } })
    expect(decodePng(laid.png).width).toBe(4)
  })
})
