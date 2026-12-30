import { NotBuiltBox } from './NotBuiltBox'
import { ReadFailedBox, useReadError } from '../../components/ReadFailedNotice'
import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import type { LookSize } from '../../../core/imageLook'
import {
  imageChosen,
  makeAgainOf,
  unshownPatches,
  overlappingPatches,
  paintedEarlierOf,
  scaleArea,
  tieOf,
} from '../../../core/imagePatches'
import type { ImageRow, PatchRow } from '../../../core/images'
import { useImageBusy } from './ImageBusy'
import { off } from '../../off'
import { WAIT_FOR_CHANGE } from '../../imagesText'
import { Problems } from '../../components/Problems'
import {
  makeAgainOpenLine,
  unshownSentence,
  NO_TAKES_UNTIL_FIXED,
  onTopEmpty,
  onTopLine,
  onTopNoneLine,
  onTopStale,
  onTopSuffix,
  OVERLAP_EXPLANATION,
  overlapHeading,
  overlapOpenLine,
  overlapPairLine,
} from '../../imagesText'
import {
  type ImagePatchesView,
  type PatchTie,
  type PatchArea,
  type PatchWorkView,
} from '../../../core/imagePatches'
import {
  useImagePatchCompare,
  useImagePatches,
  useKeepPatches,
  useSetImagePatchWords,
} from '../../api'
import { startEditModel, type EditModelId } from '../../../core/imageModels'
import { progressOf } from '../../musicTakesText'
import { fromChip, keepFailed, openEarlierLine, rowFailed, rowMaking } from '../../remakeText'
import { patchChosen, patchesHeading, patchLayoutOf, patchStateText } from '../../imageJobs'
import { patchRowId, RemakeLine } from './RemakeLine'
import { useDroppedTakes } from './useDropAtOnce'
import { PatchWorkbench, type PatchStack } from './PatchWorkbench'
import { PatchLikeLine } from './PatchLikeLine'
import type { CopyGroup } from '../../../core/imageCopy'
import { WordsField, type SaveWordsNow } from './WordsField'
import { useRoom } from './useRoom'
import type { DelayClock } from '../../delayClock'
import { PatchFullScreen, type FullWarning } from './PatchFullScreen'
import type { FullSpot } from './patchFull'

/**
 * One open patch: the notice when the game changed its words under the user's, then the field of
 * words, which behaves as the image's own: saved when left, the game's words one click away.
 */
