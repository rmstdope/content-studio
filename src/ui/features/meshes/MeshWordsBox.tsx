import { useEffect, useRef, useState, type RefObject } from 'react'
import type { MeshWords } from '../../../core/meshWords'
import { meshHeight } from '../../../core/meshTakes'
import { useMeshAction } from '../../api'

/** The words box's text and saving, kept by the page so that Make can save first. */
export interface WordsDraft {
  text: string
  setText: (text: string) => void
  /** Saves what is typed, if it differs; whether the words are saved. */
  save: () => Promise<boolean>
  /** Goes back to the game's words. */
  useGames: () => void
  /** Keeps the person's words over the game's new ones. */
  keepMine: () => void
  /** Why the last save failed. */
  failure: string | null
  /** The box, to give focus back to. */
  box: RefObject<HTMLTextAreaElement | null>
}

/** Keeps the words box of a mesh: what is typed follows the saved words until it is changed. */
export function useWordsDraft(id: string, words: MeshWords): WordsDraft {
  const action = useMeshAction(id)
  const [text, setText] = useState(words.text)
  const [failure, setFailure] = useState<string | null>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const saved = useRef(words.text)
  const typed = useRef(words.text)
  typed.current = text
  const games = useRef(words.game)
  games.current = words.game
  // What is being saved, and what the box showed when it was asked for.
  const running = useRef<{ text: string; shown: string; done: Promise<boolean> } | null>(null)

  useEffect(() => {
    if (words.text === saved.current) return
    // Words typed since the last save stay.
    if (typed.current === saved.current) setText(words.text)
    saved.current = words.text
  }, [words.text])

  const send = async (step: { words: string } | { keep: true }) => {
    try {
      const result = await action.mutateAsync({ do: 'words', ...step })
      if (!result.ok) {
        setFailure(
          'message' in result
            ? result.message
            : `The words could not be saved: ${result.problems.map((p) => `${p.file}: ${p.message}`).join(' ')}`,
        )
        return false
      }
      setFailure(null)
      return true
    } catch (error) {
      setFailure(`The words could not be saved: ${(error as Error).message}`)
      return false
    }
  }

  const write = (next: string, shown = next) => {
    if (running.current?.shown === shown) return running.current.done
    const done = send({ words: next }).then((ok) => {
      running.current = null
      if (ok) {
        const now = next.trim()
        saved.current = !now || now === games.current.trim() ? games.current : now
        // Unless more was typed meanwhile, the box shows what is saved.
        if (typed.current === shown) setText(saved.current)
      }
      return ok
    })
    running.current = { text: next, shown, done }
    return done
  }

  return {
    text,
    setText,
    save: () => {
      if (text === saved.current && !failure) return running.current?.done ?? Promise.resolve(true)
      // The box as it was when that save was asked for: nothing new to write.
      return running.current?.shown === text ? running.current.done : write(text)
    },
    useGames: () => {
      setText(words.game)
      typed.current = words.game
      // Nothing is the game's words, also when they have changed since the page read them.
      void write('', words.game)
    },
    keepMine: () => void send({ keep: true }),
    failure,
    box,
  }
}

/** A press that takes its own button away: the focus goes to the words box. */
const answer = (draft: WordsDraft, act: () => void) => () => {
  act()
  draft.box.current?.focus()
}

/** "What the mesh is": the words pictures are made from, which the person may rewrite. */
export function MeshWordsBox({
  words,
  height,
  draft,
}: {
  words: MeshWords
  height: number
  draft: WordsDraft
}) {
  return (
    <>
      <h2 className="section-title">What the mesh is</h2>
      <span className={words.mine ? 'mesh-words-changed' : 'muted'}>
        {words.mine ? (
          <>
            changed here ·{' '}
            <button type="button" className="link-button" onClick={answer(draft, draft.useGames)}>
              use the game’s
            </button>
          </>
        ) : (
          'from the game'
        )}
      </span>
      <textarea
        ref={draft.box}
        className="mesh-words"
        aria-label="What the mesh is"
        rows={3}
        value={draft.text}
        onChange={(event) => draft.setText(event.target.value)}
        onBlur={() => void draft.save()}
      />
      {draft.failure && (
        <p className="adopt-error" role="alert">
          {draft.failure}
        </p>
      )}
      <span className="muted">{meshHeight(height)} tall, from the game.</span>
    </>
  )
}

/** Above the pictures, when the game has changed its words since the person wrote their own. */
export function GameWordsChanged({ words, draft }: { words: MeshWords; draft: WordsDraft }) {
  return (
    <section className="mesh-notice mesh-notice-warn mesh-game-words" aria-label="Words changed">
      <strong>The game changed its words since you wrote your own.</strong>
      <div className="mesh-pair">
        <div>
          <span className="muted">Your words (used now)</span>
          <p>{words.text}</p>
        </div>
        <div>
          <span className="muted">The game’s new words</span>
          <p>{words.game}</p>
          <span className="muted">Before: {words.before}</span>
        </div>
      </div>
      <span className="mesh-buttons">
        <button className="btn" type="button" onClick={answer(draft, draft.useGames)}>
          Use the game’s
        </button>
        <button className="btn btn-primary" type="button" onClick={answer(draft, draft.keepMine)}>
          Keep mine
        </button>
      </span>
    </section>
  )
}
