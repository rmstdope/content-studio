import { useEffect, useMemo, useRef, useState } from 'react'
import type { ImageRow } from '../../../core/images'
import { draftOf } from '../../../core/sceneEdit'
import type { SceneAct } from '../../../core/scenes'
import type { ProjectSummary } from '../../../core/summary'
import {
  effectsText,
  linesNaming,
  nextLine,
  walkPlaces,
  type WalkLine,
  type WalkPlace,
} from '../../../core/walk'
import { clipUrl, usePart } from '../../api'
import { PageHeader } from '../../components/PageHeader'
import { PlayIcon, StopIcon } from '../../components/icons'
import { useClipPlayer } from '../../components/useClipPlayer'
import { shortTitle } from '../../format'
import { off } from '../../off'
import { pagerFor } from '../../pager'
import { routeHref, type WalkRoute } from '../../route'
import { playSceneOf, useScenePlay } from '../../sceneRun'
import {
  elsewhere,
  failedCount,
  lineLabel,
  noLines,
  noPlaces,
  walkCrumb,
  WALK,
} from '../../walkText'
import { walkKey } from '../../walkKeys'
import { LanguageSwitch } from '../lines/LanguageSwitch'
import { WalkStage } from './WalkStage'

/** Keeps the value it had when `key` last changed: what the page shows holds still until the next step. */
function useHeldAt<T>(key: string, value: T): T {
  const [held, setHeld] = useState({ key, value })
  if (held.key !== key) {
    setHeld({ key, value })
    return value
  }
  return held.value
}

/** The words that stand in for an act with no places, linking on to its Scenes page. */
function NoPlaces({ act, state }: { act: SceneAct; state: 'missing' | 'invalid' | 'empty' }) {
  const name = shortTitle(act.title)
  const words = noPlaces(state, name)
  return (
    <>
      <header className="page-header">
        <div>
          <span className="crumbs">{walkCrumb(name)}</span>
          <h1 tabIndex={-1}>{WALK.name}</h1>
        </div>
      </header>
      <section className="panel scene-notice">
        <strong>{words.title}</strong>
        {words.detail && <span className="muted">{words.detail}</span>}
        <a className="btn" href={routeHref({ view: 'scenes', page: 'act', part: act.id })}>
          {name} Scenes
        </a>
      </section>
    </>
  )
}

/**
 * An act's Walk through page: its places one after another as the player meets them (§8.13). The
 * place is in the address; sound, the open line and the language of lines are the page's. It reads
 * and plays, and changes nothing.
 */
export function WalkPage({
  act,
  route,
  summary,
}: {
  act: SceneAct
  route: WalkRoute
  summary: ProjectSummary
}) {
  const name = shortTitle(act.title)
  // A list the game has not written (or cannot be read) is no list: music stands in only for an empty one.
  const places = act.state === 'ok' ? walkPlaces(act) : []
  if (places.length === 0) {
    const state =
      act.state === 'invalid' ? 'invalid' : act.state === 'missing' ? 'missing' : 'empty'
    return <NoPlaces act={act} state={state} />
  }
  const place = (route.page === 'act' && places.find((p) => p.id === route.place)) || places[0]!
  return (
    <Walk act={act} name={name} places={places} place={place} route={route} summary={summary} />
  )
}