function PatchBody({
  imageId,
  patch,
  view,
  work,
  mark,
  onMark,
  onBackToArea,
  tie,
  imageSize,
  game,
  onGame,
  model,
  onModel,
  onSaved,
  onEdit,
  makeAgainLine,
  overlapLine,
  stack,
  imageRow,
  earlier,
  arrive,
  onArrived,
  onFull,
  copyGroups,
}: {
  /** The other images with a take in the game, those a patch can be told to look like. */
  copyGroups: readonly CopyGroup[]
  arrive: FullSpot | null
  onArrived: () => void
  onFull: (spot: { n: number | null; on: boolean }) => void
  /** The patch's own line when it is in the game painted on an earlier take, with its Keep. */
  earlier: { from: number; keeping: boolean; onKeep: () => void } | null
  /** What the patch lies on top of, once the patches have loaded; null for a patch straight on the image. */
  stack: PatchStack | null
  imageRow: Pick<
    ImageRow,
    'chosen' | 'patches' | 'gameFile' | 'place' | 'look' | 'laidOn' | 'looksOld'
  >
  imageId: string
  patch: PatchRow
  /** Where the patch was chosen and how to get it back, when it needs making again. */
  makeAgainLine: string | null
  /** What the patch's chosen take overlaps, or null when it overlaps nothing. */
  overlapLine: string | null
  /** The image's patches with their takes, once they have been loaded. */
  view: ImagePatchesView | null
  work: PatchWorkView | null
  /** The mark the person made their own; none while the patch starts from its named area. */
  mark: PatchArea | null
  onMark: (area: PatchArea) => void
  onBackToArea: () => void
  /** The named area the game ties the patch to, with its place; none for a patch with no tie. */
  tie: PatchTie | null
  imageSize: { width: number; height: number }
  game: boolean
  onGame: (on: boolean) => void
  /** The model new takes are made with, and its change; the page keeps the pick. */
  model: EditModelId
  onModel: (model: EditModelId) => void
  onSaved: () => void
  onEdit: () => void
}) {
  const save = useSetImagePatchWords(imageId, patch.id)
  const compare = useImagePatchCompare(imageId, patch.id)
  const busy = useImageBusy()
  const field = useRef<HTMLTextAreaElement>(null)
  const saveNow = useRef<SaveWordsNow>(null)
  const settle = (choice: 'keep' | 'game') =>
    compare.mutate(choice, {
      onSuccess: (result) => {
        if (result.ok) field.current?.focus()
      },
    })
  const notice = (
    <>
      {patch.gameChanged && (
        <section
          className="notice notice-warn images-compare"
          aria-label="The game's words changed"
        >
          <div className="notice-text">
            <strong>The game changed this patch&apos;s words since you wrote your own.</strong>{' '}
            <div className="images-cmp">
              <div>
                <span className="label">Your words (used now)</span>
                <div className="images-ro">{patch.words}</div>
              </div>
              <div>
                <span className="label">The game&apos;s new words</span>
                <div className="images-ro">{patch.description}</div>
                <span className="muted">Before: {patch.gameWas}</span>
              </div>
            </div>
          </div>
          <div className="notice-actions">
            <button
              className="btn"
              type="button"
              {...off(compare.isPending && WAIT_FOR_CHANGE)}
              onClick={() => settle('game')}
            >
              Use the game&apos;s
            </button>
            <button
              className="btn btn-primary"
              type="button"
              {...off(compare.isPending && WAIT_FOR_CHANGE)}
              onClick={() => settle('keep')}
            >
              Keep mine
            </button>
            {compare.isError && <span className="adopt-error">{compare.error.message}</span>}
            {compare.data && !compare.data.ok && 'problems' in compare.data && (
              <Problems title="Could not be settled" problems={compare.data.problems} />
            )}
          </div>
        </section>
      )}
    </>
  )
  const words = (
    <>
      {overlapLine && <div className="line-warn">{overlapLine}</div>}
      {makeAgainLine && <div className="make-again-line">{makeAgainLine}</div>}
      {patch.problem && <div className="adopt-error">{patch.problem.text}</div>}
      {stack?.kind === 'none' && <div className="line-warn">{stack.text}</div>}
      {stack?.kind === 'on' && (
        <div className="muted small">
          {onTopLine(stack.under.map(({ title, n }) => ({ title, n })))}
        </div>
      )}
      <WordsField
        label="What should change"
        words={patch.words}
        changed={patch.changed}
        save={save}
        onSaved={onSaved}
        onEdit={onEdit}
        saveNow={saveNow}
        inputRef={field}
      />
      {patch.changed && <span className="muted">The game&apos;s words: {patch.description}</span>}
      {work && (
        <PatchLikeLine
          imageId={imageId}
          patchId={patch.id}
          title={patch.title}
          words={patch.words}
          like={work.like}
          groups={copyGroups}
          making={work.making.length > 0}
        />
      )}
    </>
  )
  return (
    <div className="game-patch-body">
      {notice}
      {earlier && (
        <p className="line-warn painted-earlier-line">
          {openEarlierLine(earlier.from)}{' '}
          <button
            type="button"
            className="link-button"
            {...off(busy, earlier.keeping && WAIT_FOR_CHANGE)}
            onClick={earlier.onKeep}
          >
            Keep it as it is
          </button>
        </p>
      )}
      {view && work ? (
        <PatchWorkbench
          imageId={imageId}
          patchId={patch.id}
          title={patch.title}
          view={view}
          work={work}
          words={words}
          saveWords={() => saveNow.current?.() ?? null}
          mark={mark}
          onMark={onMark}
          onBackToArea={onBackToArea}
          tie={tie}
          imageSize={imageSize}
          game={game}
          onGame={onGame}
          model={model}
          onModel={onModel}
          stack={stack}
          imageRow={imageRow}
          titleOf={(id) => imageRow.patches.find((p) => p.id === id)?.title ?? id}
          arrive={arrive}
          onArrived={onArrived}
          onFull={onFull}
        />
      ) : (
        <>
          <h3 className="patch-title">{patch.title}</h3>
          {words}
        </>
      )}
    </div>
  )
}

