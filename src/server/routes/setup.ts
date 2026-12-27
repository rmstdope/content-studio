import { dirname } from 'node:path'
import { gitChanges } from '../../services/git'
import {
  setElevenModel,
  setEffectModel,
  setImageModel,
  setStageModel,
  switchRetiredModels,
} from '../../services/models'
import { modelsView } from '../../services/modelsView'
import { MODEL_BODIES } from '../../core/modelBodies'
import { settingsView } from '../../services/settingsView'
import { saveSetting, settingEffect } from '../../services/settingsEdit'
import { setFishTier } from '../../services/fishTier'
import { setTakeFade } from '../../services/takeFade'
import { checkSetup } from '../../services/setup'
import { openingEvents, readFailure } from '../../services/opening'
import { loadProject } from '../../services/workspace'
import type { RouteContext } from '../context'
import { FishTierBody, ModelsBody, SettingBody, TakeFadeBody, badBody, notFound } from '../shared'

/** What `text` holds as JSON; undefined when it is none. */
function jsonOf(text: string | null): unknown {
  try {
    return JSON.parse(text ?? '') as unknown
  } catch {
    return undefined
  }
}

/** The project's opening as it goes, one JSON event to a line (`OpeningEvent`). */
function openingResponse(projectFile: string, upscalerDir?: string): Response {
  const encoder = new TextEncoder()
  // The page went away: what is still read has nowhere to go.
  let gone = false
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      // Not awaited: the answer starts at once and the lines follow as they are read.
      void openingEvents(
        projectFile,
        (event) => {
          if (!gone) controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`))
        },
        upscalerDir,
      ).then(
        () => gone || controller.close(),
        (error) => {
          console.error(error)
          if (!gone) controller.error(error)
        },
      )
    },
    cancel() {
      gone = true
    },
  })
  return new Response(body, { headers: { 'content-type': 'application/x-ndjson' } })
}

/** The setup routes. */
export function setupRoutes(c: RouteContext) {
  const {
    busyNow,
    computer,
    creditOf,
    effectGenerator,
    effectHealth,
    elevenAccountOf,
    fromOwnPage,
    guard,
    imageGenerator,
    imageHealth,
    jobs,
    musicGenerator,
    projectFile,
    putStageModel,
    takeChecker,
    musicMeter,
    effectMatcher,
    folders,
  } = c
  return {
    '/api/project': {
      // A folder that cannot be read is said by name, for the open page to show.
      GET: guard(async () => {
        try {
          return Response.json(await loadProject(projectFile, folders.upscaler))
        } catch (error) {
          console.error(error)
          return Response.json({ error: readFailure(error, dirname(projectFile)) }, { status: 500 })
        }
      }),
    },
    '/api/project/opening': {
      GET: guard(() => openingResponse(projectFile, folders.upscaler)),
    },
    '/api/jobs/:id': {
      GET: guard((request) => {
        const job = jobs.get(request.params.id)
        return job ? Response.json(job) : notFound()
      }),
      DELETE: fromOwnPage(async (request) => {
        const job = jobs.cancel(request.params.id)
        return job ? Response.json(job) : notFound()
      }),
    },
    '/api/setup': {
      GET: guard(async () =>
        Response.json(
          await checkSetup(
            projectFile,
            creditOf,
            computer?.machine,
            computer?.environment,
            folders,
            elevenAccountOf,
            imageGenerator,
            imageHealth,
            effectHealth,
            effectGenerator,
            () => takeChecker?.ready().ok ?? true,
            () => musicMeter?.ready().ok ?? true,
            () => effectMatcher?.downloaded() ?? true,
          ),
        ),
      ),
    },
    '/api/settings': {
      GET: guard(async () => Response.json(await settingsView(projectFile))),
      PUT: fromOwnPage(async (request) => {
        const body = SettingBody.safeParse(await request.json().catch(() => null))
        if (!body.success) {
          return badBody(SettingBody, body.error)
        }
        const { key, value, was } = body.data
        const result = await saveSetting(projectFile, key, value, was)
        return Response.json(result, { status: result.ok ? 200 : 409 })
      }),
    },
    '/api/settings/effect': {
      // A refusal is an answer: the row shows why instead of what the value affects.
      GET: guard(async (request) => {
        const query = new URL(request.url).searchParams
        const key = query.get('key')
        const value = jsonOf(query.get('value'))
        if (!key || value === undefined) {
          return Response.json({ error: 'expected ?key=&value=<JSON>' }, { status: 400 })
        }
        const result = await settingEffect(projectFile, key, value)
        return Response.json(result, { status: result.ok ? 200 : 409 })
      }),
    },
    '/api/changes': {
      GET: guard(async () => Response.json(await gitChanges(projectFile))),
    },
    '/api/fish-tier': {
      PATCH: fromOwnPage(async (request) => {
        const body = FishTierBody.safeParse(await request.json().catch(() => null))
        if (!body.success) {
          return badBody(FishTierBody, body.error)
        }
        const result = await setFishTier(projectFile, body.data.tier)
        return Response.json(result, { status: result.ok ? 200 : 409 })
      }),
    },
    '/api/take-fade': {
      PATCH: fromOwnPage(async (request) => {
        const body = TakeFadeBody.safeParse(await request.json().catch(() => null))
        if (!body.success) {
          return badBody(TakeFadeBody, body.error)
        }
        const result = await setTakeFade(projectFile, body.data.seconds)
        return Response.json(result, { status: result.ok ? 200 : 409 })
      }),
    },
    '/api/models': {
      GET: guard(async () => {
        const view = await modelsView(
          projectFile,
          musicGenerator.installed,
          imageGenerator,
          imageHealth,
          effectGenerator,
          effectHealth,
        )
        return Response.json(view.ok ? { ...view, busy: await busyNow() } : view)
      }),
      PATCH: fromOwnPage(async (request) => {
        const body = ModelsBody.safeParse(await request.json().catch(() => null))
        if (!body.success) {
          return badBody(ModelsBody, body.error)
        }
        const result = await switchRetiredModels(projectFile, body.data.takes)
        return Response.json(result, { status: result.ok ? 200 : 409 })
      }),
    },
    '/api/image-model': {
      PUT: fromOwnPage(async (request) => {
        const body = MODEL_BODIES.images.safeParse(await request.json().catch(() => null))
        if (!body.success) {
          return badBody(MODEL_BODIES.images, body.error)
        }
        const result = await setImageModel(projectFile, body.data.model, body.data.was)
        return Response.json(result, { status: result.ok ? 200 : 409 })
      }),
    },
    '/api/effect-model': {
      PUT: fromOwnPage(async (request) => {
        const body = MODEL_BODIES.effects.safeParse(await request.json().catch(() => null))
        if (!body.success) {
          return badBody(MODEL_BODIES.effects, body.error)
        }
        const result = await setEffectModel(projectFile, body.data.model, body.data.was)
        return Response.json(result, { status: result.ok ? 200 : 409 })
      }),
    },
    '/api/models/:stage': {
      PUT: fromOwnPage((request) =>
        putStageModel(request, request.params.stage, 'narration.models', 'fish', setStageModel),
      ),
    },
    '/api/models/elevenlabs/:stage': {
      PUT: fromOwnPage((request) =>
        putStageModel(
          request,
          request.params.stage,
          'narration.models.elevenlabs',
          'elevenlabs',
          setElevenModel,
        ),
      ),
    },
    // The plan's account and what running recordings and auditions hold of it, for the board.
  }
}
