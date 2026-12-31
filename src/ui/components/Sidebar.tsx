import type { ProjectSummary } from '../../core/summary'
import { useChanges, useCredit, useNarrationProgress, useSetup, useSpending } from '../api'
import { currentAct } from '../imagesText'
import { currentSceneAct, currentWalkAct } from '../scenesText'
import { listFor } from '../musicText'
import { routeHref, type Route } from '../route'
import {
  HeadphonesIcon,
  ImageIcon,
  CubeIcon,
  MicIcon,
  MusicIcon,
  PeopleIcon,
  SpeakerIcon,
  LayersIcon,
  ChangesIcon,
  SpendingIcon,
  CheckIcon,
  ChevronsLeftIcon,
  SettingsIcon,
} from './icons'
import { SidebarRail, type RailAct } from './SidebarRail'
import { actPillLabel, railDot, useSidebarFolded } from '../sidebarFold'
import { dollars, plural, shortTitle } from '../format'
import { amountText } from '../spending'
import { actCount, doneCount, openWorkspace, type DoneTone } from '../sidebarActs'
import { imagesDone } from '../../core/images'
import { listName } from '../imagesText'
import { tracksDone } from '../../core/musicChoose'
import { languageName } from '../../core/languages'
import {
  effectsCount,
  imagesCount,
  meshesCount,
  musicCount,
  narrationCount,
  type WorkspaceCount,
} from '../workspaceCounts'

/** The class of a count at the right of a sidebar entry, coloured by how much is done. */
function metaClass(tone: DoneTone, warn = false): string {
  if (warn) return 'meta meta-warn'
  return tone ? `meta meta-done-${tone}` : 'meta'
}