/**
 * What an open patch lies on top of, from the game's ask and the patches loaded: the patches
 * underneath with their chosen takes, the red mistake, or that one underneath has no chosen take.
 * Null for a patch straight on the image, and until the patches have loaded.
 */
function stackOfPatch(
  row: ImageRow,
  patch: PatchRow,
  work: PatchWorkView | null,
): PatchStack | null {
  if (patch.over === undefined) return null
  if (patch.problem) {
    return { kind: 'problem', text: patch.problem.text, empty: NO_TAKES_UNTIL_FIXED }
  }
  if (!work?.under) return null
  const titled = work.under.map((u) => ({
    id: u.id,
    title: row.patches.find((p) => p.id === u.id)?.title ?? u.id,
    n: u.n,
  }))
  const lacking = [...titled].reverse().find((u) => u.n === null)
  if (lacking) {
    return {
      kind: 'none',
      text: onTopNoneLine(lacking.title),
      empty: onTopEmpty(lacking.title, patch.title),
    }
  }
  return { kind: 'on', under: titled.map((u) => ({ ...u, n: u.n! })) }
}

/**
 * The patches the game asks for on an image, laid out by the image's shape: a list beside a
 * portrait image while there is room for it and the whole picture, a row of chips above otherwise.
 * One patch is open at a time, the first whose game words changed under the user's, else the first.
 * Nothing on the page when the game asks for none.
 */
