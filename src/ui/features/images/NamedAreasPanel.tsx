import { useJobOpen } from './ImageJobTabs'
import { CHOSEN_UNREADABLE } from '../../../core/chosenPicture'
import { useImageBusy } from './ImageBusy'
import {
  GameBox,
  GameWait,
  PatchGaps,
  PicturesUnread,
  unreadTakesOver,
  useGameLook,
  usePicturesUnread,
  useReadAgain,
} from './GameLook'
import { gameWords, patchMarkText, type GameGap, type GameState } from '../../gameLook'
import { FitPicture } from './FitPicture'
import { LookBox, LookMessage, useFullScreenLook } from './useFullScreenLook'
import { clampToWindow, revealDelta } from '../../areaReveal'
import { off } from '../../off'
import { flushSync } from 'react-dom'
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { areaSpace } from '../../../core/areaSpace'
import type { AreaBox, AreaRow, ImageRow } from '../../../core/images'
import { useImagePatches, useSetImageAreaBox } from '../../api'
import {
  HANDLES,
  boxFromDrag,
  centred,
  isCentred,
  keepPoint,
  moveBox,
  movePoint,
  nudgeBox,
  nudgePoint,
  pointOf,
  pointOnPicture,
  resizeBox,
  smallestAt,
  type Handle,
  type Point,
} from '../../imageAreaBox'
import {
  areaCaptionText,
  areaRowWhy,
  IMAGE_TAKE_UNKNOWN,
  areaSaveFailedText,
  areaTagText,
  areasCountText,
  CUT_EDGE_LINE,
  placeAgainLine,
} from '../../imagesText'
import { unlessStopped, useClearedStoppedLine } from '../../studioStopped'
import { problemLine } from '../../../core/failure'

/** The message of a game picture that is not there, as one line for full screen. */
function waitText(state: Exclude<GameState, { kind: 'shown' }>): string {
  const { title, detail } = gameWords(state)
  return detail ? `${title} ${detail}` : title
}

/** A patch the game asks for, which can be laid over the picture for looking when it has a chosen take. */
interface ListedPatch {
  id: string
  title: string
  /** Where the chosen take's picture is; null while the patch has no chosen take. */
  src: string | null
}

/** The patches of the image in the game's order, with where each chosen take's picture is. */
function patchesOf(row: ImageRow, view: ReturnType<typeof useImagePatches>['data']): ListedPatch[] {
  if (!view || !('patches' in view)) return []
  return row.patches.map((patch) => {
    const chosen = view.patches.find((p) => p.id === patch.id)?.chosen
    const n = chosen?.known ? chosen.take : null
    const src =
      n !== null
        ? `/api/images/${encodeURIComponent(row.id)}/patches/${encodeURIComponent(patch.id)}/takes/${n}`
        : null
    return { id: patch.id, title: patch.title, src }
  })
}

/** Whether a key is pressed in a field or menu, where the letters are the person's typing. */
function typingIn(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    !!target.closest(
      'textarea, select, input:not([type=checkbox]):not([type=radio]):not([type=button]), [contenteditable]:not([contenteditable="false"]), [role="menu"], [role="listbox"]',
    )
  )
}

/** How far, in screen pixels, a press may move and still be a click. */
const CLICK_SLACK = 3

/** A box asked for (null: a clear), and the picture it was marked on, as one string. */
interface Pending {
  box: AreaBox | null
  on: string
}

/** What a drag on the picture is doing. */
interface Gesture {
  mode: 'draw' | 'move' | 'resize' | 'point'
  /** The area it changes. */
  area: string
  start: Point
  /** Where it went down on the screen: a click is a press that stays within a few screen pixels. */
  screen: Point
  /** The box a move or resize began from. */
  origin: AreaBox | null
  handle?: Handle
  /** The box as it would be if let go now; null while it is too small to be one. */
  preview: AreaBox | null
  /** The pointer has left the image pixel it went down on. */
  moved: boolean
  /** What a click, a drag too small to be a box, would select. */
  clicked: string | null
}

/** Whether two boxes are the same, point included. */
function same(a: AreaBox | null, b: AreaBox | null): boolean {
  return (
    a === b ||
    (!!a &&
      !!b &&
      a.x === b.x &&
      a.y === b.y &&
      a.width === b.width &&
      a.height === b.height &&
      a.point?.x === b.point?.x &&
      a.point?.y === b.point?.y)
  )
}

