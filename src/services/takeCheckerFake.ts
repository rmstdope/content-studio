import type { Finding } from '../core/takeChecks'
import type { TakeChecker } from './takeChecker'

/**
 * A stand-in checker for tests and for working on the studio's own pages
 * (`CONTENT_STUDIO_FAKE_IMAGES=1`): it reads the words, not the picture. "lettering", "frame" and
 * "fold" in the words find those; "missing: a, b" finds a and b missing; "fail" fails.
 */
export function createFakeChecker(delayMs = 0): TakeChecker {
  return {
    ready: () => ({ ok: true }),
    async check(_png, words) {
      if (delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs))
      if (/\bfail\b/i.test(words)) throw new Error('the checking model stopped with exit code 1')
      const missing = /missing:\s*([^.;\n]+)/i.exec(words)?.[1]
      const things = missing
        ?.split(',')
        .map((m) => m.trim())
        .filter(Boolean)
      const lettering = /lettering/i.test(words)
      return {
        ...(lettering ? { lettering: 'THE INN' } : {}),
        ...(/\bframe\b/i.test(words) ? { frame: true as const } : {}),
        ...(/\bfold\b/i.test(words) ? { fold: true as const } : {}),
        ...(things?.length ? { missing: things } : {}),
      } satisfies Finding
    },
  }
}
