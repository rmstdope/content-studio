import { z } from 'zod'
import { LOCAL_MODELS } from './localModels'

/**
 * What the check found on a take: lettering (its text when the model could read it, else `true`),
 * a frame or border, a page fold, and the things the description names that are not in the picture.
 * A kind with nothing found is left out.
 */
export const FindingSchema = z.object({
  lettering: z.union([z.string().min(1), z.literal(true)]).optional(),
  frame: z.literal(true).optional(),
  fold: z.literal(true).optional(),
  missing: z.array(z.string().min(1)).min(1).optional(),
})

/** What the check found on a take. */
export type Finding = z.infer<typeof FindingSchema>

/** One find, as a page lists it. */
export type Find =
  | { kind: 'lettering'; text: string | null }
  | { kind: 'frame' }
  | { kind: 'fold' }
  | { kind: 'missing'; things: string[] }

/** A take's check as its view says it. */
export type CheckView =
  | { state: 'waiting' }
  | { state: 'checking' }
  /** Not looked at, and it can't be until the NVIDIA card is found (a Linux PC). */
  | { state: 'no-card' }
  | { state: 'failed'; message: string }
  | { state: 'found'; finds: Find[]; waved: boolean }

/** The checking model: Qwen2.5-VL-7B-Instruct, 4-bit for MLX (Apache-2.0, 5.6 GB on disk). */
export const CHECKER_REPO = LOCAL_MODELS.checker.repo

/** The command that downloads the checking model, once. */
export const CHECKER_DOWNLOAD = `uvx --from huggingface_hub hf download ${CHECKER_REPO}`

/** The same model for a Linux PC with an NVIDIA card: 4-bit for bitsandbytes (Apache-2.0). */
export const PC_CHECKER_REPO = LOCAL_MODELS.checkerCuda.repo

/** The command that downloads it, once. */
export const PC_CHECKER_DOWNLOAD = `uvx --from huggingface_hub hf download ${PC_CHECKER_REPO}`

/** About what that downloads (6.9 GB). */
export const PC_CHECKER_GIGABYTES = 7

/** Why a check failed when the NVIDIA card ran out of memory (`checkFailedLine` ends it). */
export const PC_CHECK_OUT_OF_MEMORY =
  'the NVIDIA card ran out of memory. Close other programs that use it, then check again'

/** The amber line in Make takes while the checking model is not on this computer. */
export const CHECKER_MISSING_LINE =
  'Takes aren’t checked for lettering, frames and missing things: the checking model isn’t on this computer. Setup says how to download it.'

/**
 * The first question the checking model is asked about a take made from `words`. Its lettering
 * answer is not used (`withLettering`), but the key stays: rewording this question moves what the
 * model answers for the other three (docs/architecture.md §8.13).
 */
export function checkPrompt(words: string): string {
  return [
    'Look at this picture. It was painted from this description:',
    `"""${words.trim()}"""`,
    'Answer with one JSON object and nothing else, with these keys:',
    '"lettering": the text written anywhere in the picture (signs, labels, captions) as a string, true if there is writing you cannot read, otherwise false;',
    '"frame": true if the picture has a frame or a border round it, otherwise false;',
    '"fold": true if the picture looks like an open book or has a fold or seam down the middle, otherwise false;',
    '"missing": a list of the things the description names that you cannot see in the picture, each as the description names it, or an empty list.',
  ].join('\n')
}

/**
 * The second question, about writing alone: asked beside `checkPrompt`'s lettering, the model
 * passes over writing that spells nothing (as-krnn, measured in docs/architecture.md §8.13).
 */
export function letteringPrompt(words: string): string {
  return [
    'Look at this picture. It was painted from this description:',
    `"""${words.trim()}"""`,
    'Answer with one JSON object and nothing else, with this key:',
    '"lettering": the text written anywhere in the picture (signs, labels, carvings, book spines) as a string; if it spells no real words, or is only marks that look like writing, answer true; false only if there is no writing of any kind.',
  ].join('\n')
}

/**
 * `finding` with its lettering replaced by what the look at the writing alone found. When the first
 * answer was cut off (`cut`), the lettering read before the cut stays if the second look sees none:
 * it is all that answer said.
 */
