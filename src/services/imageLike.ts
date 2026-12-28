/**
 * The image that takes of a patch, or fine-tunes, are to look like, read as it stands now: its take
 * in the game, whether that take has a picture, and the picture to paint from (as-87qg.2, as-10n5).
 */

import { type LikeTake, type PatchLike, type PatchLikeRef } from '../core/imagePatchLike'
import { likeMakeOff } from '../core/pictureStanding'
import type { ImageRow } from '../core/images'
import { resolveInRoot } from '../core/paths'
import { assertPictureReadable } from './chosenPicture'
import { IMAGE_TAKES_DIR } from './imageLists'
import { readablePng } from './png'

/** The project an image is looked for in: its root and the other images of the game, by id. */
export interface LikeImages {
  root: string
  others: ReadonlyMap<string, ImageRow>
}

/** The picture of an image's take, as the model made it. */
const likePicture = (image: string, n: number) => `${IMAGE_TAKES_DIR}/${image}/${n}.png`

/** Reads images that others are to look like, keeping whether each picture decodes. */
export function createImageLike() {
  // Whether a picture decodes whole, by path, at the file's time and size: the page asks every second.
  const decoded = new Map<string, { key: string; whole: boolean }>()
  const decodes = async (root: string, path: string) => {
    const file = resolveInRoot(root, path)
    const { lastModified, size } = Bun.file(file)
    const key = `${lastModified}:${size}`
    const had = decoded.get(file)
    if (had?.key === key) return had.whole
    const whole = (await readablePng(file)) !== null
    decoded.set(file, { key, whole })
    return whole
  }

  /** The image `ref` as it stands now: its take in the game, and whether it has a picture. */
  async function likeOf(images: LikeImages, ref: PatchLikeRef): Promise<PatchLike> {
    const named = { image: ref.image, title: ref.title }
    const other = images.others.get(ref.image)
    if (!other) return { ...named, state: 'gone', take: null }
    const known = {
      image: ref.image,
      title: other.title,
      ...(other.ownList && { ownList: true as const }),
    }
    if (!other.chosen.known) return { ...known, state: 'unknown', take: null }
    const take = other.chosen.take
    if (take === null) return { ...known, state: 'none', take }
    // Asked before decoding, whose answer is kept by time and size: neither changes with permission.
    await assertPictureReadable(images.root, ref.image, take)
    const whole = await decodes(images.root, likePicture(ref.image, take))
    return { ...known, state: whole ? 'ready' : 'missing', take }
  }

  /**
   * What is made to look like `ref` is painted from: the take in the game and its picture's bytes,
   * read now so that a later choice there does not change them; or why there are none. `notKnown`
   * is said while the images lock cannot be read.
   */
  async function lookingAt(
    images: LikeImages,
    ref: PatchLikeRef,
    notKnown: string,
  ): Promise<{ like: LikeTake; bytes: Uint8Array } | { message: string }> {
    const now = await likeOf(images, ref)
    if (now.state === 'unknown') return { message: notKnown }
    const bytes =
      now.state === 'ready'
        ? await readablePng(resolveInRoot(images.root, likePicture(now.image, now.take!)))
        : null
    if (!bytes) {
      return { message: likeMakeOff(now.state === 'ready' ? { ...now, state: 'missing' } : now)! }
    }
    return { like: { image: now.image, title: now.title, take: now.take! }, bytes }
  }

  return { likeOf, lookingAt }
}
