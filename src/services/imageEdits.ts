import { rm } from 'node:fs/promises'
import { dirname } from 'node:path'
import { resolveInRoot } from '../core/paths'
import { areaSpace } from '../core/areaSpace'
import type { LookSize } from '../core/imageLook'
import {
  adoptAreas,
  rebaseSpots,
  applyActStyleChange,
  applyActStylePick,
  applyAreaBox,
  applyEffects,
  applyPatchLike,
  effectsToSave,
  applyZoom,
  type SavedZoom,
  type SavedEffects,
  checkAreaBox,
  type AreaBox,
  type BoxPicture,
  applyPatchWordsChange,
  applyStyleChange,
  carryAreas,
  applyWordsChange,
  formatImageEdits,
  resolveCompare,
  resolvePatchCompare,
  type ImageEdits,
  type StyleField,
} from '../core/images'
import { IMAGES_EDITS_FILE, type Problem, type Project } from '../core/project'
import { writeOrRefuse, refusalProblems } from './files'
import { syncImageEntries } from './imageAreas'
import { readImageBoard, readImageEdits, readImages, takeSizeOf } from './imageLists'
import { createSerial } from './serial'
import { openProject, type ProjectFailure } from './workspace'

/** What saving a change to the images edits answered; null for an image the game does not list, or a style that is not there. */
export type ImageEditResult =
  | { ok: true }
  /** `unread`: the problems are of reading the edits, so nothing was tried written. */
  | { ok: false; problems: Problem[]; unread?: true }
  | ProjectFailure
  | null

/** One change at a time per project: each reads the edits the one before wrote. */
const serial = createSerial()

/** The Images pages as `readImages` gives them. */
type Summary = NonNullable<Awaited<ReturnType<typeof readImages>>>

/**
 * Runs `change` over the images edits and writes them back (the game's files are never written).
 * `find` gives what the change is about from the pages (an image's game words, the style); null
 * from it, or from `change` (it is gone since), answers null. `change` may answer problems
 * instead of edits, and nothing is written. `after` runs once the edits are written and may
 * answer problems: the edits are then written back as they were.
 */
function edit<T>(
  projectFile: string,
  find: (summary: Summary) => T | null,
  change: (edits: ImageEdits, found: T) => ImageEdits | Problem[] | null,
  after?: (project: Project) => Promise<Problem[]>,
): Promise<ImageEditResult> {
  return serial.run(projectFile, async () => {
    const opened = await openProject(projectFile)
    if (!opened.ok) return opened
    const { project } = opened
    const root = dirname(projectFile)
    if (!project.images) return null
    const summary = await readImages(root, project, [])
    const found = summary ? find(summary) : null
    if (found === null) return null
    const file = IMAGES_EDITS_FILE
    const read = await readImageEdits(root)
    // Saving over a part that cannot be read would lose it: nothing is written until it is fixed.
    if (read.problems.length) return { ok: false, problems: read.problems, unread: true }
    // The file as it is, to put back exactly if `after` fails; null when there is none.
    const was = after ? await readText(root, file) : null
    const changed = change(read.edits, found)
    if (changed === null) return null
    if (Array.isArray(changed)) return { ok: false, problems: changed }
    const refused = await writeOrRefuse(root, file, formatImageEdits(changed)).then(
      () => null,
      refusalProblems('saving the image edits failed'),
    )
    if (refused) return refused
    const failed = after ? await after(project) : []
    if (failed.length) {
      try {
        if (was === null) await rm(resolveInRoot(root, file), { force: true })
        else await writeOrRefuse(root, file, was)
      } catch {
        // The edits could not be put back either: the problems already say what went wrong.
      }
      return { ok: false, problems: failed }
    }
    return { ok: true }
  })
}

/**
 * Passes an image's edits to the game (`syncImageEntries`): no problems, or the one that says why,
 * at the file the game could not take them in. The path `images.<id>` is the manifest's alone.
 */
async function passToGame(
  projectFile: string,
  project: Project,
  id: string,
  options?: { requireEntry?: boolean },
): Promise<Problem[]> {
  const sync = await syncImageEntries(projectFile, project, [id], options)
  if (sync.ok) return []
  const path = sync.file === project.images!.manifest ? `images.${id}` : ''
  return [{ file: sync.file, path, message: sync.message }]
}

/** The number the next take of an image gets; undefined when its board is not there to say. */
async function nextTakeOf(root: string, id: string): Promise<number | undefined> {
  const { board } = await readImageBoard(root, id)
  return board === 'missing' || board === 'invalid' ? undefined : board.next
}

/** A file's text, null when there is none. */
async function readText(root: string, path: string): Promise<string | null> {
  const file = Bun.file(resolveInRoot(root, path))
  return (await file.exists()) ? file.text() : null
}

