import { acceptNote, MakeFineTunesBody, UseFineTuneBody } from '../../core/imageFineTunes'
import { PatchLikeBody } from '../../core/imagePatchLike'
import {
  ChoosePatchTakeBody,
  KeepPatchesBody,
  MakePatchTakesBody,
  RemakePatchesBody,
} from '../../core/imagePatches'
import { CopyImageBody, fitOfBody } from '../../core/imageCopy'
import {
  ChooseImageTakeBody,
  PlaceImageBody,
  MakeImageTakesBody,
  SetEdgesBody,
} from '../../core/imageTakes'
import {
  resolveImageCompare,
  resolveImagePatchCompare,
  setImageActStyle,
  setImageActStylePick,
  setImageAreaBox,
  setImageEffects,
  setImageZoom,
  setImagePatchLike,
  setImagePatchWords,
  setImageWords,
  setStyleField,
} from '../../services/imageEdits'
import { ActStyleBody, CompareBody, LayOnBody, StyleFieldBody, WordsBody } from '../../core/images'
import { readActImages } from '../../services/imageActs'
import { takeFigures } from '../../services/takeTimes'
import { readMotionRenderer } from '../../services/motionRenderer'
import { refreshImageList } from '../../services/refresh'
import type { RouteContext } from '../context'
import { makeAllRoutes } from '../makeAllRoutes'
import { takeListRoutes } from '../takeRoutes'
import {
  AreaBoxBody,
  EffectsBody,
  ZoomBody,
  badBody,
  imageAnswer,
  fileRoute,
  notFound,
  type RouteRequest,
} from '../shared'

