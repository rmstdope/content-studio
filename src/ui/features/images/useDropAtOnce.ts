import { useQuery, useQueryClient } from '@tanstack/react-query'
import { refusal } from '../../imagesText'
import { StudioStopped, useClearedByNextAction } from '../../studioStopped'

/** Why a drop did not go through: the studio's answer saying no, or the request that failed. */
export type FailedDrop = { problem: string | null; error: Error | null }

/** What a refused drop says: its own sentence, else the file that stopped it and why. */
function whyRefused(answer: unknown): string | null {
  const why = refusal(answer)
  if (why === null) return null
  const { file, problems } = answer as { file?: string; problems?: { message: string }[] }
  return file && problems?.[0] ? `${file}: ${problems[0].message}` : why
}

/** An image's drops: the takes going or gone, and why the last one of each board failed. */
type Drops = {
  out: ReadonlyMap<string, 'going' | 'gone'>
  failures: ReadonlyMap<string, FailedDrop>
}

const NO_DROPS: Drops = { out: new Map(), failures: new Map() }

/** Where the page keeps them, so that they outlive the panel that asked. */
const dropsKey = (imageId: string) => ['image-drops', imageId]

/** A copy of `map` with `key` set to `value`, or without it. */
function withEntry<V>(map: ReadonlyMap<string, V>, key: string, value: V | null) {
  const next = new Map(map)
  if (value === null) next.delete(key)
  else next.set(key, value)
  return next
}

function useDrops(imageId: string): Drops {
  return useQuery({
    queryKey: dropsKey(imageId),
    queryFn: () => NO_DROPS,
    enabled: false,
    initialData: NO_DROPS,
  }).data
}

/** Whether take `n` of a board of the image is dropped, or on its way out: to leave off the page. */
export function useDroppedTakes(imageId: string): (board: string, n: number) => boolean {
  const { out } = useDrops(imageId)
  return (board, n) => out.has(`${board}/${n}`)
}

/**
 * Drops takes of one board of an image so that each leaves the page at once, however long the
 * studio takes, and any number may be on their way out. `hidden` says which to leave off the page.
 * One that is refused or fails is no longer hidden, and `failure` says why until `clear` or the next
 * drop. One that went through stays hidden: a read made before it was done may still list it, and a
 * board never gives a number twice. It is kept for the page, not the panel: another may be open
 * before the studio answers.
 */
export function useDropAtOnce(
  imageId: string,
  board: string,
  send: (n: number) => Promise<unknown>,
) {
  const client = useQueryClient()
  const { out, failures } = useDrops(imageId)
  const failure = failures.get(board) ?? null
  const change = (to: (now: Drops) => Drops) =>
    client.setQueryData<Drops>(dropsKey(imageId), (now) => to(now ?? NO_DROPS))
  const mark = (id: string, state: 'going' | 'gone' | null) =>
    change((now) => ({ ...now, out: withEntry(now.out, id, state) }))
  const say = (why: FailedDrop | null) =>
    change((now) => ({ ...now, failures: withEntry(now.failures, board, why) }))
  useClearedByNextAction(failure?.error instanceof StudioStopped ? failure.error : null, () =>
    say(null),
  )
  return {
    hidden: (n: number) => out.has(`${board}/${n}`),
    /** A drop of this board has not been answered yet. */
    going: [...out].some(([id, state]) => state === 'going' && id.startsWith(`${board}/`)),
    failure,
    clear: () => say(null),
    /** Drops take `n`; `back` is called when it did not go through. */
    drop(n: number, back: () => void) {
      const id = `${board}/${n}`
      const failed = (why: FailedDrop) => {
        mark(id, null)
        say(why)
        back()
      }
      say(null)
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
