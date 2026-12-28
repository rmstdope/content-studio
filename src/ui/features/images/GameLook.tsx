import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ImageRow } from '../../../core/images'
import { useQueryClient } from '@tanstack/react-query'
import { useImagePatches, useImageTakes } from '../../api'
import { ReadFailed } from '../../api/core'
import { ReadFailedBox, useFirstReadError, useReadError } from '../../components/ReadFailedNotice'
import { gameState, gameWords, patchGapText, type GameGap, type GameState } from '../../gameLook'
import { handFocusOn } from './handFocusOn'

const NOTHING: ReadonlySet<string> = new Set()

/**
 * The choice "What the game gets" of one tab, and where the game's picture of the chosen take and
 * of its patches stands. The tick starts on and lives with the tab; nothing is saved. `n` is the
 * chosen take the tab shows; null when it shows none.
 */
export function useGameLook(row: ImageRow, n: number | null) {
  const [game, setGame] = useState(true)
  const takesQuery = useImageTakes(row.id)
  const patchesQuery = useImagePatches(row.id)
  const { data: takesView } = takesQuery
  const { data: patchView } = patchesQuery
  // Held through a retry, which is no news that a read works again.
  const takesFailed = useReadError(takesQuery) !== null
  const patchesFailed = useReadError(patchesQuery) !== null
  const client = useQueryClient()
  // Pictures that failed to load, forgotten when another take is chosen, when they are asked again.
  const [failed, setFailed] = useState({ take: n, epoch: 0, srcs: NOTHING })
  if (failed.take !== n) setFailed({ take: n, epoch: failed.epoch + 1, srcs: NOTHING })
  // And once a read works again: what kept it from being read kept its pictures too.
  const forget = () =>
    setFailed((now) => (now.srcs.size ? { ...now, epoch: now.epoch + 1, srcs: NOTHING } : now))
  useReadAgain(takesFailed, forget)
  useReadAgain(patchesFailed, forget)

  const takes = takesView && 'takes' in takesView ? takesView : null
  const patches = patchView && 'patches' in patchView ? patchView : null
  const base = `/api/images/${encodeURIComponent(row.id)}`
  const opts = { unreadable: failed.srcs, epoch: failed.epoch }

  /** The chosen take's game picture; null while there is no chosen take or the takes are being read. */
  const take: GameState | null =
    n === null || (!takesView && !takesFailed)
      ? null
      : !takes
        ? // Takes that cannot be read say so, rather than leave an empty stage for good.
          { kind: 'lost' }
        : gameState(
            `${base}/takes/${n}`,
            n,
            takes.takes.find((t) => t.n === n),
            {
              ...opts,
              lookKey: row.look.key,
              lookError: takes.lookError,
              row,
            },
          )

  /** The game picture of a patch's chosen take; null while it has none. */
  const patch = (id: string): GameState | null => {
    const work = patches?.patches.find((p) => p.id === id)
    const m = work?.chosen.known ? work.chosen.take : null
    if (!patches || m === null) return null
    const state = gameState(
      `${base}/patches/${encodeURIComponent(id)}/takes/${m}`,
      m,
      work!.takes.find((t) => t.n === m),
      { ...opts, lookKey: patches.lookKey, lookError: null, row: null },
    )
    // While the patches cannot be read, that is why, and the box says it.
    return state.kind === 'lost' && patchesFailed ? null : state
  }

  /** Reads the takes and patches again: what kept a picture from loading may keep them too. */
  const reread = () => {
    void client.invalidateQueries({ queryKey: ['image-takes', row.id] })
    void client.invalidateQueries({ queryKey: ['image-patches', row.id] })
  }

  return {
    game,
    setGame,
    /** The take the game shows; null when none is chosen or that is not known. */
    n,
    take,
    patch,
    /** A game picture failed to load. */
    unreadable: (src: string) => {
      setFailed((now) => ({ ...now, srcs: new Set([...now.srcs, src]) }))
      reread()
    },
    reread,
  }
}

const NOT_ASKED = { data: undefined, error: null, isFetching: false }

/** Calls `again` when a read that had `failed` works again, so that what it kept is asked anew. */
export function useReadAgain(failed: boolean, again: () => void) {
  useEffect(() => {
    if (!failed) again()
  }, [failed])
}

/**
 * Why the reads that a tab's picture of image `id` comes from failed: `all` of them, and the
 * `takes` alone; null when they did not. The takes count only with a chosen take (`chosen`):
 * without one the tab shows nothing of them.
 */
export function usePicturesUnread(id: string, chosen: boolean) {
  const patches = useImagePatches(id)
  const takes = useImageTakes(id)
  const all = useFirstReadError(patches, chosen ? takes : NOT_ASKED)
  const error = useReadError(chosen ? takes : NOT_ASKED)
  return { all, takes: error ? { error, shown: takes.data !== undefined } : null }
}

/**
 * Whether the box for that failure takes the tab's place: nothing was read before, or a picture is
 * then lost (`lost`), which is for the read's reason and no cause to un-choose the take.
 */
export function unreadTakesOver(
  unread: ReturnType<typeof usePicturesUnread>['all'],
  lost: boolean,
) {
  return unread !== null && (!unread.shown || (lost && unread.error instanceof ReadFailed))
}

/** The folder or file a tab's pictures could not be read for, and why. */
export function PicturesUnread({ error, shown }: { error: Error; shown: boolean }) {
  return <ReadFailedBox what="The takes could not be read" error={error} shown={shown} />
}

/** The box "What the game gets". `data-game-box` is how focus is handed back to it. */
export function GameBox({
  checked,
  onChange,
  className,
}: {
  checked: boolean
  onChange: (on: boolean) => void
  className: string
}) {
  return (
    <label className={className}>
      <input
        type="checkbox"
        data-game-box
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      What the game gets
    </label>
  )
}

/**
 * Why the game's picture is not there, in its place, with the way to what the model made. Focus
 * goes to the box after the press, and when the message is taken away from under the button.
 */
export function GameWait({
  state,
  onShowModel,
  box,
}: {
  state: Exclude<GameState, { kind: 'shown' }>
  onShowModel: () => void
  /** The box to hand focus to. */
  box: () => HTMLElement | null | undefined
}) {
  const words = gameWords(state)
  const button = useRef<HTMLButtonElement>(null)
  const target = useRef(box)
  target.current = box
  useLayoutEffect(() => {
    const own = button.current
    return () => {
      if (own && document.activeElement === own) handFocusOn(() => target.current())
    }
  }, [])
  return (
    <div
      className={words.error ? 'game-wait game-wait-err' : 'game-wait'}
      role={words.error ? 'alert' : 'status'}
    >
      <strong>{words.title}</strong>
      {words.detail && <span>{words.detail}</span>}
      <button
        ref={button}
        type="button"
        className="btn"
        onClick={() => {
          onShowModel()
          handFocusOn(() => target.current())
        }}
      >
        Show what the model made
      </button>
    </div>
  )
}

/** One amber line for each patch that is switched on and not on the picture, in the switches' order. */
export function PatchGaps({ gaps }: { gaps: { id: string; title: string; kind: GameGap }[] }) {
  return (
    <>
      {gaps.map((gap) => {
        const words = patchGapText(gap.kind, gap.title)
        return (
          <p key={gap.id} className="game-gap notice-warn">
            <strong>{words.lead}</strong> {words.rest}
          </p>
        )
      })}
    </>
  )
}
