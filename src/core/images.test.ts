import type { Chosen } from './lockRead'
import { describe, expect, it } from 'bun:test'
import { lookKey, lookOf } from './imageLook'
import { LOCK_UNREAD } from './lockRead'
import { weightsCommand } from './upscale'
import {
  effectsToSave,
  ImageEditsSchema,
  actImageReport,
  type ImageStatus,
  ImageLockSchema,
  ImageListSchema,
  StyleSchema,
  applyActStyleChange,
  applyActStylePick,
  adoptAreas,
  carryAreas,
  applyAreaBox,
  areaFractions,
  areaFractionsOn,
  withAreas,
  checkAreaBox,
  applyStyleChange,
  applyPatchLike,
  applyPatchWordsChange,
  applyWordsChange,
  assemblePrompt,
  effectiveStyle,
  formatImageEdits,
  applyEffects,
  applyZoom,
  withZoom,
  zoomForGame,
  effectsForGame,
  withEffects,
  formatImageLock,
  madeFromNow,
  readImageEditsValue,
  acceptableReasons,
  imagesDone,
  outOfDateChanges,
  outOfDateReasons,
  resolveCompare,
  resolvePatchCompare,
  summarizeImages,
  gameClipName,
  isJpegPicture,
  type ChosenEntry,
  type GameArea,
  type GamePatch,
  type ImageEdits,
  type ImageStyle,
  type MadeFrom,
  type AreaBox,
  type ImagesInput,
  type GameImage,
  type ImageRow,
} from './images'

const style: ImageStyle = {
  look: 'flat 16-colour pixel art',
  keepOut: 'text, modern things',
  palette: ['#000000', '#ffffff'],
  parts: { act1: 'warm lantern light' },
}
const none: ImageEdits = { images: {} }
const inn = {
  id: 'silver-stag-inn',
  title: 'The Silver Stag Inn',
  description: 'a low inn at dusk',
  width: 320,
  height: 200,
  patches: [] as GamePatch[],
  areas: [] as GameArea[],
}

describe('the game files', () => {
  const { description, ...listed } = inn
  const game = { ...listed, text: description }
  it('reads an image’s words from text, as its description inside the studio', () => {
    expect(ImageListSchema.parse([game])).toEqual([inn])
    expect(ImageListSchema.safeParse([inn]).error?.issues.map((i) => i.path)).toEqual([[0, 'text']])
  })
  it('accepts an image list and refuses a bad or repeated-in-list id', () => {
    expect(ImageListSchema.safeParse([game]).success).toBe(true)
    expect(ImageListSchema.safeParse([{ ...game, id: 'Silver Stag' }]).success).toBe(false)
    expect(ImageListSchema.safeParse([{ ...game, width: 0 }]).success).toBe(false)
  })
  it('takes what is laid on an image: the lettering with its box, or a disc’s colour', () => {
    const box = { file: 'steam/lettering.png', x: 0, y: 0.25, width: 0.5, height: 0.5 }
    const read = (extra: object) => ImageListSchema.safeParse([{ ...game, ...extra }])
    expect(read({ lettering: box }).data?.[0]?.lettering).toEqual(box)
    expect(read({ disc: { colour: '#2f5488' } }).data?.[0]?.disc).toEqual({ colour: '#2f5488' })
    expect(read({ lettering: box, disc: { colour: '#2f5488' } }).success).toBe(false)
    expect(read({ lettering: { ...box, file: '../lettering.png' } }).success).toBe(false)
    expect(read({ lettering: { ...box, file: 'steam/lettering.jpg' } }).success).toBe(false)
    expect(read({ lettering: { ...box, x: 0.75 } }).success).toBe(false)
    expect(read({ disc: { colour: 'blue' } }).success).toBe(false)
  })
  it('takes the game’s own image file, inside the project and a picture', () => {
    const file = (f: string) => ImageListSchema.safeParse([{ ...game, file: f }]).success
    expect(file('web/public/images/inn.png')).toBe(true)
    expect(file('../inn.png')).toBe(false)
    expect(file('/inn.png')).toBe(false)
    expect(file('web/inn.mp3')).toBe(false)
  })
  it('accepts a style and refuses a palette that is not hex colours', () => {
    expect(StyleSchema.safeParse(style).success).toBe(true)
    expect(StyleSchema.safeParse({ ...style, palette: ['red'] }).success).toBe(false)
  })
  it('reads the images edits: the style, and text with gameWas, partStyle a part or null', () => {
    expect(ImageEditsSchema.parse({})).toEqual({ images: {} })
    const edits = {
      style,
      images: {
        inn: { text: 'cosy', gameWas: 'low', partStyle: 'act2' },
        map: { partStyle: null },
      },
    }
    expect(ImageEditsSchema.parse(edits)).toEqual(edits)
    expect(ImageEditsSchema.safeParse({ images: { inn: { text: 'cosy' } } }).success).toBe(false)
    expect(ImageEditsSchema.safeParse({ style: { keepOut: 'x' } }).success).toBe(false)
  })
})

describe('the images lock', () => {
  const key = (look: Parameters<typeof lookOf>[0], width = 320, height = 200) =>
    lookKey(lookOf(look), { width, height })
  const entry = {
    model: 'flux2-klein-4b',
    seed: 7,
    take: 3,
    inputs: {
      text: 'a low inn',
      width: 320,
      height: 200,
      style: { look: 'pixel art', keepOut: 'text', part: 'warm light' },
      look: { palette: ['#000000', '#ff8000'], dithering: 'flat' },
    },
    at: '2026-11-03T06:32:48.776Z',
  }
  const chosen: ChosenEntry = {
    words: 'a low inn',
    style: JSON.stringify(['pixel art', 'text', 'warm light']),
    width: 320,
    height: 200,
    take: 3,
    seed: 7,
    model: 'flux2-klein-4b',
    look: key({ palette: ['#000000', '#ff8000'], dithering: 'flat' }),
    at: '2026-11-03T06:32:48.776Z',
  }

  it('reads an entry keyed by image id, its inputs in the clear, as what the take was made from', () => {
    expect(ImageLockSchema.parse({ inn: entry })).toEqual({ inn: chosen })
    expect(ImageLockSchema.parse({})).toEqual({})
    const bare = { inputs: { text: 'w', width: 1, height: 2 } }
    expect(ImageLockSchema.parse({ a: bare })).toEqual({
      a: { words: 'w', style: '', width: 1, height: 2 },
    })
    expect(ImageLockSchema.safeParse({ a: { inputs: { width: 1, height: 2 } } }).success).toBe(
      false,
    )
  })

  it('writes one entry per line in id order, the inputs in the clear, and reads back the same', () => {
    const text = formatImageLock({ well: { ...chosen, take: 1 }, inn: chosen })
    expect(text).toBe(
      `{\n "inn": ${JSON.stringify(entry)},\n "well": ${JSON.stringify({ ...entry, take: 1 })}\n}\n`,
    )
    expect(ImageLockSchema.parse(JSON.parse(text))).toEqual({
      well: { ...chosen, take: 1 },
      inn: chosen,
    })
    expect(formatImageLock({})).toBe('{}\n')
  })

  it('keeps what the written picture carries, the lettering with its file’s version', () => {
    const laid = {
      lettering: {
        file: 'steam/lettering.png',
        x: 0,
        y: 0,
        width: 0.5,
        height: 0.5,
        version: 'abc',
      },
    }
    const text = formatImageLock({ inn: { ...chosen, laid } })
    expect(JSON.parse(text).inn.laid).toEqual(laid)
    expect(ImageLockSchema.parse(JSON.parse(text)).inn).toEqual({ ...chosen, laid })
    const disc = { disc: { colour: '#2f5488' } }
    expect(JSON.parse(formatImageLock({ inn: { ...chosen, laid: disc } })).inn.laid).toEqual(disc)
  })

  it('writes the look as the style’s own fields: the palette, else the colour depth, and no dithering for full colour', () => {
    const lookOfEntry = (look: string) =>
      JSON.parse(formatImageLock({ a: { ...chosen, look } })).a.inputs.look
    expect(lookOfEntry(key({ palette: [], colourDepth: '8-bit', dithering: 'scattered' }))).toEqual(
      { colourDepth: '8-bit', dithering: 'scattered' },
    )
    expect(lookOfEntry(key({ palette: [] }))).toEqual({ colourDepth: 'full' })
    const { look: _look, ...unbrought } = chosen
    expect(JSON.parse(formatImageLock({ a: unbrought })).a.inputs.look).toBeUndefined()
  })

  it('writes a cut picture’s look with edges: cut, and reads it back', () => {
    const cut = {
      ...chosen,
      look: lookKey(lookOf({ palette: [] }), { width: 320, height: 200 }, true),
    }
    expect(JSON.parse(formatImageLock({ a: cut })).a.inputs.look).toEqual({
      colourDepth: 'full',
      edges: 'cut',
    })
    expect(ImageLockSchema.parse(JSON.parse(formatImageLock({ a: cut })))).toEqual({ a: cut })
  })

  it('keeps the size a picture was brought to when it is not the entry’s own, and reads it back', () => {
    const resized = { ...chosen, look: key({ palette: [] }, 640, 400) }
    const text = formatImageLock({ a: resized })
    expect(JSON.parse(text).a.inputs.look).toEqual({ colourDepth: 'full', width: 640, height: 400 })
    expect(ImageLockSchema.parse(JSON.parse(text))).toEqual({ a: resized })
    const same = formatImageLock({ a: { ...chosen, look: key({ palette: [] }) } })
    expect(JSON.parse(same).a.inputs.look).toEqual({ colourDepth: 'full' })
  })

  it('writes no style for a take made without one, part null for no addition, and reads old keys that held the palette', () => {
    const inputs = (style: string) =>
      JSON.parse(formatImageLock({ a: { ...chosen, style } })).a.inputs.style
    expect(inputs('')).toBeUndefined()
    expect(inputs(JSON.stringify(['p', 'k', null]))).toEqual({
      look: 'p',
      keepOut: 'k',
      part: null,
    })
    expect(inputs(JSON.stringify(['p', 'k', ['#000000'], 'x']))).toEqual({
      look: 'p',
      keepOut: 'k',
      part: 'x',
    })
  })

  it('leaves every chosen image as up to date, and every look as current, as before it was written', () => {
    const lookNow = lookOf(style)
    const base = summarizeImages(input({ look: lookNow })).images.acts[0]!.rows[0]!
    for (const made of [
      { ...base.madeFrom, take: 1, look: base.look.key! },
      { ...base.madeFrom, take: 1 },
      { ...base.madeFrom, take: 2, words: 'older words', look: key({ palette: [] }) },
    ]) {
      const read = ImageLockSchema.parse(JSON.parse(formatImageLock({ [inn.id]: made })))
      const before = summarizeImages(input({ look: lookNow, chosen: { [inn.id]: made } }))
      const after = summarizeImages(input({ look: lookNow, chosen: read }))
      expect(after.images).toEqual(before.images)
    }
    const left = summarizeImages(input({ edits: { [inn.id]: { partStyle: null } } }))
    const made = { ...left.images.acts[0]!.rows[0]!.madeFrom, take: 1 }
    const read = ImageLockSchema.parse(JSON.parse(formatImageLock({ [inn.id]: made })))
    expect(read[inn.id]).toEqual(made)
  })
})

describe('the assembled prompt', () => {
  const eff = effectiveStyle(style, 'act1')
  it('is the words, the act addition, the look, then what is kept out', () => {
    expect(assemblePrompt('a low inn', eff)).toBe(
      'a low inn\nwarm lantern light\nflat 16-colour pixel art\nKept out: text, modern things',
    )
  })
  it('leaves out what is empty, and is only the words without a style', () => {
    expect(assemblePrompt('a low inn', effectiveStyle(style, 'act2'))).toBe(
      'a low inn\nflat 16-colour pixel art\nKept out: text, modern things',
    )
    expect(assemblePrompt('a low inn', effectiveStyle(null, 'act1'))).toBe('a low inn')
  })
})

describe('the studio’s own words', () => {
  it('keeps words that differ from the game’s, with the game’s words they were written over', () => {
    const next = applyWordsChange(none, 'inn', '  a cosy inn ', 'a low inn')
    expect(next.images.inn).toEqual({ text: 'a cosy inn', gameWas: 'a low inn' })
  })
  it('removes them when emptied or typed back as the game’s', () => {
    const mine = applyWordsChange(none, 'inn', 'a cosy inn', 'a low inn')
    expect(applyWordsChange(mine, 'inn', '', 'a low inn').images).toEqual({})
    expect(applyWordsChange(mine, 'inn', ' a low inn ', 'a low inn').images).toEqual({})
    expect(applyWordsChange(mine, 'inn', null, 'a low inn').images).toEqual({})
    const picked = applyActStylePick(mine, 'inn', 'act2')
    expect(applyWordsChange(picked, 'inn', null, 'a low inn').images).toEqual({
      inn: { partStyle: 'act2' },
    })
  })
  it('keeps the game’s words an existing override was written over, so editing does not settle a compare', () => {
    const mine: ImageEdits = { images: { inn: { text: 'cosy', gameWas: 'older' } } }
    expect(applyWordsChange(mine, 'inn', 'cosier', 'a low inn').images.inn).toEqual({
      text: 'cosier',
      gameWas: 'older',
    })
  })
  it('sets the style’s look and what is kept out directly, refusing an empty look', () => {
    const styled: ImageEdits = { style, images: {} }
    expect(applyStyleChange(styled, 'look', ' oil paint ')).toEqual({
      style: { ...style, look: 'oil paint' },
      images: {},
    })
    expect(applyStyleChange(styled, 'keepOut', null)).toEqual({
      style: { ...style, keepOut: '' },
      images: {},
    })
    expect(applyStyleChange(styled, 'look', ' ')).toBe('empty look')
    expect(applyStyleChange(none, 'look', 'oil paint')).toBe('no style')
    expect(applyStyleChange(none, 'keepOut', null)).toBe('no style')
  })
  it('settles a changed game description: keep mine moves the baseline, the game’s drops mine', () => {
    const mine: ImageEdits = { images: { inn: { text: 'cosy', gameWas: 'old' } } }
    expect(resolveCompare(mine, 'inn', 'keep', 'new').images.inn).toEqual({
      text: 'cosy',
      gameWas: 'new',
    })
    expect(resolveCompare(mine, 'inn', 'game', 'new').images).toEqual({})
  })
})

