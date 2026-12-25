/**
 * What an out-of-date notice says changed: each change's name with its old and new value, as pieces
 * of text with the words that differ marked. No Node built-ins: the page uses it too.
 */

/** A piece of a sentence; a marked one is a word that differs, which the page highlights. */
export interface Piece {
  text: string
  mark?: boolean
}

/**
 * One thing that changed since a take or clip was made. `was` is null when the studio never kept
 * the old value. A `wording` is quoted and shortened around what differs; `parts` are the settings
 * that changed, each with its own values; a `note` is said as it is ("gulls left out").
 */
export type Change =
  | { name: string; was: string | null; now: string; wording?: boolean }
  | { name: string; parts: { name: string; was: string; now: string }[] }
  | { note: string }

/** The longest wording shown whole, in words; also the longest changed stretch shown. */
const WHOLE = 12

/** The words kept either side of the first change in a longer wording. */
const AROUND = 4

/** A wording as it is compared and shown: on one line, single spaces. */
export function wordsText(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

interface Token {
  text: string
  /** The space-separated word it belongs to. */
  word: number
}

const TOKEN = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*|[^\s\p{L}\p{N}]/gu

function tokens(words: string[]): Token[] {
  return words.flatMap((w, word) => (w.match(TOKEN) ?? []).map((text) => ({ text, word })))
}

/** A stretch that differs: tokens `a0..a1` of the old wording for `b0..b1` of the new. */
interface Hunk {
  a0: number
  a1: number
  b0: number
  b1: number
}

/** The stretches that differ, by the longest run of tokens the two share. */
function hunks(a: Token[], b: Token[]): Hunk[] {
  const common = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0))
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      common[i]![j] =
        a[i]!.text === b[j]!.text
          ? common[i + 1]![j + 1]! + 1
          : Math.max(common[i + 1]![j]!, common[i]![j + 1]!)
    }
  }
  const found: Hunk[] = []
  let i = 0
  let j = 0
  let open: Hunk | null = null
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i]!.text === b[j]!.text) {
      open = null
      i++
      j++
      continue
    }
    if (!open) found.push((open = { a0: i, a1: i, b0: j, b1: j }))
    if (j >= b.length || (i < a.length && common[i + 1]![j]! >= common[i]![j + 1]!)) open.a1 = ++i
    else open.b1 = ++j
  }
  return found
}

/** The words a stretch of tokens covers, `from` up to `to`; empty at its place when it has none. */
function wordRange(all: Token[], words: number, t0: number, t1: number): [number, number] {
  if (t0 < t1) return [all[t0]!.word, all[t1 - 1]!.word + 1]
  const at = all[t0]?.word ?? words
  return [at, at]
}

/** One side of a changed wording, quoted: the words `from` up to `to`, with "…" where it is cut. */
function quoted(
  words: string[],
  all: Token[],
  changed: Set<number>,
  from: number,
  to: number,
): Piece[] {
  const pieces: Piece[] = []
  const add = (text: string, mark: boolean) => {
    if (!text) return
    const last = pieces.at(-1)
    if (last && !!last.mark === mark) last.text += text
    else pieces.push(mark ? { text, mark } : { text })
  }
  add(`“${from > 0 ? '…' : ''}`, false)
  let at = 0
  let before = false
  for (let word = 0; word < words.length; word++) {
    const own = words[word]!
    let offset = 0
    while (at < all.length && all[at]!.word === word) {
      const token = all[at]!
      const start = own.indexOf(token.text, offset)
      const mark = changed.has(at)
      if (word >= from && word < to) {
        if (offset === 0 && word > from) add(' ', before && mark)
        add(own.slice(offset, start), false)
        add(token.text, mark)
      }
      offset = start + token.text.length
      before = mark
      at++
    }
  }
  add(`${to < words.length ? '…' : ''}”`, false)
  return pieces
}

