/**
 * A cached file of the studio's that cannot be read stops what would read it, before anything is
 * asked of a provider and without writing over it (as-5ior).
 */
import { describe, expect, it } from 'bun:test'
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { canRefuseWrites, fakeEleven, projectJson, tempRepo } from '../../test/helpers'
import type { Voice } from '../core/voiceSearch'
import { designElevenVoices, designVoices } from './designs'
import { changeDesigns, DESIGNS_DIR } from './designStore'
import { ELEVEN_VOICES_FILE, voiceToSpeak } from './elevenVoices'
import { characterFile } from './files'
import type { FishClient } from './fish'
import { RULED_OUT_DIR, updateRuledOut } from './ruledOut'
import { moreVoices, SESSIONS_DIR, startAudition } from './sessions'

const files = {
  'content-studio.json': projectJson(),
  'content-studio/narration/cast.json': {
    speakers: { mira: { voice: 'cur', style: '[low]', audition: { keywords: ['warm'] } } },
    pronounce: {},
  },
  'tts/act1/script.json': [{ id: 'a1', speaker: 'mira', text: 'Welcome.' }],
}

/** A Fish that must not be asked to design; `asked` counts the designs it was asked for. */
function fish() {
  const asked = { designs: 0 }
  const client = {
    getVoice: async (id: string): Promise<Voice> => ({
      id,
      title: id,
      description: '',
      tags: [],
      languages: [],
      uses: 0,
      likes: 0,
      author: '',
      sample: null,
    }),
    listVoices: async () => ({ total: 0, items: [] }),
    designVoice: async () => {
      asked.designs++
      return []
    },
  } as unknown as FishClient
  return { asked, fishFor: async () => client }
}

/** A project with `path` there and unreadable for as long as `run` takes; it is left as it was. */
async function unreadable(path: string, run: (projectFile: string) => Promise<void>) {
  const root = tempRepo(files)
  const full = join(root, path)
  mkdirSync(dirname(full), { recursive: true })
  writeFileSync(full, '{}')
  chmodSync(full, 0o000)
  try {
    await run(join(root, 'content-studio.json'))
  } finally {
    chmodSync(full, 0o644)
  }
  expect(readFileSync(full, 'utf8')).toBe('{}')
}

const ruledOut = characterFile(RULED_OUT_DIR, 'mira')
const session = characterFile(SESSIONS_DIR, 'mira')
const denied = { code: 'EACCES' }

describe.if(canRefuseWrites)('a cached file that cannot be read', () => {
  it.each([ruledOut, session])('%s stops a Fish design before Fish is asked', async (file) => {
    const { asked, fishFor } = fish()
    await unreadable(file, async (projectFile) => {
      await expect(
        designVoices(projectFile, 'mira', 'An old wizard', fishFor),
      ).rejects.toMatchObject(denied)
    })
    expect(asked.designs).toBe(0)
  })

  it.each([ruledOut, session])('%s stops an ElevenLabs design before it is asked', async (file) => {
    const { client } = fakeEleven()
    let designs = 0
    client.designVoices = async () => {
      designs++
      return { text: '', previews: [] }
    }
    await unreadable(file, async (projectFile) => {
      await expect(
        designElevenVoices(
          projectFile,
          'mira',
          'An old wizard, gruff and slow',
          async () => client,
        ),
      ).rejects.toMatchObject(denied)
    })
    expect(designs).toBe(0)
  })

  it('is not blamed on Fish when an audition starts', async () => {
    await unreadable(ruledOut, async (projectFile) => {
      await expect(startAudition(projectFile, 'mira', fish().fishFor)).rejects.toMatchObject(denied)
    })
  })

  it('is not blamed on ElevenLabs when more voices are asked for', async () => {
    const root = tempRepo(files)
    const projectFile = join(root, 'content-studio.json')
    await startAudition(projectFile, 'mira', fish().fishFor)
    const full = join(root, ruledOut)
    mkdirSync(dirname(full), { recursive: true })
    writeFileSync(full, '{}')
    chmodSync(full, 0o000)
    try {
      await expect(
        moreVoices(projectFile, 'mira', fish().fishFor, undefined, {
          provider: 'elevenlabs',
          elevenFor: async () => fakeEleven().client,
        }),
      ).rejects.toMatchObject(denied)
    } finally {
      chmodSync(full, 0o644)
    }
  })

  it('keeps a library voice from being added again', async () => {
    const { client } = fakeEleven()
    let added = 0
    client.addSharedVoice = async () => {
      added++
      return 'new'
    }
    const voice = { id: 'el:lib', title: 'Lib', library: { owner: 'o', added: false } } as Voice
    await unreadable(ELEVEN_VOICES_FILE, async (projectFile) => {
      await expect(
        voiceToSpeak(projectFile, async () => client, voice, 'mira'),
      ).rejects.toMatchObject(denied)
    })
    expect(added).toBe(0)
  })

  it('is not written over by a change to designs', async () => {
    await unreadable(characterFile(DESIGNS_DIR, 'mira'), async (projectFile) => {
      await expect(
        changeDesigns(projectFile, 'mira', (d) => ({ ...d, description: 'new' })),
      ).rejects.toMatchObject(denied)
    })
  })

  it('is not written over by ruling a voice out', async () => {
    await unreadable(ruledOut, async (projectFile) => {
      await expect(
        updateRuledOut(projectFile, 'mira', { out: [{ id: 'v', title: 'V' }] }),
      ).rejects.toMatchObject(denied)
    })
  })
})
