import type { MusicMeter } from './musicMeter'

/**
 * A stand-in meter for tests and for working on the studio's own pages
 * (`CONTENT_STUDIO_FAKE_MUSIC=1`): it reads the take's path, not its sound. "slow" is 100 bpm in F
 * major, "voice" has a voice, "fail" fails, anything else is 85 bpm in D major.
 */
export function createFakeMeter(delayMs = 0): MusicMeter {
  return {
    ready: () => ({ ok: true }),
    async analyse(path) {
      if (delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs))
      if (/fail/.test(path)) throw new Error('the measuring tool stopped with exit code 1')
      const slow = /slow/.test(path)
      return { bpm: slow ? 100 : 85, key: slow ? 'F major' : 'D major', voice: /voice/.test(path) }
    },
  }
}
