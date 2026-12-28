import { useState } from 'react'
import type { CopyGroup } from '../../../core/imageCopy'
import {
  likeFooter,
  likeGroups,
  likeNotSaved,
  likeWindowTitle,
  type PatchLike,
} from '../../../core/imagePatchLike'
import { StudioStopped, useClearedStoppedLine, useSetImagePatchLike } from '../../api'
import { patchMenuWhy, WAIT_FOR_CHANGE } from '../../imagesText'
import { useImageBusy } from './ImageBusy'
import { LikeLine } from './LikeLine'

/**
 * What a patch is to look like, under its words (as-87qg.2): the line of `LikeLine`, with the pick
 * saved by the studio.
 */
export function PatchLikeLine({
  imageId,
  patchId,
  title,
  words,
  like,
  groups,
  making,
}: {
  imageId: string
  patchId: string
  /** The patch's title and its words as they stand: the images named there are offered first. */
  title: string
  words: string
  /** The image picked, as it stands now; none for words alone. */
  like: PatchLike | undefined
  /** The other images with a take in the game, by act (`copySources`). */
  groups: readonly CopyGroup[]
  /** Takes of the patch are waiting or being made. */
  making: boolean
}) {
  const save = useSetImagePatchLike(imageId, patchId)
  const put = useImageBusy()
  const [notSaved, setNotSaved] = useState<string | null>(null)

  useClearedStoppedLine(notSaved, () => setNotSaved(null))
  const why =
    put ??
    patchMenuWhy({ makerMessage: null, making, savingWords: false }) ??
    (save.isPending ? WAIT_FOR_CHANGE : null)
  const pick = (image: string | null) => {
    const was = like?.title ?? null
    const failed = (reason: string) => setNotSaved(likeNotSaved(reason, was))
    setNotSaved(null)
    save.mutate(image, {
      onSuccess: (answer) => {
        if (answer.ok) return
        const [problem] = answer.problems
        const { file, path, message } = problem!
        // Edits that cannot be read were never tried written; else the write was refused.
        const unread = 'unread' in answer && answer.unread
        failed(
          unread
            ? `${[file, path].filter(Boolean).join(' ')}: ${message}`
            : `${file} could not be written: ${message}`,
        )
      },
      onError: (error) => {
        // A studio that is not there says its own line.
        if (error instanceof StudioStopped) setNotSaved(error.message)
        else failed(error.message)
      },
    })
  }

  return (
    <LikeLine
      like={like}
      groups={groups}
      why={why}
      windowTitle={likeWindowTitle(title)}
      groupsOf={(query) => likeGroups(groups, title, words, query)}
      footer={likeFooter}
      onPick={(picked) => pick(picked?.id ?? null)}
      onOpen={() => setNotSaved(null)}
      notSaved={notSaved}
    />
  )
}
