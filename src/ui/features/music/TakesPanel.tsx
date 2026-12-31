import { ReadFailedBox, useReadError } from '../../components/ReadFailedNotice'
import { useAfterSaved } from '../../useAfterSaved'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { acceptable, changedAdvice } from '../../../core/musicChoose'
import { ChangedBox } from '../../components/ChangedBox'
import { fadesLine, heardAs } from '../../../core/fades'
import { trackFor, type MusicListSummary, type TrackRow } from '../../../core/music'
import {
  hasNowhere,
  moveTargets,
  movedFromLine,
  movedLineParts,
  nowhereLine,
} from '../../../core/musicMove'
import { shortTitle } from '../../../core/title'
import { MEASURE_TOOLS_MISSING_LINE, bestFitOrder } from '../../../core/musicMeasure'
import { useTakeOrder } from '../../takeOrder'
import { MeasureChips, OrderSwitch, TakeMeasureNote } from './TakeMeasure'
import {
  MAX_TAKES_AT_ONCE,
  SEAM_SECONDS,
  type MakingView,
  type MusicTakesView,
  type TakeView,
} from '../../../core/musicTake'
import {
  MUSIC_GROUPS,
  canMake as canMakeTrack,
  eachWords,
  makeTakesWords,
  menuEntry,
  missingOnTrack,
  shortMenuLabel,
  takeCountEntry,
  takesCount,
  takesButton,
  tooLongOnTrack,
  type MusicModelId,
  MUSIC_MODELS,
  lengthReason,
  musicModel,
} from '../../../core/musicModels'
import { GIT_MISSING_WHY } from '../../../core/computer'
import { PC_NO_CARD, pcCannotRunLine, pcNeedsCardLine, pcNeedsGitLine } from '../../../core/pcMusic'
import {
  NO_LIKE_MODEL,
  canStartFromTake,
  cantStartEntry,
  earlierLikeLine,
  goneWhy,
  likeFailedHeading,
  likeModel,
  noSoundWhy,
  switchedLine,
  type LikeView,
} from '../../../core/moreLike'
import {
  MoreLikeButton,
  MoreLikeChoices,
  OriginLine,
  useMoreLike,
  type LikeSlots,
} from '../../components/MoreLike'
import {
  useAcceptTrackChange,
  useChooseTake,
  useDropTake,
  useMakeTakes,
  useMusicMaking,
  useMusicTakes,
  useStopTakes,
} from '../../api'
import { openTracking } from '../../components/openTracking'
import { Problems } from '../../components/Problems'
import { TakesHead } from '../../components/TakesHead'
import { useClipPlayer } from '../../components/useClipPlayer'
import {
  failureLine,
  closeFadesFirst,
  makeWaitWhy,
  MUSIC_LOCK_UNREAD,
  musicMakeWhy,
  LOADING_NOTE,
  progressOf,
  timeLeftText,
  WAIT_FOR_CHANGE,
} from '../../musicTakesText'
import { earlierTag } from '../../musicStyleText'
import { off } from '../../off'
import { routeHref } from '../../route'
import { FadesEditor } from './FadesEditor'
import { InTheGame, Wave } from './InTheGame'
import {
  cutShares,
  playedSeconds,
  takeLength,
  takeSoundUrl,
  TrimmedTag,
  useTrimControl,
  wavePosition,
} from './trimSilence'
import type { SaveWordsNow } from '../images/WordsField'
import { MoveTakeDialog } from './MoveTakeDialog'
import { TrackActionsContext, useTrackActions, useTrackActionsState } from '../../trackActions'

/**
 * A track's Takes panel: the takes made, played from the start and, for a loop, around their
 * seam; the ones being made; and "Make 2 takes" (the count is the menu's: 1 to 6) when there are none yet. A take that failed says
 * why, with Try again; when no music can be made, it says why and links Setup.
 */
