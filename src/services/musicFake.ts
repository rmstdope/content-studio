import { writeWav } from '../core/wav'
import type { MusicGenerator } from './music'

/**
 * A stand-in generator for working on the studio's own pages (`CONTENT_STUDIO_FAKE_MUSIC=1`): a
 * tone as long as asked after a few seconds, a failure for a brief that says "fail", and not
 * ready for one that says "unready". Like the real ones it loads a model first (on its first take,
 * for another model and after `close`), taking twice as long as a take. It makes no music.
 */
export function createFakeMusic(delayMs = 4000): MusicGenerator {
  const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
  let loaded: string | null = null
  return {
    ready: () => ({ ok: true }),
    installed: () => true,
    async generate(request, _signal, onLoading) {
      if (loaded !== request.model) {
        onLoading?.(true)
        await wait(delayMs * 2)
        loaded = request.model
        onLoading?.(false)
      }
      await wait(delayMs)
      if (request.brief.includes('fail')) throw new Error('The music generator: out of memory')
      const rate = 8000
      const samples = new Int16Array(Math.round(request.seconds * rate))
      samples.forEach((_, i) => {
        const swell = 0.4 + 0.6 * Math.abs(Math.sin(i / rate / 3))
        samples[i] = Math.round(
          6000 * swell * Math.sin((i / rate) * 2 * Math.PI * (220 + (request.seed % 5) * 55)),
        )
      })
      const format = { channels: 1, sampleRate: rate, bitsPerSample: 16 }
      return { wav: writeWav({ format, data: new Uint8Array(samples.buffer) }), seed: request.seed }
    },
    close() {
      loaded = null
    },
  }
}
