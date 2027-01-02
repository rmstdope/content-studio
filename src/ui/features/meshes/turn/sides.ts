import { useQuery } from '@tanstack/react-query'
import { useContext } from 'react'
import { atSide, atView, QUESTION_SIDES } from '../../../../core/meshTurn'
import { takeUrl } from '../MeshPieces'
import { TurnKitContext } from './kit'

/**
 * Pictures of a mesh take seen level from its front and then its other sides (`QUESTION_SIDES`),
 * drawn in the browser as the take is when turned, since its sheet of views has no Right side.
 * Undefined until they are drawn, and null where they cannot be.
 */
export function useSideViews(id: string, n: number): string[] | null | undefined {
  const kit = useContext(TurnKitContext)
  return useQuery({
    // A take's number is never used again, so they are drawn once while the page is open.
    queryKey: ['mesh-sides', id, n],
    queryFn: async () => {
      if (!kit.supported()) return null
      // A failure is left as one, so it is tried again when the question is next shown.
      const loaded = await kit.load(`${takeUrl(id, 'mesh', n)}/model`)
      const canvas = document.createElement('canvas')
      const renderer = kit.renderer(canvas)
      try {
        renderer.show(loaded)
        const turns = [atView(0), ...QUESTION_SIDES.map(({ degrees }) => atSide(degrees))]
        return turns.map((turn) => {
          renderer.draw(turn)
          return canvas.toDataURL()
        })
      } finally {
        renderer.dispose()
        // A browser keeps only so many drawing contexts, and this one is done with.
        canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext()
      }
    },
    retry: false,
    staleTime: Infinity,
  }).data
}