/** The studio's navigation: project, the workspaces with the open one's acts, and the project-wide pages. */
export function Sidebar({
  summary,
  route,
  activePart,
}: {
  summary: ProjectSummary
  route: Route
  activePart: string | null
}) {
  const changes = useChanges()
  const credit = useCredit()
  const setup = useSetup()
  const spending = useSpending()
  const problems = setup.data?.ok
    ? setup.data.checks.filter((c) => c.state === 'problem').length
    : 0
  const open = openWorkspace(route)
  const language = route.view === 'part' || route.view === 'lines' ? route.language : undefined
  const progress = useNarrationProgress(language, true)
  const progressParts = progress.data?.ok ? progress.data.parts : undefined
  const done = progressParts ?? {}
  const languageCode = language ?? summary.languages[0]?.id ?? ''
  const languageLabel =
    summary.languages.find((l) => l.id === languageCode)?.name ?? languageName(languageCode)
  const counts = {
    narration: narrationCount(summary.parts, progressParts, languageLabel),
    music: musicCount(summary.music),
    images: imagesCount(summary.images),
    effects: effectsCount(summary.effects),
    meshes: meshesCount(summary.meshes),
  }
  const [folded, toggleFolded] = useSidebarFolded()
  if (folded) {
    const folder = summary.root.split(/[\\/]/).filter(Boolean).pop()
    const markTip = [
      summary.name,
      folder,
      credit.data?.ok ? `${dollars(credit.data.credit)} credit for paid models` : null,
    ]
      .filter(Boolean)
      .join(' · ')
    return (
      <SidebarRail
        summary={summary}
        route={route}
        activePart={activePart}
        acts={railActs(summary, route, activePart, done)}
        counts={counts}
        markTip={markTip}
        problems={{ count: problems, tip: plural(problems, 'thing') + ' to fix' }}
        onUnfold={toggleFolded}
      />
    )
  }
  return (
    <aside className="sidebar">
      <div className="brand">
        <div className="brand-mark">
          <LayersIcon size={18} />
        </div>
        <span className="brand-name">Content Studio</span>
        <button className="brand-fold" title="Fold the sidebar" onClick={toggleFolded}>
          <ChevronsLeftIcon />
          <span className="sr-only">Fold the sidebar</span>
        </button>
      </div>

      <div className="project-box">
        <span className="label">Project</span>
        <strong>{summary.name}</strong>
        <span className="mono muted project-path" title={summary.root}>
          {summary.root.split(/[\\/]/).filter(Boolean).pop()}
        </span>
        {credit.data?.ok ? (
          <span className="muted project-credit" title="Fish Audio API credit">
            {dollars(credit.data.credit)} credit for paid models
          </span>
        ) : credit.data?.reason === 'fish' ? (
          <span className="muted project-credit" title={credit.data.message}>
            Credit unknown: Fish did not answer
          </span>
        ) : null}
      </div>

      <nav className="nav" aria-label="Workspaces">
        <span className="label">Workspace</span>
        <a className="nav-item nav-workspace" href={routeHref({ view: 'part', part: activePart })}>
          <MicIcon /> <span className="grow">Narration</span>
          {counts.narration && <WorkspaceCountMeta count={counts.narration} />}
        </a>
        {open === 'narration' &&
          summary.parts.map((part) => {
            const count = actCount(part, done[part.id])
            return (
              <a
                key={part.id}
                className="nav-item music-subnav"
                title={part.title}
                href={routeHref({
                  view: 'part',
                  part: part.id,
                  language:
                    route.view === 'part' || route.view === 'lines' ? route.language : undefined,
                })}
                aria-current={activePart === part.id ? 'page' : undefined}
              >
                <span className="grow">{shortTitle(part.title)}</span>
                <span
                  className={metaClass(count.tone, count.warn)}
                  title={done[part.id] ? 'Lines that are ok, out of all' : undefined}
                >
                  {count.text}
                </span>
              </a>
            )
          })}
        <a
          className="nav-item nav-workspace"
          href={routeHref({ view: 'music', page: null })}
          aria-current={route.view === 'music' && !summary.music ? 'page' : undefined}
        >
          <MusicIcon /> <span className="grow">Music</span>
          {counts.music && <WorkspaceCountMeta count={counts.music} />}
        </a>
        {open === 'music' &&
          summary.music?.lists.map((list) => {
            const current =
              route.view === 'music' &&
              route.page !== 'style' &&
              listFor(summary.music!.lists, route) === list
            return (
              <a
                key={`${list.kind}:${list.id}`}
                className="nav-item music-subnav"
                href={routeHref(
                  list.kind === 'stingers'
                    ? { view: 'music', page: 'stingers' }
                    : { view: 'music', page: 'act', part: list.id },
                )}
                aria-current={current ? 'page' : undefined}
              >
                <span className="grow">
                  {list.kind === 'stingers' ? 'Stingers' : shortTitle(list.title)}
                </span>
                {list.state === 'ok' && (
                  <DoneCount
                    count={doneCount(tracksDone(list.tracks))}
                    title="Tracks with a take chosen and up to date, out of all"
                  />
                )}
              </a>
            )
          })}
        {open === 'music' && summary.music && (
          <a
            className="nav-item music-subnav"
            href={routeHref({ view: 'music', page: 'style' })}
            aria-current={route.view === 'music' && route.page === 'style' ? 'page' : undefined}
          >
            <span className="grow">Style</span>
          </a>
        )}
        <a
          className="nav-item nav-workspace"
          href={routeHref({ view: 'images', page: null })}
          aria-current={route.view === 'images' && !summary.images ? 'page' : undefined}
        >
          <ImageIcon /> <span className="grow">Images</span>
          {counts.images && <WorkspaceCountMeta count={counts.images} />}
        </a>
        {open === 'images' && summary.images && (
          <>
            {summary.images.acts.map((act) => (
              <a
                key={act.id}
                className="nav-item music-subnav"
                href={routeHref({ view: 'images', page: 'act', part: act.id })}
                aria-current={
                  route.view === 'images' && currentAct(summary.images!, route) === act.id
                    ? 'page'
                    : undefined
                }
              >
                <span className="grow">{listName(act)}</span>
                {(act.state === 'ok' || act.ownList) && (
                  <DoneCount
                    count={
                      act.state === 'invalid'
                        ? { text: '–', tone: null }
                        : doneCount(imagesDone(act))
                    }
                    title="Images finished, out of all"
                  />
                )}
              </a>
            ))}
            <a
              className="nav-item music-subnav"
              href={routeHref({ view: 'images', page: 'style' })}
              aria-current={route.view === 'images' && route.page === 'style' ? 'page' : undefined}
            >
              <span className="grow">Style</span>
            </a>
          </>
        )}
        <a
          className="nav-item nav-workspace"
          href={routeHref({ view: 'meshes', page: null })}
          aria-current={route.view === 'meshes' ? 'page' : undefined}
        >
          <CubeIcon /> <span className="grow">Meshes</span>
          {counts.meshes && <WorkspaceCountMeta count={counts.meshes} />}
        </a>
        <a
          className="nav-item nav-workspace"
          href={routeHref({ view: 'effects', page: null })}
          aria-current={route.view === 'effects' ? 'page' : undefined}
        >
          <SpeakerIcon /> <span className="grow">Sound effects</span>
          {summary.effects?.status === 'ok' && (
            <DoneCount
              count={doneCount(summary.effects.done)}
              title="Sound effects with a take chosen and up to date, out of all"
            />
          )}
        </a>
        {summary.scenes && (
          <a className="nav-item nav-workspace" href={routeHref({ view: 'scenes', page: null })}>
            <LayersIcon /> <span className="grow">Scenes</span>
          </a>
        )}
        {open === 'scenes' &&
          route.view === 'scenes' &&
          summary.scenes?.acts.map((act) => (
            <a
              key={act.id}
              className="nav-item music-subnav"
              href={routeHref({ view: 'scenes', page: 'act', part: act.id })}
              aria-current={
                currentSceneAct(summary.scenes!, route)?.id === act.id ? 'page' : undefined
              }
            >
              <span className="grow">{shortTitle(act.title)}</span>
              {act.state === 'ok' && (
                <span className="meta" title="Scenes">
                  {act.scenes.length}
                </span>
              )}
            </a>
          ))}
        {summary.scenes && (
          <a className="nav-item nav-workspace" href={routeHref({ view: 'walk', page: null })}>
            <HeadphonesIcon /> <span className="grow">Walk through</span>
          </a>
        )}
        {open === 'walk' &&
          route.view === 'walk' &&
          summary.scenes?.acts.map((act) => (
            <a
              key={act.id}
              className="nav-item music-subnav"
              href={routeHref({ view: 'walk', page: 'act', part: act.id })}
              aria-current={
                currentWalkAct(summary.scenes!, route)?.id === act.id ? 'page' : undefined
              }
            >
              <span className="grow">{shortTitle(act.title)}</span>
            </a>
          ))}
      </nav>

      <nav className="nav sidebar-foot" aria-label="Project">
        <a
          className="nav-item"
          href={routeHref({
            view: 'characters',
            language:
              route.view === 'part' ||
              route.view === 'lines' ||
              route.view === 'characters' ||
              route.view === 'character' ||
              route.view === 'audition'
                ? route.language
                : undefined,
          })}
          aria-current={
            route.view === 'characters' || route.view === 'character' || route.view === 'audition'
              ? 'page'
              : undefined
          }
        >
          <PeopleIcon /> <span className="grow">All characters</span>
          <span className="meta">{summary.characters.length}</span>
        </a>
        <a
          className="nav-item"
          href={routeHref({ view: 'changes' })}
          aria-current={route.view === 'changes' ? 'page' : undefined}
        >
          <ChangesIcon /> <span className="grow">Changes</span>
          {changes.data?.ok && <span className="meta">{changes.data.groups.total}</span>}
        </a>
        <a
          className="nav-item"
          href={routeHref({ view: 'spending' })}
          aria-current={route.view === 'spending' ? 'page' : undefined}
        >
          <SpendingIcon /> <span className="grow">Spending</span>
          {spending.data?.ok && spending.data.count + spending.data.takes > 0 && (
            <span className="meta">{amountText(spending.data.total, spending.data.credits)}</span>
          )}
        </a>
        <a
          className="nav-item"
          href={routeHref({ view: 'setup' })}
          aria-current={route.view === 'setup' ? 'page' : undefined}
        >
          <CheckIcon /> <span className="grow">Setup</span>
          {problems > 0 && (
            <span className="meta setup-problems" title={plural(problems, 'thing') + ' to fix'}>
              {problems}
            </span>
          )}
        </a>
        <a
          className="nav-item"
          href={routeHref({ view: 'settings' })}
          aria-current={route.view === 'settings' ? 'page' : undefined}
        >
          <SettingsIcon /> <span className="grow">Settings</span>
        </a>
      </nav>
    </aside>
  )
}

