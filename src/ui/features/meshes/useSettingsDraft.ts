import { useRef, useState } from 'react'
import { parseHeight, type MeshSettings } from '../../../core/meshSettings'
import { useMeshAction } from '../../api'

/** What is set on the page and not saved yet. */
type Draft = Partial<Pick<MeshSettings, 'detail' | 'texture' | 'colour'>> & { height?: string }

/**
 * The settings of Make a mesh as they stand on the page: the saved ones with what is typed or
 * picked since. Each change is saved at once (the height when its field is left); one that could not
 * be saved stays on the page and is tried again with the next change and before Make.
 */
export function useSettingsDraft(id: string, saved: MeshSettings, gameHeight: number) {
  const action = useMeshAction(id)
  const [draft, setDraft] = useState<Draft>({})
  const [refusal, setRefusal] = useState<string | null>(null)

  // What is on its way to the server, and the save it is: until that ends, the page's `saved` is
  // older than what the file will say.
  const sent = useRef<{ settings: MeshSettings; done: Promise<boolean> } | null>(null)
  const base = () => sent.current?.settings ?? saved

  /** The settings a draft stands for; an unusable height leaves the one that is saved. */
  const settingsOf = (of: Draft): MeshSettings => {
    const typed = of.height === undefined ? null : parseHeight(of.height)
    return {
      height: typed === null ? base().height : typed === gameHeight ? null : typed,
      detail: of.detail ?? base().detail,
      texture: of.texture ?? base().texture,
      colour: of.colour ?? base().colour,
    }
  }
  const text = draft.height ?? String(saved.height ?? gameHeight)
  const height = parseHeight(text)
  const detail = draft.detail ?? saved.detail
  const texture = draft.texture ?? saved.texture
  const colour = draft.colour ?? saved.colour

  /**
   * Takes down what is saved, which is read again, so the page need not hold it: a height then
   * follows the game's. Anything set meanwhile, or a height that cannot be saved, stays.
   */
  const settled = (of: Draft) => {
    setRefusal(null)
    setDraft((now) => ({
      ...(now.height !== undefined &&
        (now.height !== of.height || parseHeight(now.height) === null) && { height: now.height }),
      ...(now.detail !== of.detail && { detail: now.detail }),
      ...(now.texture !== of.texture && { texture: now.texture }),
      ...(now.colour !== of.colour && { colour: now.colour }),
    }))
  }

  const post = async (settings: MeshSettings, of: Draft): Promise<boolean> => {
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
    settled(of)
    return true
  }

  /** Saves what `next` stands for; false when it could not be. */
  const save = (next: Draft = draft): Promise<boolean> => {
    const settings = settingsOf(next)
    if (JSON.stringify(settings) === JSON.stringify(base())) {
      // The draft is taken down once what it says is in the file.
      if (sent.current) {
        return sent.current.done.then((ok) => {
          if (ok) settled(next)
          return ok
        })
      }
      action.reset()
      settled(next)
      return Promise.resolve(true)
    }
    const done = post(settings, next).finally(() => {
      if (sent.current?.done === done) sent.current = null
    })
    sent.current = { settings, done }
    return done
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
    texture,
    colour,
    refusal,
    action,
    save,
    type: (typed: string) => void change({ height: typed }),
    pick: (by: Pick<Draft, 'detail' | 'texture' | 'colour'>) => void save(change(by)),
    useGames: () => void save(change({ height: String(gameHeight) })),
  }
}
