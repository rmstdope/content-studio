import { useState } from 'react'
import { retiringTakes } from '../core/retirement'
import { orStudioStopped, StudioStopped, useAgentChanges, useProject } from './api'
import { ReadFailed } from './api/core'
import { OpeningFailed, useOpening } from './api/openingProject'
import { OpeningView } from './components/OpeningView'
import { WhyTip } from './components/WhyTip'
import type { Problem } from '../core/project'
import { Problems } from './components/Problems'
import { ProjectUnreadFile, ReadFailedNotice } from './components/ReadFailedNotice'
import { ProblemScope, useBannerProblems } from './components/ProblemScope'
import { RetirementNotice } from './components/RetirementNotice'
import { Sidebar } from './components/Sidebar'
import { AuditionView } from './features/audition/AuditionView'
import { ChangesView } from './features/changes/ChangesView'
import { CharacterView } from './features/characters/CharacterView'
import { CharactersView } from './features/characters/CharactersView'
import { LinesView } from './features/lines/LinesView'
import { EffectsView } from './features/effects/EffectsView'
import { MeshesView } from './features/meshes/MeshesView'
import { ImagesView } from './features/images/ImagesView'
import { MusicView } from './features/music/MusicView'
import { ScenesView } from './features/scenes/ScenesView'
import { WalkView } from './features/walk/WalkView'
import { PartOverview } from './features/overview/PartOverview'
import { SpendingView } from './features/spending/SpendingView'
import { SettingsView } from './features/settings/SettingsView'
import { SetupView } from './features/setup/SetupView'
import { useRoute } from './route'
import { isUnreadMessage } from '../core/failure'

/** The studio: loads the project and shows the page for the current route. */
export function App() {
  useAgentChanges()
  const project = useProject()
  const opening = useOpening()
  const route = useRoute()
  // Not now: kept here, so it lasts across pages and is gone when the page is opened again.
  const [notNow, setNotNow] = useState(false)

  if (project.isPending || project.error instanceof OpeningFailed) {
    return <OpeningView opening={opening} onRetry={() => void project.refetch()} />
  }
  // Only a first read that failed: a failed refetch keeps the open page, so the page and its panels
  // can show their own error lines through a brief outage.
  if (project.isLoadingError) {
    return (
      <div className="center-page">
        <div className="empty-state">
          <strong>The studio server did not answer</strong>
          <span>
            {orStudioStopped(
              project.error,
              <>
                Is <span className="mono">content-studio</span> still running in the terminal?{' '}
                {project.error.message}
              </>,
            )}
          </span>
          <button className="btn" style={{ alignSelf: 'center' }} onClick={() => project.refetch()}>
            Try again
          </button>
        </div>
      </div>
    )
  }

  // A later read that failed leaves the page on the last one, and says so. A stopped studio is said
  // where an action or a read fails, as everywhere else.
  const unread =
    project.error && !(project.error instanceof StudioStopped) ? (
      <ReadFailedNotice error={project.error} />
    ) : null
  const unreadFile = project.error instanceof ReadFailed ? project.error.file : undefined
  const result = project.data
  if (!result.ok) {
    const fix = (
      <div className="center-page">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* A file that may not be read may already be what the screen says. */}
          {!(
            unreadFile === result.file && result.problems.some((p) => isUnreadMessage(p.message))
          ) && unread}
          <Problems title="The project file needs fixing" problems={result.problems} fatal />
          <span className="muted">
            Fix <span className="mono">{result.file}</span> and come back: the studio reads it again
            when this window regains focus.
          </span>
          <button className="btn" onClick={() => project.refetch()}>
            Check again
          </button>
        </div>
      </div>
    )
    // Settings says itself why the file cannot be read; one that reads is fixed as everywhere.
    return route.view === 'settings' ? (
      <ProjectUnreadFile.Provider value={unreadFile}>
        <main className="content">
          <SettingsView unfit={fix} />
        </main>
      </ProjectUnreadFile.Provider>
    ) : (
      fix
    )
  }

  const { summary } = result
  const retiring = retiringTakes(summary.models)
  const requested = route.view === 'part' || route.view === 'lines' ? route.part : null
  const part =
    summary.parts.find((p) => p.id === requested) ??
    summary.parts.find((p) => p.dialog === 'ok') ??
    summary.parts[0]!

  return (
    <ProjectUnreadFile.Provider value={unreadFile}>
      <div className="shell">
        <WhyTip />
        <Sidebar summary={summary} route={route} activePart={part.id} />
        <main className="content">
          {!notNow && (
            <RetirementNotice
              takes={retiring}
              file={summary.projectFile}
              now={new Date()}
              onNotNow={() => setNotNow(true)}
            />
          )}
          {unread}
          <ProblemScope>
            <ProjectProblems problems={summary.problems} />
            {route.view === 'changes' ? (
              <ChangesView summary={summary} />
            ) : route.view === 'spending' ? (
              <SpendingView summary={summary} />
            ) : route.view === 'music' ? (
              <MusicView summary={summary} route={route} />
            ) : route.view === 'meshes' ? (
              <MeshesView route={route} />
            ) : route.view === 'effects' ? (
              <EffectsView summary={summary} route={route} />
            ) : route.view === 'scenes' ? (
              <ScenesView summary={summary} route={route} />
            ) : route.view === 'walk' ? (
              <WalkView summary={summary} route={route} />
            ) : route.view === 'images' ? (
              <ImagesView summary={summary} route={route} />
            ) : route.view === 'setup' ? (
              <SetupView section={route.section} />
            ) : route.view === 'settings' ? (
              <SettingsView section={route.section} />
            ) : route.view === 'characters' ? (
              <CharactersView summary={summary} asked={route.language} section={route.section} />
            ) : route.view === 'character' ? (
              <CharacterView
                key={route.character}
                summary={summary}
                characterId={route.character}
                asked={route.language}
              />
            ) : route.view === 'audition' ? (
              <AuditionView
                key={route.character}
                summary={summary}
                characterId={route.character}
                asked={route.language}
              />
            ) : route.view === 'lines' ? (
              <LinesView
                key={part.id}
                summary={summary}
                part={part}
                language={route.language}
                line={route.line}
              />
            ) : (
              <PartOverview
                key={part.id}
                summary={summary}
                part={part}
                language={route.view === 'part' ? route.language : undefined}
              />
            )}
          </ProblemScope>
        </main>
      </div>
    </ProjectUnreadFile.Provider>
  )
}

/** The project summary's banner: the first on every page, so the others leave out what it lists. */
function ProjectProblems({ problems }: { problems: Problem[] }) {
  const shown = useBannerProblems('project', problems)
  return shown.length > 0 ? (
    <Problems title="Some files could not be read" problems={shown} />
  ) : null
}
