import { describe, expect, test } from 'bun:test'
import {
  PC_MUSIC_MODELS,
  needsCard,
  pcCannotRunLine,
  pcDownload,
  pcFolders,
  pcNeedsCardLine,
  pcNeedsGitLine,
  pcRuns,
  standInModel,
} from './pcMusic'
import type { MusicModelId } from './musicModels'

const having =
  (...ids: MusicModelId[]) =>
  (id: MusicModelId) =>
    ids.includes(id)

describe('music on a Linux PC', () => {
  test('runs Balanced, Careful and Eleven Music, and the first two on the card', () => {
    expect(PC_MUSIC_MODELS).toEqual(['balanced', 'careful', 'eleven'])
    expect(pcRuns('quick')).toBe(false)
    expect(needsCard('balanced')).toBe(true)
    expect(needsCard('careful')).toBe(true)
    expect(needsCard('eleven')).toBe(false)
  })

  test('uses the project’s model, or Balanced, or Careful when only that is downloaded', () => {
    expect(standInModel('careful', having())).toBe('careful')
    expect(standInModel('eleven', having())).toBe('eleven')
    expect(standInModel('quick', having('balanced', 'careful'))).toBe('balanced')
    expect(standInModel('quickest', having('careful'))).toBe('careful')
    expect(standInModel('short', having())).toBe('balanced')
  })

  test('needs ACE-Step’s shared parts beside the model’s own folders', () => {
    expect(pcFolders('careful')).toEqual([
      'acestep-v15-xl-sft',
      'acestep-5Hz-lm-4B',
      'acestep-v15-turbo',
      'vae',
      'Qwen3-Embedding-0.6B',
      'acestep-5Hz-lm-1.7B',
    ])
  })

  test('downloads what is missing, the shared parts with one command, and says its size', () => {
    expect(pcDownload(pcFolders('careful'), '~/c')).toEqual({
      gigabytes: 38,
      commands: [
        'uvx --from huggingface_hub hf download ACE-Step/acestep-v15-xl-sft --local-dir ~/c/acestep-v15-xl-sft',
        'uvx --from huggingface_hub hf download ACE-Step/acestep-5Hz-lm-4B --local-dir ~/c/acestep-5Hz-lm-4B',
        'uvx --from huggingface_hub hf download ACE-Step/Ace-Step1.5 --local-dir ~/c',
      ],
    })
    expect(pcDownload(['acestep-v15-xl-turbo'], '~/c')).toEqual({
      gigabytes: 20,
      commands: [
        'uvx --from huggingface_hub hf download ACE-Step/acestep-v15-xl-turbo --local-dir ~/c/acestep-v15-xl-turbo',
      ],
    })
  })

  test('says why a model is not the one used', () => {
    expect(pcCannotRunLine('quick', 'balanced')).toBe(
      "Quick, the project's music model, can't run on this computer, so these takes use Balanced.",
    )
    expect(pcNeedsCardLine('careful')).toBe(
      'Careful needs the NVIDIA card, and none was found. Pick another model for these takes, or see Setup for what is missing.',
    )
  })
})

describe('the line above Make without git', () => {
  test('names the picked model', () => {
    expect(pcNeedsGitLine('balanced')).toBe(
      'Balanced needs git, which was not found. Pick another model for these takes, or see Setup for what is missing.',
    )
  })
})
