import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { editField, settingLink, written } from '../../../core/settingsEdit'
import {
  settingsSections,
  words,
  type SchemaNode,
  type Setting,
  type SettingsSection,
} from '../../../core/settingsPage'
import { useSettings } from '../../api'
import { arriveAt } from '../../arrive'
import { routeHref } from '../../route'
import { orStudioStopped } from '../../studioStopped'
import { SettingEditor } from './SettingEditor'

/** The file the page shows, by the name the studio looks for. */
const FILE = 'content-studio.json'

/**
 * Every setting of the game's project file, a card for each section, the agreed ones changed one
 * at a time on their own row. With `unfit` (what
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
            Every setting in this game&apos;s project file, {FILE}. Change one where it says Change;
            the rest are changed in the file.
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
        <Cards file={settings.data.file} schema={settings.data.schema} to={section} />
      )}
    </>
  )
}

/** The jump links and the cards; `to` is the card to go to as the page opens. */
function Cards({ file, schema, to }: { file: unknown; schema: SchemaNode; to?: string }) {
  const sections: SettingsSection[] = settingsSections(file, schema)
  // One row is open at a time, and one line says what the last save affected.
  const [open, setOpen] = useState<string | null>(null)
  const [saved, setSaved] = useState<{ key: string; line: string } | null>(null)
  // The row whose Change takes the focus back as its panel closes.
  const [back, setBack] = useState<string | null>(null)
  const changes = useRef(new Map<string, HTMLButtonElement>())
  useEffect(() => {
    if (back === null) return
    changes.current.get(back)?.focus()
    setBack(null)
  }, [back])
  const close = (key: string) => {
    setOpen(null)
    setBack(key)
  }
  const partLabel = written(file, 'partLabel')
  const headings = useRef(new Map<string, HTMLHeadingElement>())
  const jump = useCallback((id: string) => {
    arriveAt(headings.current.get(id))
  }, [])
  useEffect(() => {
    if (to) jump(to)
  }, [to, jump])
  return (
    <>
      {/* One region, there before the line it announces. */}
      <span className="sr-only" role="status">
        {saved?.line}
      </span>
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
              {group.settings.map((setting) => {
                const { key } = setting
                const field = open === key ? editField(file, schema, key) : null
                return (
                  <Fragment key={key}>
                    <Row
                      setting={setting}
                      file={file}
                      saved={saved?.key === key ? saved.line : null}
                      open={field !== null}
                      changeRef={(button) => {
                        if (button) changes.current.set(key, button)
                      }}
                      onChange={() => {
                        setOpen(key)
                        setSaved(null)
                      }}
                    />
                    {field && (
                      <SettingEditor
                        field={field}
                        file={file}
                        partLabel={typeof partLabel === 'string' ? partLabel : 'Part'}
                        onClose={() => close(key)}
                        onSaved={(line) => {
                          setSaved({ key, line })
                          close(key)
                        }}
                      />
                    )}
                  </Fragment>
                )
              })}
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

/**
 * One setting: its names and explanation, and its value beside them or in a box below, with where
 * it is changed.
 */
function Row({
  setting,
  file,
  saved,
  open,
  changeRef,
  onChange,
}: {
  setting: Setting
  file: unknown
  /** What its last save affected, or null. */
  saved: string | null
  /** Its panel is open below, so it has no Change link. */
  open: boolean
  changeRef: (button: HTMLButtonElement | null) => void
  onChange: () => void
}) {
  const link = setting.known ? settingLink(file, setting.key) : null
  const action = link?.to === 'here' && !open && (
    <button type="button" className="setting-change" ref={changeRef} onClick={onChange}>
      Change
    </button>
  )
  const onSetup = link?.to === 'setup' && (
    <a className="setting-change" href={routeHref({ view: 'setup', section: link.section })}>
      Change on Setup
    </a>
  )
  // The words that sound the same are changed per language, on each one's own panel.
  const languages =
    link?.to === 'characters' ? ((written(file, 'languages') ?? ['en']) as string[]) : null
  const value: Setting['value'] = languages
    ? {
        kind: 'box',
        lines: languages.map((language) => ({
          label: language,
          text: words(
            (written(file, setting.key) as Record<string, unknown> | undefined)?.[language],
          ),
        })),
      }
    : setting.value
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
      {saved && <span className="setting-saved">{saved}</span>}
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
            !setting.inFile && !setting.untagged && <span className="setting-tag">Default</span>
          )}
        </span>
        {setting.description && <span className="setting-about">{setting.description}</span>}
        <span className="setting-key mono">{setting.key}</span>
      </div>
      {value.kind === 'short' ? (
        <div className="setting-value">
          <span>
            <span className="setting-text mono">{value.text}</span>
            {action}
            {onSetup}
          </span>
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
                {languages && (
                  <a
                    className="setting-change"
                    href={routeHref({
                      view: 'characters',
                      language: line.label,
                      section: 'sound-alike',
                    })}
                  >
                    Change on Characters
                  </a>
                )}
              </li>
            ))}
          </ul>
          {(action || onSetup) && (
            <span>
              {action}
              {onSetup}
            </span>
          )}
          {under}
        </>
      )}
    </div>
  )
}
