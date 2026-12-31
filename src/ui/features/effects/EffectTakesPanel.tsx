import { ReadFailedBox, useReadError } from '../../components/ReadFailedNotice'
import { useAfterSaved } from '../../useAfterSaved'
import {
  EFFECTS_LOCK_UNREAD,
  EFFECTS_PENDING,
  effectFadesOpenWhy,
  effectsMakeWhy,
} from '../../effectsText'
import { off } from '../../off'
import { useEffect, useRef, useState } from 'react'
import {
  MATCH_MISSING_LINE,
  foldLabel,
  makeSeconds,
  matchHeadLine,
  matchMakingLine,
  rankTakes,
  SMALL_SFX_TAKES_PER_SHOWN,
} from '../../../core/effectMatch'
import { useKeepFocus } from '../../useKeepFocus'
import { EffectMatchMark } from './EffectMatch'
import { GIT_MISSING_WHY } from '../../../core/computer'
import { NO_CARD_WHY } from '../../../core/pcImages'
import type { EffectRow } from '../../../core/effects'
import {
  EFFECT_MODEL_IDS,
  defaultEffectModel,
  effectMenuEntry,
  effectModel,
  effectPickable,
  effectSecondsOf,
  effectSwitchReason,
  effectSwitchedLine,
  type EffectModelId,
  type EffectModelState,
} from '../../../core/effectModels'
import {
  MAX_EFFECT_TAKES,
  effectChipLine,
  effectAcceptable,
  effectChangedAdvice,
  effectCountEntry,
  effectFadable,
  effectFadesOf,
  effectTakeChoosable,
  effectTimeLeft,
  makeEffectTakesLabel,
  waitOf,
  type EffectMakingView,
  type EffectTakeView,
} from '../../../core/effectTakes'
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
import { ChangedBox } from '../../components/ChangedBox'
import {
  orStudioStopped,
  useAcceptEffect,
  useChooseEffectTake,
  useDropEffectTake,
  useEffectTakes,
  useMakeEffectTakes,
  useStopEffectTakes,
} from '../../api'
import { fadesLine, heardAs } from '../../../core/fades'
import { Problems } from '../../components/Problems'
import { TakesHead } from '../../components/TakesHead'
import { useClipPlayer } from '../../components/useClipPlayer'
import { failureLine, progressOf } from '../../musicTakesText'
import { routeHref } from '../../route'
import { compareClips, takePlayId, takeUrl } from '../../effectsPlay'
import type { SaveWordsNow } from '../images/WordsField'
import { TrackActionsContext, useTrackActions, useTrackActionsState } from '../../trackActions'
import { EffectFadesEditor } from './EffectFadesEditor'
import { useEffectLevel } from './EffectLevel'
import { EffectTrimmedTag, useEffectTrimControl } from './effectTrim'
import { EffectInTheGame, HearTheSeam, KindChip, Playback, type Player } from './EffectInTheGame'

/**
 * An effect's Takes panel with the boxes above it: the takes made, played alone or after the chosen
 * one; the ones being made; "Make 4 takes" (the count is the menu's: 1 to 8); and what the effect
 * plays in the game. A take that failed says why, with Try again; when no effect can be made, it
 * says why and links Setup.
 */
