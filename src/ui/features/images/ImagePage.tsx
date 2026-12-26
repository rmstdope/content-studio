import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { beingPutText } from '../../../core/imageFineTunes'
import {
  acceptableReasons,
  type ImageRow,
  type ImagesAct,
  type ImagesSummary,
} from '../../../core/images'
import { imageChosen } from '../../../core/imagePatches'
import { PageHeader } from '../../components/PageHeader'
import { Problems } from '../../components/Problems'
import {
  useAcceptImageChange,
  useImageCompare,
  useImagePatches,
  useImageTakes,
  useSetImageWords,
} from '../../api'
import { imageJobTabs, type ImageJob } from '../../imageJobs'
import { shortTitle } from '../../format'
import { actStyleName } from '../../../core/title'
import { off } from '../../off'
import { listName, outOfDatePieces, WAIT_FOR_CHANGE, type ActStyleNames } from '../../imagesText'
import { Pieces } from '../../components/Pieces'
import { pagerFor } from '../../pager'
import { routeHref } from '../../route'
import { ActStyleBox } from './ActStyleBox'
import { ActStyleMenu } from './ActStyleMenu'
import { ActLinks } from './ActLinks'
import { LaidLook } from './LaidOn'
import { ImageJobTabs, JobOpenProvider } from './ImageJobTabs'
import { NamedAreasPanel } from './NamedAreasPanel'
import { ImageBusyProvider, useImageBusy, usePutting } from './ImageBusy'
import { PutLine } from './PutLine'
import { FineTunePanel } from './FineTunePanel'
import { GamePatchesPanel } from './GamePatchesPanel'
import { MovementPanel } from './MovementPanel'
import { copySources } from '../../../core/imageCopy'
import { TakesSection } from './TakesSection'
import { WordsField, type SaveWordsNow } from './WordsField'

/** One job's section of the page: shown when its tab is open, kept (with its state and running work) when not. */
function Job({ job, open, children }: { job: ImageJob; open: ImageJob; children: ReactNode }) {
  return (
    <div id={`job-${job}`} role="tabpanel" aria-labelledby={`job-tab-${job}`} hidden={job !== open}>
      <JobOpenProvider value={job === open}>{children}</JobOpenProvider>
    </div>
  )
}

/**
 * The notice above an image that is out of date, with Accept where that settles it. It holds the
 * Accept's answer, so a failure's red line goes with the notice and is not there when it returns.
 */
function OutOfDateNotice({
  row,
  actName,
  change,
  ownList,
}: {
  row: ImageRow
  /** The image is of a list of no act. */
  ownList?: true
  /** The act's short name, for its style among the reasons. */
  actName: string
  /** A shared image's change of act style, by the acts' names. */
  change: ActStyleNames | null
}) {
  const accept = useAcceptImageChange(row.id)
  const busy = useImageBusy()
  const canAccept = acceptableReasons(row.reasons)
  return (
    <section className="notice notice-warn">
      <div className="notice-text">
        <strong>
          <Pieces pieces={outOfDatePieces(row.changes, actName, change)} />
        </strong>{' '}
        <span>
          {ownList || row.status === 'waiting'
            ? 'The chosen image stays until you choose another.'
            : 'The game shows the chosen image until you choose another.'}{' '}
          {canAccept
            ? 'Accept counts it as up to date as it is.'
            : 'Bring it to the game’s look to settle a changed size.'}
        </span>
        {accept.data && !accept.data.ok && 'message' in accept.data && (
          <>
            {' '}
            <span className="adopt-error">{accept.data.message}</span>
          </>
        )}
        {accept.error && (
          <>
            {' '}
            <span className="adopt-error">{accept.error.message}</span>
          </>
        )}
      </div>
      {canAccept && (
        <div className="notice-actions">
          <button
            className="btn"
            type="button"
            {...off(busy, accept.isPending && WAIT_FOR_CHANGE)}
            onClick={() => accept.mutate()}
          >
            Accept
          </button>
        </div>
      )}
    </section>
  )
}

/**
 * An image's own page: what is out of date above, then its jobs as tabs, one open at a time: Make
 * (the prompt, the words, editable, beside the takes), Fine-tune, Patches, Named areas and Movement.
 */