/** The walk of an act that has places. */
function Walk({
  act,
  name,
  places,
  place,
  route,
  summary,
}: {
  act: SceneAct
  name: string
  places: WalkPlace[]
  place: WalkPlace
  route: WalkRoute
  summary: ProjectSummary
}) {
  const language = route.page === 'act' ? route.language : undefined
  const scenes = summary.scenes!
  const imageRow: ImageRow | null =
    summary.images?.acts.find((a) => a.id === act.id)?.rows.find((r) => r.id === place.id) ?? null
  // What a place shows and plays is what the studio had when it was stepped to; a change meanwhile
  // is seen at the next step, and never cuts off a sound already playing.
  const shown = useHeldAt(place.id, { act, place, imageRow, effects: scenes.effects })
  const sound = shown.place.sound
  const draft = useMemo(() => draftOf(sound), [sound])
  const play = useScenePlay(sound, shown.act, draft, shown.effects, () => {})
  const [started, setStarted] = useState(false)
  const [lastLine, setLastLine] = useState<number | null>(null)
  const clip = useClipPlayer()

  // The recorded lines of the act that name the place.
  const part = usePart(act.id, true, language).data
  const lines: WalkLine[] = useMemo(
    () =>
      part && 'part' in part && part.ok
        ? part.part.lines.map((l) => ({
            key: l.key,
            speaker: summary.characters.find((c) => c.id === l.speaker)?.name ?? l.speaker,
            text: l.text,
            file: l.file,
          }))
        : [],
    [part, summary.characters],
  )
  const offered = useMemo(() => linesNaming(place.name, lines), [place.name, lines])

  // Stepping away stops the line; leaving the page stops it too (the player's own cleanup).
  const { stop } = clip
  useEffect(() => {
    stop()
    setLastLine(null)
  }, [place.id, stop])
  // A voice dips the place's sound under it.
  const { duck } = play
  const speaking = clip.playing !== null
  useEffect(() => duck(speaking), [speaking, duck])

  const heard = playSceneOf(shown.act, draft, shown.effects, null)
  const nothing = heard.music.url === null && heard.rows.every((r) => r.url === null)
  const running = play.phase !== 'stopped'

  const toggleSound = () => {
    if (nothing && !running) return
    setStarted(true)
    play.toggle()
  }
  const playLine = () => {
    if (clip.playing !== null) return clip.stop()
    const next = nextLine(offered.lines.length, lastLine)
    if (next === null) return
    setLastLine(next)
    clip.toggle(offered.lines[next]!.key, clipUrl(act.id, offered.lines[next]!.file!, language))
  }
  const handlers = useRef({ toggleSound, playLine })
  handlers.current = { toggleSound, playLine }
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target
      if (event.defaultPrevented || event.repeat || !(target instanceof Element)) return
      const what = walkKey({
        key: event.key,
        modifier: event.metaKey || event.ctrlKey || event.altKey,
        target: {
          tagName: target.tagName,
          isContentEditable: (target as HTMLElement).isContentEditable,
          closest: (selector) => target.closest(selector),
        },
      })
      if (what === null) return
      event.preventDefault()
      if (what === 'sound') handlers.current.toggleSound()
      else handlers.current.playLine()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  const step = (p: WalkPlace) => ({
    name: p.name,
    href: routeHref({ view: 'walk', page: 'act', part: act.id, place: p.id, language }),
  })
  const pager = pagerFor(places, place.id, step)
  const music = sound.music
  const track = shown.act.tracks.find((t) => t.id === music.track)
  const effectCount = sound.effects.length
  const failedEffects = sound.effects.filter((_, i) => {
    const url = heard.rows[i]?.url
    return url != null && play.failed.has(url)
  }).length
  const musicFailed = heard.music.url !== null && play.failed.has(heard.music.url)
  const shownLine = clip.playing !== null ? lastLine : nextLine(offered.lines.length, lastLine)
  const line = shownLine === null ? null : offered.lines[shownLine]
  const imageHref = shown.imageRow
    ? routeHref({ view: 'images', page: 'image', image: shown.imageRow.id, from: act.id })
    : null

  return (
    <>
      <PageHeader
        title={
          <>
            <span className="crumbs">{walkCrumb(name)}</span>
            <h1 tabIndex={-1}>{place.name}</h1>
          </>
        }
        actions={
          summary.languages.length > 1 && (
            <LanguageSwitch
              tabs={summary.languages.map((l) => ({
                id: l.id,
                name: l.name,
                count: null,
                dimmed: false,
              }))}
              active={language ?? summary.languages[0]!.id}
              onChoose={(id) => {
                window.location.hash = routeHref({
                  view: 'walk',
                  page: 'act',
                  part: act.id,
                  place: place.id,
                  language: id,
                })
              }}
            />
          )
        }
        pager={pager}
      />
      <WalkStage key={shown.place.id} row={shown.imageRow} act={act.id} />
      <div className="walk-row" role="group" aria-label="What the player meets here">
        <span className="walk-play">
          <button
            className={running ? 'icon-btn music-stop' : 'icon-btn'}
            type="button"
            aria-label={running ? 'Stop the place’s sound' : 'Play the place’s sound'}
            {...off(nothing && !running && WALK.nothing)}
            onClick={toggleSound}
          >
            {running ? <StopIcon /> : <PlayIcon />}
          </button>
          {play.phase === 'loading' && <span className="muted">{WALK.loading}</span>}
        </span>
        <div className="walk-item">
          <span className="walk-label">
            {imageHref ? <a href={imageHref}>Picture</a> : 'Picture'}
          </span>
          <span className="walk-value">
            {!shown.imageRow
              ? WALK.notInList
              : shown.imageRow.chosen.known && shown.imageRow.chosen.take === null
                ? WALK.noneChosen
                : shown.imageRow.title}
          </span>
        </div>
        <div className="walk-item">
          <span className="walk-label">
            {music.track ? (
              <a href={routeHref({ view: 'music', page: 'track', track: music.track })}>Music</a>
            ) : (
              'Music'
            )}
          </span>
          <span className="walk-value">
            {music.track === null
              ? WALK.noMusic
              : !(track?.playable ?? music.playable)
                ? WALK.noTake
                : (music.name ?? music.track)}
          </span>
          {musicFailed && <span className="walk-fail">{WALK.failed}</span>}
        </div>
        <div className="walk-item">
          <span className="walk-label">
            {place.scene ? (
              <a
                href={routeHref({
                  view: 'scenes',
                  page: 'act',
                  part: act.id,
                  scene: place.scene.id,
                })}
              >
                Scene
              </a>
            ) : (
              'Scene'
            )}
          </span>
          <span className="walk-value">
            {place.scene
              ? effectsText(effectCount, sound.effects.filter((e) => e.silent).length)
              : WALK.noEffects}
          </span>
          {failedEffects > 0 && <span className="walk-fail">{failedCount(failedEffects)}</span>}
        </div>
        <div className="walk-item walk-line">
          <span className="walk-label">
            <a href={routeHref({ view: 'lines', part: act.id, language })}>Line</a>
          </span>
          {line && shownLine !== null ? (
            <>
              <span className="walk-value">“{line.text}”</span>
              <span className="muted">
                {lineLabel(shownLine, offered.lines.length, line.speaker)}
              </span>
              {!offered.named && (
                <>
                  <span className="muted">{WALK.noLineNames}</span>
                  <span className="muted">{elsewhere(name, line.speaker)}</span>
                </>
              )}
            </>
          ) : (
            <span className="walk-value">{noLines(name)}</span>
          )}
          {line && (
            <button
              className={clip.playing !== null ? 'icon-btn music-stop' : 'icon-btn'}
              type="button"
              aria-label={clip.playing !== null ? 'Stop the line' : 'Play the line'}
              onClick={playLine}
            >
              {clip.playing !== null ? <StopIcon /> : <PlayIcon />}
            </button>
          )}
        </div>
      </div>
      <p className="muted walk-hint">
        {nothing && !running ? WALK.nothing : started ? WALK.hintAfter : WALK.hintBefore}
      </p>
      <nav className="walk-strip" aria-label="Places">
        {places.map((p) => (
          <StripItem
            key={p.id}
            place={p}
            open={p.id === place.id}
            href={step(p).href}
            picture={
              summary.images?.acts.find((a) => a.id === act.id)?.rows.find((r) => r.id === p.id) ??
              null
            }
          />
        ))}
      </nav>
    </>
  )
}

