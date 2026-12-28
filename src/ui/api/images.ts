import { useQuery, useQueryClient, useMutationState, useIsMutating } from '@tanstack/react-query'
import type { MoveAllAnswer } from '../../services/imageTakes'
import type { FineTunesView, UseFineTuneAnswer } from '../../core/imageFineTunes'
import type { PatchLike } from '../../core/imagePatchLike'
import type { ImagePatchesView, PatchArea } from '../../core/imagePatches'
import type { ImageMakingSummary, ImageNotices, ImageTakesView } from '../../core/imageTakes'
import type { EditModelId } from '../../core/imageModels'
import type { FineTuneAnswer, FineTuneRequest } from '../../services/imageFineTunes'
import type { ImagePatchAnswer, PatchMakeRequest } from '../../services/imagePatches'
import type { AreaBox, BoxPicture, SavedEffects, SavedZoom, StyleField } from '../../core/images'
import type { LayOnAnswer } from '../../services/imageTakes'
import type { ImageEditResult } from '../../services/imageEdits'
import type {
  ImageMakeRequest,
  ImageModelStateResult,
  ImagesBatch as ImageBatch,
  ImageTakesAnswer,
} from '../../services/imageTakes'
import type { ModelsChange } from '../../services/models'
import type { RefreshImagesResult } from '../../services/refresh'
import type { ProjectFailure } from '../../services/workspace'

import type { MotionRendererAnswer } from '../../core/motion'
import { loadMotionModule, type MotionModule } from '../motionModule'
import { useBatch, useMakeAllRequest, useStopAllRequest, type MakeAllMedium } from './batchHooks'
import type { z } from 'zod'
import type { CopyImageBody } from '../../core/imageCopy'
import { fetchStudio, getJson, useRefreshRun, useStudioMutation, ReadFailed } from './core'
import { takesPoll, useTakeAction, type TakeMedium } from './takeHooks'

/**
 * Saves the project's image model in the project file (`was` is the one the page showed), then
 * reloads everything that shows it: the Models panel, an image's Takes section and the checks.
 */
export function useSetImageModel() {
  const client = useQueryClient()
  return useStudioMutation({
    scope: { id: 'models' },
    mutationFn: async ({ model, was }: { model: string; was: string }) => {
      const response = await fetchStudio('/api/image-model', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model, was }),
      })
      if (!response.ok && response.status !== 409) {
        throw new Error(`saving the image model answered ${response.status}`)
      }
      return (await response.json()) as ModelsChange
    },
    onSettled: () => client.invalidateQueries(),
  })
}

/**
 * Sends one change to the studio's own image words (`PATCH`/`POST` with a JSON body), then reloads
 * the project, whose Images pages show the result. A 404 means the game no longer lists the image.
 * `afterSaved` runs once the reload is done and only when the request did not fail; it is given
 * here, not to `mutate`, whose callbacks are dropped when the page that asked has gone.
 */
function useImageEdit<V>(
  scope: string,
  request: (value: V) => { method: string; path: string; body: unknown },
  afterSaved?: () => void,
  /** Further queries to read again once the change is settled. */
  also: string[][] = [],
  /** Names the change, for a part of the page that waits on it. */
  mutationKey?: string[],
) {
  const client = useQueryClient()
  return useStudioMutation({
    ...(mutationKey && { mutationKey }),
    scope: { id: scope },
    mutationFn: async (value: V) => {
      const { method, path, body } = request(value)
      const response = await fetchStudio(path, {
        method,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (response.status === 404) {
        throw new Error('The game no longer lists this image; the page shows it as it is now.')
      }
      if (!response.ok && response.status !== 409) {
        throw new Error(`saving answered ${response.status}`)
      }
      return (await response.json()) as NonNullable<ImageEditResult>
    },
    onSettled: async (_data, error) => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ['project'] }),
        client.invalidateQueries({ queryKey: ['changes'] }),
        // Takes made from other words are marked "earlier words" by the server.
        client.invalidateQueries({ queryKey: ['image-takes'] }),
        ...also.map((queryKey) => client.invalidateQueries({ queryKey })),
      ])
      if (!error) afterSaved?.()
    },
  })
}

/** Saves the user's own words for an image (null takes them back). */
export function useSetImageWords(imageId: string) {
  return useImageEdit<string | null>(`image-${imageId}`, (words) => ({
    method: 'PATCH',
    path: `/api/images/${encodeURIComponent(imageId)}`,
    body: { words },
  }))
}