export function GamePatchesPanel({
  row,
  focusRemake = false,
  onFocused,
  clock,
  copyGroups = [],
}: {
  /** The images a patch can be told to look like, by act (`copySources`). */
  copyGroups?: readonly CopyGroup[]
  /** The clock full screen's own delays run on; the browser's unless a test gives one. */
  clock?: DelayClock
  row: ImageRow
  /** Asks for focus on the Remake button (Fine-tune's "Make them again…"). */
  focusRemake?: boolean
  /** Says the focus asked for has been given. */
  onFocused?: () => void
}) {
  const [saved, setSaved] = useState(false)
  const keep = useKeepPatches(row.id)
  // Which patches the last Keep that was not saved was of, and why.
  const [notKept, setNotKept] = useState<{ why: string; ids: string[] } | null>(null)
  const panel = useRef<HTMLElement>(null)
  const query = useImagePatches(row.id)
  const patchesUnread = useReadError(query)
  // The marks the person made their own live here, not in the open patch, so switching patches keeps them.
  // Each is kept with the size of the take it was drawn on: takes may differ in size.
  const [drawn, setDrawn] = useState<Record<string, { area: PatchArea; on: LookSize | null }>>({})
  // The box "What the game gets" of each patch lives here too; every box is ticked when the page opens.
  const [games, setGames] = useState<Record<string, boolean>>({})
  // The model picked in each patch's menu: not remembered past the page, so each starts on klein (`startEditModel`).
  const [picks, setPicks] = useState<Record<string, EditModelId>>({})
  const [remakePick, setRemakePick] = useState<EditModelId | null>(null)
  const layout = useRoom()
  // Full screen: what it starts from while open, and where it left the tab until the patch has it.
  const [full, setFull] = useState<FullSpot | null>(null)
  const [arrive, setArrive] = useState<FullSpot | null>(null)
  const [returning, setReturning] = useState<string | null>(null)
  const fullBox = useRef<HTMLDivElement>(null)
  const before = useRef<Element | null>(null)
  const view = query.data && 'patches' in query.data ? query.data : null
  const dropped = useDroppedTakes(row.id)
  const size = view?.chosen.known ? view.chosen.take : null
  const marks = Object.fromEntries(
    Object.entries(drawn).map(([id, { area, on }]) => [
      id,
      on && size ? scaleArea(area, on, size) : area,
    ]),
  )
  // Nothing is said until the patches are loaded, nor when the lock cannot be read: unread, it gives no take as chosen.
  const chosen = imageChosen(row, view)
  const again = new Set(
    view ? makeAgainOf({ patches: row.patches, chosen }).map((patch) => patch.id) : [],
  )
  const [openPick, setOpenId] = useState<string | null>(
    () => row.patches.find((patch) => patch.gameChanged)?.id ?? null,
  )
  // A patch named in the press's summary opens and its pick scrolls into view once it is there.
  const [reveal, setReveal] = useState<string | null>(null)
  useEffect(() => {
    if (reveal === null) return
    document.getElementById(patchRowId(reveal))?.scrollIntoView?.({ block: 'nearest' })
    setReveal(null)
  }, [reveal])
  const openPatchId = row.patches.find((p) => p.id === openPick)?.id ?? row.patches[0]?.id
  // The patches are read again after a take is chosen; wait for the ones of the take in the game.
  const caughtUp =
    !!view?.chosen.known && row.chosen.known && view.chosen.take?.n === row.chosen.take
  useEffect(() => {
    if (!focusRemake || !caughtUp || !openPatchId) return
    const found = panel.current?.querySelector<HTMLElement>('[data-remake]')
    const target =
      found ??
      panel.current?.querySelector<HTMLElement>('[data-keep]') ??
      document.getElementById(patchRowId(openPatchId))
    target?.focus()
    onFocused?.()
  })
  // Focus goes back to where it was before F, or to the open patch when that has left the page.
  useEffect(() => {
    if (returning === null) return
    const was = before.current
    const target =
      was instanceof HTMLElement && was !== document.body && was.isConnected
        ? was
        : document.getElementById(patchRowId(returning))
    target?.focus({ preventScroll: true })
    setReturning(null)
  }, [returning])
  if (row.patches.length === 0) return null
  if (!view && patchesUnread)
    return <ReadFailedBox what="The takes could not be read" error={patchesUnread} shown={false} />
  const patch = row.patches.find((p) => p.id === openPick) ?? row.patches[0]!
  const openId = patch.id
  // Nothing is said until the patches are loaded, nor when the chosen picture or the lock cannot be read.
  const pairs = view && !view.chosenLost && chosen.known ? overlappingPatches(row.patches) : []
  const overlapsOf = (id: string) =>
    pairs.flatMap(([a, b]) => (a.id === id ? [b.title] : b.id === id ? [a.title] : []))
  const overlapLineOf = (id: string) => {
    const titles = overlapsOf(id)
    return titles.length > 0 ? overlapOpenLine(titles) : null
  }
  const painted = new Map(
    paintedEarlierOf({ patches: row.patches, chosen }).map((p) => [p.id, p.paintedEarlier!]),
  )
  // The red line speaks of those patches as still marked: it goes, for good, once one of them is not.
  if (notKept && chosen.known && !notKept.ids.every((id) => painted.has(id))) setNotKept(null)
  const onKeep = (ids: string[]) => {
    setNotKept(null)
    keep.mutate(ids, {
      onSuccess: (answer) => {
        if (answer.ok) document.getElementById(patchRowId(openId))?.focus()
        else setNotKept({ why: answer.message ?? 'The studio refused it', ids })
      },
      onError: (error) => setNotKept({ why: error.message, ids }),
    })
  }
  const fromOf = (id: string) => {
    const from = painted.get(id)
    return from === undefined ? null : <span className="chip chip-warn">{fromChip(from)}</span>
  }
  const heading = patchesHeading(row.patches, chosen)
  const unshown = chosen.known ? unshownPatches(row.patches) : []
  const list =
    patchLayoutOf(
      row,
      layout.room && {
        ...layout.room,
        take: view?.chosen.known ? view.chosen.take : null,
      },
    ) === 'list'
  const workOf = (id: string) => view?.patches.find((p) => p.id === id) ?? null
  const stackOfId = (p: PatchRow) => (chosen.known ? stackOfPatch(row, p, workOf(p.id)) : null)
  const makeAgainLineOf = (p: PatchRow) =>
    again.has(p.id)
      ? p.stale !== undefined
        ? onTopStale(p.stale, p.overTitle ?? '')
        : makeAgainOpenLine(p.chosenOn, chosen.known ? chosen.take : null)
      : null
  // The tab's own lines about a patch, as full screen shows them under the picked one.
  const warningsOf = (p: PatchRow): FullWarning[] => {
    const stack = stackOfId(p)
    const from = painted.get(p.id)
    const amber = [
      from === undefined ? null : openEarlierLine(from),
      overlapLineOf(p.id),
      makeAgainLineOf(p),
      stack?.kind === 'none' ? stack.text : null,
    ].flatMap((text) => (text ? [{ text, error: false }] : []))
    return p.problem ? [...amber, { text: p.problem.text, error: true }] : amber
  }
  const openFull = (spot: { n: number | null; on: boolean }) => {
    before.current = document.activeElement
    // Drawn at once: full screen is only given to an element on the page, during the key press.
    flushSync(() => setFull({ patch: openId, ...spot }))
    const request = fullBox.current?.requestFullscreen?.()
    if (request) void request.catch(() => setFull(null))
    else setFull(null)
  }
  const closeFull = (end: FullSpot) => {
    setFull(null)
    setOpenId(end.patch)
    setArrive(end)
    setReturning(end.patch)
  }
  const pick = (p: PatchRow) => {
    const work = workOf(p.id)
    const newChip = work?.takes.some((t) => t.isNew) && <span className="chip chip-new">new</span>
    return (
      <li key={p.id}>
        <button
          id={patchRowId(p.id)}
          className={`patch-pick mark-card ${list ? 'patch-pick-row' : 'pchip'}`}
          data-marked={p.id === openId ? 'true' : undefined}
          type="button"
          title={list ? undefined : p.id}
          aria-current={p.id === openId ? 'true' : undefined}
          onClick={() => setOpenId(p.id)}
        >
          {list ? (
            <>
              <span className="patch-pick-top">
                <b>{p.title}</b>
                {p.overTitle && <span className="faint small">{onTopSuffix(p.overTitle)}</span>}
                {p.changed && (
                  <span className="game-patch-mark">
                    {p.gameChanged ? 'the game changed its words' : 'changed here'}
                  </span>
                )}
                {newChip}
              </span>
              <span className="mono muted">{p.id}</span>
              {again.has(p.id) && <span className="chip chip-warn">Make again</span>}
              {fromOf(p.id)}
              {work && (
                <span className="patch-pick-state">
                  {work.making.length > 0 ? (
                    <span className="game-patch-summary">
                      <span className="bar game-patch-bar" aria-hidden="true">
                        <i style={{ width: `${Math.round(progressOf(work.making[0]!) * 100)}%` }} />
                      </span>{' '}
                      {rowMaking(work.making)}
                    </span>
                  ) : (
                    <span
                      className={`chip ${work.chosen.known && work.chosen.take !== null ? 'chip-ok' : ''}`}
                    >
                      {patchStateText(work)}
                    </span>
                  )}
                  {rowFailed(work.failed.length) && (
                    <span className="game-patch-summary">{rowFailed(work.failed.length)}</span>
                  )}
                  {work.oldLook && <span className="chip chip-warn">Old look</span>}
                </span>
              )}
            </>
          ) : (
            <>
              {chosen.known && (
                <span
                  className={`dot${patchChosen(chosen.take, p) ? ' ok' : ''}`}
                  aria-hidden="true"
                />
              )}
              <span className="pchip-unit">
                {p.title}
                {p.overTitle && <span className="faint small"> {onTopSuffix(p.overTitle)}</span>}
              </span>
              {again.has(p.id) && <span className="chip chip-warn">Make again</span>}
              {fromOf(p.id)}
              {newChip}
            </>
          )}
        </button>
      </li>
    )
  }
  return (
    <section ref={panel} className="panel game-patches" aria-label="Patches the game asks for">
      <h2 className="sr-only">Patches the game asks for</h2>
      {view && <NotBuiltBox maker={view.maker} />}
      {patchesUnread && (
        <ReadFailedBox what="The takes could not be read" error={patchesUnread} shown />
      )}
      {saved && (
        <span className="saved" role="status">
          Saved
        </span>
      )}
      {pairs.length > 0 && (
        <section className="notice notice-warn" aria-label="Overlapping patches">
          <div className="notice-text">
            <strong>{overlapHeading(pairs.map(([a, b]) => [a.title, b.title]))}</strong>
            {pairs.length > 1 && (
              <ul className="overlap-pairs">
                {pairs.map(([a, b]) => (
                  <li key={`${a.id}\0${b.id}`}>{overlapPairLine([a.title, b.title])}</li>
                ))}
              </ul>
            )}
            <p className="muted">{OVERLAP_EXPLANATION}</p>
          </div>
        </section>
      )}
      {unshown.length > 0 && (
        <div className="remake">
          <div className="remake-line">
            <span className="remake-grow">{unshownSentence(unshown)}</span>
          </div>
        </div>
      )}
      {view && (
        <RemakeLine
          row={row}
          view={view}
          marks={marks}
          model={remakePick ?? startEditModel(view.models)}
          onModel={setRemakePick}
          onOpen={(id) => {
            setOpenId(id)
            setReveal(id)
          }}
          keeping={keep.isPending}
          onKeep={onKeep}
        />
      )}
      {notKept && painted.size > 0 && (
        <p className="adopt-error keep-failed" role="alert">
          {keepFailed(notKept.why, notKept.ids.length)}
        </p>
      )}
      <div ref={layout.ref} className={list ? 'patches-layout patches-lefty' : 'patches-layout'}>
        {/* The same elements beside and above, so that moving the list keeps its buttons, and focus. */}
        <div className={list ? 'patches-side' : 'patches-chips'}>
          {list ? <h3>{heading}</h3> : <span className="label">{heading}</span>}
          <ul className={list ? 'patches-list' : 'patches-chips-list'}>{row.patches.map(pick)}</ul>
        </div>
        <PatchBody
          key={patch.id}
          copyGroups={copyGroups}
          imageId={row.id}
          patch={patch}
          view={view}
          work={workOf(patch.id)}
          mark={marks[patch.id] ?? null}
          onMark={(area) => setDrawn((now) => ({ ...now, [patch.id]: { area, on: size } }))}
          onBackToArea={() => setDrawn(({ [patch.id]: _own, ...others }) => others)}
          tie={tieOf(row, patch)}
          imageSize={row}
          game={games[patch.id] ?? true}
          onGame={(on) => setGames((now) => ({ ...now, [patch.id]: on }))}
          model={picks[patch.id] ?? startEditModel(view?.models ?? {})}
          onModel={(model) => setPicks((now) => ({ ...now, [patch.id]: model }))}
          onSaved={() => setSaved(true)}
          onEdit={() => setSaved(false)}
          overlapLine={overlapLineOf(patch.id)}
          stack={stackOfId(patch)}
          arrive={arrive?.patch === patch.id ? arrive : null}
          onArrived={() => setArrive(null)}
          onFull={openFull}
          imageRow={row}
          earlier={
            painted.has(patch.id)
              ? {
                  from: painted.get(patch.id)!,
                  keeping: keep.isPending,
                  onKeep: () => onKeep([patch.id]),
                }
              : null
          }
          makeAgainLine={makeAgainLineOf(patch)}
        />
      </div>
      {full && view && (
        <PatchFullScreen
          boxRef={fullBox}
          row={row}
          view={{
            ...view,
            patches: view.patches.map((p) => ({
              ...p,
              takes: p.takes.filter((t) => !dropped(p.id, t.n)),
            })),
          }}
          start={full}
          game={games[full.patch] ?? true}
          marks={marks}
          warningsOf={warningsOf}
          onClose={closeFull}
          {...(clock && { clock })}
        />
      )}
    </section>
  )
}