export function EffectTakesPanel({
  row,
  saveWords,
}: {
  row: EffectRow
  /** Sees the description's words saved: whether they were, or null with nothing to save. */
  saveWords?: SaveWordsNow
}) {
  const id = row.id
  const takes = useEffectTakes(id)
  const unread = useReadError(takes)
  const make = useMakeEffectTakes(id)
  const stop = useStopEffectTakes(id)
  const accept = useAcceptEffect(id)
  const player = useClipPlayer()
  // Which take "The chosen, then this" was pressed on; it ends with the list in turn.
  const [comparing, setComparing] = useState<number | null>(null)
  const inTurn = player.inTurn
  useEffect(() => {
    if (!inTurn) setComparing(null)
  }, [inTurn])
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
  // How many takes the next press makes: 4 at first, then the pick, while the page stays open.
  const actions = useTrackActionsState()
  const [count, setCount] = useState(4)
  // The model the next press uses: Setup's, until a pick, which lasts while the page stays open.
  const [picked, setPicked] = useState<EffectModelId | null>(null)
  const { waiting: waitingForTop, afterSaved: afterWordsSaved } = useAfterSaved(saveWords)
  // The choices' own press waits apart from the other Makes: only it keeps them from closing.
  const { waiting: waitingForLike, afterSaved: afterLikeSaved } = useAfterSaved(saveWords)
  const waitingForWords = waitingForTop || waitingForLike
  // More like this: its own press, so its failure shows in the choices, and the model picked there.
  const like = useMoreLike(4)
  const likeMake = useMakeEffectTakes(id)
  const [likePick, setLikePick] = useState<EffectModelId | null>(null)
  // Whether the fold of the takes further from the description is open: while the page is open only.
  const [foldOpen, setFoldOpen] = useState(false)
  // How many takes had been made when the takes being made began, to count this run's.
  const madeBefore = useRef<number | null>(null)
  const wasIdle = useRef(false)
  const makeButton = useRef<HTMLButtonElement | null>(null)
  const takesList = useRef<HTMLDivElement | null>(null)
  const keepFocus = useKeepFocus(takesList)
  const view = takes.data
  if (!view) {
    return unread ? (
      <ReadFailedBox what="The takes could not be read" error={unread} shown={false} />
    ) : (
      <section className="panel">Loading takes…</section>
    )
  }
  if (!('making' in view)) {
    return <Problems title="The takes could not be listed" problems={view.problems} />
  }
  const states = Object.fromEntries(view.models.map(({ id, ...state }) => [id, state])) as Record<
    EffectModelId,
    EffectModelState
  >
  const fallback = defaultEffectModel(view.projectModel, states, view.uv)
  const model = picked && effectPickable(states[picked]) ? picked : fallback
  // Why new takes start on the other model, when Setup's cannot run; none once a pick moves off it.
  const mainState = states[view.projectModel]
  const switchedReason =
    fallback === view.projectModel || model !== fallback ? null : effectSwitchReason(mainState)
  // The chosen take is shown above, in the game's block; the cards are the others.
  // While the lock cannot be read no take is known to be in the game: every take is a card.
  const inGame = view.chosen.known ? view.chosen.take : null
  const chosen = view.takes.find((take) => take.n === inGame)
  const others = view.takes.filter((take) => take.n !== inGame)
  // With the matching model every take has a match: they are put in order, the best asked-for shown.
  const ranked = view.matching === true || view.takes.some((take) => take.match !== undefined)
  const asked = view.asked ?? others.length
  const { shown, rest } = rankTakes(others, asked, ranked)
  // How many takes have been made: a drop or a choose takes none of them back.
  const made = view.made ?? view.takes.length
  const bestN = ranked && shown[0]?.match?.state === 'scored' ? shown[0].n : null
  // A run seen to begin counts from the takes there were; one found already going counts them all.
  if (!view.making.length) {
    madeBefore.current = null
    wasIdle.current = true
  } else if (madeBefore.current === null) {
    madeBefore.current = wasIdle.current ? made : made - others.length
  }
  const none = !others.length && !view.making.length
  const busy = view.making.length > 0
  const canMake = view.canMake
  // Nothing can run, and the card is why the project's model can't.
  const noCard = !canMake && view.uv && mainState.noCard === true
  // Or git is: the project's model lacks it, or a model that is otherwise ready does.
  const noGit =
    !canMake &&
    view.uv &&
    !noCard &&
    (mainState.noGit === true ||
      EFFECT_MODEL_IDS.some(
        (id) => states[id].noGit && !states[id].noCard && states[id].download === 'whole',
      ))
  const makeState = { canMake, noCard, noGit, busy, waitingForWords, pending: make.isPending }
  const makeWhy = effectsMakeWhy(makeState)
  const countWhy = effectsMakeWhy({ ...makeState, pending: false })
  /** Takes are made from the saved words, so `ask` waits until they are the words in the fields. */
  const afterSaved = (ask: () => void) => {
    actions.press('make')
    make.reset() // a press that ends up asking for nothing leaves no earlier failure behind
    afterWordsSaved(ask)
  }
  const makeBatch = () => afterSaved(() => make.mutate({ count, model }))
  /** What a press of Make for `n` takes makes, on Small SFX with the matching model: three for each, and about how long. */
  const makes = (n: number) =>
    model === 'small-sfx' && view.matching
      ? {
          takes: n * SMALL_SFX_TAKES_PER_SHOWN,
          seconds: makeSeconds(n * SMALL_SFX_TAKES_PER_SHOWN, effectModel(model).seconds),
        }
      : undefined
  const menu = (
    <>
      <select
        className="takes-model"
        aria-label="Model for new takes"
        value={model}
        {...off(makeWhy)}
        onChange={(event) => setPicked(event.target.value as EffectModelId)}
      >
        {EFFECT_MODEL_IDS.map((id) => (
          <option key={id} value={id} disabled={!effectPickable(states[id])}>
            {effectMenuEntry(id, states[id])}
          </option>
        ))}
      </select>
      <select
        className="takes-count"
        aria-label="Number of new takes"
        value={count}
        {...off(countWhy)}
        onChange={(event) => setCount(Number(event.target.value))}
      >
        {Array.from({ length: MAX_EFFECT_TAKES }, (_, i) => i + 1).map((n) => (
          <option key={n} value={n}>
            {effectCountEntry(n, makes(n))}
          </option>
        ))}
      </select>
    </>
  )
  const button = (hasTakes: boolean) => (
    <button
      type="button"
      ref={makeButton}
      className="btn btn-primary"
      {...off(makeWhy)}
      onClick={makeBatch}
    >
      {makeEffectTakesLabel(count, hasTakes)}
    </button>
  )
  const compare = (take: EffectTakeView) => {
    if (!chosen) return
    if (comparing === take.n) {
      player.stop()
      return
    }
    setComparing(take.n)
    player.playInTurn(compareClips(id, chosen, take, row.loops))
  }
  /** What the head of the takes says: how many were made and that the closest are first. */
  function headLine(): string {
    if (view && 'making' in view && view.making.length) {
      const madeNow = made - (madeBefore.current ?? 0)
      const left = view.making.reduce(
        (sum, m) => sum + (m.state === 'making' ? Math.max(0, m.expected - m.elapsed) : m.expected),
        0,
      )
      return matchMakingLine({
        total: madeNow + view.making.length,
        made: madeNow,
        left: waitOf(Math.max(1, Math.round(left))),
      })
    }
    return matchHeadLine({
      made,
      listed: others.length,
      asked,
      batches: (view && 'batches' in view ? view.batches : 1) ?? 1,
      reworded: others.some((take) => take.earlier),
    })
  }
  const changed = row.changed
  const changes = row.changes
  /** Whether a model can make a take from another take, here. */
  const usableLike = (model: EffectModelId) =>
    view.uv && effectPickable(states[model]) && canStartFromTake(model)
  // While a press is on its way, its choices cannot be closed.
  const likePending = like.open !== null && (likeMake.isPending || waitingForLike)
  const likeBusy = effectsMakeWhy({ canMake: true, busy, waitingForWords: false, pending: false })
  const likeWhy =
    likeBusy ||
    (fading !== null && effectFadesOpenWhy(fading)) ||
    (!EFFECT_MODEL_IDS.some(usableLike) &&
      (noCard ? NO_CARD_WHY : noGit ? GIT_MISSING_WHY : NO_LIKE_MODEL)) ||
    effectsMakeWhy({ canMake: true, busy: false, waitingForWords, pending: false }) ||
    (likePending && EFFECTS_PENDING)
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
  const likeChoices = (take: EffectTakeView) => {
    if (like.open !== take.n) return null
    const made = take.modelId ?? null
    const opensOn = likeModel(made, view.projectModel, EFFECT_MODEL_IDS, usableLike)
    const chosenModel = (likePick && usableLike(likePick) ? likePick : opensOn) ?? view.projectModel
    const switched =
      !likePick && made && opensOn && !usableLike(made)
        ? switchedLine(
            effectModel(made).name,
            effectModel(opensOn).name,
            states[made].noCard
              ? 'card'
              : states[made].noGit
                ? 'git'
                : canStartFromTake(made)
                  ? 'absent'
                  : 'cant',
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
          {...off(likePending && EFFECTS_PENDING)}
          onChange={(event) => setLikePick(event.target.value as EffectModelId)}
        >
          {EFFECT_MODEL_IDS.map((model) => (
            <option key={model} value={model} disabled={!usableLike(model)}>
              {canStartFromTake(model)
                ? effectMenuEntry(model, states[model])
                : cantStartEntry(effectModel(model).name)}
            </option>
          ))}
        </select>
        <select
          className="takes-count"
          aria-label="Number of takes like this one"
          value={like.count}
          {...off(likePending && EFFECTS_PENDING)}
          onChange={(event) => like.setCount(Number(event.target.value))}
        >
          {Array.from({ length: MAX_EFFECT_TAKES }, (_, i) => i + 1).map((n) => (
            <option key={n} value={n}>
              {effectCountEntry(n)}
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
        earlier={take.earlier ? earlierLikeLine(take.n, 'description') : null}
        switched={switched}
        failure={failure}
        pending={likePending}
        makeWhy={
          !usableLike(chosenModel)
            ? NO_LIKE_MODEL
            : likeBusy ||
              effectsMakeWhy({
                canMake: true,
                busy: false,
                waitingForWords: waitingForTop,
                pending: false,
              })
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
  const origin = (from: LikeView | undefined) => {
    if (!from) return null
    const source = from.state === 'here' ? view.takes.find((t) => t.file === from.file) : undefined
    if (!source) return <OriginLine like={from} />
    const playId = takePlayId(id, source.n)
    const heard = heardAs(takeUrl(id, source), effectFadesOf(source, row.loops))
    return (
      <OriginLine
        like={from}
        playing={player.playing === playId}
        onPlay={() =>
          player.toggle(
            playId,
            heard.url,
            source.loops ? { loop: true, level: source.level } : { level: source.level },
          )
        }
      />
    )
  }
  const likeOn = (take: EffectTakeView): LikeSlots => ({
    button: (
      <MoreLikeButton why={likeWhy} opener={like.opener(take.n)} onOpen={() => openLike(take.n)} />
    ),
    choices: likeChoices(take),
    origin: origin(take.like),
  })
  return (
    <TrackActionsContext.Provider value={actions}>
      {!canMake && (
        <div className="errbox" role="alert">
          <div className="errbox-text">
            <strong>Sound effects can&apos;t be made yet.</strong>
            <span className="muted small">
              {effectsMakeWhy({
                canMake,
                noCard,
                noGit,
                busy: false,
                waitingForWords: false,
                pending: false,
              })}
            </span>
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
              failed.needsCard && NO_CARD_WHY,
              failed.needsGit && GIT_MISSING_WHY,
              effectsMakeWhy({
                canMake,
                noCard,
                noGit,
                busy: false,
                waitingForWords,
                pending: make.isPending,
              }),
            )}
            onClick={() => afterSaved(() => make.mutate({ retry: failed.n }))}
          >
            Try again
          </button>
        </div>
      ))}
      {changed.length > 0 && row.current.kind === 'take' && (
        <ChangedBox
          changes={changes}
          advice={effectChangedAdvice(changed)}
          canAccept={effectAcceptable(changed)}
          accept={accept}
          wait={EFFECTS_PENDING}
          unaccepted="The change could not be accepted."
        />
      )}
      <EffectInTheGame
        row={row}
        view={view}
        player={player}
        fading={fading}
        onFades={openFades}
        onFadesClosed={closeFades}
        fadesOpener={fadesOpener}
        fadesWait={likePending}
        like={
          chosen
            ? likeOn(chosen)
            : inGame !== null
              ? { button: <MoreLikeButton why={noSoundWhy(inGame)} onOpen={() => {}} /> }
              : undefined
        }
      />
      {unread && <ReadFailedBox what="The takes could not be read" error={unread} shown />}
      <section className="panel takes-panel effect-takes" aria-label="Takes">
        <TakesHead
          stop={{
            making: busy,
            pending: stop.isPending,
            pendingWhy: EFFECTS_PENDING,
            run: () => stop.mutate(),
            error: stop.error,
          }}
          make={{ result: make.data, error: make.error }}
        >
          {!none && (
            <>
              {menu}
              {button(view.takes.length > 0)}
            </>
          )}
        </TakesHead>
        {switchedReason && canMake && (
          <span className="faint small">
            {effectSwitchedLine(view.projectModel, fallback, switchedReason)}
          </span>
        )}
        {view.matcher && others.length > 0 && (
          <div className="small takes-missing match-missing" role="status">
            <span>{MATCH_MISSING_LINE}</span>
            <a className="btn" href={routeHref({ view: 'setup' })}>
              Open Setup
            </a>
          </div>
        )}
        {ranked && (others.length > 0 || busy) && (
          <p className="muted small match-head">{headLine()}</p>
        )}
        {!view.chosen.known && (
          <span className="takes-missing small">
            Choosing, dropping, fading and setting levels wait until the sound effects lock can be
            read. You can still listen and make more takes.
          </span>
        )}
        {none ? (
          <div className="takes-empty">
            <strong>{chosen ? 'No other takes yet' : 'No takes yet'}</strong>
            <span className="muted">
              Each take is a new sound made from the description, about{' '}
              {effectSecondsOf(model, states[model].seconds)} seconds each.
              <br />
              {chosen
                ? 'Make a few more to compare with the chosen one.'
                : 'Make a few, listen, and choose the one the game plays.'}
            </span>
            <div className="takes-make">
              {menu}
              {button(false)}
            </div>
          </div>
        ) : (
          <div className="takes" ref={takesList} {...keepFocus}>
            {shown.map((take) => (
              <TakeCard
                key={take.n}
                effect={id}
                effectLoops={row.loops}
                take={take}
                best={take.n === bestN}
                player={player}
                locked={!view.chosen.known}
                canCompare={Boolean(chosen)}
                comparing={comparing === take.n}
                onCompare={() => compare(take)}
                fading={fading}
                onFades={openFades}
                fadesWait={likePending}
                like={likeOn(take)}
                onFadesClosed={closeFades}
                fadesOpener={fadesOpener(take.n)}
                onDropped={() => makeButton.current?.focus()}
              />
            ))}
            {rest.length > 0 && (
              <button
                type="button"
                className="btn takes-fold"
                aria-expanded={foldOpen}
                onClick={() => setFoldOpen(!foldOpen)}
              >
                {foldLabel(rest.length, foldOpen)}
              </button>
            )}
            {foldOpen &&
              rest.map((take) => (
                <TakeCard
                  key={take.n}
                  effect={id}
                  effectLoops={row.loops}
                  take={take}
                  best={false}
                  player={player}
                  locked={!view.chosen.known}
                  canCompare={Boolean(chosen)}
                  comparing={comparing === take.n}
                  onCompare={() => compare(take)}
                  fading={fading}
                  onFades={openFades}
                  fadesWait={likePending}
                  like={likeOn(take)}
                  onFadesClosed={closeFades}
                  fadesOpener={fadesOpener(take.n)}
                  onDropped={() => makeButton.current?.focus()}
                />
              ))}
            {(ranked ? view.making.slice(0, 2) : view.making).map((making) => (
              <MakingCard key={making.n} making={making} />
            ))}
            {ranked && view.making.length > 2 && (
              <p className="faint small takes-waiting">
                … and {view.making.length - 2} more waiting
              </p>
            )}
          </div>
        )}
      </section>
    </TrackActionsContext.Provider>
  )
}

/** A take made: play, its waveform with a line where it plays, its length, and what can be done with it. */
function TakeCard({
  effect,
  effectLoops,
  take,
  best,
  player,
  locked,
  canCompare,
  comparing,
  onCompare,
  fading,
  onFades,
  onFadesClosed,
  fadesOpener,
  fadesWait,
  like,
  onDropped,
}: {
  /** The closest take to the description: it carries the "best match" chip. */
  best: boolean
  /** Called once the take is dropped, so the focus can go to the Make button. */
  onDropped: () => void
  /** A press of More like this is on its way, so nothing may close its choices. */
  fadesWait: boolean
  /** "More like this…" on this take: its button, its open choices, and where the take came from. */
  like: LikeSlots
  effect: string
  /** How the effect plays now: a take made the other way cannot be chosen. */
  effectLoops: boolean
  take: EffectTakeView
  player: Player
  /** The lock cannot be read: Choose, Drop and Fades… wait. */
  locked: boolean
  /** A take is chosen, so there is something to compare with. */
  canCompare: boolean
  /** This card's comparison is playing (or in its quiet). */
  comparing: boolean
  onCompare: () => void
  /** The take whose fades are open, if any. */
  fading: number | null
  onFades: (n: number) => void
  onFadesClosed: (n: number) => void
  /** Hands the Fades… button to the panel, to give it focus back when the editor closes. */
  fadesOpener: (button: HTMLButtonElement | null) => void
}) {
  const id = takePlayId(effect, take.n)
  const playing = player.playing === id
  const seamPlaying = player.playing === `${id}-seam`
  const drop = useDropEffectTake(effect)
  const choose = useChooseEffectTake(effect)
  const actions = useTrackActions()
  const trim = useEffectTrimControl({
    effect,
    take,
    inGame: false,
    locked,
    onPress: () => {
      if (playing || seamPlaying) player.stop()
    },
  })
  const failedChoose =
    actions.shows(`choose:${take.n}`) && (choose.isError || (choose.data && !choose.data.ok))
  const failedDrop =
    actions.shows(`drop:${take.n}`) && (drop.isError || (drop.data && !drop.data.ok))
  const levelControl = useEffectLevel({ effect, take, inGame: false, locked, player })
  const editing = fading === take.n
  const otherOpen = fading !== null && !editing
  const fades = effectFadesOf(take, effectLoops)
  return (
    <div className="take">
      <div className="take-row">
        <b className="grow">Take {take.n}</b>
        {best && <span className="chip chip-ok">best match</span>}
        {editing && <span className="chip chip-fade">fading</span>}
        <EffectTrimmedTag take={take} />
        <KindChip take={take} effectLoops={effectLoops} />
        {take.match && <EffectMatchMark match={take.match} />}
      </div>
      {like.origin}
      <span className="faint small">{take.model}</span>
      {editing ? (
        <EffectFadesEditor
          effect={effect}
          take={take}
          chosen={false}
          player={player}
          onClose={() => onFadesClosed(take.n)}
          onSaved={() => {
            if (!trim.pending) actions.press(`fades:${take.n}`)
          }}
        />
      ) : (
        <>
          <Playback
            effect={effect}
            effectLoops={effectLoops}
            take={take}
            player={player}
            note={trim.note}
            level={levelControl.level}
          />
          {levelControl.row}
          {fades && <span className="faint small">{fadesLine(fades)}</span>}
          {(take.loops || canCompare) && (
            <div className="take-row">
              {take.loops && <HearTheSeam effect={effect} take={take} player={player} />}
              {canCompare && (
                <button type="button" className="btn btn-small" onClick={onCompare}>
                  {comparing ? '■ Stop' : '▶ The chosen, then this'}
                </button>
              )}
            </div>
          )}
          {like.choices ?? (
            <div className="take-row take-actions">
              {trim.button}
              {effectFadable(take, effectLoops) && (
                <button
                  type="button"
                  ref={fadesOpener}
                  className="btn btn-small"
                  {...off(
                    locked && EFFECTS_LOCK_UNREAD,
                    otherOpen && effectFadesOpenWhy(fading!),
                    fadesWait && EFFECTS_PENDING,
                  )}
                  onClick={() => {
                    if (playing || comparing) player.stop()
                    onFades(take.n)
                  }}
                >
                  Fades…
                </button>
              )}
              {like.button}
              <span className="take-end">
                <button
                  type="button"
                  className="btn btn-ghost btn-small"
                  {...off(
                    locked && EFFECTS_LOCK_UNREAD,
                    (drop.isPending || choose.isPending) && EFFECTS_PENDING,
                  )}
                  onClick={() => {
                    if (playing || comparing || seamPlaying) player.stop()
                    actions.press(`drop:${take.n}`)
                    drop.mutate(take.file, { onSuccess: (result) => result.ok && onDropped() })
                  }}
                >
                  Drop
                </button>
                {effectTakeChoosable(take, effectLoops) && (
                  <button
                    type="button"
                    className="btn btn-small"
                    {...off(
                      locked && EFFECTS_LOCK_UNREAD,
                      (choose.isPending || drop.isPending) && EFFECTS_PENDING,
                    )}
                    onClick={() => {
                      actions.press(`choose:${take.n}`)
                      choose.mutate(take.file)
                    }}
                  >
                    {choose.isPending ? 'Choosing…' : 'Choose'}
                  </button>
                )}
              </span>
            </div>
          )}
          {trim.failure}
        </>
      )}
      {failedChoose && (
        <span className="adopt-error">
          {orStudioStopped(choose.error, 'The take could not be chosen.')}
        </span>
      )}
      {failedDrop && (
        <span className="adopt-error">
          {drop.data && 'message' in drop.data
            ? drop.data.message
            : orStudioStopped(drop.error, 'The take could not be dropped.')}
        </span>
      )}
    </div>
  )
}

/** A take waiting or being made: a dashed card with a progress bar and the time left. */
function MakingCard({ making }: { making: EffectMakingView }) {
  const chipLine = making.chip ? effectChipLine(making.chip.using) : null
  return (
    <div className="take take-making">
      <div className="take-row">
        <b>Take {making.n}</b>
        <span className="small">{effectTimeLeft(making)}</span>
      </div>
      {chipLine && <span className="faint small">{chipLine}</span>}
      {making.like && <OriginLine like={making.like} />}
      <span className="faint small">{making.model}</span>
      <div className="bar" role="progressbar" aria-label={`Take ${making.n}`}>
        <i style={{ width: `${Math.round(progressOf(making) * 100)}%` }} />
      </div>
    </div>
  )
}
