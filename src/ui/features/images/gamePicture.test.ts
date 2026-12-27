import { describe, expect, it } from 'bun:test'
import type { ImageRow } from '../../../core/images'
import type { ImageTakeView } from '../../../core/imageTakes'
import { gameState } from '../../gameLook'
import { takeSource } from './patchPictures'
import { gameSource } from './TakePicture'

const row = { look: { key: 'k' }, looksOld: false } as unknown as ImageRow
type Facts = Pick<ImageTakeView, 'n' | 'look' | 'held' | 'edges'>
const take: Facts = { n: 2, look: 'ready' }
const cut = { state: 'cut' as const, window: { x: 0, y: 0, width: 1, height: 1 } }

/** The address each kind of page asks for the take's game picture at. */
const pages = {
  make: (of: ImageRow, t: Facts) => gameSource('inn', t as ImageTakeView, of, null),
  lists: (of: ImageRow, t: Facts) => {
    const state = gameState(`/api/images/inn/takes/${t.n}`, t.n, t as ImageTakeView, {
      row: of,
      lookKey: of.look.key,
      lookError: null,
      unreadable: new Set(),
      epoch: 0,
    })
    return state.kind === 'shown' ? state.src : null
  },
  patches: (of: ImageRow, t: Facts) =>
    takeSource('inn', t.n, true, { lookKey: of.look.key, row: of, take: t }),
}

const changes: [string, ImageRow, Facts][] = [
  ['the look', { ...row, look: { ...row.look, key: 'other' } }, take],
  ['the worn edges', row, { ...take, edges: cut }],
  [
    'the lettering laid on',
    { ...row, laidOn: { ask: { kind: 'disc', colour: '#fff' } } } as ImageRow,
    take,
  ],
  ['the format', { ...row, gameFile: { file: 'a.jpg', exists: true } } as ImageRow, take],
  ['the take', row, { ...take, n: 3 }],
  ['an old picture replaced', row, { ...take, look: 'old' }],
]

describe("a take's game picture's address (as-gexo)", () => {
  for (const [name, page] of Object.entries(pages)) {
    it.each(changes)(`changes with %s on the ${name} pages`, (_, of, t) => {
      expect(page(of, t)).not.toBe(page(row, take))
    })
  }
})
