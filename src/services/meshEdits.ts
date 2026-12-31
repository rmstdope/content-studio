import { keepWords, applyWords, MeshEditsSchema, type MeshEdits } from '../core/meshWords'
import { MESHES_EDITS_FILE, type Problem } from '../core/project'
import { formatEntriesPerLine, readResource, refusalAnswer, unread, writeOrRefuse } from './files'
import { createSerial } from './serial'

const turns = createSerial()

/** The meshes' edited words; empty before any; null, with why in `problems`, when unreadable. */
export async function readMeshEdits(root: string, problems: Problem[]): Promise<MeshEdits | null> {
  const edits = await readResource(root, MESHES_EDITS_FILE, MeshEditsSchema, problems)
  if (edits === 'missing') return {}
  return edits === 'invalid' ? null : edits
}

/** What a person does to a mesh's words: writes them, or keeps theirs over the game's new ones. */
export type WordsChange = { words: string } | { keep: true }

/** Saves a change of a mesh's words; `game` is what the game says now. */
export function saveMeshWords(root: string, id: string, game: string, change: WordsChange) {
  return turns.run(root, async () => {
    const problems: Problem[] = []
    const edits = await readMeshEdits(root, problems)
    if (!edits) {
      const why = unread('The meshes edits could not be read.', problems)
      return { ok: false as const, message: `The words could not be saved: ${why}` }
    }
    const was = edits[id]
    const next =
      'keep' in change ? was && keepWords(was, game) : applyWords(was, change.words, game)
    if (next === was) return { ok: true as const }
    if (next) edits[id] = next
    else delete edits[id]
    return writeOrRefuse(root, MESHES_EDITS_FILE, formatEntriesPerLine(edits))
      .then(() => ({ ok: true as const }))
      .catch(
        refusalAnswer(
          'saving the words of a mesh failed',
          (sentence) => `The words could not be saved: ${sentence}.`,
        ),
      )
  })
}