/** The old and new wording, shortened around the first change, and whether a change lies beyond. */
function wordingPieces(was: string | null, now: string): Piece[] {
  const a = wordsText(was ?? '')
    .split(' ')
    .filter(Boolean)
  const b = wordsText(now).split(' ').filter(Boolean)
  if (was === null) {
    const cut = b.length > WHOLE ? `${b.slice(0, WHOLE).join(' ')}…` : b.join(' ')
    return [{ text: `not known → ${b.length ? `“${cut}”` : 'none'}` }]
  }
  const ta = tokens(a)
  const tb = tokens(b)
  const found = hunks(ta, tb)
  const changedA = new Set<number>()
  const changedB = new Set<number>()
  for (const h of found) {
    for (let i = h.a0; i < h.a1; i++) changedA.add(i)
    for (let j = h.b0; j < h.b1; j++) changedB.add(j)
  }
  const first = found[0] ?? { a0: 0, a1: 0, b0: 0, b1: 0 }
  let more = false
  const side = (
    words: string[],
    all: Token[],
    changed: Set<number>,
    range: (h: Hunk) => [number, number],
  ): Piece[] => {
    if (!words.length) return [{ text: 'none' }]
    if (words.length <= WHOLE) return quoted(words, all, changed, 0, words.length)
    const [start, end] = range(first)
    const long = end - start > WHOLE
    const from = Math.max(0, start - AROUND)
    const to = long ? start + WHOLE : Math.min(words.length, end + AROUND)
    if (found.slice(1).some((h) => range(h)[0] >= to)) more = true
    return quoted(words, all, changed, from, to)
  }
  const old = side(a, ta, changedA, (h) => wordRange(ta, a.length, h.a0, h.a1))
  const next = side(b, tb, changedB, (h) => wordRange(tb, b.length, h.b0, h.b1))
  return [...old, { text: ' → ' }, ...next, ...(more ? [{ text: ' and more' }] : [])]
}

/** One change as a part of a sentence: "the size, 1280×720 → 1920×1080". */
export function changePieces(change: Change): Piece[] {
  if ('note' in change) return [{ text: change.note }]
  if ('parts' in change) {
    const parts = change.parts.map((p) => `${p.name} ${p.was} → ${p.now}`)
    return [{ text: `${change.name}, ${parts.join(', ')}` }]
  }
  if (change.wording) {
    return [{ text: `${change.name}, ` }, ...wordingPieces(change.was, change.now)]
  }
  return [{ text: `${change.name}, ${change.was ?? 'not known'} → ${change.now}` }]
}

/** The changes joined inside a sentence: "a, and b" where one holds a comma, else "a and b". */
export function listPieces(changes: Change[]): Piece[] {
  const commas = changes.some((c) => !('note' in c))
  return changes.flatMap((change, i) => {
    const before = i === 0 ? '' : i < changes.length - 1 ? ', ' : commas ? ', and ' : ' and '
    return [...(before ? [{ text: before }] : []), ...changePieces(change)]
  })
}

/** The changes as a line's row lists them: separated by semicolons. */
export function rowPieces(changes: Change[]): Piece[] {
  return changes.flatMap((change, i) => [...(i ? [{ text: '; ' }] : []), ...changePieces(change)])
}

/** The pieces as plain text, for a tip, an answer or a message. */
export function piecesText(pieces: Piece[]): string {
  return pieces.map((p) => p.text).join('')
}

/**
 * A changed length, old and new, as `show` words each; the seconds as declared when rounding would
 * word both the same.
 */
export function lengthsText(
  was: number,
  now: number,
  show: (seconds: number) => string,
): { was: string; now: string } {
  const [a, b] = [show(was), show(now)]
  return a === b ? { was: `${was} s`, now: `${now} s` } : { was: a, now: b }
}

/** Why a take of a line that has changed since cannot be used: what changed, when that is known. */
export function takeStaleText(changes: Change[] | null | undefined): string {
  const what = changes?.length
    ? `: ${piecesText(listPieces(changes))}.`
    : '; what changed is not known.'
  return `This take was made before the line changed${what} Take it again to use a take.`
}

/** The first line of the box saying what changed since a take was chosen. */
export function changedPieces(changes: Change[]): Piece[] {
  return [{ text: 'Changed since its take was chosen: ' }, ...listPieces(changes), { text: '.' }]
}

/**
 * The advice of that box: what the game plays meanwhile, and what to do. `heard` is what the new
 * takes will have changed ("brief and tempo"), null when something was only taken away;
 * `acceptable` whether Accept is offered.
 */
export function changedAdviceText(heard: string | null, acceptable: boolean): string {
  const then = acceptable
    ? ', or Accept to count the chosen take as up to date.'
    : '. A changed length needs a new take.'
  return `The game plays the chosen take until you choose another. Make more takes to hear ${heard === null ? 'it without' : `the new ${heard}`}${then}`
}

/**
 * Why a changed length cannot be accepted, with the old and the new length, worded by `show`; `noun`
 * is what has the length ("track", "effect").
 */
export function lengthRefusal(
  noun: string,
  was: number,
  now: number,
  show: (seconds: number) => string,
): string {
  const text = lengthsText(was, now, show)
  return `A changed length cannot be accepted: the take was made ${text.was} long and the ${noun} is now ${text.now}. It needs a new take.`
}
