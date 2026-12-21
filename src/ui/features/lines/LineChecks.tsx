import type { LineState } from '../../../core/planner'
import { PauseIcon, PlayIcon } from '../../components/icons'
import { displayName } from '../../../core/summary'
import { paceRow, voiceRow, wordsRow, type CheckRow } from '../../lineChecksText'
import { HeardComparison } from './HeardComparison'

/**
 * The checks under a line: voice, pace and words, each a sentence with its numbers, the failing
 * ones in the weak colour, the voice with a button for the line and one for its cast voice, to
 * hear them one after the other, and, where words were missed, what Whisper heard beside the text.
 */
export function LineChecks({
  partId,
  line,
  language,
  minHeard,
  minAlike,
  paceLimit,
  castTake,
  clip,
  playing,
  toggle,
}: {
  partId: string
  line: LineState
  /** The language of the line, in a project with several. */
  language?: string
  minHeard: number
  minAlike: number
  paceLimit: number
  /** The cast voice's take (its key), or null when it has none. */
  castTake: string | null
  /** The address of the line's clip. */
  clip: string | null
  playing: string | null
  toggle: (id: string, url: string) => void
}) {
  const name = displayName(line.speaker)
  const rows: { name: string; row: CheckRow; extra?: React.ReactNode }[] = [
    {
      name: 'Voice',
      row: voiceRow(line, minAlike, castTake !== null),
      extra: clip && castTake && (
        <span className="check-plays">
          <PlayButton
            id={`check/${line.key}/line`}
            url={clip}
            playing={playing}
            toggle={toggle}
            label="This line"
          />
          <PlayButton
            id={`check/${line.key}/cast`}
            url={`/api/takes/${castTake}.mp3`}
            playing={playing}
            toggle={toggle}
            label={`${name}'s cast voice`}
          />
        </span>
      ),
    },
    { name: 'Pace', row: paceRow(line, paceLimit) },
    {
      name: 'Words',
      row: wordsRow(line, minHeard),
      extra: line.heard !== null && line.heard < 1 && (
        <HeardComparison partId={partId} lineKey={line.key} language={language} />
      ),
    },
  ]
  return (
    <dl className="line-checks">
      {rows.map(({ name: label, row, extra }) => (
        <div key={label} className={`check-row check-${row.tone}`}>
          <dt>{label}</dt>
          <dd>
            <span className="check-sentence">{row.sentence}</span>
            {row.detail && <span className="check-detail muted"> {row.detail}</span>}
            {extra}
          </dd>
        </div>
      ))}
    </dl>
  )
}

/** A button that plays or stops one clip beside the checks, named "▶ <label>". */
function PlayButton({
  id,
  url,
  playing,
  toggle,
  label,
}: {
  id: string
  url: string
  playing: string | null
  toggle: (id: string, url: string) => void
  label: string
}) {
  const on = playing === id
  return (
    <button type="button" className="btn check-play" onClick={() => toggle(id, url)}>
      {on ? <PauseIcon /> : <PlayIcon />} {label}
    </button>
  )
}
