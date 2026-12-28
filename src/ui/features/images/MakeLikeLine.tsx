import type { CopyGroup } from '../../../core/imageCopy'
import { NAMED_IN_PROMPT, promptWithLikePicture } from '../../../core/imageMakeLike'
import { FINE_TUNE_LIKE_TITLE, likeFooter, likeGroups } from '../../../core/imagePatchLike'
import type { ImageRow } from '../../../core/images'
import { useImageTakes } from '../../api'
import { ReadFailedLine } from '../../components/ReadFailedNotice'
import { imageMenuWhy } from '../../imagesText'
import { useImageBusy } from './ImageBusy'
import { LikeLine } from './LikeLine'
import { useMakeLike, useMakePick } from './makeLike'

/** Under the prompt's words on Make: the image that new takes are to look like. */
export function MakeLikeLine({ row, copyGroups }: { row: ImageRow; copyGroups: CopyGroup[] }) {
  const put = useImageBusy()
  const takes = useImageTakes(row.id).data
  const { pick, setPick, like, error } = useMakeLike(row.id)
  const making = !!takes && 'making' in takes && takes.making.length > 0
  return (
    <>
      <LikeLine
        like={like}
        groups={copyGroups}
        why={put ?? imageMenuWhy({ generatorOk: true, making, savingWords: false })}
        windowTitle={FINE_TUNE_LIKE_TITLE}
        groupsOf={(query) => likeGroups(copyGroups, '', row.words, query, NAMED_IN_PROMPT)}
        footer={likeFooter}
        onPick={(picked) =>
          setPick(
            picked && {
              image: picked.id,
              title: picked.title,
              take: picked.take,
              ...(picked.ownList && { ownList: true }),
              menu: pick?.menu,
            },
          )
        }
      />
      {pick && error && <ReadFailedLine what={`${pick.title} could not be read`} error={error} />}
    </>
  )
}

/** The whole prompt the model gets, with what is said of the picked image while one is picked. */
export function WholePrompt({ row }: { row: ImageRow }) {
  const [pick] = useMakePick(row.id)
  return (
    <details className="images-whole">
      <summary>The whole prompt the model gets</summary>
      <pre className="images-ro mono">{pick ? promptWithLikePicture(row.prompt) : row.prompt}</pre>
    </details>
  )
}