export function withLettering(finding: Finding, writing: Finding, cut = false): Finding {
  const { lettering: first, ...rest } = finding
  const lettering = writing.lettering ?? (cut ? first : undefined)
  return lettering ? { ...rest, lettering } : rest
}

/**
 * The question asked about one thing the first answer called missing. Asked for everything at once,
 * the model names things that are plainly in the picture; asked about one, it sees them.
 */
export function thingPrompt(thing: string): string {
  return `Can you see ${thing} in this picture? Answer with one word, yes or no.`
}

/** Whether the answer to `thingPrompt` is a yes; anything else leaves the thing missing. */
export function seesThing(answer: string): boolean {
  return /^\W*yes\b/i.test(answer)
}

/** A JSON string's body, the closing quote left out: it may be where the answer was cut off. */
const STRING_BODY = String.raw`(?:[^"\\]|\\.)*`

/** Whether the answer stops before its object closed; a brace inside a string closes nothing. */
export function isCutOff(answer: string): boolean {
  const bare = answer.replace(new RegExp(`"${STRING_BODY}("|\\\\?$)`, 'g'), '')
  return bare.split('{').length > bare.split('}').length
}

/** The text of a string's body, its line breaks and runs of space as one space. */
function textOf(body: string): string {
  // A \u escape the answer was cut off inside of is not one.
  const flat = body.replace(/\\u[0-9a-fA-F]{0,3}$/, '').replace(/[\x00-\x1f]+/g, ' ')
  let text = flat
  try {
    text = String(JSON.parse(`"${flat}"`))
  } catch {
    // An escape JSON does not have: the words are kept as the model wrote them.
  }
  return text.replace(/\s+/g, ' ').trim()
}

/**
 * The lettering of an answer cut off before its object closed (the model reads a sign, then fills
 * the rest of its answer with line breaks), as the object it would have been; null when the answer
 * is not cut off or no lettering was read before the cut.
 */