const made: MadeFrom = { words: 'w', style: 's', width: 320, height: 200 }
describe('out of date', () => {
  it('names what differs, in the order the words, the size, the style', () => {
    expect(outOfDateReasons(made, made)).toEqual([])
    expect(outOfDateReasons({ ...made, words: 'x' }, made)).toEqual(['the words'])
    expect(outOfDateReasons({ ...made, width: 1, style: 'z' }, made)).toEqual([
      'the size',
      'the style',
    ])
  })

  it('reads the size a picture is at from the look it was brought to, else from where it was made', () => {
    const look = (w: number, h: number, c: unknown = 'full') =>
      JSON.stringify({ w, h, c, d: 'none' })
    const now = { ...made, width: 160, height: 100, words: 'x' }
    const names = (c: ReturnType<typeof outOfDateChanges>) =>
      c.map((x) => ('name' in x ? x.name : x.note))
    // Brought to the game's size: the size is settled, whatever size it was made at.
    const brought = { ...made, look: look(160, 100) }
    expect(outOfDateReasons(now, brought)).toEqual(['the words'])
    expect(names(outOfDateChanges(now, brought))).toEqual(['the words'])
    // A look at another size is no settlement, and the change names the size it is at.
    const other = { ...made, look: look(200, 120) }
    expect(outOfDateReasons(now, other)).toEqual(['the words', 'the size'])
    expect(outOfDateChanges(now, other)[1]).toMatchObject({ was: '200×120', now: '160×100' })
    // Made at the game's size with no look (a lock written by #823 and before) is up to date,
    // and so is one made at another size with no look the old way: the size.
    expect(outOfDateReasons(now, { ...made, width: 160, height: 100 })).toEqual(['the words'])
    expect(outOfDateReasons(now, made)).toEqual(['the words', 'the size'])
    // A look that cannot be read says nothing of the size: where it was made decides.
    expect(outOfDateReasons(now, { ...made, look: 'not json' })).toEqual(['the words', 'the size'])
  })

  it('does not call a settled size out of date when only the palette changed', () => {
    const palette = (c: number[][]) => JSON.stringify({ w: 160, h: 100, c, d: 'flat' })
    // Inputs old, look at the new size (Choose, an earlier Bring all) and inputs new with a look
    // at the new size (#823's Bring all): neither reads the size as changed with the palette.
    for (const inputs of [
      { width: 320, height: 200 },
      { width: 160, height: 100 },
    ]) {
      const entry = { ...made, ...inputs, look: palette([[0, 0, 0]]) }
      expect(outOfDateReasons({ ...made, width: 160, height: 100 }, entry)).toEqual([])
    }
  })
})

describe('what an image’s out-of-date notice says changed', () => {
  const chosen: MadeFrom = {
    words: 'a calm harbour',
    style: JSON.stringify(['ink wash', 'text', 'foggy coast']),
    width: 1280,
    height: 720,
  }
  it('gives the old and new size and words', () => {
    expect(
      outOfDateChanges({ ...chosen, words: 'a stormy harbour', width: 1920, height: 1080 }, chosen),
    ).toEqual([
      { name: 'the words', was: 'a calm harbour', now: 'a stormy harbour', wording: true },
      { name: 'the size', was: '1280×720', now: '1920×1080' },
    ])
  })
  it('gives the old and new image style, with what is kept out, and the act’s addition', () => {
    const now = { ...chosen, style: JSON.stringify(['pixel art', 'text', null]) }
    expect(outOfDateChanges(now, chosen)).toEqual([
      {
        name: 'the style',
        was: 'ink wash. Kept out: text',
        now: 'pixel art. Kept out: text',
        wording: true,
      },
      { name: 'the act style', was: 'foggy coast', now: '', wording: true },
    ])
  })
  it('has no old style for an image made without one', () => {
    expect(outOfDateChanges(chosen, { ...chosen, style: '' })).toEqual([
      { name: 'the style', was: '', now: 'ink wash. Kept out: text. foggy coast', wording: true },
    ])
  })
  it('keeps the act’s addition in the wording when the style before has no parts', () => {
    const now = { ...chosen, style: JSON.stringify(['', '', 'foggy coast']) }
    expect(outOfDateChanges(now, { ...chosen, style: '' })).toEqual([
      { name: 'the style', was: '', now: 'foggy coast', wording: true },
    ])
  })
})

/** What a test changes in the input; the lock may be given as plain entries. */
type InputOver = Omit<Partial<ImagesInput>, 'chosen'> & {
  chosen?: Record<string, ChosenEntry> | ImagesInput['chosen']
}

function input(over: InputOver = {}): ImagesInput {
  const { chosen = {}, ...rest } = over
  return {
    parts: [{ id: 'act1', title: 'Act I' }],
    lists: [
      {
        id: 'act1',
        title: 'Act I',
        file: 'tts/act1/images.json',
        state: { status: 'ok', images: [inn] },
        canRefresh: true,
      },
    ],
    editsFile: 'content-studio/images/edits.json',
    style,
    edits: {},
    chosen: 'read' in chosen ? (chosen as ImagesInput['chosen']) : { read: true, entries: chosen },
    ...rest,
  }
}

describe('summarizeImages', () => {
  it('does not say "none yet" while the lock cannot be read', () => {
    const patch = { id: 'bread-taken', title: 'Bread taken', description: 'Remove the bread' }
    const lists = input().lists.map((l) => ({
      ...l,
      state: { status: 'ok' as const, images: [{ ...inn, patches: [patch] }] },
    }))
    const { images } = summarizeImages(input({ lists, chosen: LOCK_UNREAD }))
    const act = images.acts[0]!
    expect(act.rows[0]!.patches[0]!.chosenArea).toEqual({ known: false })
    expect(act.rows[0]!.status).toBe('unknown')
    expect(act.rows[0]!.chosen).toEqual({ known: false })
    expect(act.chosen).toBeNull()
    expect(imagesDone(act).done).toBe(0)
  })

  it('lists each act’s images with their words, size and status', () => {
    const { images } = summarizeImages(input())
    const row = images.acts[0]!.rows[0]!
    expect(row).toMatchObject({
      id: 'silver-stag-inn',
      words: 'a low inn at dusk',
      changed: false,
      gameChanged: false,
      status: 'none yet',
    })
    expect(row.prompt).toContain('Kept out: text, modern things')
    expect(images.acts[0]!.addition).toBe('warm lantern light')
    expect(images.acts[0]!.chosen).toBe(0)
  })
  it('says which take is chosen, and the game’s own image file and whether it is there', () => {
    const withFile = { ...inn, file: 'web/inn.png' }
    const lists = input().lists.map((l) => ({
      ...l,
      state: { status: 'ok' as const, images: [withFile] },
    }))
    const first = summarizeImages(input({ lists })).images.acts[0]!.rows[0]!
    expect(first.chosen).toEqual({ known: true, take: null })
    expect(first.gameFile).toEqual({ file: 'web/inn.png', exists: false })
    const row = summarizeImages(
      input({
        lists,
        gameFiles: { [inn.id]: true },
        chosen: { [inn.id]: { ...first.madeFrom, take: 3 } },
      }),
    ).images.acts[0]!.rows[0]!
    expect(row.chosen).toEqual({ known: true, take: 3 })
    expect(row.gameFile).toEqual({ file: 'web/inn.png', exists: true })
    expect(summarizeImages(input()).images.acts[0]!.rows[0]!.gameFile).toBeNull()
  })
  it('marks changed words, and the game’s words changed under them', () => {
    const edits = { [inn.id]: { text: 'cosy', gameWas: 'older' } }
    const row = summarizeImages(input({ edits })).images.acts[0]!.rows[0]!
    expect(row).toMatchObject({ words: 'cosy', changed: true, gameChanged: true, gameWas: 'older' })
    expect(row.status).toBe('none yet')
  })
  it('is chosen when the take was made from the current prompt, and out of date otherwise', () => {
    const first = summarizeImages(input()).images.acts[0]!.rows[0]!
    const chosen = { [inn.id]: first.madeFrom }
    expect(summarizeImages(input({ chosen })).images.acts[0]!.rows[0]!.status).toBe('chosen')
    const bigger = {
      lists: [
        {
          ...input().lists[0]!,
          state: { status: 'ok' as const, images: [{ ...inn, width: 640 }] },
        },
      ],
    }
    const row = summarizeImages(input({ chosen, ...bigger })).images.acts[0]!.rows[0]!
    expect(row.status).toBe('out of date')
    expect(row.reasons).toEqual(['the size'])
  })
  it('does not call an image out of date when only the game’s words changed under the user’s', () => {
    const edits = { [inn.id]: { text: 'cosy', gameWas: 'older' } }
    const first = summarizeImages(input({ edits })).images.acts[0]!.rows[0]!
    const row = summarizeImages(input({ edits, chosen: { [inn.id]: first.madeFrom } })).images
      .acts[0]!.rows[0]!
    expect(row.status).toBe('chosen')
  })
  it('reports a missing list, an empty list and a missing style', () => {
    const missing = summarizeImages(
      input({
        lists: [{ ...input().lists[0]!, state: { status: 'missing' } }],
        style: null,
      }),
    )
    expect(missing.images.acts[0]!.state).toBe('missing')
    expect(missing.images.style.present).toBe(false)
    expect(missing.images.acts[0]!.rows).toEqual([])
    const empty = summarizeImages(
      input({ lists: [{ ...input().lists[0]!, state: { status: 'ok', images: [] } }] }),
    )
    expect(empty.images.acts[0]!.state).toBe('ok')
  })
  it('reports an act addition for a part the project does not have', () => {
    const odd = { ...style, parts: { act9: 'x' } }
    const result = summarizeImages(input({ style: odd }))
    expect(result.problems).toEqual([
      {
        file: 'content-studio/images/edits.json',
        path: 'style.parts.act9',
        message: '"act9" is not one of the project\'s parts',
      },
    ])
  })
  it('makes a chosen image out of date for the style when the style changes', () => {
    const first = summarizeImages(input()).images.acts[0]!.rows[0]!
    const chosen = { [inn.id]: first.madeFrom }
    const changed = { ...style, look: 'watercolour' }
    const row = summarizeImages(input({ style: changed, chosen })).images.acts[0]!.rows[0]!
    expect(row.reasons).toEqual(['the style'])
  })
  it('shows the style as it is on the Style page, with each part’s addition', () => {
    const { style: view } = summarizeImages(input()).images
    expect(view).toEqual({
      present: true,
      invalid: false,
      look: style.look,
      keepOut: style.keepOut,
      palette: style.palette,
      acts: [{ id: 'act1', title: 'Act I', addition: 'warm lantern light' }],
    })
    const unread = summarizeImages(input({ style: null, editsInvalid: true })).images.style
    expect(unread).toMatchObject({ present: false, invalid: true, look: '', keepOut: '' })
  })
})