export function TakesPanel({
  track,
  lists,
  saveBrief,
}: {
  track: TrackRow
  /** Every list of the game's music, for where a take can move to. */
  lists: readonly MusicListSummary[]
  /** Sees the brief saved: whether it was, or null with nothing to save. */
  saveBrief?: SaveWordsNow
}) {
  const trackId = track.id
  const takes = useMusicTakes(trackId)
  const unread = useReadError(takes)
  const make = useMakeTakes(trackId)
  const stop = useStopTakes(trackId)
  const accept = useAcceptTrackChange(trackId)
  const actions = useTrackActionsState()
  const player = useClipPlayer()
  const [order, setOrder] = useTakeOrder()
  const view = takes.data
  const making = useMusicMaking().data ?? {}
  // The take the Move… dialog is open for, and where the last move went; neither outlives the page.
  const [moving, setMoving] = useState<number | null>(null)
  const [moved, setMoved] = useState<{ n: number; id: string; became: number } | null>(null)
  const movedLine = useRef<HTMLDivElement>(null)
  const openers = useRef(new Map<number, HTMLButtonElement>())
  const refocus = useRef<number | null>(null)
  // The take whose fades are open (one editor at a time), and the Fades… buttons to give focus back to.
  const [fading, setFading] = useState<number | null>(null)
  const fadeOpeners = useRef(new Map<number, HTMLButtonElement>())
  const refocusFades = useRef<number | null>(null)
  useEffect(() => {
    if (fading === null && refocusFades.current !== null) {
      fadeOpeners.current.get(refocusFades.current)?.focus()
      refocusFades.current = null
    }
  }, [fading])
  /** Closes the fades editor and returns focus to its take's Fades… button. */
  const closeFades = (n: number) => {
    refocusFades.current = n
    setFading(null)
  }
  const fadesOpener = (n: number) => (button: HTMLButtonElement | null) => {
    if (button) fadeOpeners.current.set(n, button)
    else fadeOpeners.current.delete(n)
  }
  useEffect(() => {
    if (moved) movedLine.current?.focus()
  }, [moved])
  useEffect(() => {
    // Back to the Move… button of the take the dialog was closed on, once it is drawn again.
    if (moving === null && refocus.current !== null) {
      openers.current.get(refocus.current)?.focus()
      refocus.current = null
    }
  }, [moving])
  // The pick holds while the page stays open; until there is one, the project's model.
  const [picked, setPicked] = useState<MusicModelId | null>(null)
  // How many takes the next press makes: 2 at first, then the pick, while the page stays open.
  const [count, setCount] = useState(2)
  // Whether the model menu's list is probably open: then every entry reads in full.
  const [listOpen, setListOpen] = useState(false)
  const [countOpen, setCountOpen] = useState(false)
  const { waiting: waitingForTop, afterSaved } = useAfterSaved(saveBrief)
  // The choices' own press waits apart from the other Makes: only it keeps them from closing.
  const { waiting: waitingForLike, afterSaved: afterLikeSaved } = useAfterSaved(saveBrief)
  const waitingForBrief = waitingForTop || waitingForLike
  // More like this: its own press, so its failure shows in the choices, and the model picked there.
  const like = useMoreLike(2)
  const likeMake = useMakeTakes(trackId)
  const [likePick, setLikePick] = useState<MusicModelId | null>(null)
  const [likeListOpen, setLikeListOpen] = useState(false)
  const [likeCountOpen, setLikeCountOpen] = useState(false)
  if (!view)
    return unread ? (
      <ReadFailedBox what="The takes could not be read" error={unread} shown={false} />
    ) : (
      <section className="panel">Loading takes…</section>
    )
  if (!('making' in view))
    return <Problems title="The takes could not be listed" problems={view.problems} />
  const { generator } = view
  // The chosen take is shown above, in the game's block; the cards are the others.
  // While the lock cannot be read no take is known to be in the game: every take is a card.
  const inGame = view.chosen.known ? view.chosen.take : null
  const unsorted = view.takes.filter((take) => take.n !== inGame)
  const others = order === 'fit' ? bestFitOrder(unsorted) : unsorted
  const hasChosen = unsorted.length < view.takes.length
  const none = !others.length && !view.making.length
  const model = picked ?? view.defaultModel
  const about = (id: MusicModelId) => view.models.find((m) => m.id === id)
  /** What this computer changes of a model in a menu: a PC's card and times. */
  const facts = (id: MusicModelId) => about(id)
  const here = about(model)?.installed ?? false
  const noCard = about(model)?.noCard === true
  // The line above Make while the picked model waits for the card, or for git.
  const lacks = noCard ? pcNeedsCardLine(model) : about(model)?.noGit ? pcNeedsGitLine(model) : null
  // A PC lists only what it can run.
  const groups = MUSIC_GROUPS.map((group) => ({
    ...group,
    ids: group.ids.filter((id) => !about(id)?.cannotRun),
  })).filter((group) => group.ids.length)
  const length = { kind: view.kind, seconds: track.seconds }
  const tooLong = tooLongOnTrack(model, length.kind, length.seconds)
  const waitWhy = makeWaitWhy({ making: view.making.length > 0, savingBrief: waitingForBrief })
  // What stops any take being made, in words.
  const generatorWhy = generator.ok ? null : `${generator.message} Setup says what is missing.`
  const makeWhy = musicMakeWhy({
    generator: generatorWhy,
    tooLong,
    missing: lacks ?? (here ? null : missingOnTrack(model)),
    pending: make.isPending,
    making: view.making.length > 0,
    savingBrief: waitingForBrief,
  })
  // Only when some other model could be picked: with none installed, Setup is the answer above.
  // A missing card comes first, then a model too short for the track: downloading would not help.
  // On a PC the model that stands in for the project's own says so.
  const notice = generator.ok
    ? (lacks ??
      tooLong ??
      (!here
        ? missingOnTrack(model)
        : view.standsFor && model === view.defaultModel
          ? pcCannotRunLine(view.standsFor, model)
          : null))
    : null
  const missing = notice ? (
    <span className="takes-missing small" role="status">
      {notice}
    </span>
  ) : null
  const menu: ReactNode = (
    <select
      className="takes-model"
      aria-label="Model for new takes"
      value={model}
      {...off(waitWhy)}
      onChange={(event) => {
        setPicked(event.target.value as MusicModelId)
        setListOpen(false)
      }}
      {...openTracking(setListOpen)}
    >
      {groups.map((group) => (
        <optgroup key={group.heading} label={group.heading}>
          {group.ids.map((id) => {
            const installed = about(id)?.installed ?? false
            return (
              <option
                key={id}
                value={id}
                // The closed menu shows this; the browser lists the entry's own text when open.
                label={
                  id === model && !listOpen
                    ? shortMenuLabel(id, installed, length, facts(id))
                    : undefined
                }
                disabled={
                  !installed ||
                  facts(id)?.noCard ||
                  facts(id)?.noGit ||
                  !canMakeTrack(id, length.kind, length.seconds)
                }
              >
                {menuEntry(id, installed, length, facts(id))}
              </option>
            )
          })}
        </optgroup>
      ))}
    </select>
  )
  const counts = Array.from({ length: MAX_TAKES_AT_ONCE }, (_, i) => i + 1)
  const countMenu: ReactNode = (
    <select
      className="takes-count"
      aria-label="Number of new takes"
      value={count}
      {...off(waitWhy)}
      onChange={(event) => {
        setCount(Number(event.target.value))
        setCountOpen(false)
      }}
      {...openTracking(setCountOpen)}
    >
      {counts.map((n) => (
        // The closed menu shows only the count; the open list shows each entry in full.
        <option key={n} value={n} label={countOpen ? undefined : takesCount(n)}>
          {takeCountEntry(n, model, length)}
        </option>
      ))}
    </select>
  )
  /** Takes are made from the saved brief, so `ask` waits until it is the brief in the fields. */
  const afterBriefSaved = (ask: () => void) => {
    actions.press('make')
    make.reset() // a press that ends up asking for nothing leaves no earlier failure behind
    afterSaved(ask)
  }
  /** Starts the batch the menus say; the count stays as picked. */
  const makeBatch = () => afterBriefSaved(() => make.mutate({ count, model }))
  /** Whether a model can make a take of this track from another take, here. */
  const usableLike = (id: MusicModelId) =>
    (about(id)?.installed ?? false) &&
    !about(id)?.noCard &&
    !about(id)?.noGit &&
    !about(id)?.cannotRun &&
    canMakeTrack(id, length.kind, length.seconds) &&
    canStartFromTake(id)
  const modelIds = MUSIC_MODELS.map((m) => m.id)
  // With no card or no git there is no model to download: Setup has what is missing to show.
  const noLikeWhy = view.models.some((m) => m.noCard)
    ? `${PC_NO_CARD} Setup says what is missing.`
    : view.models.some((m) => m.noGit)
      ? GIT_MISSING_WHY
      : NO_LIKE_MODEL
  // While a press is on its way, its choices cannot be closed.
  const likePending = like.open !== null && (likeMake.isPending || waitingForLike)
  const likeWhy =
    generatorWhy ||
    (view.making.length > 0 &&
      musicMakeWhy({
        generator: null,
        tooLong: null,
        missing: null,
        pending: false,
        making: true,
        savingBrief: false,
      })) ||
    (fading !== null && closeFadesFirst(fading)) ||
    (!modelIds.some(usableLike) && noLikeWhy) ||
    (waitingForBrief && 'The brief is being saved. This turns on when it is.') ||
    (likePending && WAIT_FOR_CHANGE)
  const openLike = (n: number) => {
    likeMake.reset()
    setLikePick(null)
    setFading(null)
    like.setOpen(n)
  }
  const openFades = (n: number) => {
    if (likePending) return
    like.setOpen(null)
    setFading(n)
  }
  /** The choices of "More like this…" for a take, while they are open on it. */
  const likeChoices = (take: TakeView): ReactNode => {
    if (like.open !== take.n) return null
    const made = take.modelId ?? null
    const opensOn = likeModel(made, view.defaultModel, modelIds, usableLike)
    const chosenModel = (likePick && usableLike(likePick) ? likePick : opensOn) ?? view.defaultModel
    const switched =
      !likePick && made && opensOn && !usableLike(made)
        ? switchedLine(
            musicModel(made).name,
            musicModel(opensOn).name,
            !canStartFromTake(made)
              ? 'cant'
              : about(made)?.noGit && !about(made)?.noCard
                ? 'git'
                : canMakeTrack(made, length.kind, length.seconds)
                  ? 'absent'
                  : 'long',
          )
        : null
    const failure = likeMake.isError
      ? likeMake.error.message
      : likeMake.data && !likeMake.data.ok
        ? 'message' in likeMake.data
          ? likeMake.data.message
          : `${likeMake.data.file} could not be used.`
        : null
    const menus = (
      <>
        <select
          className="takes-model"
          aria-label="Model for takes like this one"
          value={chosenModel}
          {...off(likePending && WAIT_FOR_CHANGE)}
          onChange={(event) => {
            setLikePick(event.target.value as MusicModelId)
            setLikeListOpen(false)
          }}
          {...openTracking(setLikeListOpen)}
        >
          {groups.map((group) => (
            <optgroup key={group.heading} label={group.heading}>
              {group.ids.map((id) => {
                const installed = about(id)?.installed ?? false
                const cant = !canStartFromTake(id) && !lengthReason(id, length.kind, length.seconds)
                return (
                  <option
                    key={id}
                    value={id}
                    label={
                      id === chosenModel && !likeListOpen
                        ? shortMenuLabel(id, installed, length, facts(id))
                        : undefined
                    }
                    disabled={!usableLike(id)}
                  >
                    {cant
                      ? cantStartEntry(musicModel(id).name)
                      : menuEntry(id, installed, length, facts(id))}
                  </option>
                )
              })}
            </optgroup>
          ))}
        </select>
        <select
          className="takes-count"
          aria-label="Number of takes like this one"
          value={like.count}
          {...off(likePending && WAIT_FOR_CHANGE)}
          onChange={(event) => {
            like.setCount(Number(event.target.value))
            setLikeCountOpen(false)
          }}
          {...openTracking(setLikeCountOpen)}
        >
          {counts.map((n) => (
            <option key={n} value={n} label={likeCountOpen ? undefined : takesCount(n)}>
              {takeCountEntry(n, chosenModel, length)}
            </option>
          ))}
        </select>
      </>
    )
    return (
      <MoreLikeChoices
        n={take.n}
        closeness={like.closeness}
        onCloseness={like.setCloseness}
        menus={menus}
        count={like.count}
        earlier={earlierTag(take) && earlierLikeLine(take.n, earlierTag(take)!)}
        switched={switched}
        failure={failure}
        pending={likePending}
        makeWhy={
          !usableLike(chosenModel)
            ? noLikeWhy
            : (view.making.length > 0 && likeWhy) ||
              (waitingForTop && 'The brief is being saved. This turns on when it is.')
        }
        onMake={() => {
          likeMake.reset()
          afterLikeSaved(() =>
            likeMake.mutate(
              {
                count: like.count,
                model: chosenModel,
                like: { file: take.file, closeness: like.closeness },
              },
              { onSuccess: (result) => result.ok && like.close(take.n) },
            ),
          )
        }}
        onCancel={() => like.close(take.n)}
      />
    )
  }
  /** Where a take came from, playing the source as its own play button would while it is here. */
  const origin = (from: LikeView | undefined): ReactNode => {
    if (!from) return null
    const source = from.state === 'here' ? view.takes.find((t) => t.file === from.file) : undefined
    if (!source) return <OriginLine like={from} />
    const id = `music-take-${trackId}-${source.n}`
    const heard = heardAs(takeSoundUrl(trackId, source), source.fades)
    return (
      <OriginLine
        like={from}
        playing={player.playing === id}
        onPlay={() =>
          player.toggle(id, heard.url, { fade: heard.fade, loop: view.kind === 'loop' })
        }
      />
    )
  }
  const likeOn = (take: TakeView) => ({
    button: (
      <MoreLikeButton why={likeWhy} opener={like.opener(take.n)} onOpen={() => openLike(take.n)} />
    ),
    choices: likeChoices(take),
    origin: origin(take.like),
  })
  const gameTake = view.takes.find((take) => take.n === inGame)
  const result = make.data
  const movingTake = view.takes.find((take) => take.n === moving)
  const nowhere = hasNowhere(moveTargets(lists, { id: trackId, kind: view.kind }).groups)
    ? nowhereLine(view.kind)
    : null
  const destination = moved ? trackFor([...lists], moved.id) : undefined
  return (
    <TrackActionsContext.Provider value={actions}>
      {!generator.ok && (
        <div className="errbox" role="alert">
          <div className="errbox-text">
            <strong>Music can't be made yet.</strong>
            <span className="muted small">{generatorWhy}</span>
          </div>
          <a className="btn" href={routeHref({ view: 'setup' })}>
            Open Setup
          </a>
        </div>
      )}
      {view.failed.map((failed) => (
        <div className="errbox" role="alert" key={failed.n}>
          <div className="errbox-text">
            <strong>
              {failed.like
                ? likeFailedHeading(failed.n, failed.like.n)
                : `Take ${failed.n} could not be made.`}
            </strong>
            <span className="muted small">
              {failureLine(failed.message, view.takes.length > 0)}
            </span>
          </div>
          <button
            type="button"
            className="btn"
            {...off(
              failed.like && failed.like.state !== 'here' && goneWhy(failed.like.n),
              generatorWhy,
              failed.needsCard && `${PC_NO_CARD} Setup says what is missing.`,
              failed.needsGit && GIT_MISSING_WHY,
              make.isPending && WAIT_FOR_CHANGE,
              waitingForBrief && 'The brief is being saved. Try again turns on when it is.',
            )}
            onClick={() => afterBriefSaved(() => make.mutate({ retry: failed.n }))}
          >
            {takesButton('Try again', failed.modelId, length, 1)}
          </button>
        </div>
      ))}
      {track.status === 'changed' && (
        <ChangedBox
          changes={track.changes}
          advice={changedAdvice(track.changed, track.changes)}
          canAccept={acceptable(track.changed)}
          accept={accept}
          wait={WAIT_FOR_CHANGE}
          unaccepted="The project file could not be read, so nothing was changed."
        />
      )}
      <InTheGame
        track={track}
        view={view}
        player={player}
        fading={fading}
        onFades={openFades}
        onFadesClosed={closeFades}
        fadesOpener={fadesOpener}
        fadesWait={likePending}
        like={
          gameTake
            ? likeOn(gameTake)
            : inGame !== null
              ? { button: <MoreLikeButton why={noSoundWhy(inGame)} onOpen={() => {}} /> }
              : undefined
        }
      />
      {unread && <ReadFailedBox what="The takes could not be read" error={unread} shown />}
      <section className="panel takes-panel">
        <TakesHead
          stop={{
            making: view.making.length > 0,
            pending: stop.isPending,
            pendingWhy: WAIT_FOR_CHANGE,
            title:
              !stop.isPending && view.making.some((m) => m.paid && m.state === 'making')
                ? 'ElevenLabs may still bill a take that is stopped while it is being made.'
                : undefined,
            run: () => stop.mutate(),
            error: stop.error,
          }}
          make={{ result, error: make.error }}
          order={!none && <OrderSwitch order={order} onChange={setOrder} />}
        >
          {!none && (
            <>
              {menu}
              {countMenu}
              <button
                type="button"
                className="btn btn-primary"
                {...off(makeWhy)}
                onClick={makeBatch}
              >
                {takesButton(makeTakesWords(count, true), model, length, count)}
              </button>
            </>
          )}
        </TakesHead>
        {moved && destination && (
          <div className="moved" role="status" tabIndex={-1} ref={movedLine}>
            <span className="grow">
              {(([before, name, after]) => (
                <>
                  {before}
                  <b>{name}</b>
                  {after}
                </>
              ))(
                movedLineParts(
                  moved.n,
                  destination.track.title,
                  destination.list.kind === 'act' ? shortTitle(destination.list.title) : null,
                  moved.became,
                ),
              )}
            </span>
            <a
              className="btn btn-small"
              href={routeHref({ view: 'music', page: 'track', track: moved.id })}
            >
              Open {destination.track.title}
            </a>
            <button
              type="button"
              className="btn btn-ghost btn-small"
              aria-label="Close"
              onClick={() => setMoved(null)}
            >
              ✕
            </button>
          </div>
        )}
        {!none && !view.chosen.known && (
          <span className="takes-missing small">
            Choosing, dropping, moving, trimming and fading wait until the music lock can be read.
            You can still listen and make more takes.
          </span>
        )}
        {!none && view.meter && (
          <span className="takes-missing small" role="status">
            {MEASURE_TOOLS_MISSING_LINE}
          </span>
        )}
        {!none && missing}
        {none ? (
          <div className="takes-empty">
            <strong>{hasChosen ? 'No other takes yet' : 'No takes yet'}</strong>
            <span className="muted">
              Each take is new music made from the brief,{' '}
              {eachWords(model, length, about(model)?.time)}.
              <br />
              {hasChosen
                ? 'Make a few more to compare with the chosen one.'
                : 'Make a few, listen, and choose the one the game plays.'}
            </span>
            <div className="takes-make">
              {menu}
              {countMenu}
              <button
                type="button"
                className="btn btn-primary"
                {...off(makeWhy)}
                onClick={makeBatch}
              >
                {takesButton(makeTakesWords(count, false), model, length, count)}
              </button>
            </div>
            {missing}
          </div>
        ) : (
          <div className="takes">
            {others.map((take) => (
              <TakeCard
                key={take.n}
                trackId={trackId}
                kind={view.kind}
                take={take}
                player={player}
                locked={!view.chosen.known}
                nowhere={nowhere}
                fading={fading}
                onFades={openFades}
                fadesWait={likePending}
                like={likeOn(take)}
                onFadesClosed={closeFades}
                fadesOpener={fadesOpener(take.n)}
                onMove={() => setMoving(take.n)}
                opener={(button) => {
                  if (button) openers.current.set(take.n, button)
                  else openers.current.delete(take.n)
                }}
              />
            ))}
            {view.making.map((making, index) => (
              <MakingCard key={making.n} making={making} first={index === 0} />
            ))}
          </div>
        )}
        {movingTake && (
          <MoveTakeDialog
            trackId={trackId}
            trackTitle={track.title}
            kind={view.kind}
            take={movingTake}
            lists={lists}
            making={making}
            onClose={() => {
              refocus.current = movingTake.n
              setMoving(null)
            }}
            onMoving={() => {
              // Only the take that leaves stops, or its seam; anything else plays on.
              const id = `music-take-${trackId}-${movingTake.n}`
              if (player.playing === id || player.playing === `${id}-seam`) player.stop()
            }}
            onMoved={({ id, n }) => {
              setMoved({ n: movingTake.n, id, became: n })
              setMoving(null)
            }}
          />
        )}
      </section>
    </TrackActionsContext.Provider>
  )
}

