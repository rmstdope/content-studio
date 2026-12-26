import { makeAgainOf, overlappingPatches, paintedEarlierOf } from '../../../core/imagePatches'
import { actEarlierLine } from '../../remakeText'
import { imagesDone, type ImagesAct, type ImageRow, type ImagesSummary } from '../../../core/images'
import { useImageMaking, useMoveImages, useRefreshDialog, useRefreshImageList } from '../../api'
import { changeSummary } from '../../musicText'
import {
  finishedLine,
  withWaiting,
  missingText,
  disagreeText,
  listName,
  makeAgainActLine,
  onTopActLine,
  overlapActLine,
  IMAGE_STATUS_LABEL,
  FOLDER_LINE,
  moveButtonText,
  movedPlacesText,
  movedText,
} from '../../imagesText'
import { ActLinks } from './ActLinks'
import { Path } from './PlaceLines'
import { imageMakingStatusText } from '../../imageTakesText'
import { routeHref } from '../../route'
import { showingAttentionText } from '../../status'
import { MakeAllPanel } from './MakeAllPanel'
import { LetteringLines } from './LaidOn'
import { off } from '../../off'
import { DoneStat } from '../../components/DoneStat'
import { FailedPanel, RefreshPanel } from '../music/MusicView'

/** The chip class of each status: muted until chosen, green when finished, amber when out of date or incomplete. */
const STATUS_CHIP: Record<ImageRow['status'], string> = {
  'none yet': 'chip',
  chosen: 'chip chip-ok',
  waiting: 'chip chip-warn',
  incomplete: 'chip chip-warn',
  'out of date': 'chip chip-warn',
  unknown: 'chip chip-warn',
}

/** The act list's line naming what an image still lacks, in amber; nothing when it lacks nothing. */
function MissingLine({ row }: { row: ImageRow }) {
  const line = missingText(row.missing)
  return line && <div className="images-areas images-missing">{line}</div>
}

/**
 * An act's page: how many of its images are finished, linking to those that need attention, and
 * its images with the words they are made from, their size and status: all of them, or
 * (`attention`) only those not finished, and those the game's lists disagree on.
 */