/** Saves the user's own words for a patch the game asks for on an image (null takes them back). */
export function useSetImagePatchWords(imageId: string, patchId: string) {
  return useImageEdit<string | null>(`image-${imageId}`, (words) => ({
    method: 'PATCH',
    path: `/api/images/${encodeURIComponent(imageId)}/game-patches/${encodeURIComponent(patchId)}`,
    body: { words },
  }))
}

/** Saves the image a patch is to look like (null takes it away), and reads the patches again. */
export function useSetImagePatchLike(imageId: string, patchId: string) {
  return useImageEdit<string | null>(
    `image-${imageId}`,
    (image) => ({
      method: 'PATCH',
      path: `/api/images/${encodeURIComponent(imageId)}/game-patches/${encodeURIComponent(patchId)}/like`,
      body: { image },
    }),
    undefined,
    [['image-patches', imageId]],
    likeKey(imageId, patchId),
  )
}

const likeKey = (imageId: string, patchId: string) => ['image-patch-like', imageId, patchId]

/** Whether the pick of the image a patch is to look like is being saved. */
export function useSavingImagePatchLike(imageId: string, patchId: string): boolean {
  return useIsMutating({ mutationKey: likeKey(imageId, patchId) }) > 0
}

/** Saves the box of a named area of an image (null takes it away), with the picture it was marked on. */
export function useSetImageAreaBox(imageId: string) {
  return useImageEdit<{ area: string; box: AreaBox | null } & BoxPicture>(
    `image-${imageId}`,
    ({ area, ...body }) => ({
      method: 'PUT',
      path: `/api/images/${encodeURIComponent(imageId)}/areas/${encodeURIComponent(area)}`,
      body,
    }),
  )
}

/** Saves the whole set of an image's effects, by effect type; an empty set takes them all away. */
export function useSetImageEffects(imageId: string) {
  return useImageEdit<SavedEffects>(`image-${imageId}`, (effects) => ({
    method: 'PUT',
    path: `/api/images/${encodeURIComponent(imageId)}/effects`,
    body: { effects },
  }))
}

/** Saves an image's slow zoom; null takes it away (the game's own is back). */
export function useSetImageZoom(imageId: string) {
  return useImageEdit<SavedZoom | null>(`image-${imageId}`, (zoom) => ({
    method: 'PUT',
    path: `/api/images/${encodeURIComponent(imageId)}/zoom`,
    body: { zoom },
  }))
}

/** Settles a patch whose game words changed under the user's words. */
export function useImagePatchCompare(imageId: string, patchId: string) {
  return useImageEdit<'keep' | 'game'>(`image-${imageId}`, (choice) => ({
    method: 'POST',
    path: `/api/images/${encodeURIComponent(imageId)}/game-patches/${encodeURIComponent(patchId)}/compare`,
    body: { choice },
  }))
}

/** Saves whether an image uses its act's style addition. */
export function useSetImageActStyle(imageId: string) {
  return useImageEdit<{ on: boolean } | { from: string | null }>(`image-${imageId}`, (body) => ({
    method: 'PATCH',
    path: `/api/images/${encodeURIComponent(imageId)}/act-style`,
    body,
  }))
}

/** Settles an image whose game description changed under the user's words. */
export function useImageCompare(imageId: string) {
  return useImageEdit<'keep' | 'game'>(`image-${imageId}`, (choice) => ({
    method: 'POST',
    path: `/api/images/${encodeURIComponent(imageId)}/compare`,
    body: { choice },
  }))
}

/** Sets the style's look or what is kept out (null or empty: none, which the look refuses). */
export function useSetStyleField(field: StyleField) {
  return useImageEdit<string | null>(`image-style-${field}`, (words) => ({
    method: 'PATCH',
    path: '/api/image-style',
    body: { [field]: words },
  }))
}

/** An image's takes as its page shows them; polled while anything runs for them (`takesPoll`). */
export function useImageTakes(imageId: string) {
  const client = useQueryClient()
  return useQuery({
    queryKey: ['image-takes', imageId],
    queryFn: async () => {
      const view = await getJson<ImageTakesView | ProjectFailure>(
        `/api/images/${encodeURIComponent(imageId)}/takes`,
      )
      // Every read of the takes may carry a take just finished, which is a new time figure.
      void client.invalidateQueries({ queryKey: ['image-take-times'] })
      return view
    },
    refetchInterval: takesPoll,
  })
}

/**
 * How long after a reading of the notices the next is made: a second while a run goes, else a few,
 * so a take that lands, a download or an agent's change is seen. Never after a failed check, whose
 * line stays until Try again.
 */