/** One small still picture of a place in the strip; the open one is outlined and kept in view. */
function StripItem({
  place,
  open,
  href,
  picture,
}: {
  place: WalkPlace
  open: boolean
  href: string
  picture: ImageRow | null
}) {
  const link = useRef<HTMLAnchorElement>(null)
  const [broken, setBroken] = useState(false)
  useEffect(() => {
    const item = link.current
    const box = item?.parentElement
    if (!open || !item || !box) return
    const inner = item.getBoundingClientRect()
    const outer = box.getBoundingClientRect()
    if (inner.left < outer.left) box.scrollLeft += inner.left - outer.left
    else if (inner.right > outer.right) box.scrollLeft += inner.right - outer.right
  }, [open])
  const n = picture?.chosen.known ? picture.chosen.take : null
  return (
    <a
      ref={link}
      className="walk-thumb"
      href={href}
      aria-current={open ? 'location' : undefined}
      title={place.name}
    >
      {picture && n !== null && !broken ? (
        <img
          src={`/api/images/${encodeURIComponent(picture.id)}/takes/${n}/game`}
          alt=""
          loading="lazy"
          onError={() => setBroken(true)}
        />
      ) : (
        <span className="walk-hatch" />
      )}
      <span className="walk-thumb-name">{place.name}</span>
    </a>
  )
}