describe('the game’s look in the rows', () => {
  const size = { width: inn.width, height: inn.height }
  const nowKey = lookKey(lookOf(style), size)
  const row = (over: InputOver = {}) =>
    summarizeImages(input({ look: lookOf(style), ...over })).images
  const chosenAs = (look?: string): Record<string, ChosenEntry> => {
    const first = summarizeImages(input()).images.acts[0]!.rows[0]!
    return { [inn.id]: { ...first.madeFrom, take: 1, ...(look ? { look } : {}) } }
  }

  it('gives the look line and what a picture is brought to', () => {
    const { look, looksOld } = row().acts[0]!.rows[0]!
    expect(look).toEqual({
      line: "320 × 200 · the game's palette, 2 colours · patterned dithering",
      key: nowKey,
      error: null,
    })
    expect(looksOld).toBe(false)
    expect(row().lookNotice).toBeNull()
  })
  it('is up to date when the chosen picture and the takes were brought to this look', () => {
    const images = row({ chosen: chosenAs(nowKey), takeLooks: { [inn.id]: [nowKey, nowKey] } })
    expect(images.acts[0]!.rows[0]!.looksOld).toBe(false)
    expect(images.lookNotice).toBeNull()
  })
  it('marks an image old when its chosen picture or any take has another look, and counts it once', () => {
    const other = lookKey(lookOf({ ...style, palette: ['#000000'] }), size)
    const chosen = row({ chosen: chosenAs(other), takeLooks: { [inn.id]: [other, other] } })
    expect(chosen.acts[0]!.rows[0]!.looksOld).toBe(true)
    expect(chosen.lookNotice).toEqual({ count: 1, takesOnly: 0, changed: ['its palette'] })
  })
  it('does not call the image old when only another take has the old look (as-j9uw)', () => {
    const other = lookKey(lookOf({ ...style, palette: ['#000000'] }), size)
    const images = row({ chosen: chosenAs(nowKey), takeLooks: { [inn.id]: [nowKey, other] } })
    expect(images.acts[0]!.rows[0]).toMatchObject({ looksOld: false, takesOld: true })
    expect(images.lookNotice).toEqual({ count: 0, takesOnly: 1, changed: ['its palette'] })
    const both = row({ chosen: chosenAs(other), takeLooks: { [inn.id]: [other] } })
    expect(both.acts[0]!.rows[0]).toMatchObject({ looksOld: true, takesOld: true })
  })
  it('names an image needing a new take only where Bring all would fail on it (as-e82d)', () => {
    const other = lookKey(lookOf({ ...style, palette: ['#000000'] }), size)
    const needed = (how: 'gone' | 'unlisted', game: string, take: string) =>
      row({
        chosen: chosenAs(game),
        takeLooks: { [inn.id]: [take] },
        chosenLost: { [inn.id]: { why: how } },
      }).lookNotice?.needImageTake
    // a chosen take on the board is rendered whenever the image is brought
    expect(needed('gone', nowKey, other)).toHaveLength(1)
    // one the board lacks is only missed when the game's own picture is old
    expect(needed('unlisted', nowKey, other)).toBeUndefined()
    expect(needed('unlisted', other, other)).toHaveLength(1)
    // nothing old, so nothing is brought
    expect(needed('gone', nowKey, nowKey)).toBeUndefined()
  })
  it('names what changed: depth, dithering, size, and a picture that never had a look', () => {
    const named = (then: string | null) =>
      row({ chosen: chosenAs(undefined), takeLooks: { [inn.id]: [then] } }).lookNotice?.changed
    const was = (raw: object, w = 320, h = 200) =>
      lookKey(lookOf({ ...style, ...raw }), { width: w, height: h })
    expect(named(was({ dithering: 'flat' }))).toContain('its dithering')
    expect(named(was({}, 160, 100))).toContain("an image's size")
    expect(named(was({ palette: [], colourDepth: '8-bit' }))).toContain('its palette')
    expect(named(null)).toContain('its look')
  })
  it('expects a cut take to be brought with its edges cut, and names the change (as-5cth)', () => {
    const cut = lookKey(lookOf(style), size, true)
    const upToDate = row({
      chosen: chosenAs(cut),
      chosenCut: { [inn.id]: 1 },
      takeLooks: { [inn.id]: [{ look: cut, cut: true }] },
    })
    expect(upToDate.acts[0]!.rows[0]!.looksOld).toBe(false)
    expect(upToDate.lookNotice).toBeNull()
    const old = row({
      chosen: chosenAs(nowKey),
      chosenCut: { [inn.id]: 1 },
      takeLooks: { [inn.id]: [{ look: nowKey, cut: true }, nowKey] },
    })
    expect(old.acts[0]!.rows[0]!.looksOld).toBe(true)
    expect(old.lookNotice).toEqual({
      count: 1,
      takesOnly: 0,
      changed: ['worn edges are cut off'],
    })
    // a take that is not cut is expected as before
    expect(
      row({ chosen: chosenAs(nowKey), takeLooks: { [inn.id]: [nowKey] } }).lookNotice,
    ).toBeNull()
  })
  it('keeps an image whose takes wait for the upscaler out of the look notice', () => {
    const images = row({ takeWaiting: { [inn.id]: [2] }, upscalerMissing: [4] })
    expect(images.acts[0]!.rows[0]).toMatchObject({ looksOld: false, awaitsUpscaler: true })
    expect(images.lookNotice).toBeNull()
    // only weights a take waits for are asked for
    expect(images.upscaleNotice).toEqual({ count: 1, download: [] })
  })
  it('names an image in both notices when it is old and has a take waiting', () => {
    const other = lookKey(lookOf({ ...style, palette: ['#000000'] }), size)
    const images = row({
      chosen: chosenAs(other),
      takeWaiting: { [inn.id]: [4, 4] },
      upscalerMissing: [2, 4],
    })
    expect(images.lookNotice?.count).toBe(1)
    expect(images.upscaleNotice).toEqual({ count: 1, download: [weightsCommand(4)] })
  })
  it('has nothing waiting while the style cannot be used', () => {
    const images = row({ look: null, lookError: 'no', takeWaiting: { [inn.id]: [4] } })
    expect(images.upscaleNotice).toBeNull()
  })
  it('has no look to compare, and no notice, while the style cannot be used', () => {
    const images = row({ look: null, lookError: 'no', chosen: chosenAs(undefined) })
    const { look, looksOld } = images.acts[0]!.rows[0]!
    expect(look).toEqual({
      line: "320 × 200 · the game's palette — can't be read",
      key: null,
      error: 'no',
    })
    expect(looksOld).toBe(false)
    expect(images.lookNotice).toBeNull()
  })
  it('is full colour when there is no style', () => {
    const { look } = summarizeImages(input({ style: null, look: undefined })).images.acts[0]!
      .rows[0]!
    expect(look.line).toBe('320 × 200 · full colour')
  })
  it('keeps an image chosen before looks existed up to date: its style key had the palette in it', () => {
    const eff = effectiveStyle(style, 'act1')!
    const first = summarizeImages(input()).images.acts[0]!.rows[0]!
    const legacy = {
      ...first.madeFrom,
      take: 1,
      style: JSON.stringify([eff.look, eff.keepOut, eff.palette, eff.addition]),
    }
    const row = summarizeImages(input({ chosen: { [inn.id]: legacy } })).images.acts[0]!.rows[0]!
    expect(row.status).toBe('chosen')
    const changed = {
      ...legacy,
      style: JSON.stringify(['other', eff.keepOut, eff.palette, eff.addition]),
    }
    expect(
      summarizeImages(input({ chosen: { [inn.id]: changed } })).images.acts[0]!.rows[0]!.reasons,
    ).toEqual(['the style'])
  })
  it('shows the look notice and no size reason for a picture brought to the game size when only the palette or the dithering changes', () => {
    const small = { width: 160, height: 100 }
    const smallInn = { ...inn, ...small }
    const withInn = (over: InputOver = {}) =>
      input({
        lists: [
          {
            ...input().lists[0]!,
            state: { status: 'ok', images: [smallInn] },
          },
        ],
        ...over,
      })
    const first = summarizeImages(withInn()).images.acts[0]!.rows[0]!
    // Made at the old size, brought to the game's size under the old palette, then chosen.
    const broughtKey = lookKey(lookOf(style), small)
    const chosen = {
      [inn.id]: { ...first.madeFrom, width: 320, height: 200, take: 1, look: broughtKey },
    }
    const cases = [
      { change: { palette: ['#ff0000'] }, named: 'its palette' },
      { change: { dithering: 'flat' as const }, named: 'its dithering' },
    ]
    for (const { change, named } of cases) {
      const changed = { ...style, ...change }
      const images = summarizeImages(
        withInn({ style: changed, chosen, look: lookOf(changed) }),
      ).images
      const shown = images.acts[0]!.rows[0]!
      expect(shown.reasons).toEqual([])
      expect(shown.changes).toEqual([])
      expect(shown.looksOld).toBe(true)
      expect(images.lookNotice).toEqual({ count: 1, takesOnly: 0, changed: [named] })
    }
  })
  it('does not make an image out of date when only the palette changes', () => {
    const chosen = chosenAs(nowKey)
    const changed = { ...style, palette: ['#ff0000'] }
    const row2 = summarizeImages(input({ style: changed, chosen })).images.acts[0]!.rows[0]!
    expect(row2.status).toBe('chosen')
  })
})

describe('leaving the act’s style out of one image', () => {
  const off: ImageEdits['images'] = { [inn.id]: { partStyle: null } }
  const row = (edits: ImageEdits['images'], extra: InputOver = {}) =>
    summarizeImages(input({ edits, ...extra })).images.acts[0]!.rows[0]!
  it('keeps the act’s line out of that image’s prompt only', () => {
    expect(assemblePrompt('w', effectiveStyle(style, 'act1', true))).toBe(
      'w\nflat 16-colour pixel art\nKept out: text, modern things',
    )
    expect(assemblePrompt('w', effectiveStyle(style, 'act1'))).toContain('warm lantern light')
    const left = row(off)
    expect(left.prompt).not.toContain('warm lantern light')
    expect(left.actStyle).toEqual({ text: 'warm lantern light', on: false })
    expect(row({}).actStyle).toEqual({ text: 'warm lantern light', on: true })
    expect(summarizeImages(input({ edits: off })).images.acts[0]!.addition).toBe(
      'warm lantern light',
    )
  })
  it('has no choice to show when the act adds no style, and keeps it for when one returns', () => {
    const plain = { ...style, parts: {} }
    expect(row(off, { style: plain }).actStyle).toBeNull()
    expect(row(off, { style: { ...style, parts: { act1: 'new light' } } }).prompt).not.toContain(
      'new light',
    )
  })
  it('toggles as partStyle null in the edits, and removes it when ticked again', () => {
    const one = applyActStyleChange(none, 'b', false)
    expect(one.images).toEqual({ b: { partStyle: null } })
    expect(applyActStyleChange(one, 'b', false).images).toEqual({ b: { partStyle: null } })
    expect(applyActStyleChange(one, 'b', true).images).toEqual({})
    const worded = applyWordsChange(one, 'b', 'mine', 'game')
    expect(applyActStyleChange(worded, 'b', true).images).toEqual({
      b: { text: 'mine', gameWas: 'game' },
    })
  })
  it('picks a part, or none, as partStyle', () => {
    expect(applyActStylePick(none, 'b', 'act2').images).toEqual({ b: { partStyle: 'act2' } })
    expect(applyActStylePick(none, 'b', null).images).toEqual({ b: { partStyle: null } })
  })
  it('makes a picture out of date for the act’s style when the choice changes, and current again when undone', () => {
    const made = row({}).madeFrom
    expect(row(off, { chosen: { [inn.id]: made } })).toMatchObject({
      status: 'out of date',
      reasons: ['the act style'],
    })
    const madeLeftOut = row(off).madeFrom
    expect(row({}, { chosen: { [inn.id]: madeLeftOut } }).reasons).toEqual(['the act style'])
    expect(row(off, { chosen: { [inn.id]: madeLeftOut } }).status).toBe('chosen')
  })
  it('does not make a left-out image out of date when the game changes the act’s style, but does the others', () => {
    const changed = { ...style, parts: { act1: 'new light' } }
    const left = row(off).madeFrom
    expect(row(off, { style: changed, chosen: { [inn.id]: left } }).status).toBe('chosen')
    const used = row({}).madeFrom
    expect(row({}, { style: changed, chosen: { [inn.id]: used } }).reasons).toEqual([
      'the act style',
    ])
  })
  it('names the look and the act’s style apart, and still reads keys written with a palette', () => {
    const made = JSON.stringify(['a', 'k', 'x'])
    const now = { words: 'w', style: JSON.stringify(['b', 'k', null]), width: 1, height: 1 }
    expect(outOfDateReasons(now, { ...now, style: made })).toEqual(['the style', 'the act style'])
    const old = JSON.stringify(['a', 'k', ['#000'], 'x'])
    expect(outOfDateReasons({ ...now, style: made }, { ...now, style: old })).toEqual([])
  })
})

describe('an image the game lists in several acts', () => {
  const lists = (...images: (typeof inn)[][]): ImagesInput['lists'] =>
    images.map((list, i) => ({
      id: `act${i + 1}`,
      title: `Act ${['I', 'II', 'III'][i]}: Title`,
      file: `tts/act${i + 1}/images.json`,
      state: { status: 'ok' as const, images: list },
      canRefresh: true,
    }))
  const shared = (over: InputOver = {}) =>
    summarizeImages(
      input({
        parts: [
          { id: 'act1', title: 'Act I: Title' },
          { id: 'act2', title: 'Act II: Title' },
          { id: 'act3', title: 'Act III: Title' },
        ],
        lists: lists([inn], [inn], [inn]),
        style: { ...style, parts: { act1: 'warm lantern light', act3: 'cold dawn' } },
        ...over,
      }),
    )

  it('is one image shown in each act, naming the other acts', () => {
    const { images, problems } = shared()
    expect(problems).toEqual([])
    expect(images.acts.map((a) => a.rows.map((r) => r.id))).toEqual([[inn.id], [inn.id], [inn.id]])
    expect(images.acts[0]!.rows[0]!.sharedWith.map((a) => a.id)).toEqual(['act2', 'act3'])
    expect(images.acts[2]!.rows[0]!.sharedWith.map((a) => a.id)).toEqual(['act1', 'act2'])
    expect(images.acts[1]!.rows[0]!.partId).toBe('act2')
    expect(images.acts[0]!.order).toEqual([inn.id])
  })
  it('is not shared when only one act lists it', () => {
    const row = summarizeImages(input()).images.acts[0]!.rows[0]!
    expect(row.sharedWith).toEqual([])
    expect(row.actStyle).toEqual({ text: 'warm lantern light', on: true })
  })
  it('has one status, from one chosen take, in every act', () => {
    const first = shared().images.acts[0]!.rows[0]!
    const { images } = shared({ chosen: { [inn.id]: { ...first.madeFrom, take: 2 } } })
    expect(images.acts.map((a) => a.rows[0]!.status)).toEqual(['chosen', 'chosen', 'chosen'])
    expect(images.acts.map((a) => a.rows[0]!.chosen)).toEqual(
      Array(3).fill({ known: true, take: 2 }),
    )
  })
  it('counts once in the look notice', () => {
    const first = shared().images.acts[0]!.rows[0]!
    const chosen = { [inn.id]: { ...first.madeFrom, take: 1, look: 'old' } }
    const { images } = shared({ chosen, look: lookOf(style) })
    expect(images.lookNotice?.count).toBe(1)
  })

  describe('act style', () => {
    const row = (over: InputOver = {}, at = 0) => shared(over).images.acts[at]!.rows[0]!
    it('offers the acts that add a style, starting on the first act in the game’s order', () => {
      const r = row()
      expect(r.actStyle).toEqual({
        text: 'warm lantern light',
        on: true,
        pick: 'act1',
        choices: [
          { id: 'act1', title: 'Act I: Title', text: 'warm lantern light' },
          { id: 'act3', title: 'Act III: Title', text: 'cold dawn' },
        ],
      })
      expect(r.prompt).toContain('warm lantern light')
      // the same from every act
      expect(row({}, 2).actStyle).toEqual(r.actStyle)
      expect(row({}, 2).prompt).toBe(r.prompt)
    })
    it('uses the picked act’s addition', () => {
      const r = row({ edits: { [inn.id]: { partStyle: 'act3' } } })
      expect(r.actStyle?.pick).toBe('act3')
      expect(r.prompt).toContain('cold dawn')
      expect(r.prompt).not.toContain('warm lantern')
    })
    it('starts on None when the first act adds none, and shows no menu when no act adds one', () => {
      const r = row({ style: { ...style, parts: { act3: 'cold dawn' } } })
      expect(r.actStyle?.pick).toBeNull()
      expect(r.actStyle?.on).toBe(false)
      expect(r.prompt).not.toContain('cold dawn')
      expect(row({ style: { ...style, parts: {} } }).actStyle).toBeNull()
    })
    it('is None when the image leaves it out', () => {
      const r = row({ edits: { [inn.id]: { partStyle: null } } })
      expect(r.actStyle?.pick).toBeNull()
      expect(r.prompt).not.toContain('cold dawn')
    })
    it('goes back to the first act when the picked act no longer lists the image', () => {
      const r = row({
        lists: lists([inn], [inn], []),
        edits: { [inn.id]: { partStyle: 'act3' } },
      })
      expect(r.actStyle?.pick).toBe('act1')
    })
    it('names the act style in the out-of-date reason', () => {
      const made = row().madeFrom
      const chosen = { [inn.id]: { ...made, take: 1 } }
      const picked = row({ chosen, edits: { [inn.id]: { partStyle: 'act3' } } })
      expect(picked.reasons).toEqual(['the act style'])
      expect(picked.actStyleChange).toEqual({ now: 'act3', was: 'act1' })
      const left = row({ chosen, edits: { [inn.id]: { partStyle: null } } })
      expect(left.actStyleChange).toEqual({ now: null, was: 'act1' })
      expect(row({ chosen }).actStyleChange).toBeNull()
    })
  })
})

