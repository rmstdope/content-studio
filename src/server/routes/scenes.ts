import { saveScene } from '../../services/scenes'
import { making as measuring, renderScene, startMeasure } from '../../services/sceneLoudness'
import type { RouteContext } from '../context'
import { MeasureBody, SceneBody, WITHOUT_HEADER, badBody, notFound } from '../shared'
import { errorText } from '../../core/failure'

/** Whether an error is a program that could not be started, which is no file of the game. */
function isSpawnError(error: unknown): boolean {
  return String((error as NodeJS.ErrnoException).syscall).startsWith('spawn')
}

/** The scenes routes. */
export function scenesRoutes(c: RouteContext) {
  const { fromOwnPage, guard, projectFile, sceneAudio, sceneRender } = c
  return {
    '/api/scene-loudness': {
      GET: guard(async () => Response.json(measuring(projectFile))),
    },
    '/api/scene-loudness/:part': {
      POST: fromOwnPage(async (request) => {
        const body = MeasureBody.safeParse(await request.json().catch(() => null))
        if (!body.success) {
          return badBody(MeasureBody, body.error)
        }
        const open = body.data.open ?? null
        const result = await startMeasure(projectFile, request.params.part, open, {
          audio: sceneAudio,
        })
        if (result.ok) return Response.json({ ok: true })
        if (result.kind === 'unknown') return notFound()
        return Response.json({ ok: false, message: result.message }, { status: 409 })
      }),
    },
    '/api/scenes/:part/:id/mix': {
      // One minute of the scene as saved, as a WAV (§8.11): what an agent fetches to judge a mix.
      GET: guard(async (request) => {
        const state = new URL(request.url).searchParams.get('state')
        const result = await renderScene(
          projectFile,
          request.params.part,
          request.params.id,
          state ?? undefined,
          { render: sceneRender },
        ).catch((error: unknown) => {
          // A file or folder that cannot be read is said by name, as for every read.
          if ((error as NodeJS.ErrnoException).syscall && !isSpawnError(error)) throw error
          return {
            ok: false as const,
            kind: 'failed' as const,
            message: errorText(error),
          }
        })
        if (result.ok) {
          // What the mix leaves out rides along as a header, for studio_fetch to say in words.
          const headers: Record<string, string> = { 'content-type': 'audio/wav' }
          if (result.without.length > 0) {
            headers[WITHOUT_HEADER] = encodeURIComponent(JSON.stringify(result.without))
          }
          return new Response(Buffer.from(result.wav), { headers })
        }
        if (result.kind === 'unknown') return notFound()
        return Response.json(
          { ok: false, message: result.message },
          {
            status:
              result.kind === 'state'
                ? 400
                : result.kind === 'silent' || result.kind === 'broken'
                  ? 409
                  : 500,
          },
        )
      }),
    },
    '/api/scenes/:part/:id': {
      PUT: fromOwnPage(async (request) => {
        const body = SceneBody.safeParse(await request.json().catch(() => null))
        if (!body.success) {
          return badBody(SceneBody, body.error)
        }
        const result = await saveScene(
          projectFile,
          request.params.part,
          request.params.id,
          body.data.scene,
          body.data.was,
          body.data.moved,
        )
        if (!result.ok && result.kind === 'unknown') return notFound()
        return Response.json(result, { status: result.ok ? 200 : 409 })
      }),
    },
  }
}