export function noticesEvery(reading: {
  data: ImageNotices | undefined
  errorUpdatedAt: number
  dataUpdatedAt: number
}): number | false {
  if (reading.errorUpdatedAt > reading.dataUpdatedAt) return false
  return reading.data?.run?.running ? 1000 : 3000
}

/**
 * The notices above an act's images, read for one page (`page` names it) and nothing kept of them
 * once it is left, so each arrival shows only what has just been checked. No other hook has to
 * know of them: they are read again as long as they show.
 */
export function useImageNotices(page: string) {
  return useQuery({
    queryKey: ['image-notices', page],
    queryFn: () => getJson<ImageNotices>('/api/images/notices'),
    gcTime: 0,
    staleTime: 0,
    refetchInterval: (query) => noticesEvery(query.state),
  })
}

/** Starts bringing every image and take with an old look to the new one (from the model's stored pictures). */
export function useBringAll() {
  const client = useQueryClient()
  return useStudioMutation({
    mutationFn: async () => {
      const response = await fetchStudio('/api/images/bring-all', { method: 'POST' })
      if (!response.ok && response.status !== 409) {
        throw new Error(`bringing the images to the new look answered ${response.status}`)
      }
      return (await response.json()) as NonNullable<ImageTakesAnswer>
    },
    onSettled: () => client.invalidateQueries({ queryKey: ['image-notices'] }),
  })
}

/**
 * Writes the chosen pictures again with what is laid on them: with `old`, also those carrying a
 * lettering that has since changed; `act` keeps it to one act. The project is read again after.
 */
export function useLayOn() {
  const client = useQueryClient()
  return useStudioMutation({
    mutationFn: async (body: { act?: string; old: boolean }) => {
      const response = await fetchStudio('/api/images/lettering', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (!response.ok && response.status !== 409) {
        throw new Error(`laying on the pictures answered ${response.status}`)
      }
      return (await response.json()) as NonNullable<LayOnAnswer>
    },
    onSettled: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ['project'] }),
        client.invalidateQueries({ queryKey: ['changes'] }),
        client.invalidateQueries({ queryKey: ['image-takes'] }),
      ])
    },
  })
}

/** What is being made for each image of the project, for the lists' status; polled meanwhile. */
export function useImageMaking() {
  return useQuery({
    queryKey: ['image-making'],
    queryFn: () => getJson<Record<string, ImageMakingSummary>>('/api/images/making'),
    refetchInterval: (query) =>
      Object.values(query.state.data ?? {}).some((m) => m.takes > 0) ? 3000 : false,
  })
}

/** Setup's image model, how each model stands, and whether images can be made now. */
export function useImageModelState() {
  return useQuery({
    queryKey: ['image-model-state'],
    queryFn: () => getJson<ImageModelStateResult>('/api/images/model-state'),
  })
}

/**
 * What one press of Make takes on an act remembers (the studio keeps it, so every tab and a
 * reload see it): how many takes the server queued, for which images, for each of those how many
 * of its takes had failed and been stopped before the press, and whether any is still going.
 */
export type ImagesBatch = ImageBatch

/** Where Make all keeps its press and its requests for one act. */
const imagesMakeAllMedium = (actId: string): MakeAllMedium => ({
  base: `/api/image-acts/${encodeURIComponent(actId)}`,
  batchKey: ['images-batch', actId],
  makingKey: ['image-making'],
  stop: 'stop',
  tolerated: [],
})

/**
 * An act's latest press of Make takes, or null, and `dismiss` (Close), which clears it for every
 * tab. `busy` says that takes are being made in the act.
 */
export function useImagesBatch(
  actId: string,
  busy = false,
): { batch: ImagesBatch | null; dismiss: () => void } {
  const { batch, close } = useBatch<ImagesBatch>(imagesMakeAllMedium(actId), busy)
  return { batch, dismiss: close }
}

/**
 * Asks for four takes of every image of an act with no chosen take. The studio remembers the
 * press; the page reads what is being made and the press afterwards. A refusal is an error:
 * nothing was made, and `notStartedLine` says why.
 */
export function useImagesMakeAll(actId: string) {
  return useMakeAllRequest<void, { ok: boolean }>(
    imagesMakeAllMedium(actId),
    () => undefined,
    (answer) => {
      if (!answer.ok) throw new Error('asking for takes was refused')
    },
  )
}

/** Stops every take of an act that waits or is being made. */
export function useImagesStopAll(actId: string) {
  return useStopAllRequest<unknown>(imagesMakeAllMedium(actId))
}

/**
 * A change to an image's takes: sends `request` to the image's route, answers what the server
 * said (a refusal is an answer, not an error), then reloads its takes, what is being made and,
 * when `project` is set, the project, whose Images pages show the image's status.
 */
