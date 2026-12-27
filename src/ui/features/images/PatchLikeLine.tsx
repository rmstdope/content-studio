import { useEffect, useRef, useState } from 'react'
import { NO_COPY_MATCH, NO_OTHER_PICTURE, type CopyGroup } from '../../../core/imageCopy'
import {
  LIKE_LINK,
  likeFooter,
  likeGroups,
  likeNotSaved,
  likeWindowTitle,
  type PatchLike,
} from '../../../core/imagePatchLike'
import { StudioStopped, useClearedStoppedLine, useSetImagePatchLike } from '../../api'
import { patchMenuWhy, WAIT_FOR_CHANGE } from '../../imagesText'
import { off } from '../../off'
import { useImageBusy } from './ImageBusy'
import { ImagePickerDialog } from './ImagePickerDialog'
import { takeSource } from './patchPictures'
import { likeNotice, likeSubline, standingMark } from '../../../core/pictureStanding'

/**
 * What a patch is to look like, under its words (as-87qg.2): a quiet link until an image is picked,
 * then a line with its small picture, its title and take, Change… and Remove. It owns the window
 * and where focus goes; the pick itself is saved by the studio.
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
  const [open, setOpen] = useState(false)
  const [notSaved, setNotSaved] = useState<string | null>(null)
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

  useClearedStoppedLine(notSaved, () => setNotSaved(null))
  const why =
    put ??
    patchMenuWhy({ makerMessage: null, making, savingWords: false }) ??
    (save.isPending ? WAIT_FOR_CHANGE : null)
  const opener = like ? 'change' : 'link'
  const pick = (image: string | null) => {
    const was = like?.title ?? null
    const failed = (reason: string) => {
      setNotSaved(likeNotSaved(reason, was))
      setLand(opener)
    }
    setNotSaved(null)
    setLand(image === null ? 'link' : 'change')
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
        if (error instanceof StudioStopped) {
          setNotSaved(error.message)
          setLand(opener)
        } else failed(error.message)
      },
    })
  }
  const close = () => {
    setOpen(false)
    setLand(opener)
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
            <button
              ref={change}
              type="button"
              className="btn"
              {...off(why)}
              onClick={() => {
                setNotSaved(null)
                setOpen(true)
              }}
            >
              Change…
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              {...off(why)}
              onClick={() => pick(null)}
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
            onClick={() => {
              setNotSaved(null)
              setOpen(true)
            }}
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
          title={likeWindowTitle(title)}
          listLabel="Images to look like"
          groupsOf={(query) => likeGroups(groups, title, words, query)}
          initial={like?.image ?? null}
          emptyText={NO_OTHER_PICTURE}
          noMatch={NO_COPY_MATCH}
          subline={(image) => (
            <span className="faint small">
              Take {image.take} {standingMark(image)}
            </span>
          )}
          footer={(image) => likeFooter(image.title, image.take)}
          confirm="Use this image"
          onUse={(image) => {
            setOpen(false)
            pick(image.id)
          }}
          onClose={close}
        />
      )}
    </div>
  )
}
