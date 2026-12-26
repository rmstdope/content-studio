import { useState } from 'react'
import { isJpegPicture, type ImageRow } from '../../../core/images'
import type { ImageTakeView } from '../../../core/imageTakes'
import { gameCaption, modelCaption } from '../../imagesText'
import { NameSlot } from './LaidOn'
import { GameEdge, TakeCaption, useEdgesPress } from './TakeEdges'

/** Which of a take's pictures the Takes section shows: what the model made, or what the game gets. */
export type Showing = 'model' | 'game'

/** A short stable tag of some text, to tell a picture's address from its address under another look. */
export function tag(text: string): string {
  let hash = 0
  for (const char of text) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  return hash.toString(36)
}

/**
 * Where a take's game's version is, or null while it has none to show (being brought to the look,
 * never brought to it, or the style cannot be used). The look, whether its worn edges are cut or
 * kept and the count of saved choices are in the address: the picture at it changes with them, and
 * a browser keeps what it loaded at an address. `current` is the picture the game has now, for the
 * chosen take.
 */
export function gameSource(
  id: string,
  take: ImageTakeView,
  row: ImageRow,
  lookError: string | null,
  current = false,
  saved = 0,
): string | null {
  const base = `/api/images/${encodeURIComponent(id)}`
  const edges = take.edges?.state ?? ''
  const laid = row.laidOn ? JSON.stringify(row.laidOn) : ''
  const version = tag(
    `${row.look.key ?? ''}${take.look}${edges}${row.looksOld}${laid}${isJpegPicture(row)}${take.n}/${saved}`,
  )
  if (current) return `${base}/current?v=${version}`
  if (lookError || take.look === 'bringing' || take.look === 'missing') return null
  return `${base}/takes/${take.n}/game?v=${version}`
}

/** Where a take's own picture, what the model made, is. */
export function modelSource(id: string, take: ImageTakeView): string {
  return `/api/images/${encodeURIComponent(id)}/takes/${take.n}`
}

/** What stands for a take's game's version while it is not there, the style being fine. */
export function gameWaitText(look: ImageTakeView['look']): string {
  return look === 'missing' ? "Not brought to the game's look yet." : "Bringing to the game's look…"
}

/**
 * A take's game's version as it is to be shown, on the tab and in full screen: where it is, or what
 * stands for it, in red when the style cannot be used. `current` and `saving` as on `TakePicture`.
 */
export function gameShown(
  id: string,
  take: ImageTakeView,
  row: ImageRow,
  lookError: string | null,
  current = false,
  saving = false,
  saved = 0,
): { src: string } | { src: null; error: boolean; message: string } {
  if (current && saving) return { src: null, error: false, message: '' }
  const src = gameSource(id, take, row, lookError, current, saved)
  if (src) return { src }
  return { src, error: lookError !== null, message: lookError ?? gameWaitText(take.look) }
}

/**
 * A take's one picture, what the model made or what the game gets as `showing` says, as wide as its
 * box but never wider than its own size. `current` shows the picture the game has now instead of the
 * take's own game version (the chosen take, whose version the game may still have under an old
 * look). In place of the game's version it says so while the take is being brought to the look, and
 * says what to fix when the style cannot be used. While the choice of the take shown as
 * `current` is still being saved the game has no such picture yet, so none is asked for. The game's
 * version is captioned and shaped by its own size once it loads, which is the old one for a picture
 * brought to the look before the image's size changed; it is limited to that size, not the image's.
 * While a press keeps or cuts the take's worn edges, the picture's place says it is being brought.
 */
export function TakePicture({
  id,
  take,
  row,
  lookError,
  showing,
  current = false,
  saving = false,
  saved = 0,
  ownList,
}: {
  id: string
  take: ImageTakeView
  row: ImageRow
  lookError: string | null
  /** The image is of a list of no act: its picture is written, not given to the game. */
  ownList?: true | undefined
  showing: Showing
  current?: boolean
  saving?: boolean
  saved?: number
}) {
  const [loaded, setLoaded] = useState<{ src: string; width: number; height: number } | null>(null)
  const edges = useEdgesPress(id, take)
  if (showing === 'model') {
    return (
      <div className="look-side">
        <GameEdge take={take} game={row}>
          <img
            className="image-take-picture"
            src={modelSource(id, take)}
            alt={`Take ${take.n}, what the model made`}
            style={{ maxWidth: take.width, aspectRatio: `${take.width} / ${take.height}` }}
          />
        </GameEdge>
        <TakeCaption
          take={take}
          edges={edges}
          showing="model"
          ownList={ownList}
          text={
            take.edges?.state === 'cut'
              ? `${take.width} × ${take.height}`
              : modelCaption(take.width, take.height, take.cropped)
          }
        />
      </div>
    )
  }
  // While a press on the edges is on its way the game's version is being made again.
  const game = edges.pending
    ? { src: null, error: false, message: gameWaitText('bringing') }
    : gameShown(id, take, row, lookError, current, saving, saved)
  const src = game.src
  const size = loaded && loaded.src === src ? loaded : row
  return (
    <div className="look-side">
      {src ? (
        <NameSlot row={row} width={size.width} carried={current}>
          <img
            className="image-take-picture"
            src={src}
            alt={`Take ${take.n}, what ${ownList ? 'is written' : 'the game gets'}`}
            style={{ maxWidth: size.width, aspectRatio: `${size.width} / ${size.height}` }}
            onLoad={(e) => {
              const { naturalWidth, naturalHeight } = e.currentTarget
              if (naturalWidth && naturalHeight)
                setLoaded({ src, width: naturalWidth, height: naturalHeight })
            }}
          />
        </NameSlot>
      ) : (
        <div
          className={`look-empty${game.src === null && game.error ? ' look-empty-err' : ''}`}
          style={{ maxWidth: row.width, aspectRatio: `${row.width} / ${row.height}` }}
          role={game.src === null && game.error ? 'alert' : 'status'}
        >
          {game.src === null && game.message}
        </div>
      )}
      <TakeCaption
        take={take}
        edges={edges}
        showing="game"
        ownList={ownList}
        text={src ? gameCaption(size.width, size.height, isJpegPicture(row)) : ''}
      />
    </div>
  )
}
