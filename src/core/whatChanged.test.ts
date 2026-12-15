import { describe, expect, it } from 'bun:test'
import {
  changedAdviceText,
  changedPieces,
  lengthRefusal,
  listPieces,
  piecesText,
  rowPieces,
  wordsText,
  type Change,
  type Piece,
} from './whatChanged'

/** The text with each marked piece between asterisks. */
const marked = (pieces: Piece[]) => pieces.map((p) => (p.mark ? `*${p.text}*` : p.text)).join('')

const size: Change = { name: 'the size', was: '1280×720', now: '1920×1080' }
const words = (was: string | null, now: string): Change => ({
  name: 'the words',
  was,
  now,
  wording: true,
})

describe('a changed value', () => {
  it('reads name, old → new', () => {
    expect(piecesText(listPieces([size]))).toBe('the size, 1280×720 → 1920×1080')
  })

  it('says not known when the old value was never kept', () => {
    expect(piecesText(listPieces([{ name: 'the tempo', was: null, now: '84 BPM' }]))).toBe(
      'the tempo, not known → 84 BPM',
    )
  })
})

describe('several changes', () => {
  const tempo: Change = { name: 'the tempo', was: '72', now: '84 BPM' }
  const key: Change = { name: 'the key', was: 'D minor', now: 'F major' }

  it('joins them as "a, b, and c" since each holds a comma', () => {
    expect(piecesText(listPieces([size, tempo, key]))).toBe(
      'the size, 1280×720 → 1920×1080, the tempo, 72 → 84 BPM, and the key, D minor → F major',
    )
    expect(piecesText(listPieces([size, tempo]))).toBe(
      'the size, 1280×720 → 1920×1080, and the tempo, 72 → 84 BPM',
    )
  })

  it('joins plain notes as "a and b", and a note after a value with ", and"', () => {
    expect(piecesText(listPieces([{ note: 'gulls added' }, { note: 'rain left out' }]))).toBe(
      'gulls added and rain left out',
    )
    expect(piecesText(listPieces([size, { note: 'gulls left out' }]))).toBe(
      'the size, 1280×720 → 1920×1080, and gulls left out',
    )
  })

  it('separates them with semicolons on a row', () => {
    expect(piecesText(rowPieces([size, key]))).toBe(
      'the size, 1280×720 → 1920×1080; the key, D minor → F major',
    )
  })

  it('names each changed setting under "the settings"', () => {
    const settings: Change = {
      name: 'the settings',
      parts: [
        { name: 'speed', was: '1.0', now: '1.1' },
        { name: 'stability', was: '0.5', now: '0.6' },
      ],
    }
    expect(piecesText(rowPieces([settings]))).toBe(
      'the settings, speed 1.0 → 1.1, stability 0.5 → 0.6',
    )
  })
})

describe('a changed wording', () => {
  it('shows a short wording whole with the changed words marked', () => {
    expect(marked(listPieces([words('Back to the boat!', 'Back to the boats!')]))).toBe(
      'the words, “Back to the *boat*!” → “Back to the *boats*!”',
    )
  })

  it('marks a run of changed words as one', () => {
    expect(marked(listPieces([words('weary', 'whispered, tense')]))).toBe(
      'the words, “*weary*” → “*whispered, tense*”',
    )
  })

  it('cuts a long wording to four words either side of the first change', () => {
    const was =
      'A wide view of a calm harbour at dawn, gulls over the masts, boats tied up along the quay.'
    const now = was.replace('calm', 'stormy')
    expect(marked(listPieces([words(was, now)]))).toBe(
      'the words, “…wide view of a *calm* harbour at dawn, gulls…” → “…wide view of a *stormy* harbour at dawn, gulls…”',
    )
  })

  it('adds "and more" when another change lies further on', () => {
    const was =
      'A wide view of a calm harbour at dawn, gulls over the masts, boats tied up along the quay.'
    const now = was.replace('calm', 'stormy').replace('quay', 'pier')
    expect(piecesText(listPieces([words(was, now)]))).toEndWith('harbour at dawn, gulls…” and more')
  })

  it('cuts both sides at the same place when words were only added', () => {
    const was = 'one two three four five six seven eight nine ten eleven twelve thirteen'
    const now = 'one two three four five six EXTRA seven eight nine ten eleven twelve thirteen'
    expect(marked(listPieces([words(was, now)]))).toBe(
      'the words, “…three four five six seven eight nine ten…” → “…three four five six *EXTRA* seven eight nine ten…”',
    )
  })

  it('cuts a rewritten stretch that is itself long', () => {
    const was = Array.from({ length: 30 }, (_, i) => `a${i}`).join(' ')
    const now = Array.from({ length: 30 }, (_, i) => `b${i}`).join(' ')
    expect(piecesText(listPieces([words(was, now)]))).toContain('a11…” → “b0')
  })

  it('shows the new wording unmarked when the old one is not known', () => {
    expect(marked(listPieces([words(null, 'Mind the nets, they’re still drying.')]))).toBe(
      'the words, not known → “Mind the nets, they’re still drying.”',
    )
  })

  it('says none for a wording that is not there', () => {
    expect(piecesText(listPieces([words('', 'rain on the roof')]))).toBe(
      'the words, none → “rain on the roof”',
    )
  })

  it('keeps one line', () => {
    expect(wordsText('a\n b')).toBe('a b')
  })
})

describe('the box saying what changed since a take was chosen', () => {
  it('opens with the changes, worded as a sentence', () => {
    expect(piecesText(changedPieces([size]))).toBe(
      'Changed since its take was chosen: the size, 1280×720 → 1920×1080.',
    )
  })

  it('says what the game plays meanwhile, and offers Accept only when it can be', () => {
    expect(changedAdviceText('brief', true)).toBe(
      'The game plays the chosen take until you choose another. Make more takes to hear the new brief, or Accept to count the chosen take as up to date.',
    )
    expect(changedAdviceText('length', false)).toBe(
      'The game plays the chosen take until you choose another. Make more takes to hear the new length. A changed length needs a new take.',
    )
  })

  it('refuses a changed length naming what has it, the old and the new', () => {
    const show = (s: number) => `${s} s`
    expect(lengthRefusal('track', 60, 90, show)).toBe(
      'A changed length cannot be accepted: the take was made 60 s long and the track is now 90 s. It needs a new take.',
    )
    expect(lengthRefusal('effect', 1, 2, show)).toContain('the effect is now 2 s')
  })
})
