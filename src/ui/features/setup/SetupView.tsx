import {
  FISH_TIERS,
  type FishTier,
  type SetupCheck,
  type SetupPart,
  type SetupStep,
} from '../../../core/setup'
import { useModelsView, useSetFishTier, useSetup } from '../../api'
import { ModelsPanel } from './ModelsPanel'
import { PlayingPanel } from './PlayingPanel'
import { AlertIcon, CheckIcon } from '../../components/icons'
import { ReadFailedBox, useFirstReadError } from '../../components/ReadFailedNotice'
import { dollars } from '../../format'
import { SETTINGS_FILE } from '../../../core/settings'
import { off } from '../../off'
import { orStudioStopped } from '../../studioStopped'

const STATE: Record<SetupCheck['state'], string> = {
  ok: 'Ready',
  problem: 'Needs attention',
  off: 'Not used',
}

/**
 * What the studio needs on this machine and in the project, each checked with what to do about
 * it: ffmpeg, uv for Whisper, the Fish key, whether Fish answers, the refresh command, the music
 * generators, and the optional ElevenLabs key and account.
 */
export function SetupView({ section }: { section?: 'models' | 'voice' }) {
  const setup = useSetup(true)
  const models = useModelsView()
  // The models' read is part of the check: either failing is said once.
  const unread = useFirstReadError(setup, models)
  return (
    <>
      <header className="page-header">
        <div>
          <span className="crumbs">Project</span>
          <h1>Setup</h1>
          <span className="muted">
            What recording needs on this machine and in the project, checked each time this page
            opens.
          </span>
        </div>
        <div className="header-actions">
          <button
            className="btn"
            type="button"
            {...off(setup.isFetching && 'Wait for the check to finish.')}
            onClick={() => void Promise.all([setup.refetch(), models.refetch()])}
          >
            {setup.isFetching ? 'Checking…' : 'Check again'}
          </button>
        </div>
      </header>
      {unread && (
        <ReadFailedBox
          what="The setup could not be checked"
          error={unread.error}
          shown={unread.shown}
          sayStopped
        />
      )}
      {!setup.data ? (
        !unread && <p className="panel muted">Checking…</p>
      ) : !setup.data.ok ? (
        <p className="panel muted">The project file cannot be read; fix it first.</p>
      ) : (
        <>
          <ModelsPanel section={section} />
          <PlayingPanel />
          <ul className="setup-list">
            {setup.data.checks.map((check) => (
              <SetupCheckRow key={check.id} check={check} />
            ))}
          </ul>
        </>
      )}
    </>
  )
}

/**
 * One row of the checklist: its state, what was found, further notes, a menu or a command, and
 * numbered steps.
 */
export function SetupCheckRow({ check }: { check: SetupCheck }) {
  return (
    <li className="panel setup-check">
      <span className={`setup-state ${check.state}`}>
        {check.state === 'ok' ? <CheckIcon /> : check.state === 'problem' ? <AlertIcon /> : null}
        {check.label ?? STATE[check.state]}
      </span>
      <div className="setup-text">
        <strong>{check.title}</strong>
        {(check.detail || check.credit !== undefined) && (
          <span className="muted">
            {check.detail}
            {check.credit !== undefined && ` ${dollars(check.credit)}`}
          </span>
        )}
        {check.failures?.map((failure) => (
          <div key={failure.sentence} className="setup-failure">
            <span className="muted">{failure.sentence}</span>
            <code className="setup-fix mono">{failure.error}</code>
            {failure.link && (
              <span className="small">
                <a href={failure.link.href}>{failure.link.text}</a>
              </span>
            )}
            <span className="faint small">{failure.clears}</span>
          </div>
        ))}
        {check.notes && (
          <ul className="setup-notes small muted">
            {check.notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        )}
        {check.tier && <TierMenu chosen={check.tier.chosen} />}
        {check.fix && <code className="setup-fix mono">{check.fix}</code>}
        {check.parts && (
          <>
            <ul className="setup-parts">
              {check.parts.list.map((part) => (
                <SetupPartRow key={part.name} part={part} />
              ))}
            </ul>
            <span className="faint small">{check.parts.note}</span>
          </>
        )}
        {check.steps && (
          <>
            <SetupSteps list={check.steps.list} />
            {check.steps.note && <span className="faint small">{check.steps.note}</span>}
          </>
        )}
      </div>
    </li>
  )
}

/** One thing of a row that lists several: its mark, name, sentence and the steps to put it right. */
function SetupPartRow({ part }: { part: SetupPart }) {
  const state = part.ok ? 'ok' : 'problem'
  return (
    <li>
      <span className={`setup-state ${state}`} role="img" aria-label={STATE[state]}>
        {part.ok ? <CheckIcon /> : <AlertIcon />}
      </span>
      <div className="setup-text">
        <strong>{part.name}</strong>
        <span className="muted">{part.detail}</span>
        {part.steps && <SetupSteps list={part.steps} />}
      </div>
    </li>
  )
}

/** Numbered steps: each a sentence with its links, then the commands to copy. */
function SetupSteps({ list }: { list: SetupStep[] }) {
  return (
    <ol className="setup-steps small">
      {list.map((step, i) => (
        <li key={i}>
          <span>
            {step.parts.map((part, j) =>
              typeof part === 'string' ? (
                part
              ) : (
                <a key={j} href={part.href} target="_blank" rel="noreferrer noopener">
                  {part.link}
                </a>
              ),
            )}
          </span>
          {step.commands?.map((command) => (
            <code key={command} className="setup-fix mono">
              {command}
            </code>
          ))}
          {step.after && <span>{step.after}</span>}
        </li>
      ))}
    </ol>
  )
}

/**
 * The menu on the Requests at once row: what the user has paid Fish in total. A choice is saved
 * at once in the project file; the menu always shows what the last check found saved, so the choice shows while it saves (the check after it asks Fish again), and a failed
 * save leaves it where it was, with a line saying so.
 */
export function TierMenu({ chosen }: { chosen: FishTier | null }) {
  const save = useSetFishTier()
  return (
    <>
      <label className="setup-tier muted">
        What you have paid Fish in total
        <select
          value={save.isPending ? (save.variables ?? '') : (chosen ?? '')}
          onChange={(e) => save.mutate((e.target.value || null) as FishTier | null)}
        >
          <option value="">Choose…</option>
          {FISH_TIERS.map((tier) => (
            <option key={tier.value} value={tier.value}>
              {tier.label}
            </option>
          ))}
        </select>
      </label>
      <span className="muted setup-hint">
        Saved for you alone, in <span className="mono">{SETTINGS_FILE}</span>.
      </span>
      {save.isError && (
        <span className="adopt-error setup-hint" role="alert">
          {orStudioStopped(
            save.error,
            `Could not save the tier: ${save.error.message}. Your choice is not saved.`,
          )}
        </span>
      )}
    </>
  )
}