function useImageTakesChange<Input>(
  imageId: string,
  request: (input: Input) => { path: string; method: string; body?: unknown },
  project: boolean,
  /** Names the mutation, for a caller that reads what became of each of its calls. */
  mutationKey?: string[],
) {
  const client = useQueryClient()
  return useStudioMutation({
    mutationKey,
    mutationFn: async (input: Input) => {
      const { path, method, body } = request(input)
      const response = await fetchStudio(
        `/api/images/${encodeURIComponent(imageId)}${path}`,
        {
          method,
          ...(body === undefined
            ? {}
            : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
        },
        {
          // Marking a take seen, or waving a check's marks away, shows no line of its own.
          silent: /\/(seen|wave|check)$/.test(path),
        },
      )
      if (!response.ok && response.status !== 409) {
        throw new Error(`changing the takes answered ${response.status}`)
      }
      return (await response.json()) as NonNullable<ImageTakesAnswer>
    },
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: ['image-takes', imageId] }),
        // The patches lie on the image's chosen take, which a choice, un-choice or drop may change.
        client.invalidateQueries({ queryKey: ['image-patches', imageId] }),
        // So do the fine-tunes: they belong to the picture in the game.
        client.invalidateQueries({ queryKey: ['image-fine-tunes', imageId] }),
        client.invalidateQueries({ queryKey: ['image-making'] }),
        ...(project ? [client.invalidateQueries({ queryKey: ['project'] })] : []),
      ]),
  })
}

/** The images whose patches this page load has read. */
const loadedPatches = new Set<string>()

/** The patches the game asks for on an image, with their takes on its chosen take; polled while any is being made. */
export function useImagePatches(imageId: string) {
  const client = useQueryClient()
  return useQuery({
    queryKey: ['image-patches', imageId],
    queryFn: async () => {
      // The first read after the page loads says so, so a finished press's summary is not shown again.
      const fresh = !loadedPatches.has(imageId)
      loadedPatches.add(imageId)
      const view = await getJson<ImagePatchesView | ProjectFailure>(
        `/api/images/${encodeURIComponent(imageId)}/patches${fresh ? '?fresh=1' : ''}`,
      )
      void client.invalidateQueries({ queryKey: ['image-take-times'] })
      return view
    },
    refetchInterval: (query) => {
      const view = query.state.data
      return view &&
        'patches' in view &&
        (view.patches.some(
          (p) => p.making.length > 0 || p.takes?.some((t) => t.look === 'bringing'),
        ) ||
          view.remake.press?.running)
        ? 1000
        : false
    },
  })
}

/**
 * A change to a patch's takes: sends `request` to the patch's route, answers what the server said
 * (a refusal is an answer, not an error), then reloads the image's patches.
 */
function usePatchTakesChange<Input>(
  imageId: string,
  patchId: string | ((input: Input) => string),
  request: (input: Input) => { path: string; method: string; body?: unknown },
  /** Whether the change alters which takes are chosen, so the images rows reload too. */
  choice = false,
) {
  const client = useQueryClient()
  return useStudioMutation({
    mutationFn: async (input: Input) => {
      const { path, method, body } = request(input)
      const response = await fetchStudio(
        `/api/images/${encodeURIComponent(imageId)}/patches/${encodeURIComponent(typeof patchId === 'string' ? patchId : patchId(input))}${path}`,
        {
          method,
          ...(body === undefined
            ? {}
            : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
        },
        {
          // Marking a take seen shows no line of its own.
          silent: path.endsWith('/seen'),
        },
      )
      if (!response.ok && response.status !== 409) {
        throw new Error(`changing the patch's takes answered ${response.status}`)
      }
      return (await response.json()) as NonNullable<ImagePatchAnswer>
    },
    // The rows of the images pages say which patch takes are chosen (and overlap), so they reload too.
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: ['image-patches', imageId] }),
        ...(choice ? [client.invalidateQueries({ queryKey: ['project'] })] : []),
      ]),
  })
}

/** Asks for takes of a patch: new ones of a marked area, or a failed one again. */
export function useMakePatchTakes(imageId: string, patchId: string) {
  return usePatchTakesChange<PatchMakeRequest>(imageId, patchId, (body) => ({
    path: '/takes',
    method: 'POST',
    body,
  }))
}

/**
 * Asks for takes of every patch of the image that needs making again and has none on the take in
 * the game. Answers what the server said (a refusal is an answer); reloads the image's patches.
 */