/**
 * A take made: play (a loop comes round until stopped), its waveform with the seam of a loop marked
 * and where it plays, its length, and Hear the seam.
 */
function TakeCard({
  trackId,
  kind,
  take,
  player,
  locked,
  nowhere,
  fading,
  onFades,
  onFadesClosed,
  fadesOpener,
  onMove,
  opener,
  fadesWait,
  like,
}: {
  /** A press of More like this is on its way, so nothing may close its choices. */
  fadesWait: boolean
  /** "More like this…" on this take: its button, its open choices, and where the take came from. */
  like: LikeSlots
  trackId: string
  kind: MusicTakesView['kind']
  take: TakeView
  player: ReturnType<typeof useClipPlayer>
  /** The music lock cannot be read: Choose, Drop and Move… wait. */
  locked: boolean
  /** Why Move… is greyed when there is nowhere to move the take; null when there is. */
  nowhere: string | null
  /** The take whose fades are open, if any. */
  fading: number | null
  onFades: (n: number) => void
  onFadesClosed: (n: number) => void
  /** Hands the Fades… button to the panel, to give it focus back when the editor closes. */
  fadesOpener: (button: HTMLButtonElement | null) => void
  onMove: () => void
  /** Hands the Move… button to the panel, to give it focus back when the dialog closes. */
  opener: (button: HTMLButtonElement | null) => void
}) {
  const id = `music-take-${trackId}-${take.n}`
  const url = takeSoundUrl(trackId, take)
  const playing = player.playing === id
  const seamId = `${id}-seam`
  const seamPlaying = player.playing === seamId
  const drop = useDropTake(trackId)
  const choose = useChooseTake(trackId)
  const actions = useTrackActions()
  const trim = useTrimControl({
    trackId,
    take,
    inGame: false,
    locked,
    onPress: () => {
      if (playing) player.stop()
    },
  })
  const editing = fading === take.n
  const otherOpen = fading !== null && !editing
  const heard = heardAs(url, take.fades)
  return (
    <div className="take">
      <div className="take-row">
        <b className="grow">Take {take.n}</b>
        <TrimmedTag take={take} />
        {editing && <span className="chip chip-fade">fading</span>}
        {earlierTag(take) && <span className="faint small">earlier {earlierTag(take)}</span>}
        <MeasureChips take={take} />
      </div>
      {like.origin}
      {take.movedFrom && <span className="faint small">{movedFromLine(take.movedFrom)}</span>}
      <span className="faint small">{take.model}</span>
      <TakeMeasureNote trackId={trackId} take={take} />
      {editing ? (
        <FadesEditor
          trackId={trackId}
          take={take}
          chosen={false}
          player={player}
          onClose={() => onFadesClosed(take.n)}
        />
      ) : (
        <>
          <div className="take-row">
            <button
              type="button"
              className="play"
              aria-label={`${playing ? 'Stop' : 'Play'} take ${take.n}`}
              onClick={() =>
                player.toggle(id, heard.url, { fade: heard.fade, loop: kind === 'loop' })
              }
            >
              {playing ? '■' : '▶'}
            </button>
            <Wave
              peaks={take.peaks}
              seam={kind === 'loop' ? Math.min(0.5, SEAM_SECONDS / take.seconds) : undefined}
              cut={cutShares(take)}
              position={playing ? wavePosition(take, player.position) : undefined}
              fades={take.fades ? { fades: take.fades, seconds: playedSeconds(take) } : undefined}
            />
            <span className="faint small">{takeLength(take)}</span>
          </div>
          {trim.note}
          {take.fades && <span className="faint small">{fadesLine(take.fades)}</span>}
          {like.choices ?? (
            <div className="take-row take-actions">
              {trim.button}
              {kind === 'stinger' && (
                <button
                  type="button"
                  ref={fadesOpener}
                  className="btn btn-small"
                  {...off(
                    locked && MUSIC_LOCK_UNREAD,
                    otherOpen && closeFadesFirst(fading),
                    fadesWait && WAIT_FOR_CHANGE,
                  )}
                  onClick={() => {
                    if (playing) player.stop()
                    onFades(take.n)
                  }}
                >
                  Fades…
                </button>
              )}
              {kind === 'loop' && (
                <button
                  type="button"
                  className="btn btn-small"
                  onClick={() => player.toggle(seamId, `${url}?seam=1`, { fade: true })}
                >
                  {seamPlaying ? 'Stop' : 'Hear the seam'}
                </button>
              )}
              {like.button}
              <span className="take-end">
                <button
                  type="button"
                  ref={opener}
                  className="btn btn-ghost btn-small"
                  {...off(locked && MUSIC_LOCK_UNREAD, nowhere)}
                  onClick={onMove}
                >
                  Move…
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-small"
                  {...off(
                    locked && MUSIC_LOCK_UNREAD,
                    (drop.isPending || choose.isPending) && WAIT_FOR_CHANGE,
                  )}
                  onClick={() => {
                    if (playing || seamPlaying) player.stop()
                    actions.press(`drop:${take.n}`)
                    drop.mutate(take.file)
                  }}
                >
                  Drop
                </button>
                <button
                  type="button"
                  className="btn btn-small"
                  {...off(locked && MUSIC_LOCK_UNREAD, choose.isPending && WAIT_FOR_CHANGE)}
                  onClick={() => {
                    actions.press(`choose:${take.n}`)
                    choose.mutate(take.file)
                  }}
                >
                  {choose.isPending ? 'Choosing…' : 'Choose'}
                </button>
              </span>
            </div>
          )}
        </>
      )}
      {trim.failure}
      {actions.shows(`choose:${take.n}`) &&
        (choose.isError || (choose.data && !choose.data.ok)) && (
          <span className="adopt-error">
            {choose.isError
              ? choose.error.message
              : choose.data && 'message' in choose.data
                ? choose.data.message
                : 'The take could not be chosen.'}
          </span>
        )}
      {actions.shows(`drop:${take.n}`) && (drop.isError || (drop.data && !drop.data.ok)) && (
        <span className="adopt-error">
          {drop.isError
            ? drop.error.message
            : drop.data && 'message' in drop.data
              ? drop.data.message
              : 'The take could not be dropped.'}
        </span>
      )}
    </div>
  )
}

/**
 * A take waiting or being made: a dashed card with a progress bar and the time left. While its
 * model loads the bar sweeps with no amount and a line says why.
 */
function MakingCard({ making, first }: { making: MakingView; first: boolean }) {
  const words = useId()
  return (
    <div className="take take-making">
      <div className="take-row">
        <b>Take {making.n}</b>
        <span id={words} className="small">
          {timeLeftText(making)}
        </span>
      </div>
      {making.like && <OriginLine like={making.like} />}
      <span className="faint small">{making.model}</span>
      {making.loading ? (
        // Its own element (the key), so the bar of the loaded take starts empty.
        <div
          key="loading"
          className="bar sweep"
          role="progressbar"
          aria-label={`Take ${making.n}`}
          aria-busy="true"
          aria-describedby={words}
        >
          <i />
        </div>
      ) : (
        <div key="making" className="bar" role="progressbar" aria-label={`Take ${making.n}`}>
          <i style={{ width: `${Math.round(progressOf(making) * 100)}%` }} />
        </div>
      )}
      {making.loading && <span className="small">{LOADING_NOTE}</span>}
      {first && (
        <span className="small faint">
          Carry on listening, or leave the page: the takes are made either way.
        </span>
      )}
    </div>
  )
}
