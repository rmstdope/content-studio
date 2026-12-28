import { useQuery, useQueryClient } from '@tanstack/react-query'
import { likeNotReadOff } from '../../../core/imageMakeLike'
import type { ImageModelId } from '../../../core/imageModels'
import type { PatchLike } from '../../../core/imagePatchLike'
import { likeMakeOff } from '../../../core/pictureStanding'
import { useMakeLikeNow } from '../../api'
import { useReadError } from '../../components/ReadFailedNotice'

/** The image that new takes of one image are picked to look like (as-6qpr.2). */
export interface MakePick {
  image: string
  title: string
  /** Its take when it was picked, shown until it has been read. */
  take: number
  ownList?: true
  /** New takes take its layout (as-6qpr.3); without it, they show the same character or thing. */
  layout?: true
  /** What the model menu was set to by hand, so that Remove finds it there again. */
  menu?: ImageModelId | null
}

/**
 * The pick of an image's Make tab. It is the page's alone, kept in the query cache: it lasts across
 * tabs and images until Remove or a reload, and is saved nowhere.
 */
export function useMakePick(imageId: string) {
  const client = useQueryClient()
  const key = ['image-make-pick', imageId]
  const { data } = useQuery<MakePick | null>({
    queryKey: key,
    queryFn: () => null,
    enabled: false,
    initialData: null,
    gcTime: Infinity,
  })
  return [data, (pick: MakePick | null) => client.setQueryData(key, pick)] as const
}

/** The pick, how it stands now, and why nothing can be made to look like it. */
export function useMakeLike(imageId: string) {
  const [pick, setPick] = useMakePick(imageId)
  const read = useMakeLikeNow(imageId, pick)
  const error = useReadError(read)
  const like: PatchLike | undefined = pick
    ? (read.data ?? {
        image: pick.image,
        title: pick.title,
        state: 'ready',
        take: pick.take,
        ...(pick.ownList && { ownList: true }),
      })
    : undefined
  const why = !pick
    ? null
    : error
      ? likeNotReadOff(pick.title)
      : read.data
        ? likeMakeOff(read.data)
        : null
  return { pick, setPick, like, why, error }
}