/** The game's description of an image, from the pages; null when it is not listed. */
function descriptionOf(id: string) {
  return (summary: Summary) =>
    summary.acts.flatMap((act) => act.rows).find((row) => row.id === id)?.description ?? null
}

/** The game's words of one patch of an image, from the pages; null when the image or the patch is not listed. */
function patchWordsOf(id: string, patch: string) {
  return (summary: Summary) =>
    summary.acts
      .flatMap((act) => act.rows)
      .find((row) => row.id === id)
      ?.patches.find((p) => p.id === patch)?.description ?? null
}

/** Saves the user's own words for a patch the game asks for on an image; null or empty takes them back. */
export function setImagePatchWords(
  projectFile: string,
  id: string,
  patch: string,
  text: string | null,
): Promise<ImageEditResult> {
  return edit(projectFile, patchWordsOf(id, patch), (edits, game) =>
    applyPatchWordsChange(edits, id, patch, text, game),
  )
}

/**
 * Saves the image a patch is to look like; null takes it away. Null (not found) for a patch or an
 * image the game does not list, and for the patch's own image.
 */
export function setImagePatchLike(
  projectFile: string,
  id: string,
  patch: string,
  image: string | null,
): Promise<ImageEditResult> {
  return edit(
    projectFile,
    (summary) => {
      if (patchWordsOf(id, patch)(summary) === null) return null
      if (image === null) return { like: null }
      const other = summary.acts.flatMap((act) => act.rows).find((row) => row.id === image)
      return other && image !== id ? { like: { image, title: other.title } } : null
    },
    (edits, found) => applyPatchLike(edits, id, patch, found.like),
  )
}

/**
 * Saves the box of a named area of an image (null takes it away), as marked on the picture `on`
 * says: a page may not have heard yet of a new size, cut or take. Null for an image or an area the
 * game does not list; a box outside the picture, or too small, is answered as a problem.
 */
export async function setImageAreaBox(
  projectFile: string,
  id: string,
  area: string,
  box: AreaBox | null,
  on: BoxPicture = {},
): Promise<ImageEditResult> {
  const file = IMAGES_EDITS_FILE
  // A box marked on another take than the one in the game gives the game nothing.
  let inGame = true
  // One past the board's numbers was never a take; a dropped one was, and keeps its boxes.
  const next = on.take === undefined ? undefined : await nextTakeOf(dirname(projectFile), id)
  return edit(
    projectFile,
    (summary) => {
      const row = summary.acts.flatMap((act) => act.rows).find((r) => r.id === id)
      if (!row?.areas.some((a) => a.id === area)) return null
      // A box is of the take in the game; of no take when none is chosen, or that is not known.
      const take = row.chosen.known ? row.chosen.take : null
      return { width: row.width, height: row.height, take, cut: row.cut ?? null }
    },
    (edits, now) => {
      const size = on.of ?? now
      const cut = on.of || on.cut ? on.cut : now.cut
      const take = on.take ?? now.take
      inGame = take === now.take
      const unknown = !inGame && next !== undefined && take !== null && take >= next
      const why = unknown ? `the image has no take ${take}` : box && checkAreaBox(box, size)
      if (why) return [{ file, path: `images.${id}.areas.${area}`, message: why }]
      // The boxes of no take yet belong to the take in the game, not to the one marked on.
      const kept = inGame || now.take === null ? edits : adoptAreas(edits, id, now.take)
      return applyAreaBox(
        kept,
        id,
        area,
        box && { ...box, of: areaSpace(size), ...(cut && { cut }) },
        take,
      )
    },
    // The game gets the box in the same save; a clear never fails for want of an entry.
    (project) => passToGame(projectFile, project, id, { requireEntry: box !== null && inGame }),
  )
}

/**
 * Saves the effects of an image (the whole set; none takes them away) and passes the ones that
 * are on to the game in the same save. Null for an image the game does not list.
 */
export function setImageEffects(
  projectFile: string,
  id: string,
  effects: SavedEffects,
): Promise<ImageEditResult> {
  return edit(
    projectFile,
    (summary) => summary.acts.flatMap((act) => act.rows).find((r) => r.id === id) ?? null,
    (edits, row) =>
      applyEffects(
        edits,
        id,
        effectsToSave(effects, row.effects, edits.images[id]?.effects ?? {}, row, row.cut ?? null),
      ),
    // An image with no manifest entry yet gets its effects when a take is chosen.
    (project) => passToGame(projectFile, project, id),
  )
}

/**
 * Saves the slow zoom of an image (null takes it away) and passes it to the game in the same
 * save. Null for an image the game does not list.
 */
export function setImageZoom(
  projectFile: string,
  id: string,
  zoom: SavedZoom | null,
): Promise<ImageEditResult> {
  return edit(
    projectFile,
    (summary) => (summary.acts.flatMap((act) => act.rows).some((r) => r.id === id) ? true : null),
    (edits) => applyZoom(edits, id, zoom),
    // An image with no manifest entry yet gets its zoom when a take is chosen.
    (project) => passToGame(projectFile, project, id),
  )
}

