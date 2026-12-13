import { useCallback, useEffect, useRef, type ReactNode } from 'react'
import { settingsSections, type Setting, type SettingsSection } from '../../../core/settingsPage'
import { useSettings } from '../../api'
import { routeHref } from '../../route'
import { orStudioStopped } from '../../studioStopped'

/** The file the page shows, by the name the studio looks for. */
const FILE = 'content-studio.json'

/**
 * Every setting of the game's project file, read-only, a card for each section. With `unfit` (what
 * to show of a file the studio refuses) that is shown instead, unless the file cannot be read at
 * all.
 */
export function SettingsView({ section, unfit }: { section?: string; unfit?: ReactNode }) {
  const settings = useSettings()
  if (unfit !== undefined && settings.data?.ok) return unfit
  return (
    <>
      <header className="page-header">
        <div>
          <span className="crumbs">Project</span>
          <h1>Settings</h1>
          <span className="muted">
            Every setting in this game&apos;s project file, {FILE}. To change one, edit the file.
          </span>
        </div>
      </header>
      {settings.isPending ? (
        <p className="panel muted">Reading the project file…</p>
      ) : settings.isLoadingError ? (
        <p className="panel muted">
          {orStudioStopped(
            settings.error,
            `Couldn't read the project file: ${settings.error.message}`,
          )}
        </p>
      ) : !settings.data.ok ? (
        <section className="settings-error" role="alert">
          <strong>Couldn&apos;t read the project file.</strong>
          <span>{settings.data.reason}</span>
          <span className="mono small">{FILE}</span>
        </section>
      ) : (
        <Cards sections={settingsSections(settings.data.file, settings.data.schema)} to={section} />
      )}
    </>
  )
}

/** The jump links and the cards; `to` is the card to go to as the page opens. */
function Cards({ sections, to }: { sections: SettingsSection[]; to?: string }) {
  const headings = useRef(new Map<string, HTMLHeadingElement>())
  const jump = useCallback((id: string) => {
    const heading = headings.current.get(id)
    heading?.scrollIntoView({ block: 'start' })
    heading?.focus({ preventScroll: true })
  }, [])
  useEffect(() => {
    if (to) jump(to)
  }, [to, jump])
  return (
    <>
      <nav className="settings-jumps" aria-label="Sections">
        {sections
          .filter((s) => s.id !== 'unknown')
          .map((s) => (
            <a
              key={s.id}
              href={routeHref({ view: 'settings', section: s.id })}
              onClick={(event) => {
                // A plain click moves within the page; one that opens a tab keeps the address.
                if (event.metaKey || event.ctrlKey || event.shiftKey) return
                event.preventDefault()
                jump(s.id)
              }}
            >
              {s.title}
            </a>
          ))}
      </nav>
      {sections.map((s) => (
        <section key={s.id} className="panel settings-card" aria-labelledby={`settings-${s.id}`}>
          <h2
            id={`settings-${s.id}`}
            tabIndex={-1}
            ref={(heading) => {
              if (heading) headings.current.set(s.id, heading)
            }}
          >
            {s.title}
          </h2>
          {s.note && <p className="muted">{s.note}</p>}
          {s.groups.map((group) => (
            <div key={group.heading.join(' · ')}>
              {group.heading.length > 0 && <h3>{group.heading.join(' · ')}</h3>}
              {group.settings.map((setting) => (
                <Row key={setting.key} setting={setting} />
              ))}
            </div>
          ))}
        </section>
      ))}
    </>
  )
}

/** The tag of a setting the schema does not know. */
function UnknownTag() {
  return <span className="setting-tag unknown">Not a setting the studio knows</span>
}

/** One setting: its names and explanation, and its value beside them or in a box below. */
function Row({ setting }: { setting: Setting }) {
  const { value } = setting
  const meta = [value.kind === 'box' ? value.count : undefined, ...setting.meta]
    .filter(Boolean)
    .join(' · ')
  const under = (
    <>
      {setting.choices && (
        <span className="setting-choices mono">
          {setting.choices.map((choice) => (
            <span key={choice.text} className={choice.chosen ? 'chosen' : undefined}>
              {choice.text}
            </span>
          ))}
        </span>
      )}
      {meta && <span className="setting-meta">{meta}</span>}
    </>
  )
  return (
    <div
      className={`setting${value.kind === 'box' ? ' wide' : ''}${setting.inFile ? '' : ' left-out'}`}
    >
      <div className="setting-name">
        <span>
          <strong>{setting.name}</strong>
          {!setting.known ? (
            <UnknownTag />
          ) : (
            !setting.inFile && <span className="setting-tag">Default</span>
          )}
        </span>
        {setting.description && <span className="setting-about">{setting.description}</span>}
        <span className="setting-key mono">{setting.key}</span>
      </div>
      {value.kind === 'short' ? (
        <div className="setting-value">
          <span className="setting-text mono">{value.text}</span>
          {under}
        </div>
      ) : (
        <>
          <ul className="setting-box mono">
            {value.lines.map((line, index) => (
              <li key={index}>
                {line.label !== undefined && <span className="setting-label">{line.label}</span>}
                <span className="setting-text">{line.text}</span>
                {line.unknown?.map((extra) => (
                  <span key={extra}>
                    {extra}
                    <UnknownTag />
                  </span>
                ))}
              </li>
            ))}
          </ul>
          {under}
        </>
      )}
    </div>
  )
}
