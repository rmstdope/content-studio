import { useEffect, useRef, useState } from 'react'
import {
  NO_COPY_MATCH,
  NO_OTHER_PICTURE,
  type CopyGroup,
  type CopySource,
} from '../../../core/imageCopy'
import {
  EARLIER_TAKE_OF_IT,
  LIKE_LINK,
  likeLookingText,
  type LikeSeen,
  type PatchLike,
} from '../../../core/imagePatchLike'
import { likeNotice, likeSubline, standingMark } from '../../../core/pictureStanding'
import { off } from '../../off'
import { ImagePickerDialog } from './ImagePickerDialog'
import { takeSource } from './patchPictures'

/** Beside what is looked at: `· like`, the small picture, the image's title and take. */
export function LookingLike({ like }: { like: LikeSeen }) {
  return (
    <span className="faint small patch-looking-like">
      · like{' '}
      <img
        // Its own element per picture, so one that was hidden does not hide the next.
        key={`${like.image}/${like.take}`}
        className="patch-like-picture patch-like-picture-small"
        src={takeSource(like.image, like.take, false)}
        alt=""
        // A take dropped there since has no picture to show; the words say which it was.
        onError={(event) => (event.currentTarget.hidden = true)}
      />
      {likeLookingText(like.title, like.take, like.layout)}
      {like.earlier && ` ${EARLIER_TAKE_OF_IT}`}
    </span>
  )
}

/**
 * What something is to look like, under its words (as-87qg.2, as-10n5): a quiet link until an image
 * is picked, then a line with its small picture, its title and take, Change… and Remove. It owns
 * the window and where focus goes; what the pick is kept in is the caller's.
 */
export function LikeLine({
  like,
  groups,
  why,
  windowTitle,
  groupsOf,
  footer,
  onPick,
  onOpen,
  onWindow,
  notSaved = null,
}: {
  /** The image picked, as it stands now; none for words alone. */
  like: PatchLike | undefined
  /** The other images with a take, by act (`copySources`). */
  groups: readonly CopyGroup[]
  /** Why the link and the buttons are off; null or false when they are on. */
  why: string | false | null
  windowTitle: string
  /** The window's groups for a search. */
  groupsOf: (query: string) => CopyGroup[]
  /** The window's foot once an image is picked. */
  footer: (title: string, take: number) => string
  /** An image was used in the window, or Remove was pressed (null). */
  onPick: (picked: CopySource | null) => void
  /** The window is about to be opened. */
  onOpen?: () => void
  /** The window opened or closed. */
  onWindow?: (open: boolean) => void
  /** The red line when the pick could not be kept. */
  notSaved?: string | null
}) {
  const [open, setOpen] = useState(false)
  // Where focus goes once that control is on the page.
  const [land, setLand] = useState<'link' | 'change' | null>(null)
  const link = useRef<HTMLButtonElement>(null)
  const change = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const target = land === 'link' ? link.current : land === 'change' ? change.current : null
    if (!target) return
    target.focus()
    setLand(null)
  })
  const opener = like ? 'change' : 'link'
  // A pick that could not be kept gives focus back to what opened the window.
  useEffect(() => {
    if (notSaved !== null) setLand(opener)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notSaved])
  useEffect(() => {
    onWindow?.(open)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])
  const show = () => {
    onOpen?.()
    setOpen(true)
  }
  const noOther = groups.length === 0
  const notice = like && likeNotice(like)

  return (
    <div className="patch-like">
      {like ? (
        <div className="patch-like-line">
          <span className="muted small">Looks like</span>
          <span className="patch-like-named">
            {like.state === 'ready' ? (
              <img
                className="patch-like-picture"
                src={takeSource(like.image, like.take!, false)}
                alt=""
              />
            ) : (
              <span className="patch-like-picture patch-like-empty" aria-hidden="true" />
            )}
            <span className="patch-like-name">
              <b>{like.title}</b>
              <span className="faint small">{likeSubline(like)}</span>
            </span>
          </span>
          <span className="patch-like-buttons">
            <button ref={change} type="button" className="btn" {...off(why)} onClick={show}>
              Change…
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              {...off(why)}
              onClick={() => {
                setLand('link')
                onPick(null)
              }}
            >
              Remove
            </button>
          </span>
        </div>
      ) : (
        <div className="patch-like-line">
          <button
            ref={link}
            type="button"
            className="link-button"
            {...off(noOther && NO_OTHER_PICTURE, why)}
            onClick={show}
          >
            {LIKE_LINK}
          </button>
          {noOther && <span className="faint small">{NO_OTHER_PICTURE}</span>}
        </div>
      )}
      {notice && <span className="line-warn">{notice}</span>}
      {notSaved && (
        <span className="adopt-error" role="alert">
          {notSaved}
        </span>
      )}
      {open && (
        <ImagePickerDialog
          title={windowTitle}
          listLabel="Images to look like"
          groupsOf={groupsOf}
          initial={like?.image ?? null}
          emptyText={NO_OTHER_PICTURE}
          noMatch={NO_COPY_MATCH}
          subline={(image) => (
            <span className="faint small">
              Take {image.take} {standingMark(image)}
            </span>
          )}
          footer={(image) => footer(image.title, image.take)}
          confirm="Use this image"
          onUse={(image) => {
            setOpen(false)
            setLand('change')
            onPick(image)
          }}
          onClose={() => {
            setOpen(false)
            setLand(opener)
          }}
        />
      )}
    </div>
  )
}