/**
 * Moves the boxes of an image that belong to no take yet onto `take`, before the take in the game
 * changes. With `size`, the listed one, `take` is the take in the game and about to be replaced,
 * and the effects' spots are written as they read through it (`rebaseSpots`). Nothing is written when there is nothing to keep (null
 * when the project has no images).
 */
export function adoptImageAreas(
  projectFile: string,
  id: string,
  take: number,
  size?: LookSize,
): Promise<ImageEditResult> {
  return serial.run(projectFile, async () => {
    const root = dirname(projectFile)
    const read = await readImageEdits(root)
    if (read.problems.length) return { ok: false, problems: read.problems }
    let next = adoptAreas(read.edits, id, take)
    const outgoing = size && (await takeSizeOf(root, id, take))
    if (size && outgoing) next = rebaseSpots(next, id, outgoing, size)
    if (next === read.edits) return { ok: true }
    return writeOrRefuse(root, IMAGES_EDITS_FILE, formatImageEdits(next)).then(
      () => ({ ok: true as const }),
      refusalProblems('adopting the take’s named areas failed'),
    )
  })
}

/**
 * Gives take `to` of an image the boxes of take `from` (the boxes of no take yet go onto `from`
 * first), and says how many boxes that is. Nothing is written when there are none.
 */
export function carryImageAreas(
  projectFile: string,
  id: string,
  from: number,
  to: number,
): Promise<{ ok: true; areas: number } | { ok: false; problems: Problem[] }> {
  return serial.run(projectFile, async () => {
    const root = dirname(projectFile)
    const read = await readImageEdits(root)
    if (read.problems.length) return { ok: false as const, problems: read.problems }
    const next = carryAreas(read.edits, id, from, to)
    const areas = Object.keys(next.images[id]?.takeAreas?.[String(to)] ?? {}).length
    if (next === read.edits) return { ok: true as const, areas }
    return writeOrRefuse(root, IMAGES_EDITS_FILE, formatImageEdits(next)).then(
      () => ({ ok: true as const, areas }),
      refusalProblems('carrying the named areas to the take failed'),
    )
  })
}

/** Settles a patch whose game words changed under the user's words. */
export function resolveImagePatchCompare(
  projectFile: string,
  id: string,
  patch: string,
  choice: 'keep' | 'game',
): Promise<ImageEditResult> {
  return edit(projectFile, patchWordsOf(id, patch), (edits, game) =>
    resolvePatchCompare(edits, id, patch, choice, game),
  )
}

/** Saves the user's own words for an image; null or empty takes them back. */
export function setImageWords(
  projectFile: string,
  id: string,
  text: string | null,
): Promise<ImageEditResult> {
  return edit(projectFile, descriptionOf(id), (edits, game) =>
    applyWordsChange(edits, id, text, game),
  )
}

/** Saves whether an image uses its act's style addition; the choice is the studio's own, kept even when the act adds none. */
export function setImageActStyle(
  projectFile: string,
  id: string,
  on: boolean,
): Promise<ImageEditResult> {
  return edit(projectFile, descriptionOf(id), (edits) => applyActStyleChange(edits, id, on))
}

/**
 * Saves which act's style a shared image uses (null: none). Null for an image the game does not
 * list, and for an act that does not list it or adds no style.
 */
export function setImageActStylePick(
  projectFile: string,
  id: string,
  from: string | null,
): Promise<ImageEditResult> {
  return edit(
    projectFile,
    (summary: Summary) => {
      const row = summary.acts.flatMap((act) => act.rows).find((r) => r.id === id)
      if (!row) return null
      return from === null || row.actStyle?.choices?.some((c) => c.id === from)
        ? row.description
        : null
    },
    (edits) => applyActStylePick(edits, id, from),
  )
}

/** Settles an image whose game description changed under the user's words. */
export function resolveImageCompare(
  projectFile: string,
  id: string,
  choice: 'keep' | 'game',
): Promise<ImageEditResult> {
  return edit(projectFile, descriptionOf(id), (edits, game) =>
    resolveCompare(edits, id, choice, game),
  )
}

/**
 * Sets the style's look or what is kept out; null or empty is none, which the look refuses. Null
 * when there is no style.
 */
export function setStyleField(
  projectFile: string,
  field: StyleField,
  text: string | null,
): Promise<ImageEditResult> {
  return edit(
    projectFile,
    (summary) => (summary.style.present ? summary.style : null),
    (edits) => {
      const changed = applyStyleChange(edits, field, text)
      // The style was taken out of the file since the pages were read.
      if (changed === 'no style') return null
      if (changed === 'empty look') {
        return [
          { file: IMAGES_EDITS_FILE, path: 'style.look', message: 'the look cannot be empty' },
        ]
      }
      return changed
    },
  )
}