/** The narrowest side, in screen pixels, a selected box can have and still show the full-size point. */
const POINT_FULL_AT = 40

/** Under this many screen pixels a selected box's point lets presses through, so the box can still be grabbed. */
const POINT_PASS_THROUGH = 20

/** A point as the percentages of its box it is drawn with. */
function pointStyle(box: AreaBox) {
  const at = pointOf(box)
  return {
    left: `${((at.x - box.x) / box.width) * 100}%`,
    top: `${((at.y - box.y) / box.height) * 100}%`,
  }
}

/** A box as the percentages of the picture it is drawn with; `size` is what boxes are measured in. */
function placedStyle(box: AreaBox, size: { width: number; height: number }) {
  return {
    left: `${(box.x / size.width) * 100}%`,
    top: `${(box.y / size.height) * 100}%`,
    width: `${(box.width / size.width) * 100}%`,
    height: `${(box.height / size.height) * 100}%`,
  }
}

/**
 * The named areas the game wants placed on an image, marked on its chosen take: the picture beside
 * the bar of areas. One area is selected at a time; dragging on the picture draws its box, a drag
 * inside it moves it, on a handle resizes it, and the arrow keys nudge it. Every change is saved as
 * it is made, shown at once and taken back if saving fails. Nothing here reaches the game. Nothing
 * on the page when the game names none. The patches chosen on the image's take can be laid over
 * the picture for looking. The picture is the game's (the box "What the game gets") or what the
 * model made, cut to the game's shape, so the boxes stand on the same things in both.
 */
