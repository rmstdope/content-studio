import { useEffect, useRef, useState } from 'react'
import { meshHeight, type MeshPageView, type MeshTakeStage } from '../../../core/meshTakes'
import { useMeshAction, useMeshPage } from '../../api'
import { FileAndReason } from '../../components/ReadFailedNotice'
import { Problems } from '../../components/Problems'
import { posesStatus, tabStatus } from '../../meshesText'
import { off } from '../../off'
import { routeHref } from '../../route'
import { DEFAULT_CLOSENESS } from '../../../core/moreLike'
import { PosesTab } from './PosesTab'
import { StageTab, type SteerChoice } from './StageTab'

/** The tabs of a mesh's page: a step each; Poses is a humanoid's. */
type MeshTab = MeshTakeStage | 'poses'

/** One mesh: a tab for each step of making it. */
export function MeshPage({ id, tab }: { id: string; tab?: MeshTab }) {
  const query = useMeshPage(id)
  const { data } = query
  const view = data && 'picture' in data ? data : null
  // The game no longer lists it: back to the list.
  const gone = data === null
  useEffect(() => {
    if (gone) window.location.hash = routeHref({ view: 'meshes', page: null })
  }, [gone])

  const crumb = (
    <a className="crumbs" href={routeHref({ view: 'meshes', page: null })}>
      Meshes
    </a>
  )
  if (view) return <Loaded view={view} tab={tab} />
  return (
    <>
      <header className="page-header">
        <div>{crumb}</div>
      </header>
      {query.error || (data && 'problems' in data) ? (
        <section className="panel mesh-notice-bad" role="alert">
          <strong>The takes could not be listed.</strong>
          {query.error ? (
            <span>
              <FileAndReason error={query.error} />
            </span>
          ) : (
            data &&
            'problems' in data && (
              <Problems title="Some files could not be read" problems={data.problems} />
            )
          )}
          <button className="btn" type="button" onClick={() => void query.refetch()}>
            Try again
          </button>
        </section>
      ) : (
        <p className="panel muted">Loading takes…</p>
      )}
    </>
  )
}

/** The page of a mesh whose takes have been read. */
function Loaded({ view, tab }: { view: MeshPageView; tab?: MeshTab }) {
  const { chosen } = view
  // The Mesh tab opens once there is a picture, or anything of a mesh to look at.
  const meshOpen =
    !chosen.ok ||
    chosen.picture !== null ||
    chosen.mesh !== null ||
    view.mesh.takes.length > 0 ||
    view.mesh.making !== null ||
    view.mesh.failed.length > 0
  // Takes with views in the light of before are drawn again when their mesh is opened, once: the
  // chosen ones first. Opening it again tries those that could not be. The first data may be a
  // copy kept from before, so it is asked for when such a take first shows.
  const redraw = useMeshAction(view.id)
  const askedFor = useRef<string | null>(null)
  const anyOld = view.mesh.takes.some((take) => take.old || take.oldPoses)
  useEffect(() => {
    if (!anyOld || askedFor.current === view.id) return
    askedFor.current = view.id
    const chosenOnes = chosen.ok ? [chosen.mesh?.n, chosen.mesh?.behind?.n] : []
    const first = chosenOnes.filter((n) => n !== undefined)
    redraw.mutate({ do: 'redraw', first, retry: true })
  }, [view.id, anyOld])

  const [opened] = useState<MeshTakeStage>(() => (meshOpen ? 'mesh' : 'picture'))
  const asked = tab ?? opened
  // Poses opens with a mesh chosen or in the game.
  const posed = view.kind === 'humanoid' && chosen.ok ? chosen.mesh : null
  const stage: MeshTab =
    asked === 'poses' && posed ? 'poses' : asked !== 'picture' && meshOpen ? 'mesh' : 'picture'
  const [steer, setSteer] = useState<SteerChoice>({
    like: { closeness: DEFAULT_CLOSENESS, count: 4 },
    change: 4,
  })
  const meshTab = useRef<HTMLAnchorElement>(null)
  const posesTab = useRef<HTMLAnchorElement>(null)
  // The tab to go to, and have the focus on once it is open.
  const [to, setTo] = useState<MeshTab | null>(null)
  useEffect(() => {
    if (to === null || to !== stage) return
    ;(to === 'poses' ? posesTab : meshTab).current?.focus()
    setTo(null)
  }, [to, stage])

  const href = (tab: MeshTab) => routeHref({ view: 'meshes', page: 'mesh', mesh: view.id, tab })
  const go = (tab: MeshTab) => {
    setTo(tab)
    window.location.hash = href(tab)
  }
  const chip = (of: MeshTab) => {
    const status = of === 'poses' ? posesStatus(view) : tabStatus(view, of)
    return status && <span className={status.chip}>{status.text}</span>
  }
  return (
    <>
      <header className="page-header">
        <div>
          <a className="crumbs" href={routeHref({ view: 'meshes', page: null })}>
            Meshes
          </a>
          <h1 tabIndex={-1}>{view.name}</h1>
          <span className="muted">
            {view.kind} · {meshHeight(view.height)} tall
          </span>
        </div>
      </header>
      <nav className="mesh-tabs" aria-label="Steps">
        <a href={href('picture')} aria-current={stage === 'picture' ? 'page' : undefined}>
          Picture {chip('picture')}
        </a>
        <a
          ref={meshTab}
          href={href('mesh')}
          aria-current={stage === 'mesh' ? 'page' : undefined}
          {...off(!meshOpen && 'Choose a picture first')}
        >
          Mesh {chip('mesh')}
        </a>
        {view.kind === 'humanoid' && (
          <a
            ref={posesTab}
            href={href('poses')}
            aria-current={stage === 'poses' ? 'page' : undefined}
            {...off(
              !posed && (chosen.ok ? 'Choose a mesh first' : 'What is chosen could not be read.'),
            )}
          >
            Poses {chip('poses')}
          </a>
        )}
      </nav>
      {!chosen.ok && (
        <div className="mesh-notice mesh-notice-warn" role="alert">
          <span>
            What is chosen could not be read. Choosing, un-choosing, dropping and making meshes wait
            until it can be. You can still look at the takes and make more pictures.
          </span>
          {chosen.problems.map((problem, i) => (
            <span key={i}>
              <code>{problem.file}</code>: {problem.message}
            </span>
          ))}
        </div>
      )}
      {stage === 'poses' ? (
        <PosesTab view={view} mesh={posed!} onTryAnother={() => go('mesh')} />
      ) : (
        <StageTab
          key={stage}
          view={view}
          stage={stage}
          steer={steer}
          onSteer={setSteer}
          onPictureChosen={() => go('mesh')}
          onHumanoidChosen={() => go('poses')}
        />
      )}
    </>
  )
}