export function ImagePage({
  act,
  row,
  images,
}: {
  act: ImagesAct
  row: ImageRow
  images: ImagesSummary
}) {
  const actName = (id: string | null) => {
    const found = images.acts.find((a) => a.id === id)
    return found ? shortTitle(found.title) : null
  }
  const [saved, setSaved] = useState(false)
  const [job, setJob] = useState<ImageJob>('make')
  // The image whose line about takes not shown asked for History on Fine-tune, until it opens.
  const [historyAsked, setHistoryAsked] = useState<string | null>(null)
  // Another tab or image ends the ask: History must not open later, unasked.
  if (historyAsked !== null && (historyAsked !== row.id || job !== 'fine-tune'))
    setHistoryAsked(null)
  // The image whose Remake button on Patches is to take focus.
  const [focusRemake, setFocusRemake] = useState<string | null>(null)
  const [effectsOn, setEffectsOn] = useState<number | null>(null)
  const takesView = useImageTakes(row.id).data
  const put = usePutting(row.id)
  const tunesView = put.view
  const busy = put.putting && beingPutText(put.putting.n, act.ownList)
  // Once it is over, what the image has is read again, also in a window that did not ask.
  const client = useQueryClient()
  const wasPutting = useRef(false)
  useEffect(() => {
    if (wasPutting.current && !busy) {
      for (const key of ['image-takes', 'image-patches'])
        void client.invalidateQueries({ queryKey: [key, row.id] })
      void client.invalidateQueries({ queryKey: ['image-making'] })
      void client.invalidateQueries({ queryKey: ['project'] })
    }
    wasPutting.current = !!busy
  }, [busy, client, row.id])
  const patchesView = useImagePatches(row.id).data
  const chosen = imageChosen(row, takesView, patchesView)
  const tabs = imageJobTabs({
    row,
    makingTakes: !!takesView && 'making' in takesView && takesView.making.length > 0,
    newFineTunes: tunesView?.tunes.filter((t) => t.isNew).length ?? 0,
    makingFineTunes: !!tunesView && tunesView.making.length > 0,
    makingPatches:
      !!patchesView &&
      'patches' in patchesView &&
      (patchesView.patches.some((p) => p.making.length > 0) || !!patchesView.remake.press?.running),
    chosen,
    ...(effectsOn !== null && { effectsOn }),
    ...(act.ownList && { ownList: true }),
  })
  const save = useSetImageWords(row.id)
  const compare = useImageCompare(row.id)
  const field = useRef<HTMLTextAreaElement>(null)
  const saveNow = useRef<SaveWordsNow>(null)
  // Asked for after settling the game's words: the field is focused once Make is showing.
  const [focusAsk, setFocusAsk] = useState(0)
  useEffect(() => {
    if (focusAsk > 0) field.current?.focus()
  }, [focusAsk])
  const settle = (choice: 'keep' | 'game') =>
    compare.mutate(choice, {
      onSuccess: (result) => {
        if (result.ok) {
          // The words are on Make: focus them once that tab is showing.
          setJob('make')
          setFocusAsk((n) => n + 1)
        }
      },
    })
  // The act's images in the list's order; one with no row (the lists disagree) is not stepped to.
  const listed = act.order.flatMap((id) => act.rows.find((r) => r.id === id) ?? [])
  const pager = pagerFor(listed, row.id, (r) => ({
    name: r.title,
    href: routeHref({ view: 'images', page: 'image', image: r.id, from: act.id }),
  }))
  return (
    <ImageBusyProvider value={busy}>
      <PageHeader
        title={
          <>
            <span className="crumbs">
              <a href={routeHref({ view: 'images', page: null })}>Images</a> ›{' '}
              <a href={routeHref({ view: 'images', page: 'act', part: act.id })}>{listName(act)}</a>
            </span>
            <h1 tabIndex={-1}>{row.title}</h1>
            <span className="mono muted">{row.id}</span>
            {row.sharedWith.length > 0 && (
              <span className="muted images-shared">
                Shared with <ActLinks acts={row.sharedWith} />: a change here changes it there too.
              </span>
            )}
            <span className="muted images-look-line">
              {row.look.line}
              <LaidLook row={row} />
              {row.looksOld && <span className="chip chip-warn">Old look</span>}
            </span>
          </>
        }
        pager={pager && { ...pager, keys: false }}
      />
      {row.place?.problem && (
        <p className="adopt-error images-place-problem">{row.place.problem}</p>
      )}
      {(row.status === 'out of date' || (row.status === 'waiting' && row.reasons.length > 0)) && (
        <OutOfDateNotice
          row={row}
          ownList={act.ownList}
          actName={actStyleName(act)}
          change={
            row.actStyleChange && {
              now: actName(row.actStyleChange.now),
              was: actName(row.actStyleChange.was),
            }
          }
        />
      )}
      {row.gameChanged && (
        <section
          className="notice notice-warn images-compare"
          aria-label="The game's words changed"
        >
          <div className="notice-text">
            <strong>
              The game changed this image&apos;s description since you wrote your own.
            </strong>{' '}
            <div className="images-cmp">
              <div>
                <span className="label">Your words (used now)</span>
                <div className="images-ro">{row.words}</div>
              </div>
              <div>
                <span className="label">The game&apos;s new words</span>
                <div className="images-ro">{row.description}</div>
                <span className="muted">Before: {row.gameWas}</span>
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
      <ImageJobTabs tabs={tabs} open={job} onOpen={setJob} />
      <PutLine imageId={row.id} ownList={act.ownList} {...put} />
      <Job job="make" open={job}>
        <TakesSection
          ownList={act.ownList}
          onShowHistory={() => {
            setJob('fine-tune')
            setHistoryAsked(row.id)
          }}
          active={job === 'make'}
          row={row}
          copyGroups={copySources(images.acts, row.id, row)}
          saveWords={() => saveNow.current?.() ?? null}
          prompt={
            <section className="panel brief-panel" aria-label="Prompt">
              <div className="brief-panel-head">
                <h2>Prompt</h2>
                {saved && (
                  <span className="saved" role="status">
                    Saved
                  </span>
                )}
              </div>
              <WordsField
                label="What the image shows"
                words={row.words}
                changed={row.changed}
                save={save}
                onSaved={() => setSaved(true)}
                onEdit={() => setSaved(false)}
                saveNow={saveNow}
                inputRef={field}
              />
              {row.changed && (
                <span className="muted">The game&apos;s words: {row.description}</span>
              )}
              {row.actStyle?.choices ? (
                <ActStyleMenu
                  imageId={row.id}
                  actStyle={row.actStyle}
                  onSaved={() => setSaved(true)}
                  onEdit={() => setSaved(false)}
                />
              ) : (
                row.actStyle && (
                  <ActStyleBox
                    imageId={row.id}
                    actName={shortTitle(act.title)}
                    actStyle={row.actStyle}
                    onSaved={() => setSaved(true)}
                    onEdit={() => setSaved(false)}
                  />
                )
              )}
              <details className="images-whole">
                <summary>The whole prompt the model gets</summary>
                <pre className="images-ro mono">{row.prompt}</pre>
              </details>
            </section>
          }
        />
      </Job>
      <Job job="fine-tune" open={job}>
        <FineTunePanel
          key={`fine-tune-${row.id}`}
          ownList={act.ownList}
          row={row}
          actName={actStyleName(act)}
          actNameOf={actName}
          historyAsked={historyAsked === row.id}
          onHistoryAsked={() => setHistoryAsked(null)}
          onRemake={() => {
            setJob('patches')
            setFocusRemake(row.id)
          }}
        />
      </Job>
      {/* A list of no act has nothing that only matters inside the game. */}
      {!act.ownList && (
        <>
          <Job job="patches" open={job}>
            <GamePatchesPanel
              key={`patches-${row.id}`}
              row={row}
              copyGroups={copySources(images.acts, row.id, row)}
              focusRemake={focusRemake === row.id}
              onFocused={() => setFocusRemake(null)}
            />
          </Job>
          <Job job="areas" open={job}>
            <NamedAreasPanel key={`areas-${row.id}`} row={row} />
          </Job>
          <Job job="movement" open={job}>
            <MovementPanel
              key={`movement-${row.id}`}
              row={row}
              chosen={chosen}
              onGoToMake={() => setJob('make')}
              onEffectsOn={setEffectsOn}
            />
          </Job>
        </>
      )}
    </ImageBusyProvider>
  )
}