describe('lists that disagree about an image', () => {
  const act = (n: number, image: typeof inn) => ({
    id: `act${n}`,
    title: `Act ${n}`,
    file: `tts/act${n}/images.json`,
    state: { status: 'ok' as const, images: [inn, image, { ...inn, id: `other-${n}` }].slice(1) },
    canRefresh: true,
  })
  const summary = (...images: (typeof inn)[]) =>
    summarizeImages(
      input({
        parts: images.map((_, i) => ({ id: `act${i + 1}`, title: `Act ${i + 1}` })),
        lists: images.map((image, i) => act(i + 1, image)),
      }),
    )

  it('shows neither copy, keeps the place in each act, and names the difference', () => {
    const { images } = summary(inn, { ...inn, description: 'a different inn' })
    for (const a of images.acts) {
      expect(a.rows.map((r) => r.id)).toEqual([`other-${a.id.slice(3)}`])
      expect(a.order).toEqual([inn.id, `other-${a.id.slice(3)}`])
      expect(a.conflicts).toEqual([
        {
          id: inn.id,
          title: inn.title,
          acts: [
            { id: 'act1', title: 'Act 1' },
            { id: 'act2', title: 'Act 2' },
          ],
          differs: ['words'],
        },
      ])
    }
  })
  it('reports words, sizes and names, in that order', () => {
    const both = summary(inn, { ...inn, width: 640, title: 'Another', description: 'x' })
    expect(both.images.acts[0]!.conflicts[0]!.differs).toEqual(['words', 'sizes', 'names'])
  })
  it('puts one problem on each list, naming the other list', () => {
    const { problems } = summary(inn, { ...inn, height: 100 })
    expect(problems).toEqual([
      {
        file: 'tts/act1/images.json',
        path: '[0].id',
        message: `the image "${inn.id}" has another size in tts/act2/images.json`,
      },
      {
        file: 'tts/act2/images.json',
        path: '[0].id',
        message: `the image "${inn.id}" has another size in tts/act1/images.json`,
      },
    ])
  })
  it('says other words, and joins what differs', () => {
    const { problems } = summary(inn, { ...inn, description: 'x', title: 'y' })
    expect(problems[0]!.message).toBe(
      `the image "${inn.id}" has other words and another name in tts/act2/images.json`,
    )
  })
  it('names, for each list of three, a list it differs from', () => {
    const { problems } = summary(inn, inn, { ...inn, description: 'x' })
    expect(problems.map((p) => p.message.split(' in ')[1])).toEqual([
      'tts/act3/images.json',
      'tts/act3/images.json',
      'tts/act1/images.json',
    ])
  })
  it('keeps the old problem for an id used twice in one list', () => {
    const result = summarizeImages(
      input({
        lists: [
          {
            id: 'act1',
            title: 'Act I',
            file: 'tts/act1/images.json',
            state: { status: 'ok', images: [inn, inn] },
            canRefresh: true,
          },
        ],
      }),
    )
    expect(result.images.acts[0]!.rows).toEqual([])
    expect(result.problems.map((p) => p.message)).toEqual([
      `the image id "${inn.id}" is used more than once in the game's lists`,
      `the image id "${inn.id}" is used more than once in the game's lists`,
    ])
  })
})

describe('acceptableReasons', () => {
  it('are changed words or styles, never a changed size', () => {
    expect(acceptableReasons(['the words', 'the style', 'the act style'])).toBe(true)
    expect(acceptableReasons(['the words', 'the size'])).toBe(false)
    expect(acceptableReasons([])).toBe(false)
  })
})

describe('what is laid on a picture', () => {
  const lettering = { file: 'steam/lettering.png', x: 0, y: 0, width: 0.5, height: 0.5 }
  const header = { ...inn, lettering }
  const icon = { ...inn, id: 'icon', disc: { colour: '#2f5488' } }
  const ok = { status: 'ok' as const, width: 10, height: 5, version: 'v2' }
  const made: ChosenEntry = { words: inn.description, style: '', width: 320, height: 200, take: 1 }
  const summary = (
    letterings: ImagesInput['letterings'],
    entries: Record<string, ChosenEntry>,
    images: GameImage[] = [header, icon],
  ) =>
    summarizeImages({
      parts: [{ id: 'act1', title: 'Act I' }],
      lists: [
        {
          id: 'act1',
          title: 'Act I',
          file: 'tts/act1/images.json',
          state: { status: 'ok', images },
          canRefresh: false,
        },
      ],
      editsFile: 'content-studio/images/edits.json',
      style: null,
      edits: {},
      chosen: { read: true, entries },
      letterings,
    }).images.acts[0]!.rows

  it('makes a chosen picture that has not got its name wait, and not count as finished', () => {
    const [named, disc] = summary(
      { 'steam/lettering.png': { status: 'missing' } },
      { 'silver-stag-inn': made, icon: { ...made, laid: { disc: { colour: '#2f5488' } } } },
    )
    expect(named!.status).toBe('waiting')
    expect(named!.laidOn).toEqual({
      ask: { kind: 'lettering', ...lettering },
      lettering: { status: 'missing' },
      needsLaying: false,
      oldLettering: false,
    })
    expect(disc!.status).toBe('chosen')
    expect(disc!.laidOn?.needsLaying).toBe(false)
    expect(imagesDone({ rows: [named!, disc!], conflicts: [] }).done).toBe(1)
  })

  it('says which pictures can be laid now, and which carry an old lettering', () => {
    const laid = { lettering: { ...lettering, version: 'v1' } }
    const waiting = summary({ 'steam/lettering.png': ok }, { 'silver-stag-inn': made })[0]!
    expect(waiting.status).toBe('waiting')
    expect(waiting.laidOn?.needsLaying).toBe(true)
    const old = summary({ 'steam/lettering.png': ok }, { 'silver-stag-inn': { ...made, laid } })[0]!
    expect(old.status).toBe('chosen')
    expect(old.laidOn?.oldLettering).toBe(true)
  })

  it('leaves a picture that is not chosen as none yet, and says nothing for one with nothing on it', () => {
    const [named, plain] = summary({ 'steam/lettering.png': { status: 'solid' } }, {}, [
      header,
      { ...inn, id: 'well' },
    ])
    expect(named!.status).toBe('none yet')
    expect(plain!.laidOn).toBeUndefined()
  })
})

describe('imagesDone', () => {
  const row = (id: string, status: string) => ({ id, status })
  it('counts the images chosen and up to date out of all, the ones the lists disagree on among them', () => {
    const act = {
      rows: [row('a', 'chosen'), row('b', 'out of date'), row('c', 'none yet')],
      conflicts: [{ id: 'd' }],
    } as never
    expect(imagesDone(act)).toEqual({ done: 1, total: 4, needs: ['b', 'c', 'd'] })
  })
})

describe('formatImageEdits', () => {
  it('writes the style first in a fixed key order, leaving out what is at its default', () => {
    const edits = ImageEditsSchema.parse({
      images: { well: { partStyle: null }, inn: { gameWas: 'low', text: 'cosy' } },
      style: { parts: { act1: 'warm' }, dithering: 'flat', keepOut: '', look: 'pixels' },
    })
    expect(formatImageEdits(edits)).toBe(
      `${JSON.stringify(
        {
          style: { look: 'pixels', dithering: 'flat', parts: { act1: 'warm' } },
          images: { inn: { text: 'cosy', gameWas: 'low' }, well: { partStyle: null } },
        },
        null,
        2,
      )}\n`,
    )
    expect(formatImageEdits({ images: {} })).toBe('{\n  "images": {}\n}\n')
  })
})

describe('readImageEditsValue', () => {
  const FILE = 'content-studio/images/edits.json'
  const own = { text: 'cosy', gameWas: 'low' }

  it('reads the style and every image, with no problems', () => {
    expect(readImageEditsValue({ style, images: { inn: own } }, FILE)).toEqual({
      edits: { style, images: { inn: own } },
      styleBroken: false,
      problems: [],
    })
    expect(readImageEditsValue({}, FILE)).toEqual({
      edits: { images: {} },
      styleBroken: false,
      problems: [],
    })
  })

  it('leaves out only a bad image, with a problem at its path', () => {
    const read = readImageEditsValue(
      { style, images: { inn: own, well: { text: 'deep' }, map: { partStyle: 3 } } },
      FILE,
    )
    expect(read.edits).toEqual({ style, images: { inn: own } })
    expect(read.styleBroken).toBe(false)
    expect(read.problems.map((p) => [p.file, p.path])).toEqual([
      [FILE, 'images.well'],
      [FILE, 'images.map.partStyle'],
    ])
  })

  it('keeps the rewordings when the style is bad, and says the style is broken', () => {
    const read = readImageEditsValue({ style: { keepOut: 'x' }, images: { inn: own } }, FILE)
    expect(read.edits).toEqual({ images: { inn: own } })
    expect(read.styleBroken).toBe(true)
    expect(read.problems.map((p) => p.path)).toEqual(['style.look'])
  })

  it('takes a file that is not an object, or images that are not one, as having none', () => {
    const notObject = readImageEditsValue([1], FILE)
    expect(notObject).toMatchObject({ edits: { images: {} }, styleBroken: true })
    expect(notObject.problems.map((p) => p.path)).toEqual([''])
    const images = readImageEditsValue({ style, images: [] }, FILE)
    expect(images.edits).toEqual({ style, images: {} })
    expect(images.problems.map((p) => p.path)).toEqual(['images'])
  })
})