export function useRemakePatches(imageId: string) {
  const client = useQueryClient()
  return useStudioMutation({
    mutationFn: async (body: {
      count: number
      marks: Record<string, PatchArea>
      model: EditModelId
    }) => {
      const response = await fetchStudio(
        `/api/images/${encodeURIComponent(imageId)}/patches/remake`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        },
      )
      if (!response.ok && response.status !== 409) {
        throw new Error(`remaking the patches answered ${response.status}`)
      }
      return (await response.json()) as { ok: true } | { ok: false; message?: string }
    },
    onSettled: () => client.invalidateQueries({ queryKey: ['image-patches', imageId] }),
  })
}

/**
 * Keeps patches in the game as they are though they were painted on an earlier take. Answers what
 * the server said (a refusal is an answer); reloads the image's patches and the images rows.
 */
export function useKeepPatches(imageId: string) {
  const client = useQueryClient()
  return useStudioMutation({
    mutationFn: async (patches: string[]) => {
      const response = await fetchStudio(
        `/api/images/${encodeURIComponent(imageId)}/patches/keep`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ patches }),
        },
      )
      if (!response.ok && response.status !== 409) {
        throw new Error(`keeping the patches answered ${response.status}`)
      }
      return (await response.json()) as { ok: true } | { ok: false; message?: string }
    },
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: ['image-patches', imageId] }),
        client.invalidateQueries({ queryKey: ['project'] }),
      ]),
  })
}

/** Chooses a take of a patch. */
export function useChoosePatchTake(imageId: string, patchId: string) {
  return usePatchTakesChange<number>(
    imageId,
    patchId,
    (n) => ({
      path: '/choose',
      method: 'POST',
      body: { n },
    }),
    true,
  )
}

/** A take of one of an image's patches. */
export interface PatchTake {
  patch: string
  n: number
}

/** Chooses a take of any patch: full screen keeps one request while the picked patch changes. */
export function useChoosePatchTakeOfAny(imageId: string) {
  return usePatchTakesChange<PatchTake>(
    imageId,
    (take) => take.patch,
    ({ n }) => ({ path: '/choose', method: 'POST', body: { n } }),
    true,
  )
}

/** Says a take of any patch has been laid over the picture. */
export function useMarkPatchTakeSeenOfAny(imageId: string) {
  return usePatchTakesChange<PatchTake>(
    imageId,
    (take) => take.patch,
    ({ n }) => ({ path: `/takes/${n}/seen`, method: 'POST' }),
  )
}

/** Takes back a patch's chosen take. */
export function useUnchoosePatchTake(imageId: string, patchId: string) {
  return usePatchTakesChange<void>(
    imageId,
    patchId,
    () => ({
      path: '/unchoose',
      method: 'POST',
    }),
    true,
  )
}

/** Takes a take off a patch's board. */
export function useDropPatchTake(imageId: string, patchId: string) {
  return usePatchTakesChange<number>(
    imageId,
    patchId,
    (n) => ({
      path: `/takes/${n}`,
      method: 'DELETE',
    }),
    true,
  )
}

/** Stops the patch's takes (the one being made and those waiting). */
export function useStopPatchTakes(imageId: string, patchId: string) {
  return usePatchTakesChange<void>(imageId, patchId, () => ({ path: '/stop', method: 'POST' }))
}

/** Records that a take of a patch has been laid over the picture once. */
export function useMarkPatchTakeSeen(imageId: string, patchId: string) {
  return usePatchTakesChange<number>(imageId, patchId, (n) => ({
    path: `/takes/${n}/seen`,
    method: 'POST',
  }))
}

/** Where the cache keeps the fine-tune this window has asked to put in the game, until answered. */
const askedKey = (imageId: string) => ['image-fine-tune-asked', imageId]

/** The number of the fine-tune this window has asked to put in the game and has no answer about; null when none. */
export function useAskedFineTune(imageId: string): number | null {
  return useQuery({
    queryKey: askedKey(imageId),
    queryFn: () => null,
    enabled: false,
    initialData: null as number | null,
  }).data
}

/** The fine-tunes of an image's picture in the game; polled while any is being made or put in. */
export function useFineTunes(imageId: string) {
  const asked = useAskedFineTune(imageId) !== null
  return useQuery({
    queryKey: ['image-fine-tunes', imageId],
    // A page of no image (an act's) asks for none.
    ...(imageId === '' && { enabled: false }),
    queryFn: () =>
      getJson<FineTunesView | ProjectFailure>(
        `/api/images/${encodeURIComponent(imageId)}/fine-tunes`,
      ),
    refetchInterval: (query) => {
      const view = query.state.data
      return asked ||
        (view && 'making' in view && (view.making.length > 0 || view.elsewhere || view.using))
        ? 1000
        : false
    },
  })
}

