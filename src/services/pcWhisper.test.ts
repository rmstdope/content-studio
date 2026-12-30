import { describe, expect, it } from 'bun:test'
import { join } from 'node:path'
import { writeFile } from 'node:fs/promises'
import { tempDir } from '../../test/tempDirs'
import { createPcWhisper, PC_WORKER } from './transcriber'

/** Stand-ins for torch and openai-whisper: the worker's own logic runs, with no card or model. */
const TORCH = `
import os

class _Cuda:
    class OutOfMemoryError(RuntimeError):
        pass

    def is_available(self):
        return os.environ.get("STUB_FREE", "") != ""

    def device_count(self):
        return len(os.environ["STUB_FREE"].split(","))

    def mem_get_info(self, index):
        return (int(os.environ["STUB_FREE"].split(",")[index]), 100)

    def empty_cache(self):
        pass

cuda = _Cuda()
`

const WHISPER = `
import torch

class _Model:
    def __init__(self, name, device):
        self.name, self.device = name, device

    def transcribe(self, path, **options):
        if path == "broken.wav":
            raise RuntimeError("CUDA error: unspecified launch failure")
        if path == "full.wav":
            raise torch.cuda.OutOfMemoryError("CUDA out of memory. Tried to allocate")
        word = f"{self.name} {self.device} {options.get('language')} {options['word_timestamps']}"
        return {"segments": [{"start": 0, "end": 1, "words": [{"word": word, "start": 0, "end": 1}]}]}

def load_model(name, device):
    print("noise on stdout")
    return _Model(name, device)
`

async function worker(free: string) {
  const dir = await tempDir()
  await writeFile(join(dir, 'torch.py'), TORCH)
  await writeFile(join(dir, 'whisper.py'), WHISPER)
  return createPcWhisper({
    command: ['env', `PYTHONPATH=${dir}`, `STUB_FREE=${free}`, 'python3', '-B', PC_WORKER],
  })
}

describe('the PC’s Whisper worker', () => {
  const model = 'mlx-community/whisper-large-v3-turbo'

  it('hears with the same model on the card with the most free memory', async () => {
    const whisper = await worker('10,30')
    try {
      const heard = await whisper.transcribe(model, 'a.wav', 'sv')
      expect(heard[0]!.words![0]!.word).toBe('large-v3-turbo cuda:1 sv True')
    } finally {
      await whisper.close()
    }
  })

  it('says the card ran out of memory, and goes on with the next clip', async () => {
    const whisper = await worker('10')
    try {
      await expect(whisper.transcribe(model, 'full.wav')).rejects.toThrow('out of memory')
      expect(await whisper.transcribe(model, 'a.wav')).toHaveLength(1)
    } finally {
      await whisper.close()
    }
  })

  it('gives the clip after a card failure to a new process, asked at once', async () => {
    const whisper = await worker('10')
    try {
      // As the GPU queue does it: the next clip is sent the moment the failed one is answered.
      const next = await whisper
        .transcribe(model, 'broken.wav')
        .then(() => null)
        .catch((error: Error) => {
          expect(error.message).toContain('CUDA error')
          return whisper.transcribe(model, 'a.wav')
        })
      expect(next).toHaveLength(1)
    } finally {
      await whisper.close()
    }
  })

  it('never falls back to the processor when no card can be used', async () => {
    const whisper = await worker('')
    try {
      await expect(whisper.transcribe(model, 'a.wav')).rejects.toThrow('NVIDIA card')
    } finally {
      await whisper.close()
    }
  })

  it('refuses a model the PC cannot run', async () => {
    const whisper = await worker('10')
    await expect(whisper.transcribe('my-own/whisper-model', 'a.wav')).rejects.toThrow(
      "The project's Whisper model, my-own/whisper-model, can't run on this computer.",
    )
  })
})
