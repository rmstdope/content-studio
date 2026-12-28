import { CopyImageBody } from '../core/imageCopy'
import { PatchLikeBody } from '../core/imagePatchLike'
import { MakeFineTunesBody, UseFineTuneBody } from '../core/imageFineTunes'
import {
  ChoosePatchTakeBody,
  KeepPatchesBody,
  MakePatchTakesBody,
  RemakePatchesBody,
} from '../core/imagePatches'
import {
  ChooseImageTakeBody,
  MakeImageTakesBody,
  PlaceImageBody,
  SetEdgesBody,
} from '../core/imageTakes'
import { ActStyleBody, CompareBody, LayOnBody, StyleFieldBody, WordsBody } from '../core/images'
import type { Action } from './mcpActions'
import { AreaBoxBody, EffectsBody, ZoomBody } from './shared'

const SET_ASIDE = 'may set aside the patches and named areas chosen for the image'
const DELETES = 'deletes this take from the studio'
const REPLACES = 'replaces a file the studio did not save, keeping no copy'
const replaces = (body: unknown) => (body as { replace?: unknown } | null)?.replace === true

const images = (
  about: string,
  method: Action['method'],
  path: string,
  body?: Action['body'],
): Action => ({
  page: 'Images',
  method,
  path,
  about,
  ...(body ? { body } : {}),
})

const asking = (action: Action, confirm: string): Action => ({ ...action, confirm })

/**
 * The Images steps an agent may do: one entry per change route of the page, and Refresh from the
 * game for an act's images, which is the part route with the act's id (§9).
 */
