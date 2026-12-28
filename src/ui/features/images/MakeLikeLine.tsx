import type { CopyGroup } from '../../../core/imageCopy'
import {
  LIKE_CHOICES,
  LIKE_WAYS,
  NAMED_IN_PROMPT,
  promptWithLikePicture,
  startsFromText,
} from '../../../core/imageMakeLike'
import { FINE_TUNE_LIKE_TITLE, likeFooter, likeGroups } from '../../../core/imagePatchLike'
import type { ImageRow } from '../../../core/images'
import { useImageTakes } from '../../api'
import { ReadFailedLine } from '../../components/ReadFailedNotice'
import { imageMenuWhy } from '../../imagesText'
import { off } from '../../off'
import { useImageBusy } from './ImageBusy'
import { LikeLine } from './LikeLine'
import { useMakeLike } from './makeLike'

/** Under the prompt's words on Make: the image that new takes are to look like. */
export function MakeLikeLine({ row, copyGroups }: { row: ImageRow; copyGroups: CopyGroup[] }) {
  const put = useImageBusy()
  const takes = useImageTakes(row.id).data
  const { pick, setPick, like, error } = useMakeLike(row.id)
  const making = !!takes && 'making' in takes && takes.making.length > 0
  const why = put ?? imageMenuWhy({ generatorOk: true, making, savingWords: false })
  return (
    <>
      <LikeLine
        like={like}
        groups={copyGroups}
        why={why}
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
              layout: pick?.layout,
            },
          )
        }
      />
      {pick && error && <ReadFailedLine what={`${pick.title} could not be read`} error={error} />}
      {pick && (
        <div className="make-like-ways" role="radiogroup" aria-label="How it looks like it">
          {LIKE_WAYS.map((way) => {
            const layout = way === 'layout'
            return (
              <label key={way}>
                <input
                  type="radio"
                  name={`make-like-${row.id}`}
                  checked={!!pick.layout === layout}
                  {...off(why)}
                  onChange={() => !why && setPick({ ...pick, layout: layout || undefined })}
                />
                <span>
                  {LIKE_CHOICES[way].name}
                  <span className="faint small">{LIKE_CHOICES[way].line}</span>
                </span>
              </label>
            )
          })}
        </div>
      )}
    </>
  )
}

/** The whole prompt the model gets, with what is said of the picked image while one is picked. */
export function WholePrompt({ row }: { row: ImageRow }) {
  const { pick, like, error } = useMakeLike(row.id)
  return (
    <details className="images-whole">
      <summary>The whole prompt the model gets</summary>
      <pre className="images-ro mono">
        {pick && !pick.layout ? promptWithLikePicture(row.prompt) : row.prompt}
      </pre>
      {pick?.layout && !error && like?.state === 'ready' && (
        <span className="faint small">{startsFromText(like.title, like.take!)}</span>
      )}
    </details>
  )
}