describe('the patches the game asks for', () => {
  const bread = { id: 'bread-taken', title: 'Bread taken', description: 'Remove the bread' }
  const lamp = { id: 'lamp-lit', title: 'Lamp lit', description: 'Light the lamp' }
  const withPatches = { ...inn, patches: [bread, lamp] }
  const game = (patches: unknown) => ({
    id: inn.id,
    title: inn.title,
    text: inn.description,
    width: 320,
    height: 200,
    patches,
  })
  const asked = (patches: unknown) => ImageListSchema.safeParse([game(patches)])

  it('reads them, as text, and an image with none has an empty list', () => {
    const read = asked([{ id: 'bread-taken', title: 'Bread taken', text: 'Remove the bread' }])
    expect(read.data?.[0]?.patches).toEqual([bread])
    expect(ImageListSchema.parse([{ ...game(undefined), patches: undefined }])[0]!.patches).toEqual(
      [],
    )
    expect(asked([]).data?.[0]?.patches).toEqual([])
  })
  it('refuses a patch with no id, title or words, or an id repeated in the image', () => {
    const one = { id: 'bread-taken', title: 'Bread taken', text: 'Remove the bread' }
    expect(asked([{ ...one, id: undefined }]).success).toBe(false)
    expect(asked([{ ...one, id: 'Bread Taken' }]).success).toBe(false)
    expect(asked([{ ...one, title: '' }]).success).toBe(false)
    expect(asked([{ ...one, text: '' }]).success).toBe(false)
    const twice = asked([one, { ...one, title: 'Again' }])
    expect(twice.error?.issues.map((i) => i.path)).toEqual([[0, 'patches', 1, 'id']])
  })
  it('keeps the edit of words with the game’s words they were written over, sorted by id', () => {
    const edits = applyPatchWordsChange(none, 'inn', 'lamp-lit', ' Dim the lamp ', 'Light the lamp')
    expect(edits.images.inn).toEqual({
      patches: { 'lamp-lit': { text: 'Dim the lamp', gameWas: 'Light the lamp' } },
    })
    const both = applyPatchWordsChange(edits, 'inn', 'bread-taken', 'No bread', 'Remove the bread')
    expect(Object.keys(JSON.parse(formatImageEdits(both)).images.inn.patches)).toEqual([
      'bread-taken',
      'lamp-lit',
    ])
    expect(ImageEditsSchema.parse(JSON.parse(formatImageEdits(both)))).toEqual(both)
  })
  it('takes the words back when emptied or typed as the game’s, leaving the image’s own edit', () => {
    const own: ImageEdits = { images: { inn: { text: 'cosy', gameWas: 'old' } } }
    const mine = applyPatchWordsChange(own, 'inn', 'lamp-lit', 'Dim', 'Light the lamp')
    expect(mine.images.inn!.text).toBe('cosy')
    const back = applyPatchWordsChange(mine, 'inn', 'lamp-lit', 'Light the lamp', 'Light the lamp')
    expect(back).toEqual(own)
    expect(applyPatchWordsChange(mine, 'inn', 'lamp-lit', null, 'Light the lamp')).toEqual(own)
    const only = applyPatchWordsChange(none, 'inn', 'lamp-lit', 'Dim', 'Light the lamp')
    expect(applyPatchWordsChange(only, 'inn', 'lamp-lit', '', 'Light the lamp').images).toEqual({})
  })
  it('keeps the words of the other patches and the image’s words when one is taken back', () => {
    let edits = applyPatchWordsChange(none, 'inn', 'lamp-lit', 'Dim', 'Light the lamp')
    edits = applyPatchWordsChange(edits, 'inn', 'bread-taken', 'No bread', 'Remove the bread')
    edits = applyPatchWordsChange(edits, 'inn', 'lamp-lit', null, 'Light the lamp')
    expect(Object.keys(edits.images.inn!.patches!)).toEqual(['bread-taken'])
  })
  it('settles a changed patch: keep mine moves the baseline, the game’s drops mine', () => {
    const mine = applyPatchWordsChange(none, 'inn', 'lamp-lit', 'Dim', 'old')
    expect(resolvePatchCompare(mine, 'inn', 'lamp-lit', 'keep', 'new').images.inn).toEqual({
      patches: { 'lamp-lit': { text: 'Dim', gameWas: 'new' } },
    })
    expect(resolvePatchCompare(mine, 'inn', 'lamp-lit', 'game', 'new').images).toEqual({})
  })
  it('keeps what a patch looks like beside its words, and through resetting and settling them', () => {
    const like = { image: 'cat', title: 'Patches' }
    const picked = applyPatchLike(none, 'inn', 'lamp-lit', like)
    expect(picked.images.inn).toEqual({ patches: { 'lamp-lit': { like } } })
    expect(ImageEditsSchema.parse(JSON.parse(formatImageEdits(picked)))).toEqual(picked)
    const words = applyPatchWordsChange(picked, 'inn', 'lamp-lit', 'Dim', 'Light the lamp')
    expect(words.images.inn!.patches!['lamp-lit']).toEqual({
      text: 'Dim',
      gameWas: 'Light the lamp',
      like,
    })
    const settled = resolvePatchCompare(words, 'inn', 'lamp-lit', 'keep', 'new')
    expect(settled.images.inn!.patches!['lamp-lit']!.like).toEqual(like)
    expect(resolvePatchCompare(words, 'inn', 'lamp-lit', 'game', 'new')).toEqual(picked)
    expect(applyPatchWordsChange(words, 'inn', 'lamp-lit', null, 'Light the lamp')).toEqual(picked)
    expect(applyPatchLike(picked, 'inn', 'lamp-lit', null).images).toEqual({})
    expect(applyPatchLike(words, 'inn', 'lamp-lit', null).images.inn!.patches!['lamp-lit']).toEqual(
      {
        text: 'Dim',
        gameWas: 'Light the lamp',
      },
    )
  })
  it('a patch edit without gameWas drops that image’s edit, and no other image’s', () => {
    const read = readImageEditsValue(
      {
        images: {
          inn: { patches: { 'lamp-lit': { text: 'Dim' } } },
          bar: { text: 'a', gameWas: 'b' },
        },
      },
      'edits.json',
    )
    expect(Object.keys(read.edits.images)).toEqual(['bar'])
    expect(read.problems.length).toBe(1)
  })

  describe('in the rows', () => {
    const rowOf = (over: InputOver = {}, image = withPatches) =>
      summarizeImages(
        input({
          lists: [
            {
              id: 'act1',
              title: 'Act I',
              file: 'tts/act1/images.json',
              state: { status: 'ok', images: [image] },
              canRefresh: true,
            },
          ],
          ...over,
        }),
      ).images.acts[0]!.rows[0]!

    it('lists them in the game’s order with the game’s words, none reworded', () => {
      expect(rowOf().patches).toEqual([
        {
          ...bread,
          words: bread.description,
          changed: false,
          gameChanged: false,
          gameWas: null,
          chosenOn: [],
          chosenOnGone: false,
          chosenArea: { known: true, take: null },
        },
        {
          ...lamp,
          words: lamp.description,
          changed: false,
          gameChanged: false,
          gameWas: null,
          chosenOn: [],
          chosenOnGone: false,
          chosenArea: { known: true, take: null },
        },
      ])
      expect(rowOf({}, inn).patches).toEqual([])
    })
    it('says what a patch lies on top of, and what is wrong with an ask that cannot be followed', () => {
      const stick = { id: 'stick', title: 'Stick', description: 'Add a stick', over: 'bread-taken' }
      const rope = { id: 'rope', title: 'Rope', description: 'Add a rope', over: 'ghost' }
      const [b, s, r] = rowOf({}, { ...inn, patches: [bread, stick, rope] }).patches
      expect(b!.over).toBeUndefined()
      expect(s).toMatchObject({ over: 'bread-taken', overTitle: 'Bread taken' })
      expect(s!.problem).toBeUndefined()
      expect(r).toMatchObject({ over: 'ghost', overTitle: 'ghost' })
      expect(r!.problem?.kind).toBe('unknown')
    })
    it('reads a chosen take painted on something else as one to make again', () => {
      const stick = { id: 'stick', title: 'Stick', description: 'Add a stick', over: 'bread-taken' }
      const row = rowOf(
        {
          chosen: { [inn.id]: { ...made, take: 2 } } as never,
          patchChoice: {
            [inn.id]: { stick: { 2: { n: 5, valid: false, on: { patch: 'bread-taken', n: 1 } } } },
          },
        },
        { ...inn, patches: [bread, stick] },
      )
      expect(row.patches[1]!.stale).toEqual({ title: 'Bread taken', n: 1 })
      expect(row.patches[0]!.stale).toBeUndefined()
    })
    it('does not ask to make again a patch whose ask cannot be followed', () => {
      const rope = { id: 'rope', title: 'Rope', description: 'Add a rope', over: 'ghost' }
      const row = rowOf(
        {
          chosen: { [inn.id]: { ...made, take: 2 } } as never,
          patchChoice: { [inn.id]: { rope: { 2: { n: 5, valid: false, on: null } } } },
        },
        { ...inn, patches: [rope] },
      )
      expect(row.patches[0]!.problem?.kind).toBe('unknown')
      expect(row.patches[0]!.stale).toBeUndefined()
    })
    it('uses the user’s words, and notes when the game’s changed under them', () => {
      const edits = {
        [inn.id]: {
          patches: {
            'lamp-lit': { text: 'Dim it', gameWas: 'Light the lamp' },
            'bread-taken': { text: 'No bread', gameWas: 'Take the bread' },
          },
        },
      }
      const [b, l] = rowOf({ edits }).patches
      expect(l).toMatchObject({ words: 'Dim it', changed: true, gameChanged: false })
      expect(b).toMatchObject({
        words: 'No bread',
        changed: true,
        gameChanged: true,
        gameWas: 'Take the bread',
      })
    })
    it('drops a patch the game stopped asking for from the rows, keeping the words in the edits', () => {
      const edits = { [inn.id]: { patches: { gone: { text: 'x', gameWas: 'y' } } } }
      expect(rowOf({ edits }, { ...inn, patches: [bread] }).patches.map((p) => p.id)).toEqual([
        'bread-taken',
      ])
    })
    it('notes the image takes each patch has a chosen take on, and any since dropped', () => {
      const row = rowOf({
        patchChoices: { [inn.id]: { 'bread-taken': [4, 2, 7], 'lamp-lit': [] } },
        imageTakes: { [inn.id]: [1, 2, 4] },
      })
      expect(row.patches.map((p) => [p.chosenOn, p.chosenOnGone])).toEqual([
        [[2, 4], true],
        [[], false],
      ])
    })
    it('gives each patch the area of its chosen take on the take in the game only', () => {
      const here = { x: 1, y: 2, width: 30, height: 40 }
      const there = { x: 5, y: 5, width: 9, height: 9 }
      const plain = rowOf({}, inn)
      const row = rowOf({
        chosen: { [inn.id]: { ...plain.madeFrom, take: 2 } },
        patchChoices: { [inn.id]: { 'bread-taken': [1, 2], 'lamp-lit': [1] } },
        patchAreas: {
          [inn.id]: { 'bread-taken': { 1: there, 2: here }, 'lamp-lit': { 1: there } },
        },
      })
      expect(row.patches.map((p) => p.chosenArea)).toEqual([
        { known: true, take: here },
        { known: true, take: null },
      ])
    })
    it('says which take a patch in the game was painted on, when that is unanswered', () => {
      const plain = rowOf({})
      const row = rowOf({
        chosen: { [inn.id]: { ...plain.madeFrom, take: 2 } },
        patchPainted: { [inn.id]: { 'bread-taken': { 2: 1 }, 'lamp-lit': { 1: 1 } } },
      })
      expect(row.patches.map((p) => p.paintedEarlier)).toEqual([1, undefined])
    })
    it('takes the image’s takes as unknown, and marks nothing dropped, when its board was not read', () => {
      const row = rowOf({ patchChoices: { [inn.id]: { 'bread-taken': [3] } } })
      expect(row.patches[0]).toMatchObject({ chosenOn: [3], chosenOnGone: false })
    })
    it('does not make the image out of date, nor change what a take is made from', () => {
      const plain = rowOf({}, inn)
      const edits = { [inn.id]: { patches: { 'lamp-lit': { text: 'Dim', gameWas: 'Light' } } } }
      const row = rowOf({ edits, chosen: { [inn.id]: plain.madeFrom } })
      expect(row.status).toBe('incomplete')
      expect(row.madeFrom).toEqual(plain.madeFrom)
      expect(row.prompt).toBe(plain.prompt)
    })
  })

  describe('shared between acts', () => {
    const lists = (...images: (typeof inn)[]): ImagesInput['lists'] =>
      images.map((image, i) => ({
        id: `act${i + 1}`,
        title: `Act ${i + 1}`,
        file: `tts/act${i + 1}/images.json`,
        state: { status: 'ok' as const, images: [image] },
        canRefresh: true,
      }))
    const run = (...images: (typeof inn)[]) =>
      summarizeImages(
        input({
          parts: images.map((_, i) => ({ id: `act${i + 1}`, title: `Act ${i + 1}` })),
          lists: lists(...images),
        }),
      )

    it('is a disagreement when a patch is missing or its id, title or words differ', () => {
      for (const other of [
        [bread],
        [bread, { ...lamp, over: 'bread-taken' }],
        [bread, { ...lamp, id: 'lamp-out' }],
        [bread, { ...lamp, title: 'Lamp' }],
        [bread, { ...lamp, description: 'x' }],
      ]) {
        const { images } = run(withPatches, { ...inn, patches: other })
        expect(images.acts[0]!.conflicts[0]!.differs).toEqual(['patches'])
        expect(images.acts[0]!.rows).toEqual([])
      }
    })
    it('joins patches to the other kinds, and the problem says other patches', () => {
      const { images, problems } = run(withPatches, { ...inn, description: 'x', patches: [bread] })
      expect(images.acts[0]!.conflicts[0]!.differs).toEqual(['words', 'patches'])
      expect(problems[0]!.message).toBe(
        `the image "${inn.id}" has other words and other patches in tts/act2/images.json`,
      )
    })
    it('is not a disagreement in another order, and uses the first act’s order', () => {
      const { images, problems } = run(withPatches, { ...inn, patches: [lamp, bread] })
      expect(problems).toEqual([])
      for (const act of images.acts) {
        expect(act.rows[0]!.patches.map((p) => p.id)).toEqual(['bread-taken', 'lamp-lit'])
      }
    })
  })
})

describe('a patch tied to a named area', () => {
  const well = { id: 'well', title: 'Well' }
  const tied = { id: 'well-dry', title: 'Well dry', description: 'Dry it', area: 'well' }
  const game = (patches: unknown, areas: unknown = [well]) => ({
    id: inn.id,
    title: inn.title,
    text: inn.description,
    width: 320,
    height: 200,
    patches,
    areas,
  })
  const asked = (patches: unknown, areas?: unknown) =>
    ImageListSchema.safeParse([game(patches, areas)])
  const entry = { id: 'well-dry', title: 'Well dry', text: 'Dry it' }

  it('reads the tie, and a patch without one has none', () => {
    expect(asked([{ ...entry, area: 'well' }]).data?.[0]?.patches).toEqual([tied])
    expect(asked([entry]).data?.[0]?.patches[0]?.area).toBeUndefined()
  })
  it('reports a tie to an area the image does not list, at its place', () => {
    const bad = asked([{ ...entry, area: 'wel' }])
    expect(bad.success).toBe(false)
    expect(bad.error?.issues.map((i) => [i.path, i.message])).toEqual([
      [
        [0, 'patches', 0, 'area'],
        'the patch "well-dry" names the area "wel", which this image does not list',
      ],
    ])
    expect(asked([{ ...entry, area: 'well' }], []).success).toBe(false)
    expect(asked([{ ...entry, area: 'Not a slug' }]).success).toBe(false)
  })
  it('is a disagreement between acts when the tie differs, and only "patches"', () => {
    const lists = [inn, inn].map((_, i) => ({
      id: `act${i + 1}`,
      title: `Act ${i + 1}`,
      file: `tts/act${i + 1}/images.json`,
      state: {
        status: 'ok' as const,
        images: [{ ...inn, areas: [well], patches: [i ? { ...tied, area: undefined } : tied] }],
      },
      canRefresh: true,
    }))
    const { images } = summarizeImages(
      input({
        parts: [
          { id: 'act1', title: 'Act 1' },
          { id: 'act2', title: 'Act 2' },
        ],
        lists,
      }),
    )
    expect(images.acts[0]!.conflicts[0]!.differs).toEqual(['patches'])
  })
  it('carries the tie in the row and does not make a chosen take out of date when it changes', () => {
    const run = (area: string | undefined, chosen?: ChosenEntry) =>
      summarizeImages(
        input({
          lists: [
            {
              id: 'act1',
              title: 'Act I',
              file: 'tts/act1/images.json',
              state: {
                status: 'ok',
                images: [{ ...inn, areas: [well], patches: [{ ...tied, area }] }],
              },
              canRefresh: true,
            },
          ],
          ...(chosen ? { chosen: { [inn.id]: chosen } } : {}),
        }),
      ).images.acts[0]!.rows[0]!
    const before = run('well')
    expect(before.patches[0]!.area).toBe('well')
    const after = run(undefined, before.madeFrom as ChosenEntry)
    expect(after.status).toBe('incomplete')
  })
})

describe('the named areas the game declares', () => {
  const fountain = { id: 'fountain', title: 'Fountain' }
  const notice = { id: 'old-notice', title: 'Old notice' }
  const withAreas = { ...inn, areas: [fountain, notice] }
  const game = (areas: unknown) => ({
    id: inn.id,
    title: inn.title,
    text: inn.description,
    width: 320,
    height: 200,
    areas,
  })
  const asked = (areas: unknown) => ImageListSchema.safeParse([game(areas)])
  const rowsOf = (...images: (typeof inn)[]) =>
    summarizeImages(
      input({
        parts: images.map((_, i) => ({ id: `act${i + 1}`, title: `Act ${i + 1}` })),
        lists: images.map((image, i) => ({
          id: `act${i + 1}`,
          title: `Act ${i + 1}`,
          file: `tts/act${i + 1}/images.json`,
          state: { status: 'ok' as const, images: [image] },
          canRefresh: true,
        })),
      }),
    )

  it('reads them, and an image with none or an empty list has an empty list', () => {
    expect(asked([fountain, notice]).data?.[0]?.areas).toEqual([fountain, notice])
    expect(ImageListSchema.parse([{ ...game(undefined), areas: undefined }])[0]!.areas).toEqual([])
    expect(asked([]).data?.[0]?.areas).toEqual([])
  })
  it('refuses an area with no id or title, a bad id, or an id repeated in the image', () => {
    expect(asked([{ ...fountain, id: undefined }]).success).toBe(false)
    expect(asked([{ ...fountain, id: 'Old Notice' }]).success).toBe(false)
    expect(asked([{ ...fountain, title: '' }]).success).toBe(false)
    const twice = asked([fountain, { ...fountain, title: 'Again' }])
    expect(twice.error?.issues.map((i) => i.path)).toEqual([[0, 'areas', 1, 'id']])
  })
  it('lists them in the game’s order, none placed yet', () => {
    const [row] = rowsOf(withAreas).images.acts[0]!.rows
    expect(row!.areas).toEqual([
      { ...fountain, placed: false, box: null, boxes: {}, elsewhere: [], elsewhereGone: false },
      { ...notice, placed: false, box: null, boxes: {}, elsewhere: [], elsewhereGone: false },
    ])
    expect(rowsOf(inn).images.acts[0]!.rows[0]!.areas).toEqual([])
  })
  it('does not make a chosen take out of date when an area changes', () => {
    const plain = rowsOf(inn).images.acts[0]!.rows[0]!
    const { images } = summarizeImages(
      input({
        lists: [
          {
            id: 'act1',
            title: 'Act I',
            file: 'tts/act1/images.json',
            state: {
              status: 'ok',
              images: [{ ...withAreas, areas: [{ ...fountain, title: 'Well' }] }],
            },
            canRefresh: true,
          },
        ],
        chosen: { [inn.id]: plain.madeFrom },
      }),
    )
    expect(images.acts[0]!.rows[0]!.status).toBe('incomplete')
  })
  it('is a disagreement when an area is missing or its id or title differs', () => {
    for (const other of [
      [fountain],
      [fountain, { ...notice, id: 'sign' }],
      [fountain, { ...notice, title: 'Sign' }],
    ]) {
      const { images } = rowsOf(withAreas, { ...inn, areas: other })
      expect(images.acts[0]!.conflicts[0]!.differs).toEqual(['named areas'])
      expect(images.acts[0]!.rows).toEqual([])
    }
  })
  it('names the areas among the other kinds in the problem', () => {
    const { images, problems } = rowsOf(withAreas, { ...inn, description: 'x', areas: [fountain] })
    expect(images.acts[0]!.conflicts[0]!.differs).toEqual(['words', 'named areas'])
    expect(problems[0]!.message).toBe(
      `the image "${inn.id}" has other words and other named areas in tts/act2/images.json`,
    )
  })
  it('is not a disagreement in another order, and uses the first act’s order', () => {
    const { images, problems } = rowsOf(withAreas, { ...inn, areas: [notice, fountain] })
    expect(problems).toEqual([])
    for (const act of images.acts) {
      expect(act.rows[0]!.areas.map((a) => a.id)).toEqual(['fountain', 'old-notice'])
    }
  })
})

