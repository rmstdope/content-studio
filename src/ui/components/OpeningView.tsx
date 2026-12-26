import { useEffect, useState } from 'react'
import {
  barPercent,
  countText,
  failureText,
  rowState,
  STEP_WORDS,
  type Opening,
} from '../../core/opening'
import { browserClock, type DelayClock } from '../delayClock'

/** How long the page stays empty, so a project that opens at once shows no checklist. */
const QUIET_MS = 500
/** How long a step takes before its row counts the seconds. */
const SLOW_SECONDS = 5

/** What a screen reader hears for each row's mark, and what the eye sees. */
const MARKS = {
  loaded: { words: 'loaded', mark: '✓' },
  loading: { words: 'loading', mark: <span className="opening-spinner" /> },
  failed: { words: 'failed', mark: '!' },
  todo: { words: 'not loaded yet', mark: null },
}

/**
 * The full-page wait while a project opens (as-4nhv): a checklist of what is loaded, what is being
 * loaded and what is to come under one bar, or the step that failed with Try again.
 */
export function OpeningView({
  opening,
  onRetry,
  clock = browserClock,
}: {
  opening: Opening
  onRetry: () => void
  clock?: DelayClock
}) {
  const [quiet, setQuiet] = useState(true)
  const [, setTicks] = useState(0)
  useEffect(() => clock.after(QUIET_MS, () => setQuiet(false)), [clock])
  const failed = opening.failed !== null
  const seconds = Math.floor((clock.now() - opening.since) / 1000)
  // Wakes at each whole second of the step, for the count on its row.
  useEffect(() => {
    if (failed || opening.current < 0) return
    const left = 1000 - ((clock.now() - opening.since) % 1000)
    return clock.after(left, () => setTicks((n) => n + 1))
  })
  const shown = failed || !quiet
  const current = opening.steps[opening.current]
  const why = failureText(opening)
  // The sentence ends with the file, when one is known, and it is set as a path.
  const file = opening.failed?.file
  return (
    <div className="center-page">
      {/* There before the checklist, so that its first step is announced too. */}
      <div className="sr-only" aria-live="polite">
        {shown && !failed && current ? STEP_WORDS[current.step].title : ''}
      </div>
      {shown && (
        <div className="opening-panel">
          <h1 className="opening-title">
            {opening.name === null
              ? 'Opening project…'
              : failed
                ? `${opening.name} could not be opened`
                : `Opening ${opening.name}`}
          </h1>
          <div className="opening-bar" aria-hidden="true">
            <i style={{ width: `${barPercent(opening)}%` }} />
          </div>
          {opening.steps.length > 0 && (
            <ul className="opening-rows">
              {opening.steps.map(({ step }, index) => {
                const row = rowState(opening, index)
                const slow = row === 'loading' && seconds >= SLOW_SECONDS
                const count = [countText(opening, index), slow ? `${seconds} s` : '']
                  .filter(Boolean)
                  .join(' · ')
                return (
                  <li key={step} className={`opening-row is-${row}`}>
                    <span className="opening-mark">
                      <span aria-hidden="true">{MARKS[row].mark}</span>
                      <span className="sr-only">{MARKS[row].words}</span>
                    </span>
                    <span className="opening-name">{STEP_WORDS[step].title}</span>
                    <span className="opening-count">{count}</span>
                    {row === 'failed' && (
                      <p className="opening-why" role="alert">
                        {file ? why.slice(0, -file.length) : why}
                        {file && <code>{file}</code>}
                      </p>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
          {failed && (
            <button className="btn opening-retry" autoFocus onClick={onRetry}>
              Try again
            </button>
          )}
        </div>
      )}
    </div>
  )
}
