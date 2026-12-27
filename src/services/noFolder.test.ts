import { describe, expect, it } from 'bun:test'
import { createWorkerMatcher } from './effectMatcher'
import { createEffectsWorker, effectDownload } from './effects'
import { hubDownload } from './hubCache'
import { createMfluxGenerator } from './images'
import { createAceStepWorker } from './music'
import { createWorkerMeter } from './musicMeter'
import { createStableAudioWorker } from './stableAudio'
import { createMlxChecker } from './takeChecker'
import { missingUpscaler } from './upscaler'

describe('a service given no model folder', () => {
  it('finds nothing downloaded', async () => {
    expect(hubDownload(undefined, 'org/name', { folders: [], besideWeights: [] })).toBe('absent')
    expect(createMfluxGenerator().installed('klein')).toBe(false)
    expect(createAceStepWorker().installed('balanced')).toBe(false)
    expect(createStableAudioWorker().installed('short')).toBe(false)
    expect(await createEffectsWorker().download()).toBe('absent')
    expect(effectDownload('open-1')).toBe('absent')
    expect(effectDownload('small-sfx')).toBe('absent')
    expect(missingUpscaler(undefined, 2)).not.toBeNull()
    expect(createMlxChecker().ready().ok).toBe(false)
    expect(createWorkerMeter().ready().ok).toBe(false)
    expect(createWorkerMatcher().downloaded()).toBe(false)
  })
})