/** The images routes. */
export function imagesRoutes(c: RouteContext) {
  const {
    fromOwnPage,
    guard,
    imageFineTunes,
    imageGenerator,
    imagePatches,
    imageTakes,
    projectFile,
  } = c
  /** The refusal while fine-tune `n` is being put in on the image. */
  const waits = async (id: string, n: number) => {
    const message = await imageFineTunes.refusal(projectFile, id, n)
    return { ok: false as const, message, problems: [{ path: '', message }] }
  }
  /** Why a change to the image waits; null at once when nothing is being put in, so it starts without a wait. */
  const imageWaits = (id: string) => {
    const n = imageFineTunes.putting(projectFile, id)
    return n === null ? null : waits(id, n)
  }
  /**
   * Refuses a change to an image while a fine-tune is being put in the game: what it made would be
   * lost, or left behind on the earlier picture. The page greys the control; this holds for another
   * window and for an agent too.
   */
  const unlessPut =
    <R extends RouteRequest>(handle: (request: R) => Promise<Response>) =>
    async (request: R) => {
      const wait = imageWaits(request.params.id!)
      return wait ? Response.json(await wait, { status: 409 }) : handle(request)
    }
  /** The takes' changes that go by id alone, refused the same way. */
  const guardedTakes: typeof imageTakes = {
    ...imageTakes,
    make: async (file, id, request) => imageWaits(id) ?? imageTakes.make(file, id, request),
    unchoose: async (file, id) => imageWaits(id) ?? imageTakes.unchoose(file, id),
    accept: async (file, id) => imageWaits(id) ?? imageTakes.accept(file, id),
  }
  return {
    '/api/images/lists/:id/refresh': {
      POST: fromOwnPage(async (request) => {
        const result = await refreshImageList(projectFile, request.params.id)
        if (!result) return notFound()
        return Response.json(result, { status: result.ok ? 200 : 409 })
      }),
    },
    '/api/images/lists/:id/move': {
      POST: fromOwnPage(async (request) => {
        // It would move the picture being put in, too.
        const going = imageFineTunes.puttingAny(projectFile)
        if (going) return Response.json(await waits(going.id, going.n), { status: 409 })
        return imageAnswer(await imageTakes.moveAll(projectFile, request.params.id))
      }),
    },
    '/api/images/:id/place': {
      POST: fromOwnPage(
        unlessPut(async (request) => {
          const body = PlaceImageBody.safeParse(await request.json().catch(() => null))
          if (!body.success) return badBody(PlaceImageBody, body.error)
          const { id } = request.params
          return imageAnswer(await imageTakes.place(projectFile, id, body.data.replace))
        }),
      ),
    },
    '/api/images/:id/in-the-way': {
      GET: fileRoute(guard, async (request) =>
        imageTakes.inTheWayFile(projectFile, request.params.id),
      ),
    },
    '/api/images/:id': {
      PATCH: fromOwnPage(async (request) => {
        const body = WordsBody.safeParse(await request.json().catch(() => null))
        if (!body.success) {
          return badBody(WordsBody, body.error)
        }
        return imageAnswer(await setImageWords(projectFile, request.params.id, body.data.words))
      }),
    },
    '/api/images/:id/act-style': {
      PATCH: fromOwnPage(async (request) => {
        const body = ActStyleBody.safeParse(await request.json().catch(() => null))
        if (!body.success) {
          return badBody(ActStyleBody, body.error)
        }
        return imageAnswer(
          'on' in body.data
            ? await setImageActStyle(projectFile, request.params.id, body.data.on)
            : await setImageActStylePick(projectFile, request.params.id, body.data.from),
        )
      }),
    },
    '/api/images/:id/compare': {
      POST: fromOwnPage(async (request) => {
        const body = CompareBody.safeParse(await request.json().catch(() => null))
        if (!body.success) {
          return badBody(CompareBody, body.error)
        }
        return imageAnswer(
          await resolveImageCompare(projectFile, request.params.id, body.data.choice),
        )
      }),
    },
    '/api/images/:id/game-patches/:patch': {
      PATCH: fromOwnPage(async (request) => {
        const body = WordsBody.safeParse(await request.json().catch(() => null))
        if (!body.success) {
          return badBody(WordsBody, body.error)
        }
        const { id, patch } = request.params
        return imageAnswer(await setImagePatchWords(projectFile, id, patch, body.data.words))
      }),
    },
    '/api/images/:id/game-patches/:patch/like': {
      PATCH: fromOwnPage(async (request) => {
        const body = PatchLikeBody.safeParse(await request.json().catch(() => null))
        if (!body.success) {
          return badBody(PatchLikeBody, body.error)
        }
        const { id, patch } = request.params
        return imageAnswer(await setImagePatchLike(projectFile, id, patch, body.data.image))
      }),
    },
    '/api/images/:id/areas/:area': {
      PUT: fromOwnPage(
        unlessPut(async (request) => {
          const body = AreaBoxBody.safeParse(await request.json().catch(() => null))
          if (!body.success) {
            return badBody(AreaBoxBody, body.error)
          }
          const { id, area } = request.params
          const { box, ...on } = body.data
          return imageAnswer(await setImageAreaBox(projectFile, id, area, box, on))
        }),
      ),
    },
    '/api/images/:id/effects': {
      PUT: fromOwnPage(
        unlessPut(async (request) => {
          const body = EffectsBody.safeParse(await request.json().catch(() => null))
          if (!body.success) {
            return badBody(EffectsBody, body.error)
          }
          return imageAnswer(
            await setImageEffects(projectFile, request.params.id, body.data.effects),
          )
        }),
      ),
    },
    '/api/images/:id/zoom': {
      PUT: fromOwnPage(
        unlessPut(async (request) => {
          const body = ZoomBody.safeParse(await request.json().catch(() => null))
          if (!body.success) {
            return badBody(ZoomBody, body.error)
          }
          return imageAnswer(await setImageZoom(projectFile, request.params.id, body.data.zoom))
        }),
      ),
    },
    '/api/images/:id/game-patches/:patch/compare': {
      POST: fromOwnPage(async (request) => {
        const body = CompareBody.safeParse(await request.json().catch(() => null))
        if (!body.success) {
          return badBody(CompareBody, body.error)
        }
        const { id, patch } = request.params
        return imageAnswer(await resolveImagePatchCompare(projectFile, id, patch, body.data.choice))
      }),
    },
    '/api/images/motion': {
      GET: guard(async () => Response.json(await readMotionRenderer(projectFile))),
    },
    '/api/image-acts/:id': {
      // What an agent reads to see which images of an act are finished and what each still lacks.
      GET: guard(async (request) => {
        const report = await readActImages(projectFile, request.params.id)
        return report ? Response.json(report) : notFound()
      }),
    },
    '/api/images/making': {
      GET: guard(async () => Response.json(await imageTakes.making(projectFile))),
    },
    '/api/images/take-times': {
      GET: guard(async () =>
        Response.json(await takeFigures(projectFile, imageGenerator.startingSeconds)),
      ),
    },
    '/api/images/notices': {
      GET: guard(async () => {
        const notices = await imageTakes.notices(projectFile)
        return notices ? Response.json(notices) : notFound()
      }),
    },
    '/api/images/model-state': {
      GET: guard(async () => Response.json(await imageTakes.modelState(projectFile))),
    },
    ...makeAllRoutes(c, {
      base: '/api/image-acts/:id',
      stop: 'stop',
      stopRefuses: true,
      service: {
        makeAll: (file, request) => imageTakes.makeAll(file, request.params.id),
        batch: (file, request) => imageTakes.batch(file, request.params.id),
        closeBatch: (file, request) => imageTakes.closeBatch(file, request.params.id),
        stopAll: (file, request) => imageTakes.stopAll(file, request.params.id),
      },
    }),
    '/api/images/bring-all': {
      GET: guard(async () => Response.json(imageTakes.lookRun(projectFile))),
      POST: fromOwnPage(async () => {
        // It would change the image being put in, too.
        const going = imageFineTunes.puttingAny(projectFile)
        if (going) return Response.json(await waits(going.id, going.n), { status: 409 })
        return imageAnswer(await imageTakes.bringAll(projectFile))
      }),
    },
    '/api/images/lettering': {
      POST: fromOwnPage(async (request) => {
        const body = LayOnBody.safeParse(await request.json().catch(() => null))
        if (!body.success) return badBody(LayOnBody, body.error)
        // It would change the image being put in, too.
        const going = imageFineTunes.puttingAny(projectFile)
        if (going) return Response.json(await waits(going.id, going.n), { status: 409 })
        return imageAnswer(await imageTakes.layOn(projectFile, body.data))
      }),
    },
    '/api/images/:id/patches': {
      GET: guard(async (request) => {
        const view = await imagePatches.view(
          projectFile,
          request.params.id,
          new URL(request.url).searchParams.has('fresh'),
        )
        return view ? Response.json(view) : notFound()
      }),
    },
    '/api/images/:id/patches/remake': {
      POST: fromOwnPage(
        unlessPut(async (request) => {
          const body = RemakePatchesBody.safeParse(await request.json().catch(() => null))
          if (!body.success) {
            return badBody(RemakePatchesBody, body.error)
          }
          return imageAnswer(await imagePatches.remake(projectFile, request.params.id, body.data))
        }),
      ),
    },
    '/api/images/:id/patches/remake/stop': {
      POST: fromOwnPage(async (request) => {
        const result = await imagePatches.stopRemake(projectFile, request.params.id)
        return result ? Response.json(result) : notFound()
      }),
    },
    '/api/images/:id/patches/remake/close': {
      POST: fromOwnPage(async (request) =>
        Response.json(await imagePatches.closeRemake(projectFile, request.params.id)),
      ),
    },
    '/api/images/:id/patches/keep': {
      POST: fromOwnPage(
        unlessPut(async (request) => {
          const body = KeepPatchesBody.safeParse(await request.json().catch(() => null))
          if (!body.success) return badBody(KeepPatchesBody, body.error)
          return imageAnswer(
            await imagePatches.keep(projectFile, request.params.id, body.data.patches),
          )
        }),
      ),
    },
    '/api/images/:id/patches/:patch/takes': {
      POST: fromOwnPage(
        unlessPut(async (request) => {
          const body = MakePatchTakesBody.safeParse(await request.json().catch(() => null))
          if (!body.success) {
            return badBody(MakePatchTakesBody, body.error)
          }
          const { id, patch } = request.params
          return imageAnswer(await imagePatches.make(projectFile, id, patch, body.data))
        }),
      ),
    },
    '/api/images/:id/patches/:patch/takes/:n': {
      GET: fileRoute(guard, async (request) => {
        const { id, patch, n } = request.params
        return imagePatches.takeFile(projectFile, id, patch, n)
      }),
      DELETE: fromOwnPage(
        unlessPut(async (request) => {
          const { id, patch, n } = request.params
          return imageAnswer(await imagePatches.drop(projectFile, id, patch, Number(n)))
        }),
      ),
    },
    '/api/images/:id/patches/:patch/takes/:n/game': {
      GET: fileRoute(guard, async (request) => {
        const { id, patch, n } = request.params
        return imagePatches.gameFile(projectFile, id, patch, n)
      }),
    },
    '/api/images/:id/patches/:patch/takes/:n/seen': {
      POST: fromOwnPage(async (request) => {
        const { id, patch, n } = request.params
        return imageAnswer(await imagePatches.markSeen(projectFile, id, patch, Number(n)))
      }),
    },
    '/api/images/:id/patches/:patch/choose': {
      POST: fromOwnPage(
        unlessPut(async (request) => {
          const body = ChoosePatchTakeBody.safeParse(await request.json().catch(() => null))
          if (!body.success) return badBody(ChoosePatchTakeBody, body.error)
          const { id, patch } = request.params
          return imageAnswer(await imagePatches.choose(projectFile, id, patch, body.data.n))
        }),
      ),
    },
    '/api/images/:id/patches/:patch/unchoose': {
      POST: fromOwnPage(
        unlessPut(async (request) => {
          const { id, patch } = request.params
          return imageAnswer(await imagePatches.unchoose(projectFile, id, patch))
        }),
      ),
    },
    '/api/images/:id/patches/:patch/stop': {
      POST: fromOwnPage(async (request) => {
        const { id, patch } = request.params
        const result = await imagePatches.stop(projectFile, id, patch)
        return result ? Response.json(result) : notFound()
      }),
    },
    '/api/images/:id/fine-tunes': {
      GET: guard(async (request) => {
        const view = await imageFineTunes.view(projectFile, request.params.id)
        return view ? Response.json(view) : notFound()
      }),
      POST: fromOwnPage(
        unlessPut(async (request) => {
          const body = MakeFineTunesBody.safeParse(await request.json().catch(() => null))
          if (!body.success) {
            return badBody(MakeFineTunesBody, body.error)
          }
          return imageAnswer(await imageFineTunes.make(projectFile, request.params.id, body.data))
        }),
      ),
    },
    '/api/images/:id/takes/like': {
      GET: guard(async (request) => {
        const query = new URL(request.url).searchParams
        const image = query.get('image')
        if (!image) return Response.json({ error: 'Say which image.' }, { status: 400 })
        const like = await imageTakes.likeNow(projectFile, request.params.id, {
          image,
          title: query.get('title') || image,
        })
        return like ? Response.json(like) : notFound()
      }),
    },
    '/api/images/:id/fine-tunes/like': {
      GET: guard(async (request) => {
        const query = new URL(request.url).searchParams
        const image = query.get('image')
        if (!image) return Response.json({ error: 'Say which image.' }, { status: 400 })
        const like = await imageFineTunes.likeNow(projectFile, request.params.id, {
          image,
          title: query.get('title') || image,
        })
        return like ? Response.json(like) : notFound()
      }),
    },
    '/api/images/:id/fine-tunes/base': {
      GET: guard(async (request) => {
        const png = await imageFineTunes.base(projectFile, request.params.id)
        return png
          ? new Response(Buffer.from(png), { headers: { 'content-type': 'image/png' } })
          : notFound()
      }),
    },
    '/api/images/:id/fine-tunes/stop': {
      POST: fromOwnPage(async (request) => {
        const result = await imageFineTunes.stop(projectFile, request.params.id)
        return result ? Response.json(result) : notFound()
      }),
    },
    '/api/images/:id/fine-tunes/use': {
      POST: fromOwnPage(
        unlessPut(async (request) => {
          const body = UseFineTuneBody.safeParse(await request.json().catch(() => null))
          if (!body.success) {
            return badBody(UseFineTuneBody, body.error)
          }
          const result = await imageFineTunes.use(projectFile, request.params.id, body.data.n, {
            accept: body.data.accept ?? true,
          })
          if (!result) return notFound()
          // An agent reads the sentence; the page words its own line from the fields.
          const note = 'take' in result ? acceptNote(result) : null
          return Response.json(note === null ? result : { ...result, note }, {
            status: result.ok ? 200 : 409,
          })
        }),
      ),
    },
    '/api/images/:id/fine-tunes/use/close': {
      POST: fromOwnPage(async (request) => {
        imageFineTunes.closeNotPut(projectFile, request.params.id)
        return Response.json({ ok: true })
      }),
    },
    '/api/images/:id/fine-tunes/:n': {
      GET: fileRoute(guard, async (request) => {
        const { id, n } = request.params
        return imageFineTunes.file(projectFile, id, n)
      }),
      DELETE: fromOwnPage(
        unlessPut(async (request) => {
          const { id, n } = request.params
          return imageAnswer(await imageFineTunes.drop(projectFile, id, Number(n)))
        }),
      ),
    },
    '/api/images/:id/fine-tunes/:n/seen': {
      POST: fromOwnPage(async (request) => {
        const { id, n } = request.params
        return imageAnswer(await imageFineTunes.markSeen(projectFile, id, Number(n)))
      }),
    },
    ...takeListRoutes(c, {
      base: '/api/images',
      service: guardedTakes,
      bodies: { make: MakeImageTakesBody },
    }),
    '/api/images/:id/takes/:n': {
      GET: fileRoute(guard, async (request) => {
        return imageTakes.takeFile(projectFile, request.params.id, request.params.n)
      }),
      DELETE: fromOwnPage(
        unlessPut(async (request) =>
          imageAnswer(
            await imageTakes.drop(projectFile, request.params.id, Number(request.params.n)),
          ),
        ),
      ),
    },
    '/api/images/:id/takes/:n/measure': {
      GET: guard(async (request) => {
        const { id, n } = request.params
        const measured = await imageTakes.measureTake(projectFile, id, n)
        return measured ? Response.json(measured) : notFound()
      }),
    },
    '/api/images/:id/takes/:n/game': {
      GET: fileRoute(guard, async (request) => {
        return imageTakes.gameFile(projectFile, request.params.id, request.params.n)
      }),
    },
    '/api/images/:id/takes/:n/seen': {
      POST: fromOwnPage(async (request) =>
        imageAnswer(
          await imageTakes.markSeen(projectFile, request.params.id, Number(request.params.n)),
        ),
      ),
    },
    '/api/images/:id/takes/:n/edges': {
      PUT: fromOwnPage(async (request) => {
        const body = SetEdgesBody.safeParse(await request.json().catch(() => null))
        if (!body.success) return badBody(SetEdgesBody, body.error)
        return imageAnswer(
          await imageTakes.setEdges(
            projectFile,
            request.params.id,
            Number(request.params.n),
            body.data.kept,
          ),
        )
      }),
    },
    '/api/images/:id/takes/:n/wave': {
      POST: fromOwnPage(async (request) =>
        imageAnswer(
          await imageTakes.wave(projectFile, request.params.id, Number(request.params.n), true),
        ),
      ),
      DELETE: fromOwnPage(async (request) =>
        imageAnswer(
          await imageTakes.wave(projectFile, request.params.id, Number(request.params.n), false),
        ),
      ),
    },
    '/api/images/:id/takes/:n/check': {
      POST: fromOwnPage(async (request) =>
        imageAnswer(
          await imageTakes.checkAgain(projectFile, request.params.id, Number(request.params.n)),
        ),
      ),
    },
    '/api/images/:id/choose': {
      POST: fromOwnPage(
        unlessPut(async (request) => {
          const body = ChooseImageTakeBody.safeParse(await request.json().catch(() => null))
          if (!body.success) return badBody(ChooseImageTakeBody, body.error)
          const { id } = request.params
          const result = await imageTakes.choose(projectFile, id, body.data.n, body.data.replace)
          if (!result?.ok) return imageAnswer(result)
          // For an agent: what the take in the game is behind by, after any accept that came with it.
          // Left out, rather than empty, when the image cannot be read again.
          const behind = await imageTakes.behind(projectFile, id)
          return Response.json({ ...result, ...(behind && { behind }) })
        }),
      ),
    },
    '/api/images/:id/unaccept': {
      POST: fromOwnPage(
        unlessPut(async (request) =>
          imageAnswer(await imageTakes.unaccept(projectFile, request.params.id)),
        ),
      ),
    },
    '/api/images/:id/copy': {
      POST: fromOwnPage(
        unlessPut(async (request) => {
          const body = CopyImageBody.safeParse(await request.json().catch(() => null))
          if (!body.success) return badBody(CopyImageBody, body.error)
          return imageAnswer(
            await imageTakes.copyFrom(
              projectFile,
              request.params.id,
              body.data.from,
              fitOfBody(body.data),
            ),
          )
        }),
      ),
    },
    '/api/images/:id/current': {
      GET: fileRoute(guard, async (request) => {
        return imageTakes.currentFile(projectFile, request.params.id)
      }),
    },
    '/api/image-style': {
      PATCH: fromOwnPage(async (request) => {
        const body = StyleFieldBody.safeParse(await request.json().catch(() => null))
        if (!body.success) {
          return badBody(StyleFieldBody, body.error)
        }
        const [field, text] = Object.entries(body.data)[0] as ['look' | 'keepOut', string | null]
        return imageAnswer(await setStyleField(projectFile, field, text))
      }),
    },
  }
}
