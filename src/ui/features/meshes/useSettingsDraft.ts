import { useState } from 'react'
import { parseHeight, type MeshSettings } from '../../../core/meshSettings'
import { useMeshAction } from '../../api'

/** What is set on the page and not saved yet. */
type Draft = Partial<Pick<MeshSettings, 'detail' | 'colour'>> & { height?: string }

/**
 * The settings of Make a mesh as they stand on the page: the saved ones with what is typed or
 * picked since. Each change is saved at once (the height when its field is left); one that could not
 * be saved stays on the page and is tried again with the next change and before Make.
 */
export function useSettingsDraft(id: string, saved: MeshSettings, gameHeight: number) {
  const action = useMeshAction(id)
  const [draft, setDraft] = useState<Draft>({})
  const [refusal, setRefusal] = useState<string | null>(null)

  /** The settings a draft stands for; an unusable height leaves the saved one. */
  const settingsOf = (of: Draft): MeshSettings => {
    const typed = of.height === undefined ? null : parseHeight(of.height)
    return {
      height: typed === null ? saved.height : typed === gameHeight ? null : typed,
      detail: of.detail ?? saved.detail,
      colour: of.colour ?? saved.colour,
    }
  }
  const text = draft.height ?? String(saved.height ?? gameHeight)
  const height = parseHeight(text)
  const { detail, colour } = settingsOf(draft)

  /** Saves what `next` stands for; false when it could not be. */
  const save = async (next: Draft = draft): Promise<boolean> => {
    const settings = settingsOf(next)
    if (JSON.stringify(settings) === JSON.stringify(saved)) return true
    try {
      const result = await action.mutateAsync({ do: 'settings', ...settings })
      if (!result.ok) {
        setRefusal(
          'message' in result
            ? result.message
            : result.problems.map((p) => `${p.file}: ${p.message}`).join(' '),
        )
        return false
      }
    } catch {
      return false
    }
    setRefusal(null)
    // What is saved is read again, so the page need not hold it: a height then follows the game's.
    // Anything set meanwhile, or a height that cannot be saved, stays.
    setDraft((now) => ({
      ...(now.height !== next.height || parseHeight(now.height ?? '') === null
        ? now.height !== undefined && { height: now.height }
        : {}),
      ...(now.detail !== next.detail && { detail: now.detail }),
      ...(now.colour !== next.colour && { colour: now.colour }),
    }))
    return true
  }

  /** Puts a change on the page, and answers the draft with it. */
  const change = (by: Draft): Draft => {
    const next = { ...draft, ...by }
    setDraft(next)
    return next
  }

  return {
    text,
    /** The height in the field; null when it is not one. */
    height,
    detail,
    colour,
    refusal,
    action,
    save,
    type: (typed: string) => void change({ height: typed }),
    pick: (by: Pick<Draft, 'detail' | 'colour'>) => void save(change(by)),
    useGames: () => void save(change({ height: String(gameHeight) })),
  }
}
