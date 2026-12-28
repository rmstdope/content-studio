import { fineTuneCaption } from '../../../core/imageFineTunes'
import { copiedFromCaption, copiedFromThumb } from '../../../core/imageCopy'
import { imageModel } from '../../../core/imageModels'
import type { ImageTakeView } from '../../../core/imageTakes'
import { likeCardText } from '../../../core/imagePatchLike'
import { chipOf } from '../../../core/takeChecks'
import { LookingLike } from './LikeLine'

/**
 * The marks of an image take, written once for every label that names it: new, Old look, what the
 * check found (one amber chip per kind, none once waved away), the model,
 * earlier words, and where it was fine-tuned or copied from. `kind` says where it stands: a
 * `heading` (Comparing, or In the game with `inGame`, which shows neither new nor earlier words) or
 * a `thumb` in the strip (shorter words for where a take came from, and no model). `wasChosen`
 * adds the strip's "was chosen", which sits among the marks.
 */
export function TakeMarks({
  take,
  kind,
  inGame = false,
  wasChosen = false,
}: {
  take: ImageTakeView
  kind: 'heading' | 'thumb'
  inGame?: boolean
  wasChosen?: boolean
}) {
  const isNew = take.isNew && !inGame && <span className="chip chip-new">new</span>
  const oldLook = take.look === 'old' && <span className="chip chip-warn">Old look</span>
  const check = take.check
  const found =
    check?.state === 'found' && !check.waved
      ? check.finds.map((find) => (
          <span key={find.kind} className="chip chip-warn">
            {chipOf(find)}
          </span>
        ))
      : null
  const earlier = take.earlier && !inGame && (
    <span className={kind === 'thumb' ? 'faint' : 'faint small'}>earlier words</span>
  )
  if (kind === 'thumb') {
    return (
      <>
        {earlier}
        {wasChosen && <span className="faint">was chosen</span>}
        {take.fineTunedFrom && (
          <span className="faint">
            fine-tuned from{' '}
            {take.fineTunedFrom.take === null
              ? "the game's own image"
              : `Take ${take.fineTunedFrom.take}`}
          </span>
        )}
        {take.copiedFrom && <span className="faint">{copiedFromThumb(take.copiedFrom.title)}</span>}
        {take.like && (
          <span className="faint">
            {likeCardText(take.like.title, take.like.earlier, take.like.layout)}
          </span>
        )}
        {oldLook}
        {isNew}
        {found}
      </>
    )
  }
  return (
    <>
      {isNew}
      {oldLook}
      {take.model && <span className="faint small">{imageModel(take.model).short}</span>}
      {take.like && <LookingLike like={take.like} />}
      {earlier}
      {take.fineTunedFrom && (
        <span className="faint small fine-tuned-from">
          {fineTuneCaption(
            take.fineTunedFrom.take,
            take.fineTunedFrom.words,
            take.fineTunedFrom.like?.title,
          )}
        </span>
      )}
      {take.copiedFrom && (
        <span className="faint small fine-tuned-from">
          {copiedFromCaption(take.copiedFrom.title, take.copiedFrom.take)}
        </span>
      )}
      {found}
    </>
  )
}
