import { matchBar, matchWord, type MatchView } from '../../../core/effectMatch'

/**
 * How close a take is to the description, in the card's top row: a word ("close", "fair", "far")
 * and a short blue bar whose length is the score; "comparing…" while the take is compared, and
 * "couldn’t be compared" in amber when it could not be.
 */
export function EffectMatchMark({ match }: { match: MatchView }) {
  if (match.state === 'comparing') return <span className="match-mark faint small">comparing…</span>
  if (match.state === 'failed') {
    return <span className="match-mark match-failed small">couldn’t be compared</span>
  }
  const word = matchWord(match.score)
  return (
    <span className="match-mark small">
      <span className={`match-word match-${word}`}>{word}</span>
      <span className="match-bar" aria-hidden="true">
        <i style={{ width: `${Math.round(matchBar(match.score) * 100)}%` }} />
      </span>
    </span>
  )
}