describe('the boxes marked for named areas', () => {
  const size = { width: 320, height: 200 }
  const box = { x: 10, y: 20, width: 50, height: 40 }
  const fountain = () => ({ id: 'fountain', title: 'Fountain' })
  const notice = () => ({ id: 'old-notice', title: 'Old notice' })
  it('accepts a box inside the picture and refuses one outside or too small', () => {
    expect(checkAreaBox(box, size)).toBeNull()
    expect(checkAreaBox({ x: 0, y: 0, width: 320, height: 200 }, size)).toBeNull()
    expect(checkAreaBox({ x: 300, y: 0, width: 30, height: 10 }, size)).not.toBeNull()
    expect(checkAreaBox({ x: -1, y: 0, width: 30, height: 10 }, size)).not.toBeNull()
    expect(checkAreaBox({ x: 0, y: 0, width: 3, height: 10 }, size)).not.toBeNull()
    expect(checkAreaBox({ x: 0, y: 0, width: 10.5, height: 10 }, size)).not.toBeNull()
  })
  it('keeps a point inside its box and refuses one outside or not whole', () => {
    expect(checkAreaBox({ ...box, point: { x: box.x, y: box.y } }, size)).toBeNull()
    expect(
      checkAreaBox({ ...box, point: { x: box.x + box.width, y: box.y + box.height } }, size),
    ).toBeNull()
    expect(checkAreaBox({ ...box, point: { x: box.x - 1, y: box.y } }, size)).not.toBeNull()
    expect(
      checkAreaBox({ ...box, point: { x: box.x, y: box.y + box.height + 1 } }, size),
    ).not.toBeNull()
    expect(checkAreaBox({ ...box, point: { x: box.x + 0.5, y: box.y } }, size)).not.toBeNull()
  })
  it('reads the point from the edits and keeps it per take', () => {
    const withPoint = { ...box, point: { x: box.x + 3, y: box.y + 4 } }
    const edits = applyAreaBox(none, 'inn', 'fountain', withPoint, 2)
    expect(edits.images.inn?.takeAreas?.['2']?.fountain?.point).toEqual({
      x: box.x + 3,
      y: box.y + 4,
    })
    expect(readImageEditsValue(JSON.parse(JSON.stringify(edits)), 'edits.json').problems).toEqual(
      [],
    )
  })
  it('sets, replaces and clears a box, dropping what is left empty', () => {
    const one = applyAreaBox(none, 'inn', 'fountain', box)
    expect(one.images.inn?.areas).toEqual({ fountain: box })
    const moved = applyAreaBox(one, 'inn', 'fountain', { ...box, x: 11 })
    expect(moved.images.inn?.areas?.fountain?.x).toBe(11)
    expect(applyAreaBox(moved, 'inn', 'fountain', null)).toEqual(none)
  })
  it('keeps the other edits of the image when clearing', () => {
    const edits = applyAreaBox(
      applyWordsChange(none, 'inn', 'Mine', 'Game'),
      'inn',
      'fountain',
      box,
    )
    const cleared = applyAreaBox(edits, 'inn', 'fountain', null)
    expect(cleared.images.inn?.text).toBe('Mine')
    expect(cleared.images.inn?.areas).toBeUndefined()
  })
  it('is written by area id, with the box keys in a fixed order', () => {
    const edits = applyAreaBox(applyAreaBox(none, 'inn', 'z', box), 'inn', 'a', {
      height: 40,
      width: 50,
      y: 20,
      x: 10,
    })
    const text = formatImageEdits(edits)
    expect(text.indexOf('"a"')).toBeLessThan(text.indexOf('"z"'))
    expect(text).toContain('"x": 10')
    expect(text.indexOf('"x"')).toBeLessThan(text.indexOf('"width"'))
    expect(readImageEditsValue(JSON.parse(text), 'e').edits).toEqual(edits)
  })
  it('refuses a box that is not four whole numbers when reading', () => {
    const read = readImageEditsValue(
      { images: { inn: { areas: { fountain: { x: 1, y: 2, width: 'x', height: 4 } } } } },
      'e',
    )
    expect(read.problems.length).toBe(1)
  })
  const withBoxes = (areas: GameArea[], edits: ImageEdits) =>
    summarizeImages(
      input({
        lists: [
          {
            id: 'act1',
            title: 'Act I',
            file: 'tts/act1/images.json',
            state: { status: 'ok', images: [{ ...inn, areas }] },
            canRefresh: true,
          },
        ],
        edits: edits.images,
      }),
    ).images.acts[0]!.rows[0]!.areas
  it('shows a marked area as placed with its box', () => {
    const edits = applyAreaBox(none, inn.id, 'fountain', box)
    expect(withBoxes([fountain(), notice()], edits)).toEqual([
      { ...fountain(), placed: true, box, boxes: {}, elsewhere: [], elsewhereGone: false },
      { ...notice(), placed: false, box: null, boxes: {}, elsewhere: [], elsewhereGone: false },
    ])
  })
  it('keeps a box when the game stops asking for the area, and shows it if the id returns', () => {
    const edits = applyAreaBox(none, inn.id, 'fountain', box)
    expect(withBoxes([notice()], edits).map((a) => a.id)).toEqual(['old-notice'])
    expect(withBoxes([{ ...fountain(), title: 'Well' }], edits)[0]).toEqual({
      id: 'fountain',
      title: 'Well',
      placed: true,
      box,
      boxes: {},
      elsewhere: [],
      elsewhereGone: false,
    })
  })
})

describe('a box on a picture written larger than the game’s pixels', () => {
  const size = { width: 3840, height: 2160 }

  it('lies inside 1920 × 1080, the game’s pixels', () => {
    expect(checkAreaBox({ x: 0, y: 0, width: 1920, height: 1080 }, size)).toBeNull()
    expect(checkAreaBox({ x: 1900, y: 0, width: 30, height: 10 }, size)).not.toBeNull()
    expect(checkAreaBox({ x: 0, y: 1075, width: 10, height: 10 }, size)).not.toBeNull()
  })
})

describe('the boxes of each take', () => {
  const box = { x: 10, y: 20, width: 50, height: 40 }
  const other = { x: 100, y: 20, width: 50, height: 40 }
  const areas: GameArea[] = [
    { id: 'fountain', title: 'Fountain' },
    { id: 'old-notice', title: 'Old notice' },
  ]
  const madeFrom = summarizeImages(input()).images.acts[0]!.rows[0]!.madeFrom
  const rows = (edits: ImageEdits, chosenTake: number | null, takes?: number[]) =>
    summarizeImages(
      input({
        lists: [
          {
            id: 'act1',
            title: 'Act I',
            file: 'tts/act1/images.json',
            state: { status: 'ok', images: [{ ...inn, areas }] },
            canRefresh: true,
          },
        ],
        edits: edits.images,
        ...(chosenTake !== null && { chosen: { [inn.id]: { ...madeFrom, take: chosenTake } } }),
        ...(takes && { imageTakes: { [inn.id]: takes } }),
      }),
    ).images.acts[0]!.rows[0]!.areas
  const on = (edits: ImageEdits, id: string, take: number, b = box) =>
    applyAreaBox(edits, inn.id, id, b, take)

  it('keeps a box on the take it was placed on, apart from the legacy ones', () => {
    const edits = on(on(none, 'fountain', 2), 'old-notice', 3, other)
    expect(edits.images[inn.id]?.takeAreas).toEqual({
      '2': { fountain: box },
      '3': { 'old-notice': other },
    })
    expect(edits.images[inn.id]?.areas).toBeUndefined()
    expect(applyAreaBox(applyAreaBox(none, inn.id, 'x', box), inn.id, 'x', null)).toEqual(none)
    expect(on(on(none, 'fountain', 2), 'fountain', 2, other).images[inn.id]?.takeAreas).toEqual({
      '2': { fountain: other },
    })
    expect(applyAreaBox(on(none, 'fountain', 2), inn.id, 'fountain', null, 2)).toEqual(none)
  })
  it('puts only the box on the take in the game in the row, the others set aside', () => {
    const edits = on(on(none, 'fountain', 2), 'old-notice', 1, other)
    const [fountain, notice] = rows(edits, 2, [1, 2])
    expect(fountain).toMatchObject({ placed: true, box, elsewhere: [], boxes: { 2: box } })
    expect(notice).toMatchObject({ placed: false, box: null, elsewhere: [1], boxes: { 1: other } })
    const [again] = rows(edits, 1, [1, 2])
    expect(again).toMatchObject({ placed: false, elsewhere: [2] })
  })
  it('counts a box on a take no longer on the board as gone', () => {
    const edits = on(on(none, 'fountain', 1), 'old-notice', 3, other)
    const [fountain, notice] = rows(edits, 2, [2, 3])
    expect(fountain).toMatchObject({ placed: false, elsewhere: [], elsewhereGone: true, boxes: {} })
    expect(notice).toMatchObject({ elsewhere: [3], elsewhereGone: false })
    // A board that was not read counts nothing as gone.
    expect(rows(edits, 2)[0]).toMatchObject({ elsewhere: [1], elsewhereGone: false })
  })
  it('lists the earlier takes in order, with no take chosen too', () => {
    const edits = on(on(on(none, 'fountain', 3), 'fountain', 1, other), 'old-notice', 2)
    expect(rows(edits, null, [1, 2, 3])[0]).toMatchObject({ placed: false, elsewhere: [1, 3] })
  })
  it('counts the legacy boxes on the take in the game, and as placed with none', () => {
    const edits = applyAreaBox(none, inn.id, 'fountain', box)
    expect(rows(edits, 2, [1, 2])[0]).toMatchObject({ placed: true, box, boxes: { 2: box } })
    expect(rows(edits, null)[0]).toMatchObject({ placed: true, box, boxes: {} })
    // A box of the take's own wins over a legacy one.
    const both = on(edits, 'fountain', 2, other)
    expect(rows(both, 2, [2])[0]).toMatchObject({ box: other })
  })
  it('moves the legacy boxes onto a take, a box already there winning', () => {
    const legacy = applyAreaBox(
      applyAreaBox(none, inn.id, 'fountain', box),
      inn.id,
      'old-notice',
      box,
    )
    const adopted = adoptAreas(on(legacy, 'old-notice', 4, other), inn.id, 4)
    expect(adopted.images[inn.id]?.areas).toBeUndefined()
    expect(adopted.images[inn.id]?.takeAreas).toEqual({
      '4': { fountain: box, 'old-notice': other },
    })
    expect(adoptAreas(none, inn.id, 4)).toEqual(none)
  })
  it('carries the boxes of a take onto a new one, the legacy boxes with them, and no more', () => {
    const legacy = applyAreaBox(none, inn.id, 'fountain', box)
    const carried = carryAreas(on(legacy, 'old-notice', 2, other), inn.id, 2, 5)
    expect(carried.images[inn.id]?.areas).toBeUndefined()
    expect(carried.images[inn.id]?.takeAreas).toEqual({
      '2': { fountain: box, 'old-notice': other },
      '5': { fountain: box, 'old-notice': other },
    })
    // A take with no boxes has none to carry.
    expect(carryAreas(none, inn.id, 2, 5)).toEqual(none)
  })
  it('places a box on the take in the game and takes the legacy boxes along', () => {
    const legacy = applyAreaBox(none, inn.id, 'fountain', box)
    const next = applyAreaBox(legacy, inn.id, 'old-notice', other, 2)
    expect(next.images[inn.id]).toEqual({
      takeAreas: { '2': { fountain: box, 'old-notice': other } },
    })
  })
  it('passes to the game the boxes of the take asked for, as fractions', () => {
    const edits = on(on(none, 'fountain', 2), 'old-notice', 1, other)
    const row = rows(edits, 2, [1, 2])
    expect(areaFractionsOn(row, 1, inn)).toEqual(areaFractions([{ ...row[1]!, box: other }], inn))
    expect(areaFractionsOn(row, 5, inn)).toBeUndefined()
  })
  it('is written by take, in order, and read back', () => {
    const edits = on(on(on(none, 'z', 10), 'a', 2, other), 'b', 2)
    const text = formatImageEdits(edits)
    expect(text.indexOf('"2"')).toBeLessThan(text.indexOf('"10"'))
    expect(readImageEditsValue(JSON.parse(text), 'e').edits).toEqual(edits)
    expect(
      readImageEditsValue({ images: { inn: { takeAreas: { two: {} } } } }, 'e').problems.length,
    ).toBe(1)
  })
})

describe('areas for the game', () => {
  const row = (id: string, box: AreaBox | null) => ({
    id,
    title: id,
    placed: box !== null,
    box,
    boxes: {},
    elsewhere: [],
    elsewhereGone: false,
  })
  const size = { width: 320, height: 200 }

  it('gives each placed area as fractions of the picture, and none when nothing is placed', () => {
    expect(
      areaFractions(
        [row('fountain', { x: 80, y: 50, width: 160, height: 100 }), row('gate', null)],
        size,
      ),
    ).toEqual({ fountain: { x: 0.25, y: 0.25, width: 0.5, height: 0.5 } })
    expect(areaFractions([row('gate', null)], size)).toBeUndefined()
  })

  it('gives a placed area’s point as its mark, in fractions of the picture, and no mark without one', () => {
    const got = areaFractions(
      [
        row('voice', { x: 80, y: 50, width: 160, height: 100, point: { x: 96, y: 60 } }),
        row('gate', { x: 0, y: 0, width: 32, height: 20 }),
      ],
      size,
    )
    expect(got?.voice).toEqual({
      x: 0.25,
      y: 0.25,
      width: 0.5,
      height: 0.5,
      mark: { x: 0.3, y: 0.3 },
    })
    expect(got?.gate).toEqual({ x: 0, y: 0, width: 0.1, height: 0.1 })
  })

  it('gives the take’s own point as the mark of the take in the game', () => {
    const box = { x: 80, y: 50, width: 160, height: 100, point: { x: 240, y: 150 } }
    const got = areaFractionsOn([{ ...row('voice', null), boxes: { 2: box } }], 2, size)
    expect(got?.voice?.mark).toEqual({ x: 0.75, y: 0.75 })
  })

  it('rounds to six decimals', () => {
    const got = areaFractions([row('a', { x: 1, y: 1, width: 4, height: 4 })], {
      width: 3,
      height: 3,
    })
    expect(got?.a).toEqual({ x: 0.333333, y: 0.333333, width: 1.333333, height: 1.333333 })
  })

  it('sets or removes the areas of an entry, keeping its other fields in order', () => {
    const entry = { file: 'a.png', width: 320, height: 200, extra: 1 }
    const areas = { f: { x: 0, y: 0, width: 1, height: 1 } }
    const with_ = withAreas(entry, areas)
    expect(Object.keys(with_)).toEqual(['file', 'width', 'height', 'extra', 'areas'])
    expect(withAreas(with_, undefined)).toEqual(entry)
    expect('areas' in withAreas(with_, undefined)).toBe(false)
  })
})

