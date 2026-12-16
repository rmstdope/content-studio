import { createContext, useContext } from 'react'
import type { FineTunePutting, FineTunesView } from '../../../core/imageFineTunes'
import { useAskedFineTune, useFineTunes } from '../../api'

const ImageBusy = createContext<string | null>(null)

/** Tells an image's panels why nothing that changes it can be done now; null when it can. */
export const ImageBusyProvider = ImageBusy.Provider

/** Why nothing that changes this image can be done now (a fine-tune is being put in the game), or null. */
export function useImageBusy(): string | null {
  return useContext(ImageBusy)
}

/**
 * The fine-tune of an image being put in the game, with the view it was read from: what the studio
 * says, else the one this window has just asked for and has no answer about yet.
 */
export function usePutting(imageId: string): {
  view: FineTunesView | null
  putting: (Pick<FineTunePutting, 'n' | 'step'> & { id?: string }) | null
} {
  const data = useFineTunes(imageId).data
  const asked = useAskedFineTune(imageId)
  const view = data && 'picture' in data ? data : null
  const putting =
    view?.using ?? (asked === null ? null : { n: asked, step: { kind: 'saving' } as const })
  return { view, putting }
}