export const IMAGE_ACTIONS: readonly Action[] = [
  images(
    'Refresh dialog of a part, and refresh an act from the game for its images, music or scenes (runs the project’s refresh.part; pass the act’s id as :part)',
    'POST',
    '/api/parts/:part/refresh',
  ),
  images(
    "Refresh from the game on the page of a list of no act: runs the project's refresh.shared command",
    'POST',
    '/api/images/lists/:id/refresh',
  ),
  images(
    'save the image style’s look, or what is kept out',
    'PATCH',
    '/api/image-style',
    StyleFieldBody,
  ),
  images(
    'save the words of an image, or null for the game’s',
    'PATCH',
    '/api/images/:id',
    WordsBody,
  ),
  images(
    'use the act’s style for an image, or another act’s',
    'PATCH',
    '/api/images/:id/act-style',
    ActStyleBody,
  ),
  images(
    'settle an image whose game description changed',
    'POST',
    '/api/images/:id/compare',
    CompareBody,
  ),
  images(
    'save the words of a patch the game declares',
    'PATCH',
    '/api/images/:id/game-patches/:patch',
    WordsBody,
  ),
  images(
    'say which image a patch is to look like, or null for words alone',
    'PATCH',
    '/api/images/:id/game-patches/:patch/like',
    PatchLikeBody,
  ),
  images(
    'settle a game patch whose description changed',
    'POST',
    '/api/images/:id/game-patches/:patch/compare',
    CompareBody,
  ),
  images(
    'place or clear the box of a named area',
    'PUT',
    '/api/images/:id/areas/:area',
    AreaBoxBody,
  ),
  images(
    'set the effects the game plays on an image',
    'PUT',
    '/api/images/:id/effects',
    EffectsBody,
  ),
  images(
    'set the slow zoom of an image, or null for none',
    'PUT',
    '/api/images/:id/zoom',
    ZoomBody,
  ),
  images(
    'make takes of an image, or a failed one again; with like, another image to look like: same "character-or-thing" (when left out) or "layout", its framing and colours',
    'POST',
    '/api/images/:id/takes',
    MakeImageTakesBody,
  ),
  asking(
    images('drop a take', 'DELETE', '/api/images/:id/takes/:n'),
    `${DELETES} and ${SET_ASIDE}`,
  ),
  images('mark a take as seen', 'POST', '/api/images/:id/takes/:n/seen'),
  images(
    'keep the worn edges of a take or cut them off',
    'PUT',
    '/api/images/:id/takes/:n/edges',
    SetEdgesBody,
  ),
  images(
    'say the marks of the check are not a problem for a take',
    'POST',
    '/api/images/:id/takes/:n/wave',
  ),
  images(
    'take back that the marks of the check are not a problem',
    'DELETE',
    '/api/images/:id/takes/:n/wave',
  ),
  images('check a take again after its check failed', 'POST', '/api/images/:id/takes/:n/check'),
  {
    ...images(
      'choose a take for the game; behind in the answer is what it is out of date for; replace also replaces a file, where a list of no act saves the picture, that the studio did not save',
      'POST',
      '/api/images/:id/choose',
      ChooseImageTakeBody,
    ),
    confirm: {
      when: 'always',
      line: (body) =>
        `chooses this take for the game and ${SET_ASIDE}${replaces(body) ? `, and ${REPLACES}` : ''}`,
    },
  },
  {
    ...images(
      'put a chosen picture of a list of no act where the game wants it: move it, or save it again when the file is gone',
      'POST',
      '/api/images/:id/place',
      PlaceImageBody,
    ),
    confirm: { when: 'with replace', line: (body) => (replaces(body) ? REPLACES : null) },
  },
  images(
    'move every chosen picture of a list of no act from its old place to where the game wants it',
    'POST',
    '/api/images/lists/:id/move',
  ),
  asking(
    images('un-choose the chosen take', 'POST', '/api/images/:id/unchoose'),
    `un-chooses the take the game uses and ${SET_ASIDE}`,
  ),
  images('accept the take the game already has', 'POST', '/api/images/:id/accept'),
  images('put an accepted take back out of date', 'POST', '/api/images/:id/unaccept'),
  images('stop the image’s takes being made', 'POST', '/api/images/:id/stop'),
  images('copy another image’s picture to this one', 'POST', '/api/images/:id/copy', CopyImageBody),
  asking(
    images('make every image of an act', 'POST', '/api/image-acts/:id/make-all'),
    'makes four takes for every image of the act with no chosen take, and the model runs for a while',
  ),
  images('close the finished making of an act', 'POST', '/api/image-acts/:id/batch/close'),
  images('stop making an act’s images', 'POST', '/api/image-acts/:id/stop'),
  images('bring every image in from the game', 'POST', '/api/images/bring-all'),
  images(
    'lay the lettering or disc on chosen pictures, and with old the changed lettering',
    'POST',
    '/api/images/lettering',
    LayOnBody,
  ),
  images(
    'make takes of every patch of an image',
    'POST',
    '/api/images/:id/patches/remake',
    RemakePatchesBody,
  ),
  images('stop making the patches of an image', 'POST', '/api/images/:id/patches/remake/stop'),
  images('close the finished making of patches', 'POST', '/api/images/:id/patches/remake/close'),
  images(
    'keep patches painted on an earlier take as they are',
    'POST',
    '/api/images/:id/patches/keep',
    KeepPatchesBody,
  ),
  images(
    'make takes of a patch, or a failed one again',
    'POST',
    '/api/images/:id/patches/:patch/takes',
    MakePatchTakesBody,
  ),
  asking(
    images('drop a patch’s take', 'DELETE', '/api/images/:id/patches/:patch/takes/:n'),
    `${DELETES} and may set aside the patches lying on top of it`,
  ),
  images('mark a patch’s take as seen', 'POST', '/api/images/:id/patches/:patch/takes/:n/seen'),
  asking(
    images(
      'choose a take of a patch for the game',
      'POST',
      '/api/images/:id/patches/:patch/choose',
      ChoosePatchTakeBody,
    ),
    'puts this take of the patch on the image in the game, and may set aside the patches lying on top of it',
  ),
  asking(
    images('un-choose a patch’s take', 'POST', '/api/images/:id/patches/:patch/unchoose'),
    'takes this patch off the image in the game until another take is chosen, may set aside the patches lying on top of it, and the take stays among the takes',
  ),
  images('stop making takes of a patch', 'POST', '/api/images/:id/patches/:patch/stop'),
  images(
    'make fine-tunes of an image, painted to look like another image when like is given, or a failed one again',
    'POST',
    '/api/images/:id/fine-tunes',
    MakeFineTunesBody,
  ),
  images('stop making fine-tunes', 'POST', '/api/images/:id/fine-tunes/stop'),
  images(
    'use a fine-tune as the image’s next take, chosen; when only its words or styles are behind it is also counted as up to date, unless accept is false',
    'POST',
    '/api/images/:id/fine-tunes/use',
    UseFineTuneBody,
  ),
  images(
    'close the line saying a fine-tune could not be put in the game',
    'POST',
    '/api/images/:id/fine-tunes/use/close',
  ),
  asking(images('drop a fine-tune', 'DELETE', '/api/images/:id/fine-tunes/:n'), DELETES),
  images('mark a fine-tune as seen', 'POST', '/api/images/:id/fine-tunes/:n/seen'),
]
