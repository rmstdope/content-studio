import type { EffectMatcher } from './effectMatcher'

/**
 * A stand-in matcher for tests and for working on the studio's own pages
 * (`CONTENT_STUDIO_FAKE_EFFECTS=1`): it reads the take's path, not its sound. A path with "fail"
 * fails; "close" scores 0.45, "far" 0.05, else 0.3 ("fair") plus a little for the take's
 * number so takes differ.
 */
export function createFakeMatcher(delayMs = 0): EffectMatcher {
  return {
    ready: () => ({ ok: true }),
    downloaded: () => true,
    async score(path) {
      if (delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs))
      if (/fail/.test(path)) throw new Error('the matching model stopped with exit code 1')
      if (/close/.test(path)) return 0.45
      if (/far/.test(path)) return 0.05
      const n = Number(/\.(\d+)\.wav$/.exec(path)?.[1] ?? 0)
      return 0.3 + ((n * 37) % 20) / 200
    },
  }
}