describe('an image’s saved effects', () => {
  const dust = { on: true, settings: { speed: 0.5, amount: 1.25 } }
  const embers = { on: false, settings: { amount: 2 } }

  it('are written sorted by effect and setting, off ones included, and read back', () => {
    const edits = applyEffects({ images: {} }, 'inn', { embers, dust })
    const text = formatImageEdits(edits)
    expect(JSON.parse(text).images.inn.effects).toEqual({
      dust: { on: true, settings: { amount: 1.25, speed: 0.5 } },
      embers,
    })
    expect(Object.keys(JSON.parse(text).images.inn.effects)).toEqual(['dust', 'embers'])
    const read = readImageEditsValue(JSON.parse(text), 'edits.json')
    expect(read.problems).toEqual([])
    expect(read.edits.images.inn?.effects).toEqual({ dust, embers })
  })

  it('leave the image’s other edits alone, and an empty set takes the key away', () => {
    const own = { text: 'cosy', gameWas: 'low' }
    const edits = applyEffects({ images: { inn: own } }, 'inn', { dust })
    expect(edits.images.inn).toEqual({ ...own, effects: { dust } })
    expect(applyEffects(edits, 'inn', {}).images).toEqual({ inn: own })
    expect(applyEffects(applyEffects({ images: {} }, 'inn', { dust }), 'inn', {}).images).toEqual(
      {},
    )
  })

  it('drop only that image when a setting is not a number', () => {
    const read = readImageEditsValue(
      { images: { inn: { effects: { dust: { on: true, settings: { amount: 'lots' } } } } } },
      'edits.json',
    )
    expect(read.edits.images).toEqual({})
    expect(read.problems[0]?.path).toBe('images.inn.effects.dust.settings.amount')
  })

  it('go to the game only when on, by kind, with their settings', () => {
    expect(effectsForGame({ embers, dust })).toEqual([
      { kind: 'dust', settings: { speed: 0.5, amount: 1.25 } },
    ])
    expect(effectsForGame({ embers })).toEqual([])
  })

  it('keep a shape of an effect the game cannot move, and do not send it to the game', () => {
    const shape: [number, number][] = [
      [0.1, 0.1],
      [0.9, 0.1],
      [0.5, 0.9],
    ]
    const fixed = {
      ...dust,
      spot: [shape],
      mark: [0.5, 0.5] as [number, number],
      fixed: true as const,
    }
    const text = formatImageEdits(applyEffects({ images: {} }, 'inn', { dust: fixed }))
    expect(Object.keys(JSON.parse(text).images.inn.effects.dust)).toEqual([
      'on',
      'settings',
      'spot',
      'mark',
      'fixed',
    ])
    const read = readImageEditsValue(JSON.parse(text), 'edits.json')
    expect(read.problems).toEqual([])
    expect(read.edits.images.inn?.effects?.dust).toEqual(fixed)
    expect(effectsForGame({ dust: fixed })).toEqual([
      { kind: 'dust', settings: { speed: 0.5, amount: 1.25 } },
    ])
    expect(effectsForGame({ dust: { ...fixed, fixed: undefined } })).toEqual([
      { kind: 'dust', settings: { speed: 0.5, amount: 1.25 }, spot: [shape], mark: [0.5, 0.5] },
    ])
  })

  it('keep a tie to a patch, in order, and send only its id to the game', () => {
    const tied = { ...dust, patch: 'star', patchTitle: 'The star on the door' }
    const text = formatImageEdits(applyEffects({ images: {} }, 'inn', { dust: tied }))
    expect(Object.keys(JSON.parse(text).images.inn.effects.dust)).toEqual([
      'on',
      'patch',
      'patchTitle',
      'settings',
    ])
    const read = readImageEditsValue(JSON.parse(text), 'edits.json')
    expect(read.problems).toEqual([])
    expect(read.edits.images.inn?.effects?.dust).toEqual(tied)
    expect(effectsForGame({ dust: tied })).toEqual([
      { kind: 'dust', settings: { speed: 0.5, amount: 1.25 }, patch: 'star' },
    ])
  })

  it('keep a "not laid" choice, in order, and send its id to the game as unlessPatch', () => {
    const tied = { ...dust, unlessPatch: 'bucket', patchTitle: 'The water on the fire' }
    const text = formatImageEdits(applyEffects({ images: {} }, 'inn', { dust: tied }))
    expect(Object.keys(JSON.parse(text).images.inn.effects.dust)).toEqual([
      'on',
      'unlessPatch',
      'patchTitle',
      'settings',
    ])
    const read = readImageEditsValue(JSON.parse(text), 'edits.json')
    expect(read.problems).toEqual([])
    expect(read.edits.images.inn?.effects?.dust).toEqual(tied)
    expect(effectsForGame({ dust: tied })).toEqual([
      { kind: 'dust', settings: { speed: 0.5, amount: 1.25 }, unlessPatch: 'bucket' },
    ])
  })

  describe('with a spot', () => {
    const pond = [
      [0.1, 0.5],
      [0.4, 0.5],
      [0.25, 0.9],
    ] as [number, number][]
    const spotted = { on: true, settings: { amount: 1 }, spot: [pond] }

    it('keep it, after the settings, and read it back', () => {
      const text = formatImageEdits(applyEffects({ images: {} }, 'inn', { dust: spotted }))
      expect(Object.keys(JSON.parse(text).images.inn.effects.dust)).toEqual([
        'on',
        'settings',
        'spot',
      ])
      const read = readImageEditsValue(JSON.parse(text), 'edits.json')
      expect(read.problems).toEqual([])
      expect(read.edits.images.inn?.effects?.dust).toEqual(spotted)
    })

    it('drop only that image for a shape of two corners or a corner off the picture', () => {
      for (const spot of [
        [
          [
            [0, 0],
            [1, 1],
          ],
        ],
        [
          [
            [0, 0],
            [1, 1],
            [1.2, 0.5],
          ],
        ],
        [],
      ]) {
        const read = readImageEditsValue(
          { images: { inn: { effects: { dust: { on: true, settings: {}, spot } } } } },
          'edits.json',
        )
        expect(read.edits.images).toEqual({})
        expect(read.problems[0]?.path).toStartWith('images.inn.effects.dust.spot')
      }
    })

    it('go to the game only for an effect that is on', () => {
      expect(effectsForGame({ dust: spotted, embers: { ...spotted, on: false } })).toEqual([
        { kind: 'dust', settings: { amount: 1 }, spot: [pond] },
      ])
      expect('spot' in effectsForGame({ dust })[0]!).toBe(false)
    })
  })

  describe('with a light mark', () => {
    const pond = [
      [0.1, 0.5],
      [0.4, 0.5],
      [0.25, 0.9],
    ] as [number, number][]
    const marked = {
      on: true,
      settings: { amount: 1 },
      spot: [pond],
      mark: [0.7, 0.1] as [number, number],
    }

    it('keep it after the spot, and read it back', () => {
      const text = formatImageEdits(applyEffects({ images: {} }, 'inn', { dust: marked }))
      expect(Object.keys(JSON.parse(text).images.inn.effects.dust)).toEqual([
        'on',
        'settings',
        'spot',
        'mark',
      ])
      const read = readImageEditsValue(JSON.parse(text), 'edits.json')
      expect(read.problems).toEqual([])
      expect(read.edits.images.inn?.effects?.dust).toEqual(marked)
    })

    it('drop only that image for a mark off the picture', () => {
      const read = readImageEditsValue(
        { images: { inn: { effects: { dust: { ...marked, mark: [1.2, 0.5] } } } } },
        'edits.json',
      )
      expect(read.edits.images).toEqual({})
      expect(read.problems[0]?.path).toStartWith('images.inn.effects.dust.mark')
    })

    it('go to the game with the spot, and never without one', () => {
      expect(effectsForGame({ dust: marked })).toEqual([
        { kind: 'dust', settings: { amount: 1 }, spot: [pond], mark: [0.7, 0.1] },
      ])
      const { spot: _gone, ...noSpot } = marked
      expect('mark' in effectsForGame({ dust: noSpot })[0]!).toBe(false)
      const { mark: _m, ...unmoved } = marked
      expect('mark' in effectsForGame({ dust: unmoved })[0]!).toBe(false)
    })
  })

  it('set or take away the manifest entry’s effects, keeping its other fields', () => {
    const entry: Record<string, unknown> = {
      file: 'inn.png',
      width: 320,
      height: 200,
      areas: { a: { x: 0 } },
    }
    const list = effectsForGame({ dust })
    expect(withEffects(entry, list)).toEqual({ ...entry, effects: list })
    const had: Record<string, unknown> = { ...entry, effects: list }
    expect(withEffects(had, [])).toEqual(entry)
  })
})

describe('an image’s saved slow zoom', () => {
  const zoom = { on: true, seconds: 24, percent: 5 }

  it('is written as on, seconds and percent and read back, out-of-range numbers included', () => {
    const edits = applyZoom({ images: {} }, 'inn', { percent: 12, seconds: 90, on: false })
    const text = formatImageEdits(edits)
    expect(JSON.parse(text).images.inn.zoom).toEqual({ on: false, seconds: 90, percent: 12 })
    expect(Object.keys(JSON.parse(text).images.inn.zoom)).toEqual(['on', 'seconds', 'percent'])
    const read = readImageEditsValue(JSON.parse(text), 'edits.json')
    expect(read.problems).toEqual([])
    expect(read.edits.images.inn?.zoom).toEqual({ on: false, seconds: 90, percent: 12 })
  })

  it('leaves the image’s other edits alone, and null takes the key away', () => {
    const own = { text: 'cosy', gameWas: 'low' }
    const edits = applyZoom({ images: { inn: own } }, 'inn', zoom)
    expect(edits.images.inn).toEqual({ ...own, zoom })
    expect(applyZoom(edits, 'inn', null).images).toEqual({ inn: own })
    expect(applyZoom(applyZoom({ images: {} }, 'inn', zoom), 'inn', null).images).toEqual({})
  })

  it('drops only that image when a value is not a number', () => {
    const read = readImageEditsValue(
      { images: { inn: { zoom: { on: true, seconds: 'slow', percent: 3 } } } },
      'edits.json',
    )
    expect(read.edits.images).toEqual({})
    expect(read.problems[0]?.path).toBe('images.inn.zoom.seconds')
  })

  it('goes to the game as seconds and percent, null when off, and nothing when none is saved', () => {
    expect(zoomForGame(zoom)).toEqual({ seconds: 24, percent: 5 })
    expect(zoomForGame({ ...zoom, on: false })).toBeNull()
    expect(zoomForGame(undefined)).toBeUndefined()
  })

  it('sets, nulls or removes the zoom key of an entry, keeping its other fields in order', () => {
    const entry = { file: 'a.png', width: 320, height: 200, extra: 1 }
    const set = withZoom(entry, { seconds: 24, percent: 5 })
    expect(Object.keys(set)).toEqual(['file', 'width', 'height', 'extra', 'zoom'])
    expect(withZoom(set, null) as object).toEqual({ ...entry, zoom: null })
    expect('zoom' in withZoom(set, undefined)).toBe(false)
  })
})

describe('a finished image', () => {
  const bread = { id: 'bread-taken', title: 'Bread taken', description: 'Remove the bread' }
  const lamp = { id: 'lamp-lit', title: 'Lamp lit', description: 'Light the lamp' }
  const door = { id: 'door', title: 'Door' }
  const full = { ...inn, patches: [bread, lamp], areas: [door] }
  const box = { x: 1, y: 1, width: 5, height: 5 }
  const rowOf = (over: InputOver = {}, image = full) =>
    summarizeImages(
      input({
        lists: [
          {
            id: 'act1',
            title: 'Act I',
            file: 'tts/act1/images.json',
            state: { status: 'ok', images: [image] },
            canRefresh: true,
          },
        ],
        ...over,
      }),
    ).images
  const made = () => ({
    [inn.id]: { ...summarizeImages(input()).images.acts[0]!.rows[0]!.madeFrom, take: 2 },
  })

  it('is incomplete, counting what is missing, until every patch is chosen and every area placed', () => {
    const images = rowOf({ chosen: made() })
    const row = images.acts[0]!.rows[0]!
    expect(row.status).toBe('incomplete')
    expect(row.missing).toEqual({ patches: 2, areas: 1 })
    expect(imagesDone(images.acts[0]!).done).toBe(0)
    expect(images.acts[0]!.chosen).toBe(0)
  })
  it('is chosen, and counts as done, when nothing is missing', () => {
    const images = rowOf({
      chosen: made(),
      patchChoices: { [inn.id]: { 'bread-taken': [2], 'lamp-lit': [2, 3] } },
      edits: { [inn.id]: { takeAreas: { 2: { door: box } } } },
    })
    const row = images.acts[0]!.rows[0]!
    expect(row.status).toBe('chosen')
    expect(row.missing).toEqual({ patches: 0, areas: 0 })
    expect(imagesDone(images.acts[0]!)).toMatchObject({ done: 1, total: 1 })
    expect(images.acts[0]!.chosen).toBe(1)
  })
  it('counts a patch chosen, or an area placed, only on another take as missing', () => {
    const row = rowOf({
      chosen: made(),
      patchChoices: { [inn.id]: { 'bread-taken': [1], 'lamp-lit': [2] } },
      edits: { [inn.id]: { takeAreas: { 1: { door: box } } } },
    }).acts[0]!.rows[0]!
    expect(row.missing).toEqual({ patches: 1, areas: 1 })
  })
  it('keeps out of date, with what is missing counted', () => {
    const row = rowOf({
      chosen: { [inn.id]: { ...made()[inn.id]!, words: 'other' } },
    }).acts[0]!.rows[0]!
    expect(row.status).toBe('out of date')
    expect(row.missing).toEqual({ patches: 2, areas: 1 })
  })
  it('counts every patch missing on a take from before takes were numbered', () => {
    const old = { [inn.id]: summarizeImages(input()).images.acts[0]!.rows[0]!.madeFrom }
    expect(rowOf({ chosen: old }).acts[0]!.rows[0]).toMatchObject({
      status: 'incomplete',
      missing: { patches: 2, areas: 1 },
    })
  })
  it('lists nothing missing before there is a main take, and an image with neither is finished at once', () => {
    expect(rowOf().acts[0]!.rows[0]).toMatchObject({
      status: 'none yet',
      missing: { patches: 0, areas: 0 },
    })
    expect(rowOf({ chosen: made() }, inn).acts[0]!.rows[0]!.status).toBe('chosen')
  })
})