/** How the image that new takes on Make are to look like stands now; read while one is picked. */
export function useMakeLikeNow(imageId: string, picked: { image: string; title: string } | null) {
  return useQuery({
    queryKey: ['image-make-like', imageId, picked?.image],
    enabled: picked !== null,
    queryFn: () => readLike(imageId, 'takes', picked!),
  })
}

/** Reads how a picked image stands; a project that cannot be used is a failed read, naming its file. */
async function readLike(
  imageId: string,
  of: 'takes' | 'fine-tunes',
  picked: { image: string; title: string },
) {
  const read = await getJson<PatchLike | ProjectFailure>(
    `/api/images/${encodeURIComponent(imageId)}/${of}/like?${new URLSearchParams({
      image: picked.image,
      title: picked.title,
    })}`,
  )
  if ('state' in read) return read
  throw new ReadFailed(read.problems[0]!.message, read.file)
}

/**
 * How the image that new fine-tunes are to look like stands now; none asked for while none is
 * picked. Read again with the fine-tunes.
 */
export function useFineTuneLike(imageId: string, picked: { image: string; title: string } | null) {
  return useQuery({
    queryKey: ['image-fine-tunes', imageId, 'like', picked?.image],
    enabled: picked !== null,
    queryFn: () => readLike(imageId, 'fine-tunes', picked!),
  })
}

/**
 * A change to an image's fine-tunes: sends `request` to the fine-tune route, answers what the
 * server said (a refusal is an answer, not an error), then reloads the fine-tunes. `used` also
 * reloads what a used fine-tune changes: the takes, the patches and the project.
 */
function useFineTuneChange<Input, Answer>(
  imageId: string,
  request: (input: Input) => { path: string; method: string; body?: unknown },
  used = false,
  /** Told the request goes; answers what to tell once the studio has answered it. */
  asking?: (input: Input) => () => void,
) {
  const client = useQueryClient()
  return useStudioMutation({
    mutationFn: async (input: Input) => {
      const { path, method, body } = request(input)
      const answered = asking?.(input)
      const response = await fetchStudio(
        `/api/images/${encodeURIComponent(imageId)}/fine-tunes${path}`,
        {
          method,
          ...(body === undefined
            ? {}
            : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
        },
        {
          // Marking a take seen shows no line of its own.
          silent: path.endsWith('/seen'),
        },
      ).finally(answered)
      if (!response.ok && response.status !== 409) {
        throw new Error(`changing the fine-tunes answered ${response.status}`)
      }
      return (await response.json()) as Answer
    },
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: ['image-fine-tunes', imageId] }),
        ...(used
          ? [
              client.invalidateQueries({ queryKey: ['image-takes', imageId] }),
              client.invalidateQueries({ queryKey: ['image-patches', imageId] }),
              client.invalidateQueries({ queryKey: ['image-making'] }),
              client.invalidateQueries({ queryKey: ['project'] }),
            ]
          : []),
      ]),
  })
}

/** Asks for fine-tunes of the picture in the game: new ones, or a failed one again. */
export function useMakeFineTunes(imageId: string) {
  return useFineTuneChange<FineTuneRequest, NonNullable<FineTuneAnswer>>(imageId, (body) => ({
    path: '',
    method: 'POST',
    body,
  }))
}

/** Stops the fine-tunes that are waiting or being made. */
export function useStopFineTunes(imageId: string) {
  return useFineTuneChange<void, unknown>(imageId, () => ({ path: '/stop', method: 'POST' }))
}

/** Takes a fine-tune off the board. */
export function useDropFineTune(imageId: string) {
  return useFineTuneChange<number, NonNullable<FineTuneAnswer>>(imageId, (n) => ({
    path: `/${n}`,
    method: 'DELETE',
  }))
}

/** Records that a fine-tune has been laid over the picture once. */
export function useMarkFineTuneSeen(imageId: string) {
  return useFineTuneChange<number, NonNullable<FineTuneAnswer>>(imageId, (n) => ({
    path: `/${n}/seen`,
    method: 'POST',
  }))
}

/** Uses a fine-tune: it becomes the image's next take, chosen. */
export function useUseFineTune(imageId: string) {
  const client = useQueryClient()
  return useFineTuneChange<number, UseFineTuneAnswer>(
    imageId,
    (n) => ({ path: '/use', method: 'POST', body: { n } }),
    true,
    (n) => {
      client.setQueryData(askedKey(imageId), n)
      return () => client.setQueryData(askedKey(imageId), null)
    },
  )
}