export function ActPage({
  act,
  images,
  attention = false,
}: {
  act: ImagesAct
  images: ImagesSummary
  attention?: boolean
}) {
  const name = listName(act)
  const page = (show?: 'attention') =>
    routeHref({ view: 'images', page: 'act', part: act.id, show })
  const done = imagesDone(act)
  const order = attention ? act.order.filter((id) => done.needs.includes(id)) : act.order
  // An act refreshes with the game's part command, a list of no act with the shared one.
  const part = useRefreshDialog(act.id)
  const list = useRefreshImageList(act.id)
  const run = act.ownList ? list : part
  const making = useImageMaking().data ?? {}
  const move = useMoveImages(act.id)
  // Chosen pictures still where the game no longer wants them; a gone one is said on its own row.
  const old = act.rows.filter((row) => row.place?.old).length
  const moved = move.data
  const moveError = (moved && !moved.ok && 'message' in moved && moved.message) || null
  let panel: React.ReactNode = null
  if (run.outcome) {
    const result = run.outcome.result
    const listed = act.ownList && list.outcome?.result?.ok ? list.outcome.result : null
    const changed =
      listed && changeSummary({ total: listed.images, noun: 'image', change: listed.change })
    panel = result?.ok ? (
      <RefreshPanel
        title={changed ? `${name} refreshed` : 'Refreshed from the game'}
        headline={changed ? changed.headline : "The game's lists were read again"}
        added={changed?.added ?? []}
        removed={changed?.removed ?? []}
        onClose={run.dismiss}
      />
    ) : (
      <FailedPanel result={result ?? null} error={run.outcome.error} onClose={run.dismiss} />
    )
  }
  return (
    <>
      <header className="page-header">
        <div>
          <span className="crumbs">Images</span>
          <h1 tabIndex={-1}>{name}</h1>
          {(act.state === 'ok' || act.ownList) && (
            <span className="muted">
              {withWaiting(
                finishedLine(name, done.total, act.state === 'ok' ? act.chosen : null, act.ownList),
                act.rows.filter((row) => row.status === 'waiting').length,
              )}
            </span>
          )}
        </div>
        {act.canRefresh && (
          <div className="header-actions">
            <button
              className="btn"
              type="button"
              {...off(run.pending && 'Wait for the refresh from the game to finish.')}
              onClick={run.start}
            >
              {run.pending ? 'Refreshing from the game…' : 'Refresh from the game'}
            </button>
          </div>
        )}
      </header>
      {act.state === 'ok' && images.style.present && (!act.ownList || act.order.length > 0) && (
        <p className="muted images-style-line">
          Every prompt ends with the style
          {act.addition !== null && (
            <>
              , and for {name}: <em>{act.addition}</em>
            </>
          )}
          . <a href={routeHref({ view: 'images', page: 'style' })}>Style ›</a>
        </p>
      )}
      {act.folder && (
        <p className="muted images-folder-line">
          {FOLDER_LINE} <Path file={`${act.folder}/`} />
        </p>
      )}
      {act.placeLines?.map((line) => (
        <p key={line} className="adopt-error images-place-problem">
          {line}
        </p>
      ))}
      {panel}
      {moved?.ok ? (
        <p
          className={`images-moved-line ${moved.blocked.length ? 'notice notice-warn' : 'saved'}`}
          role="status"
        >
          {movedText(moved.moved, moved.blocked)}
        </p>
      ) : (
        old > 0 && (
          <section className="notice notice-warn images-places-notice">
            <div className="notice-text">{movedPlacesText(old)}</div>
            <div className="notice-actions">
              <button
                className="btn"
                type="button"
                {...off(move.isPending && 'Wait for the pictures to be moved.')}
                onClick={() => move.mutate()}
              >
                {moveButtonText(old)}
              </button>
            </div>
          </section>
        )
      )}
      {(moveError ?? move.error?.message) && (
        <p className="adopt-error" role="alert">
          {moveError ?? move.error?.message}
        </p>
      )}
      {act.state === 'ok' && act.order.length > 0 && (
        <section className="panel status-panel" aria-label="Images finished">
          <MakeAllPanel act={act}>
            <div className="stats">
              <DoneStat
                label="Images finished"
                done={done.done}
                total={done.total}
                href={page('attention')}
              />
            </div>
          </MakeAllPanel>
          {attention && (
            <p className="status-note muted">
              {showingAttentionText(order.length, 'image')} <a href={page()}>Show all</a>
            </p>
          )}
        </section>
      )}
      {act.state === 'ok' && <LetteringLines act={act} />}
      {act.state === 'missing' ? (
        <section className="panel">
          <p className="muted music-notice">
            The game has not listed the images for {name} yet. Refresh from the game.
          </p>
        </section>
      ) : act.state === 'invalid' ? (
        <section className="panel">
          <p className="muted music-notice">
            The list of images for {name} cannot be read; see the problems above.
          </p>
        </section>
      ) : act.order.length === 0 ? (
        <section className="panel">
          <p className="muted music-notice">
            The game asks for no images {act.ownList ? 'for' : 'in'} {name}.
          </p>
        </section>
      ) : (
        <div className="table-box">
          <table className="table stack-table images-table">
            <thead>
              <tr>
                <th>Image</th>
                <th>Prompt</th>
                <th>Size</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {order.map((id) => {
                const conflict = act.conflicts.find((c) => c.id === id)
                if (conflict) {
                  return (
                    <tr key={id} className="images-row-off">
                      <td className="images-name">
                        <strong>{conflict.title}</strong>
                        <div className="mono muted music-id">{id}</div>
                      </td>
                      <td className="images-prompt">
                        <div className="adopt-error">{disagreeText(conflict)}</div>
                      </td>
                      <td className="images-size">—</td>
                      <td className="images-status">
                        <span className="chip chip-danger">lists disagree</span>
                      </td>
                    </tr>
                  )
                }
                const row = act.rows.find((r) => r.id === id)
                const again = row ? makeAgainOf(row) : []
                const earlier = row ? paintedEarlierOf(row) : []
                const overlaps = row ? overlappingPatches(row.patches) : []
                return (
                  row && (
                    <tr key={id}>
                      <td className="images-name">
                        <a
                          className="music-track-link"
                          href={routeHref({
                            view: 'images',
                            page: 'image',
                            image: row.id,
                            from: act.id,
                          })}
                        >
                          <strong>{row.title}</strong>
                        </a>
                        <div className="mono muted music-id">{row.id}</div>
                        {row.sharedWith.length > 0 && (
                          <div className="muted images-also">
                            also in <ActLinks acts={row.sharedWith} />
                          </div>
                        )}
                      </td>
                      <td className="images-prompt">
                        <div>{row.words}</div>
                        {row.changed && (
                          <div className="chg">
                            {row.gameChanged
                              ? "changed here · the game's words changed too"
                              : 'changed here'}
                          </div>
                        )}
                        {row.patches.some((patch) => patch.gameChanged) && (
                          <div className="chg">the game changed a patch&apos;s words</div>
                        )}
                        {again.length > 0 && (
                          <div className="chg">
                            {makeAgainActLine(again.map((patch) => patch.title))}
                          </div>
                        )}
                        {earlier.length > 0 && (
                          <div className="chg">
                            {actEarlierLine(earlier.map((patch) => patch.title))}
                          </div>
                        )}
                        {row && row.patches.some((patch) => patch.problem) && (
                          <div className="adopt-error">
                            {onTopActLine(
                              row.patches.flatMap((patch) =>
                                patch.problem
                                  ? [{ title: patch.title, rowText: patch.problem.rowText }]
                                  : [],
                              ),
                            )}
                          </div>
                        )}
                        {overlaps.length > 0 && (
                          <div className="chg">
                            {overlapActLine(overlaps.map(([a, b]) => [a.title, b.title]))}
                          </div>
                        )}
                        {row.actStyle?.on === false && act.addition !== null && (
                          <div className="chg">{name}&apos;s style left out</div>
                        )}
                      </td>
                      <td className="images-size">
                        {row.width} × {row.height}
                      </td>
                      <td className="images-status">
                        {(making[row.id]?.takes ?? 0) > 0 ? (
                          <span className="chip chip-warn">
                            {imageMakingStatusText(making[row.id]!)}
                          </span>
                        ) : (
                          !(row.place?.problem && row.status === 'none yet') && (
                            <span className={STATUS_CHIP[row.status]}>
                              {IMAGE_STATUS_LABEL[row.status]}
                            </span>
                          )
                        )}
                        {row.place?.old && <span className="chip chip-warn">old place</span>}
                        {row.place?.gone && <span className="chip chip-warn">file gone</span>}
                        {row.place?.problem && (
                          <span className="chip chip-danger">can&apos;t be saved</span>
                        )}
                        {row.looksOld && <span className="chip chip-warn">Old look</span>}
                        {row.laidOn?.oldLettering && (
                          <span className="chip chip-warn">old lettering</span>
                        )}
                        <MissingLine row={row} />
                      </td>
                    </tr>
                  )
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}
