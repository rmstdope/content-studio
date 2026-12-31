import { createMeshJobs, type MeshJobs } from './meshJob'
import type { EffectGenerator } from './effects'
import type { ImageGenerator } from './images'
import type { MusicGenerator } from './music'
import type { Upscaler } from './upscaler'

/** What a generator a studio was not given says. */
const NONE = 'This studio was started with no generator.'

/** No music generator: nothing is ready or downloaded, and no take is made. */
export function noMusic(): MusicGenerator {
  return {
    ready: () => ({ ok: false, message: NONE, fix: NONE }),
    installed: () => false,
    generate: () => Promise.reject(new Error(NONE)),
    close: () => {},
  }
}

/** No effects generator, like `noMusic`. */
export function noEffects(): EffectGenerator {
  return {
    download: () => 'absent',
    ready: () => ({ ok: false, message: NONE }),
    generate: () => Promise.reject(new Error(NONE)),
    close: () => {},
  }
}

/** No image generator, like `noMusic`. */
export function noImages(): ImageGenerator {
  return {
    ready: () => ({ ok: false, reason: 'mflux', message: NONE, fix: NONE }),
    installed: () => false,
    generate: () => Promise.reject(new Error(NONE)),
  }
}

/** No upscaler: no picture is upscaled. */
export function noUpscaler(): Upscaler {
  return { upscale: () => Promise.reject(new Error(NONE)) }
}

/** No mesh jobs: every step fails, saying so. */
export function noMeshes(): MeshJobs {
  return createMeshJobs({
    free: () => {},
    runStep: async () => ({ status: 1, said: 'This studio has no mesh pipeline.' }),
  })
}