describe('actImageReport', () => {
  const row = (
    id: string,
    status: ImageStatus,
    over: Partial<Parameters<typeof actImageReport>[0]['rows'][number]> = {},
  ) => ({
    id,
    title: id.toUpperCase(),
    status,
    reasons: [],
    chosen: { known: true, take: 1 } as Chosen,
    patches: [],
    areas: [],
    ...over,
  })
  const act = (rows: ReturnType<typeof row>[]) => ({
    id: 'act1',
    title: 'Act 1',
    state: 'ok' as const,
    rows,
  })

  it('gives each image its status, what it still lacks by id, and why it is out of date', () => {
    const report = actImageReport(
      act([
        row('done', 'chosen', {
          patches: [{ id: 'lamp', chosenOn: [1] }],
          areas: [{ id: 'sign', placed: true }],
        }),
        row('half', 'incomplete', {
          patches: [
            { id: 'lamp', chosenOn: [1] },
            { id: 'door', chosenOn: [2] },
          ],
          areas: [
            { id: 'sign', placed: false },
            { id: 'well', placed: true },
          ],
        }),
        row('old', 'out of date', { reasons: ['the style', 'the act style'] }),
        row('new', 'none yet', {
          chosen: { known: true, take: null },
          patches: [{ id: 'lamp', chosenOn: [] }],
        }),
      ]),
    )
    expect(report).toEqual({
      id: 'act1',
      title: 'Act 1',
      state: 'ok',
      images: [
        {
          id: 'done',
          title: 'DONE',
          status: 'chosen',
          missing: { patches: [], areas: [] },
          reasons: [],
        },
        {
          id: 'half',
          title: 'HALF',
          status: 'incomplete',
          missing: { patches: ['door'], areas: ['sign'] },
          reasons: [],
        },
        {
          id: 'old',
          title: 'OLD',
          status: 'out of date',
          missing: { patches: [], areas: [] },
          reasons: ['the style', 'the act style'],
        },
        {
          id: 'new',
          title: 'NEW',
          status: 'none yet',
          missing: { patches: [], areas: [] },
          reasons: [],
        },
      ],
    })
  })

  it('counts every patch as missing on a take from before takes were numbered', () => {
    const report = actImageReport(
      act([
        row('old', 'incomplete', {
          chosen: { known: true, take: null },
          patches: [{ id: 'lamp', chosenOn: [] }],
        }),
      ]),
    )
    expect(report.images[0]!.missing.patches).toEqual(['lamp'])
  })
})

describe('the effects to save, over what the edits keep', () => {
  const triangle = (y: number): [number, number][][] => [
    [
      [0.25, y],
      [0.5, y],
      [0.5, y + 0.1],
    ],
  ]
  const low = { width: 320, height: 120 }
  const tall = { width: 320, height: 200 }
  const embers = { on: true, settings: {} }
  const stored = { embers: { ...embers, spot: triangle(0.75), of: low } }
  const shown = { embers: { ...embers, spot: triangle(0.65), of: tall } }

  it('keeps a spot sent back as it was shown as it was saved', () => {
    const sent = { embers: { ...embers, on: false, spot: triangle(0.65), of: tall } }
    expect(effectsToSave(sent, shown, stored, tall, null)).toEqual({
      embers: { ...stored.embers, on: false },
    })
  })

  it('measures a changed spot on the size the page says, else on the listed one', () => {
    const save = (of?: { width: number; height: number }) =>
      effectsToSave(
        { embers: { ...embers, spot: triangle(0.2), ...(of && { of }) } },
        shown,
        stored,
        tall,
        null,
      ).embers!.of
    expect(save(low)).toEqual(low)
    expect(save()).toEqual(tall)
  })

  const rim = { x: 8, y: 5, width: 304, height: 190 }
  const rimmed = { x: 4, y: 3, width: 312, height: 194 }
  const drawnOn = (
    sent: { of?: { width: number; height: number }; cut?: typeof rim },
    now: typeof rim | null,
  ) => {
    const spot = { ...embers, spot: triangle(0.2), ...sent }
    return effectsToSave({ embers: spot }, shown, stored, tall, now).embers!.cut
  }

  it('keeps the cut a changed spot was drawn on, though the cut has changed since (as-wwyw)', () => {
    expect(drawnOn({ of: tall, cut: rim }, null)).toEqual(rim)
    expect(drawnOn({ of: tall, cut: rim }, rimmed)).toEqual(rim)
    // Its size with no cut: drawn on the whole picture.
    expect(drawnOn({ of: tall }, rim)).toBeUndefined()
  })

  it('takes a changed spot sent with no size as drawn on the picture as it is cut now', () => {
    expect(drawnOn({}, rim)).toEqual(rim)
    expect(drawnOn({ cut: rimmed }, rim)).toEqual(rimmed)
  })

  it('counts a spot shown with these fractions on another cut as changed (as-wwyw)', () => {
    const onRim = { embers: { ...shown.embers, cut: rim } }
    const save = (sent: { cut?: typeof rim }) =>
      effectsToSave(
        { embers: { ...embers, spot: triangle(0.65), of: tall, ...sent } },
        onRim,
        { embers: { ...stored.embers, cut: rim } },
        tall,
        rim,
      ).embers!
    expect(save({})).toEqual({ ...embers, spot: triangle(0.65), of: tall })
    expect(save({ cut: rim })).toEqual({ ...stored.embers, cut: rim })
  })

  it('keeps the size of a spot from a page not yet told of the new one', () => {
    const lost = { embers: { ...embers, lost: true as const } }
    expect(effectsToSave(stored, lost, stored, tall, null)).toEqual(stored)
    expect(effectsToSave(stored, shown, stored, tall, null)).toEqual(stored)
  })
})

describe('a list of no part (as-pann)', () => {
  const patch = { id: 'sign', title: 'Sign', description: 'a sign' }
  const art = { ...inn, id: 'steam-header', title: 'Store header' }
  const list = (images: GameImage[], id = 'steam', title = 'Steam') => ({
    id,
    title,
    file: `tts/${id}/images.json`,
    state: { status: 'ok' as const, images },
    canRefresh: true,
    ownList: true,
  })
  const act = () => input().lists[0]!

  it('comes after the acts as a page of its own', () => {
    const { images } = summarizeImages(input({ lists: [act(), list([art])] }))
    expect(images.acts.map((a) => [a.id, a.ownList ?? false, a.order])).toEqual([
      ['act1', false, ['silver-stag-inn']],
      ['steam', true, ['steam-header']],
    ])
    expect(images.style.acts.map((a) => a.id)).toEqual(['act1'])
  })

  it('says on its rows that they are of no act, for the words about them (as-agp5)', () => {
    const { acts } = summarizeImages(input({ lists: [act(), list([art])] })).images
    expect(acts.map((a) => a.rows.map((r) => r.ownList))).toEqual([[undefined], [true]])
  })

  it('adds the style as it is, never a part’s addition, and offers no tick box', () => {
    const odd = { ...style, parts: { ...style.parts, steam: 'never this' } }
    const row = summarizeImages(input({ style: odd, lists: [list([art])] })).images.acts[0]!
      .rows[0]!
    expect(row.prompt).toBe(
      'a low inn at dusk\nflat 16-colour pixel art\nKept out: text, modern things',
    )
    expect(row.actStyle).toBeNull()
    expect(row.sharedWith).toEqual([])
  })

  it('has no patches or named areas', () => {
    const rich = { ...art, patches: [patch], areas: [{ id: 'door', title: 'Door' }] }
    const row = summarizeImages(input({ lists: [list([rich])] })).images.acts[0]!.rows[0]!
    expect([row.patches, row.areas]).toEqual([[], []])
  })

  it('calls an image an act also lists a clash on both pages, even when they agree', () => {
    const { images, problems } = summarizeImages(input({ lists: [act(), list([inn])] }))
    for (const page of images.acts) {
      expect(page.rows).toEqual([])
      expect(page.order).toEqual(['silver-stag-inn'])
      expect(page.conflicts).toEqual([
        {
          id: 'silver-stag-inn',
          title: 'The Silver Stag Inn',
          apart: true,
          differs: [],
          acts: [
            { id: 'act1', title: 'Act I' },
            { id: 'steam', title: 'Steam', ownList: true },
          ],
        },
      ])
    }
    expect(problems.map((p) => [p.file, p.path])).toEqual([
      ['tts/act1/images.json', '[0].id'],
      ['tts/steam/images.json', '[0].id'],
    ])
    expect(problems[0]!.message).toBe(
      'the image "silver-stag-inn" is also in tts/steam/images.json: an image belongs to an act or to a list of its own, not both',
    )
  })

  it('names the list, not another act, in the problem of each act that holds it', () => {
    const acts = [act(), { ...act(), id: 'act2', file: 'tts/act2/images.json' }]
    const two = [...acts, list([inn])]
    const { problems } = summarizeImages(input({ lists: two }))
    expect(problems.map((p) => [p.file, /also in (\S+):/.exec(p.message)![1]])).toEqual([
      ['tts/act1/images.json', 'tts/steam/images.json'],
      ['tts/act2/images.json', 'tts/steam/images.json'],
      ['tts/steam/images.json', 'tts/act1/images.json'],
    ])
  })

  it('calls an image two such lists hold a clash too', () => {
    const lists = [list([art]), list([art], 'itch', 'itch.io')]
    const { images } = summarizeImages(input({ lists }))
    expect(images.acts.map((a) => a.conflicts.map((c) => c.apart))).toEqual([[true], [true]])
  })
})

describe('the name of the picture the game gets (as-lnbi)', () => {
  const row = (file?: string) => ({
    id: 'icon',
    gameFile: file === undefined ? null : { file, exists: false },
  })

  it('is <id>.jpg when the game names the picture with a JPEG name, in any case', () => {
    for (const file of ['steam/icon.jpg', 'steam/icon.jpeg', 'ICON.JPG', 'a/Icon.JpEg']) {
      expect(isJpegPicture(row(file))).toBe(true)
      expect(gameClipName(row(file))).toBe('icon.jpg')
    }
  })

  it('goes by the file a list’s picture is saved as, over the game’s own', () => {
    const saved = (place: string, own: string) => ({
      id: 'icon',
      gameFile: { file: own, exists: false },
      place: { file: place } as ImageRow['place'],
    })
    expect(isJpegPicture(saved('steam/icon.jpg', 'a/icon.png'))).toBe(true)
    expect(isJpegPicture(saved('steam/icon.png', 'a/icon.jpg'))).toBe(false)
  })

  it('is <id>.png for every other picture', () => {
    for (const file of [undefined, 'a/inn.png', 'a/inn.webp', 'a/inn.gif', 'a/jpg.png']) {
      expect(isJpegPicture(row(file))).toBe(false)
      expect(gameClipName(row(file))).toBe('icon.png')
    }
  })
})

describe('where a list’s pictures are saved (as-rr9a)', () => {
  const art = {
    ...inn,
    id: 'steam-header',
    title: 'Store header',
    saveTo: 'steam/store/header.png',
  }
  const small = {
    ...art,
    id: 'steam-small',
    title: 'Search picture',
    saveTo: 'steam/art/small.png',
  }
  const lists = (images: GameImage[]) => [
    input().lists[0]!,
    {
      id: 'steam',
      title: 'Steam',
      file: 'tts/steam/images.json',
      state: { status: 'ok' as const, images },
      canRefresh: true,
      ownList: true,
    },
  ]
  const places = { clips: 'web/images', manifest: 'web/images/manifest.json', listed: [], disk: {} }
  const chosen = {
    'steam-header': {
      ...madeFromNow(art.description, art, null),
      take: 1,
      saved: { file: 'steam/header.png', sha: 'a' },
    },
  }

  it('says where each goes and what folder they share, and nothing for an act’s', () => {
    const { images } = summarizeImages(input({ lists: lists([art, small]), places }))
    const [act, steam] = images.acts
    expect(steam!.rows[0]!.place).toMatchObject({ file: 'steam/store/header.png', saved: null })
    expect(steam!.folder).toBe('steam')
    expect(steam!.placeLines).toEqual([])
    expect(act!.rows[0]!.place).toBeUndefined()
    expect(act!.folder).toBeUndefined()
  })

  it('keeps the old place of a chosen picture the game has moved', () => {
    const { images } = summarizeImages(
      input({
        lists: lists([art]),
        chosen,
        places: { ...places, disk: { 'steam/header.png': { sha: 'a', picture: true } } },
      }),
    )
    expect(images.acts[1]!.rows[0]!.place).toMatchObject({
      saved: 'steam/header.png',
      old: true,
      gone: false,
    })
  })

  it('places a picture chosen with no record with the game’s pictures, if the manifest has it', () => {
    const { saved: _, ...plain } = chosen['steam-header']
    const view = (listed: string[]) =>
      summarizeImages(
        input({
          lists: lists([art]),
          chosen: { 'steam-header': plain },
          places: { ...places, listed },
        }),
      ).images.acts[1]!.rows[0]!.place
    expect(view(['steam-header'])!.saved).toBe('web/images/steam-header.png')
    expect(view([])!.saved).toBeNull()
  })

  it('gives each problem its line on the list’s page and on the picture', () => {
    const { images } = summarizeImages(
      input({ lists: lists([art, { ...small, saveTo: art.saveTo }]), places }),
    )
    const steam = images.acts[1]!
    expect(steam.placeLines).toHaveLength(1)
    expect(steam.rows[0]!.place!.problem).toBe(steam.placeLines![0]!)
    expect(steam.folder).toBeUndefined()
  })
})

describe('the lock’s record of a saved file (as-rr9a)', () => {
  it('is written and read back', () => {
    const entry = {
      ...madeFromNow('a low inn', inn, null),
      take: 2,
      saved: { file: 'steam/inn.png', sha: 'abc' },
    }
    const read = ImageLockSchema.parse(JSON.parse(formatImageLock({ inn: entry })))
    expect(read.inn!.saved).toEqual(entry.saved)
  })
})