/** A pill's tip: the act's whole title, and how far it is when that is counted. */
function pillTip(title: string, count?: string): string {
  return count ? `${title} · ${count}` : title
}

/** The open workspace's acts as the rail's pills; none for a workspace without acts. */
function railActs(
  summary: ProjectSummary,
  route: Route,
  activePart: string | null,
  progress: Record<string, { ok: number; lines: number }>,
): RailAct[] {
  const open = openWorkspace(route)
  if (open === 'narration') {
    return summary.parts.map((part, i) => {
      const p = progress[part.id]
      const count = actCount(part, p)
      return {
        key: part.id,
        label: actPillLabel(i),
        tip: pillTip(
          part.title,
          p
            ? `${count.text} done`
            : part.dialog === 'ok'
              ? plural(part.lineCount, 'line')
              : count.text,
        ),
        href: routeHref({
          view: 'part',
          part: part.id,
          language: route.view === 'part' || route.view === 'lines' ? route.language : undefined,
        }),
        current: activePart === part.id,
        dot: p ? railDot(p.ok, p.lines) : undefined,
      }
    })
  }
  if (open === 'music' && summary.music) {
    const lists = summary.music.lists
    const pills = lists.map((list): RailAct => {
      const done = list.state === 'ok' ? tracksDone(list.tracks) : null
      const index = lists.filter((l) => l.kind === 'act').indexOf(list)
      return {
        key: `${list.kind}:${list.id}`,
        label: list.kind === 'stingers' ? 'Stingers' : actPillLabel(index),
        tip: pillTip(list.title, done ? `${done.done}/${done.total} done` : undefined),
        href: routeHref(
          list.kind === 'stingers'
            ? { view: 'music', page: 'stingers' }
            : { view: 'music', page: 'act', part: list.id },
        ),
        current: route.view === 'music' && route.page !== 'style' && listFor(lists, route) === list,
        dot: done ? railDot(done.done, done.total) : undefined,
      }
    })
    const style: RailAct = {
      key: 'style',
      label: 'Style',
      tip: 'Style',
      href: routeHref({ view: 'music', page: 'style' }),
      current: route.view === 'music' && route.page === 'style',
    }
    return [...pills, style]
  }
  if (open === 'images' && summary.images) {
    const images = summary.images
    return [
      ...images.acts.map((act, i): RailAct => {
        const done = act.state === 'ok' ? imagesDone(act) : null
        return {
          key: `images:${act.id}`,
          label: act.ownList ? act.title : actPillLabel(i),
          tip: pillTip(act.title, done ? `${done.done}/${done.total} finished` : undefined),
          href: routeHref({ view: 'images', page: 'act', part: act.id }),
          current: route.view === 'images' && currentAct(images, route) === act.id,
          dot: done ? railDot(done.done, done.total) : undefined,
        }
      }),
      {
        key: 'style',
        label: 'Style',
        tip: 'Style',
        href: routeHref({ view: 'images', page: 'style' }),
        current: route.view === 'images' && route.page === 'style',
      },
    ]
  }
  if (open === 'scenes' && route.view === 'scenes' && summary.scenes) {
    const scenes = summary.scenes
    return scenes.acts.map((act, i) => ({
      key: act.id,
      label: actPillLabel(i),
      tip: pillTip(act.title, act.state === 'ok' ? plural(act.scenes.length, 'scene') : undefined),
      href: routeHref({ view: 'scenes', page: 'act', part: act.id }),
      current: currentSceneAct(scenes, route)?.id === act.id,
    }))
  }
  if (open === 'walk' && route.view === 'walk' && summary.scenes) {
    const scenes = summary.scenes
    return scenes.acts.map((act, i) => ({
      key: act.id,
      label: actPillLabel(i),
      tip: pillTip(act.title),
      href: routeHref({ view: 'walk', page: 'act', part: act.id }),
      current: currentWalkAct(scenes, route)?.id === act.id,
    }))
  }
  return []
}

/** A done count at the right of a sidebar entry, in its colour. */
function DoneCount({ count, title }: { count: { text: string; tone: DoneTone }; title: string }) {
  return (
    <span className={metaClass(count.tone)} title={title}>
      {count.text}
    </span>
  )
}

/** A workspace row's done count over every act, in its colour, its hover saying what is counted. */
function WorkspaceCountMeta({ count }: { count: WorkspaceCount }) {
  return (
    <span className={metaClass(count.tone, count.warn)} title={count.tip}>
      {count.text}
    </span>
  )
}