function cutOffLettering(answer: string): { lettering: unknown } | null {
  if (!isCutOff(answer)) return null
  const value = /\{\s*"lettering"\s*:\s*/.exec(answer)
  if (!value) return null
  const rest = answer.slice(value.index + value[0].length)
  if (rest.startsWith('true')) return { lettering: true }
  const string = new RegExp(`^"(${STRING_BODY})`).exec(rest)
  if (string) return { lettering: textOf(string[1]!) }
  const list = new RegExp(String.raw`^\[(?:\s*(?:"${STRING_BODY}"?|true|false|null)\s*,?)*`).exec(
    rest,
  )
  if (!list) return null
  const entries = [...list[0].matchAll(new RegExp(`"(${STRING_BODY})"?|true`, 'g'))]
  return { lettering: entries.map((e) => (e[1] === undefined ? true : textOf(e[1]))) }
}

/** The answer's JSON object or, for one cut off, what was read of its lettering (`cut`). */
function objectOf(answer: string): { raw: unknown; cut: boolean } | null {
  const start = answer.indexOf('{')
  const end = answer.lastIndexOf('}')
  if (start >= 0 && end > start) {
    try {
      return { raw: JSON.parse(answer.slice(start, end + 1)), cut: false }
    } catch {
      // Cut off after a brace in the lettering, or no JSON at all.
    }
  }
  const raw = cutOffLettering(answer)
  return raw && { raw, cut: true }
}

/**
 * The finding in the model's answer, or null when there is no readable JSON object in it. Each key
 * is read on its own: one in a shape that cannot be read is left out and the others stand. Null
 * too when, of the keys the caller `uses`, one could not be read and none could; a key the answer
 * leaves out is not unreadable. An answer cut off before its object closed still gives the
 * lettering read before the cut.
 */
export function parseFinding(
  answer: string,
  uses: readonly (keyof Finding)[] = ['lettering', 'frame', 'fold', 'missing'],
): Finding | null {
  const object = objectOf(answer)
  if (!object) return null
  const { raw, cut } = object
  // A model sometimes answers a yes or no as the word in quotes.
  const wordToBool = (v: unknown) =>
    typeof v === 'string' && /^(true|false)$/i.test(v.trim()) ? /^true$/i.test(v.trim()) : v
  const yesNo = z.preprocess(wordToBool, z.boolean().nullable())
  // Writing in several places comes as a list: each entry is read as a lone answer would be, and
  // words that mean none are dropped only when nothing else is there (a sign may well say "No").
  const isNone = (v: string) => /^(none|no|null|n\/a)?\.?$/i.test(v.trim())
  const listToAnswer = (v: unknown) => {
    if (!Array.isArray(v)) return v
    const entries = v.map(wordToBool)
    if (!entries.every((e) => typeof e === 'string' || typeof e === 'boolean' || e === null))
      return v
    const words = entries
      .filter((e) => typeof e === 'string')
      .map((w) => w.trim())
      .filter(Boolean)
    if (words.some((w) => !isNone(w))) return words.join(', ')
    return entries.includes(true)
  }
  const unread = new Set<keyof Finding>()
  const key = <S extends z.ZodType>(name: keyof Finding, schema: S) =>
    schema.optional().catch(() => {
      unread.add(name)
      return undefined
    })
  const read = z
    .object({
      lettering: key(
        'lettering',
        z.preprocess(
          (v) => listToAnswer(wordToBool(v)),
          z.union([z.string(), z.boolean(), z.null()]),
        ),
      ),
      frame: key('frame', yesNo),
      fold: key('fold', yesNo),
      missing: key('missing', z.array(z.string()).nullable()),
    })
    .safeParse(raw)
  if (!read.success) return null
  // Nothing read of an answer that said something is not a take with nothing found.
  if (uses.some((k) => unread.has(k)) && uses.every((k) => read.data[k] === undefined)) return null
  const { lettering, frame, fold, missing } = read.data
  const text = typeof lettering !== 'string' ? lettering : isNone(lettering) ? '' : lettering.trim()
  const things = (missing ?? []).map((m) => m.trim()).filter(Boolean)
  // Cut off before any lettering was read, the answer says nothing.
  if (cut && !text) return null
  return {
    ...(text ? { lettering: text } : {}),
    ...(frame ? { frame: true as const } : {}),
    ...(fold ? { fold: true as const } : {}),
    ...(things.length ? { missing: things } : {}),
  }
}

/**
 * The finds of a finding, in the order a page lists them: lettering, frame, fold, missing. A frame
 * is left out when the game's version has its worn edges cut off (`cut`): the check looked at the
 * model's own picture, and cannot say whether the frame was more than the rim that is cut.
 */
export function findsOf(finding: Finding, cut = false): Find[] {
  return [
    ...(finding.lettering
      ? [
          {
            kind: 'lettering' as const,
            text: finding.lettering === true ? null : finding.lettering,
          },
        ]
      : []),
    ...(finding.frame && !cut ? [{ kind: 'frame' as const }] : []),
    ...(finding.fold ? [{ kind: 'fold' as const }] : []),
    ...(finding.missing?.length ? [{ kind: 'missing' as const, things: finding.missing }] : []),
  ]
}

/** The chip on the small take for a find. */
export function chipOf(find: Find): string {
  return find.kind === 'missing' ? `missing ${find.things.length}` : find.kind
}

/** Things joined with commas and "and": "the egg, the feather and the rafter". */
export function joinThings(things: readonly string[]): string {
  return things.length < 2
    ? (things[0] ?? '')
    : `${things.slice(0, -1).join(', ')} and ${things[things.length - 1]}`
}

/** The line of the note under the picture for a find. */
export function findLine(find: Find): string {
  switch (find.kind) {
    case 'lettering':
      return find.text === null ? 'Lettering on the picture.' : `Lettering: “${find.text}”.`
    case 'frame':
      return 'A frame or border round the picture.'
    case 'fold':
      return 'A fold down the middle, like an open book.'
    case 'missing':
      return `Missing from the description: ${joinThings(find.things)}.`
  }
}

/** The red sentence for a check that failed for `reason`. */
export function checkFailedLine(reason: string): string {
  return `This take couldn’t be checked: ${reason.trim().replace(/\.+$/, '')}.`
}