/** Closes the line saying a fine-tune could not be put in the game. */
export function useCloseNotPut(imageId: string) {
  return useFineTuneChange<void, unknown>(imageId, () => ({ path: '/use/close', method: 'POST' }))
}

/** Where images keep their takes' queries, for the hooks every medium with takes shares. */
const imageTakeMedium: TakeMedium = {
  base: (id) => `/api/images/${encodeURIComponent(id)}`,
  takesKey: 'image-takes',
  makingKey: 'image-making',
  // The patches lie on the image's chosen take, and the fine-tunes on the picture in the game.
  alsoStale: (id) => [
    ['image-patches', id],
    ['image-fine-tunes', id],
    // A refused press may be about the picture the takes were to look like.
    ['image-make-like', id],
  ],
}

/** Asks for takes of an image (new ones, or a failed one again). */
export function useMakeImageTakes(imageId: string) {
  return useTakeAction<ImageMakeRequest, NonNullable<ImageTakesAnswer>>(
    imageTakeMedium,
    imageId,
    (a) => a.make,
  )
}

/** Makes a take the image the game uses. */
export function useChooseImageTake(imageId: string) {
  return useImageTakesChange<number | { n: number; replace: true }>(
    imageId,
    (take) => ({
      path: '/choose',
      method: 'POST',
      body: typeof take === 'number' ? { n: take } : take,
    }),
    true,
  )
}

/** Move it and Save it again: puts a chosen picture where the game wants it. */
export function usePlaceImage(imageId: string) {
  return useImageTakesChange<{ replace?: true }>(
    imageId,
    (body) => ({ path: '/place', method: 'POST', body }),
    true,
  )
}

/** Moves every chosen picture of a list of no act from its old place. */
export function useMoveImages(listId: string) {
  const client = useQueryClient()
  return useStudioMutation({
    mutationFn: async () => {
      const response = await fetchStudio(`/api/images/lists/${encodeURIComponent(listId)}/move`, {
        method: 'POST',
      })
      if (!response.ok && response.status !== 409) {
        throw new Error(`moving the pictures answered ${response.status}`)
      }
      return (await response.json()) as NonNullable<MoveAllAnswer>
    },
    onSettled: () => client.invalidateQueries({ queryKey: ['project'] }),
  })
}

/** A take picture's own size and the colour of its edges, for the copy window's preview. */
export interface TakeMeasure {
  width: number
  height: number
  edge: string
}

/** The measure of the picture of take `n` of `image`; null when the picture is gone. Asked only with an image. */
export function useTakeMeasure(image: { id: string; take: number } | null) {
  return useQuery({
    queryKey: ['image-take-measure', image?.id, image?.take],
    enabled: image !== null,
    retry: false,
    queryFn: async () => {
      const response = await fetchStudio(
        `/api/images/${encodeURIComponent(image!.id)}/takes/${image!.take}/measure`,
      )
      if (response.status === 404) return null
      if (!response.ok) throw new Error(`reading the picture answered ${response.status}`)
      return (await response.json()) as TakeMeasure
    },
  })
}

/** Copies another image's chosen picture into this image as its next take (the answer says which). */
export function useCopyImage(imageId: string) {
  const client = useQueryClient()
  return useStudioMutation({
    mutationFn: async (body: z.infer<typeof CopyImageBody>) => {
      const response = await fetchStudio(`/api/images/${encodeURIComponent(imageId)}/copy`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (!response.ok && response.status !== 409) {
        throw new Error(`copying the picture answered ${response.status}`)
      }
      return (await response.json()) as
        | { ok: true; n: number }
        | { ok: false; message: string }
        | { ok: false; file: string; problems: { message: string }[] }
    },
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: ['image-takes', imageId] }),
        client.invalidateQueries({ queryKey: ['image-making'] }),
      ]),
  })
}

/** Takes the image's chosen take back (its picture is deleted from the game). */
export function useUnchooseImageTake(imageId: string) {
  return useTakeAction<void, NonNullable<ImageTakesAnswer>>(
    imageTakeMedium,
    imageId,
    (a) => a.unchoose,
  )
}

/**
 * Accepts an image's changed words or style: its chosen take is kept and counts as made from them.
 */
export function useAcceptImageChange(imageId: string) {
  return useTakeAction<void, NonNullable<ImageTakesAnswer>>(
    imageTakeMedium,
    imageId,
    (a) => a.accept,
  )
}