export function NamedAreasPanel({ row }: { row: ImageRow }) {
  const picture = useImagePatches(row.id).data
  const patches = patchesOf(row, picture)
  const save = useSetImageAreaBox(row.id)
  // While a fine-tune is being put in the game, no area is moved or drawn: it would be left behind.
  const put = useImageBusy()
  const [selected, select] = useState<string | null>(
    () => row.areas.find((area) => !area.placed)?.id ?? null,
  )
  const [gesture, setGesture] = useState<Gesture | null>(null)
  // Boxes asked for and not yet seen in the row, by area.
  const [pending, setPending] = useState<Record<string, Pending>>({})
  const [failure, setFailure] = useState<string | null>(null)
  useClearedStoppedLine(failure, () => setFailure(null))
  const [unreadable, setUnreadable] = useState<number | null>(null)
  const unread = usePicturesUnread(row.id, row.chosen.known && row.chosen.take !== null).all
  // A picture that failed to load while it could not be read is asked for again after.
  useReadAgain(!!unread, () => setUnreadable(null))
  const [shown, setShown] = useState<Set<string>>(new Set())
  // Looking has nothing to step to: there is one take here.
  const fullScreen = useFullScreenLook(useJobOpen())
  const stage = useRef<HTMLDivElement>(null)
  const bar = useRef<HTMLDivElement>(null)
  const rowButtons = useRef<Record<string, HTMLButtonElement | null>>({})
  // Boxes are in the game's pixels, which a picture listed larger than them is not.
  const size = areaSpace(row)

  // What boxes are drawn against: once it changes, a pending box's numbers are of another picture.
  const drawnOn = JSON.stringify([size, row.cut ?? null, row.chosen.known ? row.chosen.take : null])

  // A drag under way is given up: what it began on is another picture now, as with Esc.
  useLayoutEffect(() => setGesture(null), [drawnOn])

  // A pending box is settled once the row carries it, or is of another picture: the row then says
  // where it ended up.
  useEffect(() => {
    setPending((now) => {
      const left = Object.entries(now).filter(
        ([id, { box, on }]) =>
          on === drawnOn && !same(box, row.areas.find((a) => a.id === id)?.box ?? null),
      )
      return left.length === Object.keys(now).length ? now : Object.fromEntries(left)
    })
  }, [row.areas, drawnOn])

  // A new take in the game: the first area still needing a place is selected, as on arrival.
  const inGame = row.chosen.known ? row.chosen.take : null
  const taken = useRef(inGame)
  useEffect(() => {
    if (taken.current === inGame) return
    taken.current = inGame
    select(row.areas.find((area) => !area.placed)?.id ?? null)
  }, [inGame, row.areas])

  // The picture's size on the screen decides how the points are drawn: redraw when it changes.
  const [, remeasure] = useState(0)
  useEffect(() => {
    const again = () => remeasure((n) => n + 1)
    again()
    window.addEventListener('resize', again)
    return () => window.removeEventListener('resize', again)
  }, [])
  // The pinned bar's height, taken off the window's for the picture: measured after every drawing,
  // since choosing an area or a narrower window can give the bar another line.
  const [barHeight, setBarHeight] = useState(0)
  useLayoutEffect(() => {
    const height = Math.round(bar.current?.getBoundingClientRect().height ?? 0)
    if (height !== barHeight) setBarHeight(height)
  })
  // Measured again when its tab opens: while hidden the picture has no size.
  const jobOpen = useJobOpen()
  useEffect(() => {
    if (jobOpen) remeasure((n) => n + 1)
  }, [jobOpen])

  // Holding S shows the picture clean: the boxes, their names and points are hidden meanwhile.
  const [clean, setClean] = useState(false)
  useEffect(() => {
    if (!jobOpen) {
      setClean(false)
      return
    }
    const hold = (event: globalThis.KeyboardEvent) => {
      if (event.key.toLowerCase() !== 's') return
      if (event.metaKey || event.ctrlKey || event.altKey || typingIn(event.target)) return
      setClean(true)
      setGesture(null)
    }
    const release = (event: globalThis.KeyboardEvent) => {
      if (event.key.toLowerCase() === 's') setClean(false)
    }
    const lose = () => setClean(false)
    window.addEventListener('keydown', hold)
    window.addEventListener('keyup', release)
    window.addEventListener('blur', lose)
    return () => {
      window.removeEventListener('keydown', hold)
      window.removeEventListener('keyup', release)
      window.removeEventListener('blur', lose)
    }
  }, [jobOpen])

  // Esc cancels a drag in progress.
  useEffect(() => {
    if (!gesture) return
    const cancel = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') setGesture(null)
    }
    window.addEventListener('keydown', cancel)
    return () => window.removeEventListener('keydown', cancel)
  }, [gesture])

  const areas: AreaRow[] = row.areas.map((area) => {
    const asked = pending[area.id]
    const box = asked?.on === drawnOn ? asked.box : area.box
    return { ...area, placed: box !== null, box }
  })
  const placedCount = areas.filter((area) => area.placed).length
  // The areas boxed on the take in the game's worn edge that is cut off now: their own line.
  const onCutEdge = areas.filter((a) => !a.placed && a.onCutEdge)
  // The areas placed on another take and not on the one in the game, and the takes still there.
  const again = areas.filter(
    (a) => !a.placed && !a.onCutEdge && (a.elsewhere.length > 0 || a.elsewhereGone),
  )
  const againTakes = [...new Set(again.flatMap((a) => a.elsewhere))].sort((a, b) => a - b)
  const current = areas.find((area) => area.id === selected) ?? null

  const view = picture && 'patches' in picture ? picture : null
  const take = view?.chosen.known ? view.chosen.take : null
  // The box is there for a chosen take even when what the model made of it cannot be shown.
  const inRow = row.chosen.known ? row.chosen.take : null
  // The row (boxes, size, cut) and the patches view (the picture) are read apart: nothing is marked
  // while they name different takes, and both are read again.
  const apart = take && row.chosen.known && inRow !== take.n ? `${inRow}/${take.n}` : null
  const client = useQueryClient()
  useEffect(() => {
    if (apart === null) return
    void client.invalidateQueries({ queryKey: ['project'] })
    void client.invalidateQueries({ queryKey: ['image-patches', row.id] })
  }, [apart, client, row.id])
  const look = useGameLook(row, take?.n ?? (view && !view.chosen.known ? null : inRow))
  // After the last hook: an image may gain its first area while the panel is mounted.
  if (row.areas.length === 0) return null
  const lost = (look.game && look.take?.kind === 'lost') || (!!take && unreadable === take.n)
  if (unread && unreadTakesOver(unread, lost)) {
    return <PicturesUnread error={unread.error} shown={false} />
  }
  const state = !picture
    ? 'loading'
    : !view
      ? 'gone'
      : view.chosenLost || unreadable === take?.n
        ? 'gone'
        : take
          ? inRow === take.n
            ? 'ready'
            : row.chosen.known
              ? 'loading'
              : 'unknown'
          : view.chosen.known
            ? 'none'
            : 'unknown'
  const ready = state === 'ready' && !!take
  // The game's picture of the take in view, when that is what is asked for and there is none.
  const wait = ready && look.game && look.take && look.take.kind !== 'shown' ? look.take : null
  const gamePicture = ready && look.game && look.take?.kind === 'shown' ? look.take : null
  /** There is a picture to mark areas on. */
  const marking = ready && (!look.game || !!gamePicture)
  const why = wait
    ? gameWords(wait).title
    : ready && look.game && !look.take
      ? areaRowWhy('loading')
      : areaRowWhy(state)
  /** The patches switched on that are not on the game's picture, and those with a mark. */
  const gameStates = patches.map((patch) => ({
    patch,
    state: gamePicture && patch.src && shown.has(patch.id) ? look.patch(patch.id) : null,
  }))
  const gaps = gameStates.flatMap(({ patch, state: now }) =>
    now && now.kind !== 'shown' && now.kind !== 'style'
      ? [{ id: patch.id, title: patch.title, kind: now.kind as GameGap }]
      : [],
  )
  const layers = patches.flatMap((patch) => {
    if (!patch.src || !shown.has(patch.id)) return []
    if (!look.game) return [{ id: patch.id, title: patch.title, src: patch.src }]
    const now = look.patch(patch.id)
    return now?.kind === 'shown' ? [{ id: patch.id, title: patch.title, src: now.src }] : []
  })
  const marks = Object.fromEntries(
    gameStates.map(({ patch, state: now }) => [patch.id, now && patchMarkText(now)]),
  )
  const gameBox = () => bar.current?.querySelector<HTMLInputElement>('[data-game-box]')

  /** Sends a box (or a clear) to be saved, showing it at once and taking it back if it fails. */
  const commit = (area: AreaRow, box: AreaBox | null) => {
    if (put || inRow === null) return
    const asked = { box, on: drawnOn }
    setPending((now) => ({ ...now, [area.id]: asked }))
    const undo = (reason: string) => {
      setPending((now) => {
        if (now[area.id] !== asked) return now
        const { [area.id]: _gone, ...rest } = now
        return rest
      })
      setFailure(unlessStopped(reason, areaSaveFailedText(area.title, reason)))
    }
    save.mutate(
      // The picture it was marked on: the server may have heard of a newer one than this page.
      { area: area.id, box, of: size, ...(row.cut && { cut: row.cut }), take: inRow },
      {
        onSuccess: (result) => {
          if (result.ok) {
            setFailure(null)
            return
          }
          undo(problemLine(result.problems[0]) ?? 'the studio could not save it')
        },
        onError: (error) => undo(error.message),
      },
    )
  }

  const focusRow = (id: string) => requestAnimationFrame(() => rowButtons.current[id]?.focus())

  const screenOf = (event: PointerEvent): Point => ({ x: event.clientX, y: event.clientY })

  // A drag stops at what is in view: the pointer is held inside the window, and the page never scrolls by itself.
  const pointAt = (event: PointerEvent) =>
    pointOnPicture(
      clampToWindow(
        { x: event.clientX, y: event.clientY },
        { width: window.innerWidth, height: window.innerHeight },
        bar.current?.getBoundingClientRect().bottom ?? 0,
      ),
      stage.current!.getBoundingClientRect(),
      size,
    )

  /** Selects an area; when its box is out of sight the page scrolls smoothly just far enough to show it below the bar. */
  const choose = (id: string) => {
    // Drawn before measuring: the chosen area's buttons can add a line to the bar.
    flushSync(() => select(id))
    const box = stage.current?.querySelector(`[data-area="${CSS.escape(id)}"]`)
    if (!box || !bar.current) return
    const top = revealDelta(
      box.getBoundingClientRect(),
      bar.current.getBoundingClientRect().bottom,
      window.innerHeight,
    )
    if (top !== 0) window.scrollBy?.({ top, behavior: 'smooth' })
  }

  const down = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || event.ctrlKey || !marking || clean || put) return
    event.preventDefault()
    const at = pointAt(event)
    const handle = (event.target as HTMLElement).dataset?.handle as Handle | undefined
    const boxes = areas.flatMap((a) => (a.box ? [{ id: a.id, box: a.box }] : []))
    const tagged = (event.target as HTMLElement).closest?.('[data-tag-of], [data-point-of]')
    const clicked =
      tagged?.getAttribute('data-tag-of') ??
      tagged?.getAttribute('data-point-of') ??
      smallestAt(boxes, at)
    const onPoint = tagged?.getAttribute('data-point-of') === current?.id
    let next: Gesture | null = null
    if (current && current.box && onPoint) {
      next = {
        mode: 'point',
        area: current.id,
        start: at,
        screen: { x: event.clientX, y: event.clientY },
        origin: current.box,
        preview: current.box,
        moved: false,
        clicked: null,
      }
    } else if (current && current.box && handle) {
      next = {
        mode: 'resize',
        area: current.id,
        start: at,
        screen: { x: event.clientX, y: event.clientY },
        origin: current.box,
        handle,
        preview: current.box,
        moved: false,
        clicked: null,
      }
    } else if (current && current.box && smallestAt([{ id: current.id, box: current.box }], at)) {
      next = {
        mode: 'move',
        area: current.id,
        start: at,
        screen: { x: event.clientX, y: event.clientY },
        origin: current.box,
        preview: current.box,
        moved: false,
        clicked,
      }
    } else if (current) {
      next = {
        mode: 'draw',
        area: current.id,
        start: at,
        screen: { x: event.clientX, y: event.clientY },
        origin: null,
        preview: null,
        moved: false,
        clicked,
      }
    } else if (clicked) {
      choose(clicked)
      return
    }
    if (!next) return
    event.currentTarget.setPointerCapture?.(event.pointerId)
    setGesture(next)
  }

  const preview = (g: Gesture, at: Point, screen: Point): Gesture => {
    const moved = g.moved || Math.hypot(screen.x - g.screen.x, screen.y - g.screen.y) >= CLICK_SLACK
    if (!moved) return g
    if (g.mode === 'draw') return { ...g, moved, preview: boxFromDrag(g.start, at) }
    if (g.mode === 'point') return { ...g, moved, preview: movePoint(g.origin!, at) }
    if (g.mode === 'move') {
      const shifted = moveBox(g.origin!, at.x - g.start.x, at.y - g.start.y, size)
      return { ...g, moved, preview: keepPoint(g.origin!, shifted) }
    }
    return { ...g, moved, preview: keepPoint(g.origin!, resizeBox(g.origin!, g.handle!, at)) }
  }

  const move = (event: PointerEvent<HTMLDivElement>) => {
    if (gesture) setGesture(preview(gesture, pointAt(event), screenOf(event)))
  }

  const up = (event: PointerEvent<HTMLDivElement>) => {
    if (!gesture) return
    const done = preview(gesture, pointAt(event), screenOf(event))
    setGesture(null)
    const area = areas.find((a) => a.id === done.area)
    if (!area) return
    if (done.preview && done.moved && !same(done.preview, done.origin)) {
      commit(area, done.preview)
      focusRow(area.id)
    } else if (done.clicked && done.clicked !== done.area) {
      choose(done.clicked)
      focusRow(done.clicked)
    } else if (done.clicked) {
      focusRow(done.clicked)
    }
  }

  const keys = (event: KeyboardEvent<HTMLElement>, area: AreaRow) => {
    if (!marking || clean || put || area.id !== selected || !area.box) return
    if (event.target !== rowButtons.current[area.id]) return
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault()
      commit(area, null)
      return
    }
    const nudged = event.altKey ? null : nudgeBox(area.box, event.key, event.shiftKey, size)
    const next = event.altKey
      ? nudgePoint(area.box, event.key)
      : nudged && keepPoint(area.box, nudged)
    if (!next) return
    event.preventDefault()
    if (!same(next, area.box)) commit(area, next)
  }

  const boxes = areas.flatMap((area) => {
    const live = gesture?.area === area.id && gesture.mode !== 'draw' ? gesture.preview : null
    const box = live ?? area.box
    return box ? [{ area, box }] : []
  })
  /** Whether a box is under `limit` screen pixels wide or high (false while the picture is not measured). */
  const under = (box: AreaBox, limit: number) => {
    const shown = stage.current?.getBoundingClientRect()
    return (
      !!shown &&
      shown.width > 0 &&
      ((box.width / size.width) * shown.width < limit ||
        (box.height / size.height) * shown.height < limit)
    )
  }
  /** The box is too small for the full-size point. */
  const small = (box: AreaBox) => under(box, POINT_FULL_AT)
  /** The box is so small that its point would cover it: the dot lets presses through to the box. */
  const tiny = (box: AreaBox) => under(box, POINT_PASS_THROUGH)
  const drawing = gesture?.mode === 'draw' ? gesture.preview : null
  const ordered = clean
    ? []
    : [
        ...boxes.filter((b) => b.area.id !== selected),
        ...boxes.filter((b) => b.area.id === selected),
      ]
  /** The chosen take's picture with the patches switched on over it, on the tab and in full screen. */
  const pictures = take && (
    <>
      <img
        className="named-area-take"
        src={gamePicture?.src ?? `/api/images/${encodeURIComponent(row.id)}/takes/${take.n}`}
        alt="The chosen take"
        draggable={false}
        onError={() => {
          if (gamePicture) return look.unreadable(gamePicture.src)
          setUnreadable(take.n)
          look.reread()
        }}
      />
      {layers.map((patch) => (
        <img
          key={patch.id}
          className="named-area-take named-area-patch"
          src={patch.src}
          alt={patch.title}
          draggable={false}
          onError={() => {
            if (look.game) look.unreadable(patch.src)
          }}
        />
      ))}
    </>
  )
  /** A placed box with its name and point; `handles` on the tab, where the selected one resizes. */
  const boxOf = ({ area, box }: (typeof boxes)[number], handles: boolean) => {
    const isSelected = area.id === selected
    const edge = [
      box.y / size.height < 0.08 ? ' low' : '',
      box.x / size.width > 0.5 ? ' right' : '',
    ].join('')
    // Full screen draws the picture large: only an unselected point is small there.
    const smallPoint = !isSelected || (handles && small(box))
    return (
      <div
        key={area.id}
        className={`named-area-box${isSelected ? ' selected' : ''}${edge}`}
        style={placedStyle(box, size)}
        data-area={handles ? area.id : undefined}
      >
        <span title={area.title} data-tag-of={area.id}>
          {areaTagText(area.title)}
        </span>
        {handles &&
          isSelected &&
          HANDLES.map((handle) => (
            <i key={handle} className={`handle handle-${handle}`} data-handle={handle} />
          ))}
        {/* After the handles, so a point on a corner or a side is pressed, not the handle. */}
        <i
          className={`area-point${smallPoint ? ' point-small' : ''}${handles && isSelected && tiny(box) ? ' tiny' : ''}`}
          style={pointStyle(box)}
          data-point-of={area.id}
          {...(isSelected
            ? { role: 'img', 'aria-label': `Point of ${area.title}` }
            : { 'aria-hidden': true })}
        />
      </div>
    )
  }
  /** What full screen shows: what the tab shows, the picture or why there is none. */
  const inFull =
    wait && take
      ? {
          name: `Take ${take.n}`,
          view: <LookMessage error={gameWords(wait).error} text={waitText(wait)} />,
        }
      : marking && take
        ? {
            name: `Take ${take.n}`,
            view: (
              <LookBox shape={row}>
                {pictures}
                {ordered.map((b) => boxOf(b, false))}
              </LookBox>
            ),
          }
        : null
  /**
   * The picture's box: the image's shape, as wide as Fine-tune and Patches draw the take (the
   * image's size until there is one), and held by the window under the pinned bar (as-zkky).
   */
  const fit = { shape: row, take: take ?? row, game: row, barHeight }
  return (
    <section className="panel named-areas" aria-label="Named areas">
      {failure && (
        <p className="adopt-error" role="alert">
          {failure}
        </p>
      )}
      {unread && <PicturesUnread error={unread.error} shown />}
      <div className="named-areas-head">
        <h2>Named areas</h2>
        <span className="muted"> · {areasCountText(placedCount, areas.length)}</span>
      </div>
      {onCutEdge.length > 0 && <p className="place-again-line">{CUT_EDGE_LINE}</p>}
      {again.length > 0 && (
        <p className="place-again-line">{placeAgainLine(againTakes, inGame, again.length)}</p>
      )}
      <div className="named-areas-bar" ref={bar}>
        <ul className="named-area-list">
          {areas.map((area) => {
            const isSelected = marking && area.id === selected
            return (
              <li
                key={area.id}
                className={`named-area${isSelected ? ' selected' : ''}`}
                onKeyDown={(event) => keys(event, area)}
              >
                <button
                  type="button"
                  className="named-area-main"
                  ref={(el) => {
                    rowButtons.current[area.id] = el
                  }}
                  {...off(put, why)}
                  title={area.id}
                  // A selected box takes Shift with the arrows to resize, not to step to the next image.
                  data-keeps-shift-arrows={
                    marking && area.id === selected && area.box ? true : undefined
                  }
                  aria-pressed={isSelected}
                  onClick={() => choose(area.id)}
                >
                  <b>{area.title}</b>
                  {area.placed ? (
                    <span className="chip chip-ok">Placed</span>
                  ) : area.onCutEdge || area.elsewhere.length > 0 || area.elsewhereGone ? (
                    <span className="chip chip-attention">Place again</span>
                  ) : (
                    <span className="chip chip-attention">To place</span>
                  )}
                </button>
              </li>
            )
          })}
          {marking && current && (
            <li className="named-area-actions">
              <span className="muted">{current.title}:</span>
              {current.box && !isCentred(current.box) && (
                <button
                  type="button"
                  className="btn named-area-point-centre"
                  {...off(put)}
                  onClick={() => {
                    commit(current, centred(current.box!))
                    focusRow(current.id)
                  }}
                >
                  Centre the point
                </button>
              )}
              {current.placed && (
                <button
                  type="button"
                  className="btn named-area-clear"
                  {...off(put)}
                  onClick={() => {
                    commit(current, null)
                    focusRow(current.id)
                  }}
                >
                  Clear
                </button>
              )}
            </li>
          )}
        </ul>
        {(ready || look.n !== null) && (
          <div className="named-area-switches">
            {look.n !== null && (
              <GameBox
                className="named-area-switch game-box"
                checked={look.game}
                onChange={look.setGame}
              />
            )}
            {ready && patches.length > 0 && <span className="muted">Patches on the picture</span>}
            {(ready ? patches : []).map((patch) =>
              patch.src ? (
                <label key={patch.id} className="named-area-switch">
                  <input
                    type="checkbox"
                    checked={shown.has(patch.id)}
                    onChange={(event) =>
                      setShown((now) => {
                        const next = new Set(now)
                        if (event.target.checked) next.add(patch.id)
                        else next.delete(patch.id)
                        return next
                      })
                    }
                  />
                  {patch.title}
                  {marks[patch.id] && <span className="chip chip-warn">{marks[patch.id]}</span>}
                </label>
              ) : (
                <span key={patch.id} className="named-area-switch-off" title="No take chosen yet">
                  {patch.title}
                </span>
              ),
            )}
            {inFull && (
              <span className="muted named-area-hold">
                Hold S to hide the areas · <kbd>F</kbd> full screen
              </span>
            )}
          </div>
        )}
      </div>
      <div className="named-areas-picture">
        <PatchGaps gaps={gaps} />
        {wait && take ? (
          <>
            <FitPicture {...fit} className="game-wait-frame">
              <GameWait state={wait} onShowModel={() => look.setGame(false)} box={gameBox} />
            </FitPicture>
            <p className="muted named-area-line">Take {take.n}</p>
          </>
        ) : marking && take ? (
          <>
            <FitPicture
              {...fit}
              ref={stage}
              className="named-area-stage"
              onPointerDown={down}
              onPointerMove={move}
              onPointerUp={up}
              onPointerCancel={() => setGesture(null)}
            >
              {pictures}
              {ordered.map((b) => boxOf(b, true))}
              {drawing && !clean && (
                <div className="named-area-box drawing" style={placedStyle(drawing, size)} />
              )}
            </FitPicture>
            <p className="muted named-area-line">
              {gamePicture?.old && <span className="chip chip-warn named-area-old">Old look</span>}
              {areaCaptionText(take.n, current, !look.game)}
            </p>
          </>
        ) : (
          <FitPicture
            {...fit}
            className={`named-area-empty${state === 'loading' || ready ? '' : ' named-area-empty-text'}`}
            role={state === 'loading' || ready ? undefined : 'status'}
          >
            {state === 'unknown' && IMAGE_TAKE_UNKNOWN}
            {state === 'none' && 'Choose a take to mark the areas on it.'}
            {state === 'gone' && `${CHOSEN_UNREADABLE}, so the areas cannot be marked on it.`}
          </FitPicture>
        )}
      </div>
      {fullScreen(inFull, () => {})}
    </section>
  )
}
