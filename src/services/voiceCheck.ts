import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { cosine } from '../core/lineChecks'
import { FREE_MODELS } from '../core/project'
import { auditionIn, castProblems, recordedTakes, takeFile } from './takes'
import { loadWorkspace } from './workspace'
import type { VoicePrinter } from './voicePrint'

/**
 * The files of several characters' cast voice takes, as the characters' pages keep them (the free
 * Fish model, or the ElevenLabs audition model), null for one with none; the workspace is read
 * once for all of them.
 */
export async function castTakeFiles(
  projectFile: string,
  characterIds: string[],
  language?: string,
): Promise<Record<string, string | null>> {
  const found: Record<string, string | null> = Object.fromEntries(
    characterIds.map((id) => [id, null]),
  )
  const loaded = await loadWorkspace(projectFile)
  if (!loaded.ok || !loaded.cast || castProblems(loaded.summary.problems).length) return found
  const { project, cast: theCast, summary } = loaded
  for (const characterId of characterIds) {
    const character = summary.characters.find((c) => c.id === characterId)
    if (!character) continue
    const seen = auditionIn(project, theCast, summary, characterId, language)
    const voice = character.languages[seen.language]?.voice
    if (!voice) continue
    const key = recordedTakes(
      dirname(projectFile),
      project,
      seen.cast,
      characterId,
      seen.audition,
      [voice],
      FREE_MODELS[0],
      seen.language,
    )[voice]
    found[characterId] = key ? await takeFile(projectFile, key) : null
  }
  return found
}

/** The file of one character's cast voice take, or null when there is none. */
export async function castTakeFile(
  projectFile: string,
  characterId: string,
  language?: string,
): Promise<string | null> {
  return (await castTakeFiles(projectFile, [characterId], language))[characterId] ?? null
}

/** Compares clips with their character's cast voice. */
export interface VoiceCheck {
  /** The file of the cast voice's take on the character's page, or null when there is none. */
  castTake(characterId: string, language?: string): Promise<string | null>
  /**
   * How alike the audio file at `file` sounds to the character's cast voice (0 to 1), or null when
   * there is no cast take to compare with. Rejects when the voice worker fails.
   */
  alike(characterId: string, language: string | undefined, file: string): Promise<number | null>
  /** The same for a WAV not yet written anywhere (a take being recorded). */
  alikeWav(
    characterId: string,
    language: string | undefined,
    wav: Uint8Array,
  ): Promise<number | null>
}

/**
 * The voice check of a project: the cast voice's take found as the character's page keeps it, its
 * print made once and remembered for the life of this check (made for one job or one request).
 */
export function createVoiceCheck(projectFile: string, printer: VoicePrinter): VoiceCheck {
  const cast = new Map<string, Promise<{ file: string; print: number[] } | null>>()

  const castTake = (characterId: string, language?: string) =>
    castTakeFile(projectFile, characterId, language)

  function castPrint(characterId: string, language: string | undefined) {
    const id = `${characterId}\0${language ?? ''}`
    let found = cast.get(id)
    if (!found) {
      found = castTake(characterId, language).then(async (file) =>
        file ? { file, print: await printer.print(file) } : null,
      )
      // A failed print is tried again next time.
      found.catch(() => cast.delete(id))
      cast.set(id, found)
    }
    return found
  }

  async function alike(characterId: string, language: string | undefined, file: string) {
    const reference = await castPrint(characterId, language)
    return reference ? cosine(reference.print, await printer.print(file)) : null
  }

  return {
    castTake,
    alike,
    async alikeWav(characterId, language, wav) {
      if (!(await castPrint(characterId, language))) return null
      const folder = await mkdtemp(join(tmpdir(), 'content-studio-voice-'))
      try {
        const file = join(folder, 'take.wav')
        await writeFile(file, wav)
        return await alike(characterId, language, file)
      } finally {
        await rm(folder, { recursive: true, force: true })
      }
    },
  }
}
