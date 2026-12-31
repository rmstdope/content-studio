import { useEffect, useRef, useState } from 'react'
import type { MeshesSummary } from '../../../core/meshes'
import { meshHeight } from '../../../core/meshTakes'
import { useMeshes, useMeshesMaking, useRefreshMeshes } from '../../api'
import { Problems } from '../../components/Problems'
import { FileAndReason } from '../../components/ReadFailedNotice'
import { KIND_LABEL, meshesRefreshSummary, meshesSubtitle, rowStatus } from '../../meshesText'
import { off } from '../../off'
import { routeHref, type MeshesRoute } from '../../route'
import { FailedPanel, RefreshPanel } from '../music/MusicView'
import { MeshPage } from './MeshPage'

/** The mesh last opened, so the list gives its row the focus when the person comes back. */
let opened: string | null = null

/** The example `meshes` section the page shows under "How to set it up". */
const EXAMPLE = `"meshes": {
  "from": { "shared": "tts/meshes.json" },
  "clips": "web/public/meshes",
  "manifest": "web/public/meshes/manifest.json"
}`

/** A Meshes page: the list, or one mesh. */
export function MeshesView({ route }: { route: MeshesRoute }) {
  if (route.page === 'mesh') {
    opened = route.mesh
    return <MeshPage key={route.mesh} id={route.mesh} tab={route.tab} />
  }
  return <MeshesList />
}

/** Meshes in a project whose file has no `meshes` section: what to add, with an example. */
function NoMeshes() {
  const [open, setOpen] = useState(false)
  return (
    <section className="panel no-music">
      <strong>This project has no meshes yet</strong>
      <span>
        Add a <span className="mono">meshes</span> section to{' '}
        <span className="mono">content-studio.json</span> to say where the game lists its meshes,
        then reload.
      </span>
      <button className="btn" type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        How to set it up
      </button>
      {open && <pre className="refresh-output mono music-example">{EXAMPLE}</pre>}
    </section>
  )
}

/** The list of the game's meshes, with Refresh from the game. */
function MeshesList() {
  const query = useMeshes()
  const run = useRefreshMeshes()
  const making = useMeshesMaking().data ?? {}
  // A take that is made or has failed changes where its mesh stands.
  const underWay = Object.values(making).reduce((sum, activity) => sum + activity.making, 0)
  const { refetch } = query
  useEffect(() => {
    void refetch()
  }, [underWay, refetch])
  const result = run.outcome?.result
  const data = query.data
  const meshes: MeshesSummary | null | undefined = data?.ok ? data.meshes : undefined

  const table = useRef<HTMLTableElement>(null)
  const ready = meshes?.status === 'ok'
  useEffect(() => {
    if (!ready || opened === null) return
    table.current?.querySelector<HTMLElement>(`[data-mesh="${opened}"]`)?.focus()
    opened = null
  }, [ready])

  let panel: React.ReactNode = null
  if (run.outcome) {
    if (result?.ok) {
      const summary = meshesRefreshSummary(result.meshes, result.change)
      panel = (
        <RefreshPanel
          title="Meshes refreshed"
          headline={summary.headline}
          added={summary.added}
          removed={summary.removed}
          onClose={run.dismiss}
        />
      )
    } else {
      panel = (
        <FailedPanel result={result ?? null} error={run.outcome.error} onClose={run.dismiss} />
      )
    }
  }

  const unread = (why: React.ReactNode) => (
    <section className="panel mesh-notice-bad" role="alert">
      <strong>The meshes could not be read.</strong>
      {why}
      <button className="btn" type="button" onClick={() => void query.refetch()}>
        Try again
      </button>
    </section>
  )
  let body: React.ReactNode
  if (query.error) {
    body = unread(
      <span>
        <FileAndReason error={query.error} />
      </span>,
    )
  } else if (data && !data.ok) {
    body = unread(<Problems title="The project could not be read" problems={data.problems} />)
  } else if (meshes === undefined) {
    body = <p className="panel muted">Loading meshes…</p>
  } else if (meshes === null) {
    body = <NoMeshes />
  } else if (meshes.status === 'invalid') {
    body = unread(<Problems title="The list could not be read" problems={meshes.problems} />)
  } else if (meshes.status === 'missing' || (!meshes.rows.length && !meshes.unreadable)) {
    body = <p className="panel muted">The game asks for no meshes yet.</p>
  } else {
    body = (
      <>
        {meshes.problems.length > 0 && (
          <Problems title="Some meshes could not be read" problems={meshes.problems} />
        )}
        <div className="table-box">
          <table ref={table} className="table stack-table mesh-table">
            <thead>
              <tr>
                <th>Mesh</th>
                <th>What it is</th>
                <th>Kind</th>
                <th>Height</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {meshes.rows.map((row) => {
                const open = () => {
                  window.location.hash = routeHref({ view: 'meshes', page: 'mesh', mesh: row.id })
                }
                const status = rowStatus(row, making[row.id])
                return (
                  <tr
                    key={row.id}
                    data-mesh={row.id}
                    className="mesh-list-row"
                    tabIndex={0}
                    onClick={open}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') open()
                    }}
                  >
                    <td>
                      <strong>{row.name}</strong>
                    </td>
                    <td>{row.words}</td>
                    <td>{KIND_LABEL[row.kind]}</td>
                    <td>{meshHeight(row.height)}</td>
                    <td>
                      <span className={status.chip}>{status.text}</span>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </>
    )
  }
  return (
    <>
      <header className="page-header">
        <div>
          <span className="crumbs">Meshes</span>
          <h1 tabIndex={-1}>Meshes</h1>
          <span className="muted">{meshesSubtitle(meshes ?? null)}</span>
        </div>
        {meshes?.canRefresh && (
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
      {panel}
      {body}
    </>
  )
}
