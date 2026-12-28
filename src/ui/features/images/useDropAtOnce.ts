import { useState } from 'react'
import { refusal } from '../../imagesText'
import { StudioStopped, useClearedByNextAction } from '../../studioStopped'

/** Why a drop did not go through: the studio's answer saying no, or the request that failed. */
type FailedDrop = { problem: string | null; error: Error | null }

/** What a refused drop says: its own sentence, else the file that stopped it and why. */
function whyRefused(answer: unknown): string | null {
  const why = refusal(answer)
  if (why === null) return null
  const { file, problems } = answer as { file?: string; problems?: { message: string }[] }
  return file && problems?.[0] ? `${file}: ${problems[0].message}` : why
}

/**
 * Drops takes of one board so that each leaves the page at once, however long the studio takes,
 * and any number may be on their way out. `hidden` says which to leave off the page. One that is
 * refused or fails is no longer hidden, and `failure` says why until `clear` or the next drop.
 * One that went through stays hidden: a read made before it was done may still list it, and a
 * board never gives a number twice.
 */
export function useDropAtOnce(board: string, send: (n: number) => Promise<unknown>) {
  const [out, setOut] = useState<ReadonlyMap<string, 'going' | 'gone'>>(new Map())
  const [failure, setFailure] = useState<FailedDrop | null>(null)
  useClearedByNextAction(failure?.error instanceof StudioStopped ? failure.error : null, () =>
    setFailure(null),
  )
  const mark = (id: string, state: 'going' | 'gone' | null) =>
    setOut((now) => {
      const next = new Map(now)
      if (state) next.set(id, state)
      else next.delete(id)
      return next
    })
  return {
    hidden: (n: number) => out.has(`${board}/${n}`),
    /** A drop of this board has not been answered yet. */
    going: [...out].some(([id, state]) => state === 'going' && id.startsWith(`${board}/`)),
    failure,
    clear: () => setFailure(null),
    /** Drops take `n`; `back` is called when it did not go through. */
    drop(n: number, back: () => void) {
      const id = `${board}/${n}`
      const failed = (why: FailedDrop) => {
        mark(id, null)
        setFailure(why)
        back()
      }
      setFailure(null)
      mark(id, 'going')
      send(n).then(
        (answer) => {
          const problem = whyRefused(answer)
          if (problem === null) mark(id, 'gone')
          else failed({ problem, error: null })
        },
        (error: Error) => failed({ problem: null, error }),
      )
    },
  }
}
