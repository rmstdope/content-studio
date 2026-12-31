import { useEffect, useRef, useState } from 'react'
import { meshHeight, type MeshPageView, type MeshTakeStage } from '../../../core/meshTakes'
import { useMeshPage } from '../../api'
import { FileAndReason } from '../../components/ReadFailedNotice'
import { Problems } from '../../components/Problems'
import { tabStatus } from '../../meshesText'
import { off } from '../../off'
import { routeHref } from '../../route'
import { DEFAULT_CLOSENESS } from '../../../core/moreLike'
import { StageTab, type SteerChoice } from './StageTab'

/** One mesh: a tab for each step of making it. */
export function MeshPage({ id, tab }: { id: string; tab?: MeshTakeStage }) {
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
function Loaded({ view, tab }: { view: MeshPageView; tab?: MeshTakeStage }) {
  const { chosen } = view
  // The Mesh tab opens once there is a picture, or anything of a mesh to look at.
  const meshOpen =
    !chosen.ok ||
    chosen.picture !== null ||
    chosen.mesh !== null ||
    view.mesh.takes.length > 0 ||
    view.mesh.making !== null ||
    view.mesh.failed.length > 0
  const [opened] = useState<MeshTakeStage>(() => (meshOpen ? 'mesh' : 'picture'))
  const asked = tab ?? opened
  const stage = asked === 'mesh' && meshOpen ? 'mesh' : 'picture'
  const [steer, setSteer] = useState<SteerChoice>({
    like: { closeness: DEFAULT_CLOSENESS, count: 4 },
    change: 4,
  })
  const meshTab = useRef<HTMLAnchorElement>(null)
  const [toMesh, setToMesh] = useState(false)
  useEffect(() => {
    if (toMesh && stage === 'mesh') {
      meshTab.current?.focus()
      setToMesh(false)
    }
  }, [toMesh, stage])

  const href = (to: MeshTakeStage) =>
    routeHref({ view: 'meshes', page: 'mesh', mesh: view.id, tab: to })
  const chip = (to: MeshTakeStage) => {
    const status = tabStatus(view, to)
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
          <a {...off('Not in the studio yet')} role="link" tabIndex={0}>
            Poses <span className="chip">Not in the studio yet</span>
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
      <StageTab
        key={stage}
        view={view}
        stage={stage}
        steer={steer}
        onSteer={setSteer}
        onPictureChosen={() => {
          setToMesh(true)
          window.location.hash = href('mesh')
        }}
      />
    </>
  )
}
