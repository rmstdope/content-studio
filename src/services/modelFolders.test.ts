import { describe, expect, it } from 'bun:test'
import { thisComputersFolders } from './modelFolders'

describe('thisComputersFolders', () => {
  it('names each model folder in the home it is given', () => {
    expect(thisComputersFolders({}, '/home/me')).toEqual({
      hub: '/home/me/.cache/huggingface/hub',
      stableAudio: '/home/me/.cache/stable-audio',
      aceStep: '/home/me/.cache/ace-step/checkpoints',
      upscaler: '/home/me/.cache/realesrgan',
    })
  })

  it('takes the folders the environment names instead', () => {
    const folders = thisComputersFolders(
      { HF_HOME: '/hf', ACESTEP_CHECKPOINTS: '/models' },
      '/home/me',
    )
    expect(folders).toMatchObject({ hub: '/hf/hub', aceStep: '/models' })
  })
})