/** Puts an accepted take back out of date (undoes Accept). */
export function useUnacceptImageChange(imageId: string) {
  return useImageTakesChange<void>(imageId, () => ({ path: '/unaccept', method: 'POST' }), true)
}

/** Takes a take off the image's board. */
export function useDropImageTake(imageId: string) {
  return useImageTakesChange<number>(
    imageId,
    (n) => ({ path: `/takes/${n}`, method: 'DELETE' }),
    // The patches chosen on the dropped take can no longer be brought back: the rows say so.
    true,
  )
}

/** Stops the image's takes (the one being made and those waiting). */
export function useStopImageTakes(imageId: string) {
  return useTakeAction<void, { ok: true; stopped: number } | ProjectFailure>(
    imageTakeMedium,
    imageId,
    (a) => a.stop,
  )
}

/** Records that a take has been shown on the right once. */
export function useMarkImageTakeSeen(imageId: string) {
  return useImageTakesChange<number>(
    imageId,
    (n) => ({ path: `/takes/${n}/seen`, method: 'POST' }),
    false,
  )
}

/** Keeps a take's worn edges (`kept`) or cuts them off again; the game's version is made again. */
export function useSetImageEdges(imageId: string) {
  return useImageTakesChange<{ n: number; kept: boolean }>(
    imageId,
    ({ n, kept }) => ({ path: `/takes/${n}/edges`, method: 'PUT', body: { kept } }),
    true,
    edgesKey(imageId),
  )
}

const edgesKey = (imageId: string) => ['image-edges', imageId]

/**
 * What became of the last press of each take's edges button, whichever part of the page pressed it
 * and whether or not that part is still there: on its way, or what the server answered.
 */
export function useImageEdgesPresses(imageId: string) {
  const presses = useMutationState({
    filters: { mutationKey: edgesKey(imageId) },
    select: (mutation) => ({
      n: (mutation.state.variables as { n: number } | undefined)?.n,
      pending: mutation.state.status === 'pending',
      answer: mutation.state.data as ImageTakesAnswer | undefined,
      error: mutation.state.error,
    }),
  })
  return (n: number) => presses.findLast((press) => press.n === n)
}

/** Says the marks of the check are not a problem for a take (`waved`), or takes that back. */
export function useWaveImageTake(imageId: string) {
  return useImageTakesChange<{ n: number; waved: boolean }>(
    imageId,
    ({ n, waved }) => ({ path: `/takes/${n}/wave`, method: waved ? 'POST' : 'DELETE' }),
    false,
  )
}

/** Checks a take again after its check failed. */
export function useCheckImageTakeAgain(imageId: string) {
  return useImageTakesChange<number>(
    imageId,
    (n) => ({ path: `/takes/${n}/check`, method: 'POST' }),
    false,
  )
}

/** What the project's motion renderer is on this page: not named, loading, loaded or failed. */
export type MotionState =
  | { status: 'loading' }
  | { status: 'none' }
  | { status: 'failed'; file: string | null; message: string }
  | { status: 'ready'; module: MotionModule }

/**
 * Loads the project's motion renderer, asked afresh whenever `enabled` turns true and by `retry`,
 * so an edit of the game's renderer shows on the next look. Nothing is kept once the page is left.
 */
export function useMotionRenderer(enabled: boolean): { state: MotionState; retry: () => void } {
  const query = useQuery({
    queryKey: ['motion-renderer'],
    enabled,
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: async (): Promise<MotionState> => {
      const answer = await getJson<MotionRendererAnswer>('/api/images/motion')
      if (!answer.named) return { status: 'none' }
      if (!answer.ok) return { status: 'failed', file: answer.file, message: answer.message }
      const loaded = await loadMotionModule(answer.code)
      return 'error' in loaded
        ? { status: 'failed', file: null, message: loaded.error }
        : { status: 'ready', module: loaded }
    },
  })
  const state: MotionState = query.isFetching
    ? { status: 'loading' }
    : query.isError
      ? {
          status: 'failed',
          file: (query.error instanceof ReadFailed && query.error.file) || null,
          message: query.error.message,
        }
      : (query.data ?? { status: 'loading' })
  return { state, retry: () => void query.refetch() }
}

/** Refreshing a list of no act with the project's `refresh.shared`: see `useRefreshRun`. */
export function useRefreshImageList(listId: string) {
  return useRefreshRun<NonNullable<RefreshImagesResult>>(
    ['refresh-image-list', listId],
    `/api/images/lists/${encodeURIComponent(listId)}/refresh`,
    (client) => client.invalidateQueries({ queryKey: ['project'] }),
  )
}
