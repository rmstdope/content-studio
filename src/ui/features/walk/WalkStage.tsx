import { useState } from 'react'
import type { ImageRow } from '../../../core/images'
import { effectPlays, effectValues, tieState, type TiePatch } from '../../../core/motion'
import { zoomLook, zoomValues } from '../../../core/zoom'
import { useMotionRenderer } from '../../api'
import { gameWords } from '../../gameLook'
import { routeHref } from '../../route'
import { WALK } from '../../walkText'
import { useGameLook } from '../images/GameLook'
import { MotionStage, type StageEffect } from '../images/MotionStage'

/** The picture's box: the picture's own shape, with a message, an amber note or the picture in it. */
function Frame({ row, children }: { row: ImageRow | null; children: React.ReactNode }) {
  const ratio = row && row.height > 0 ? row.width / row.height : 16 / 9
  return (
    <div className="walk-frame">
      <div className="walk-wrap" style={{ aspectRatio: String(ratio) }}>
        {children}
      </div>
    </div>
  )
}

/** A message in the picture's place. */
function Words({
  title,
  detail,
  link,
  error,
}: {
  title: string
  detail?: string
  link?: { href: string; text: string }
  error?: boolean
}) {
  return (
    <div
      className={error ? 'walk-words walk-words-err' : 'walk-words'}
      role={error ? 'alert' : 'status'}
    >
      <strong>{title}</strong>
      {detail && <span className="muted">{detail}</span>}
      {link && (
        <a className="btn" href={link.href}>
          {link.text}
        </a>
      )}
    </div>
  )
}

/**
 * The place's picture as the player first meets it: the chosen take in the game's version with no
 * patches on, moving as the game moves it (the effects, spots and slow zoom saved for it), or the
 * words for why there is none. Without a movement renderer it is still, with an amber note when
 * the project names one that cannot be loaded.
 */
export function WalkStage({ row, act }: { row: ImageRow | null; act: string }) {
  if (row === null) {
    return (
      <Frame row={null}>
        <Words title={WALK.notListed} />
      </Frame>
    )
  }
  return <ChosenStage row={row} act={act} />
}

/** The stage of an image the game lists. */
function ChosenStage({ row, act }: { row: ImageRow; act: string }) {
  const page = routeHref({ view: 'images', page: 'image', image: row.id, from: act })
  const n = row.chosen.known ? row.chosen.take : null
  const look = useGameLook(row, n)
  const { state: motion } = useMotionRenderer(true)
  const [lost, setLost] = useState(false)
  if (n === null) {
    return (
      <Frame row={row}>
        <Words title={WALK.noPicture} link={{ href: page, text: WALK.makeOne }} />
      </Frame>
    )
  }
  if (lost) {
    return (
      <Frame row={row}>
        <Words title={WALK.pictureLost} error link={{ href: page, text: WALK.openPage }} />
      </Frame>
    )
  }
  const game = look.take
  if (game === null) {
    return (
      <Frame row={row}>
        <Words title={WALK.loading} />
      </Frame>
    )
  }
  if (game.kind !== 'shown') {
    const words = gameWords(game)
    return (
      <Frame row={row}>
        <Words
          title={words.title}
          detail={words.detail}
          error={words.error}
          link={{ href: page, text: WALK.openPage }}
        />
      </Frame>
    )
  }
  const ready = motion.status === 'ready'
  const ties: TiePatch[] = row.patches.map((p) => ({ id: p.id, title: p.title, hasTake: true }))
  const playing: StageEffect[] = ready
    ? motion.module.types
        .filter(
          (t) =>
            row.effects[t.type]?.on && effectPlays(tieState(row.effects[t.type]!, ties, new Set())),
        )
        .sort((a, b) => (a.type < b.type ? -1 : 1))
        .map((t) => {
          const { settings, mark } = row.effects[t.type]!
          const spot = t.placement === 'fixed' ? undefined : row.effects[t.type]!.spot
          return {
            kind: t.type,
            settings: effectValues(t, settings),
            ...(spot && { spot }),
            ...(spot && mark && { mark }),
          }
        })
    : []
  return (
    <Frame row={row}>
      <div className="walk-stage">
        <MotionStage
          layers={{ src: game.src, size: { width: row.width, height: row.height }, patches: [] }}
          module={ready ? motion.module : null}
          effects={playing}
          paused={false}
          running
          zoom={zoomLook(row.zoom ?? zoomValues(undefined))}
          onMissing={() => {
            setLost(true)
          }}
        />
      </div>
      {motion.status === 'loading' && (
        <div className="walk-over" role="status">
          {WALK.loading}
        </div>
      )}
      {motion.status === 'failed' && (
        <div className="walk-note" role="alert">
          {WALK.still}
        </div>
      )}
    </Frame>
  )
}
