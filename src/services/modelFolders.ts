import { join } from 'node:path'
import { hubDirOf } from './hubCache'

/** Where the local models' weights are looked for. A folder left out holds none. */
export interface ModelFolders {
  /** The Hugging Face downloads: the image, effects, checking, measuring and matching models. */
  hub?: string
  /** Stable Audio's models. */
  stableAudio?: string
  /** ACE-Step's models. */
  aceStep?: string
  /** The upscaler's weights. */
  upscaler?: string
}

/** This computer's model folders, which only the studio's production start names (`localWorkers`). */
export function thisComputersFolders(
  env: Record<string, string | undefined>,
  home: string,
): Required<ModelFolders> {
  return {
    hub: hubDirOf(env, home),
    stableAudio: join(home, '.cache', 'stable-audio'),
    aceStep: env.ACESTEP_CHECKPOINTS ?? join(home, '.cache', 'ace-step', 'checkpoints'),
    upscaler: join(home, '.cache', 'realesrgan'),
  }
}
