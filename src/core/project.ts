import { z } from 'zod'
import { DEFAULT_ELEVEN_MODEL, ELEVEN_TTS, isElevenModel } from './elevenSpeech'
import { knownLanguage } from './languages'
import { DEFAULT_EFFECT_MODEL, EFFECT_MODEL_IDS } from './effectModels'
import {
  DEFAULT_IMAGE_MODEL,
  IMAGE_MODEL_IDS,
  MAX_IMAGE_SIDE,
  MIN_TAKE_LONG_SIDE,
} from './imageModels'
import { DEFAULT_MUSIC_MODEL, MUSIC_MODEL_IDS } from './musicModels'
import { isPriced } from './prices'
import { SOUND_ALIKE_WORD } from './soundAlikeEdit'
import { DEFAULT_PHRASE } from './standardPhrase'
import { DEFAULT_TAKE_LONG_SIDE } from './takeLongSide'

export { DEFAULT_PHRASE }

/** Fish Audio's free model: the only one for auditions, for now. */
export const FREE_MODELS = ['s2.1-pro-free'] as const

/** What the user has paid Fish in total, as the settings name it (sets its limit at once). */
export const FishTierSchema = z.enum(['under-100', '100', '1000'])

/** The smallest `generate.chunkLimit` allowed. */
const MIN_CHUNK = 100

/**
 * Why an audition phrase cannot be one take, or null if it can: a take is sent as one piece, as
 * narrate.py sends any text up to `chunkLimit` characters (counted as Python counts them).
 */
export function phraseProblem(phrase: string, chunkLimit: number): string | null {
  const length = [...phrase].length
  return length > chunkLimit
    ? `is ${length} characters; a take is one piece of at most ${chunkLimit} (generate.chunkLimit)`
    : null
}

/** The file name the CLI looks for, walking up from the current directory. */
export const PROJECT_FILE = 'content-studio.json'

/** The studio's own folder, beside the project file: its edits and locks, and the cache. */
export const STUDIO_DIR = 'content-studio'

/** What the studio keeps for itself on this machine, never committed: takes, notes, settings. */
export const CACHE_DIR = `${STUDIO_DIR}/cache`

/** What the terminal says when no project file is found from `cwd` upwards. */
export function noProjectMessage(cwd: string): string {
  return (
    `No content-studio.json in ${cwd} or any folder above it.\n` +
    'Run content-studio from the game repository that has one, or pass --project <file>.'
  )
}

/**
 * A model for a stage: any whose price the studio knows, so a plan can say what it costs. The
 * audition stage may name a paid one too: its takes are then paid from a budget per sitting.
 */
const recordingModel = z
  .string()
  .default(FREE_MODELS[0])
  .refine(isPriced, {
    error: (issue) => `"${String(issue.input)}" has no known price, so its cost cannot be shown`,
  })

/** A stage's ElevenLabs model: one of ElevenLabs' speech models the studio knows (Eleven v3 unless named). */
const elevenModel = z
  .string()
  .default(DEFAULT_ELEVEN_MODEL)
  .refine(isElevenModel, {
    error: (issue) => `"${String(issue.input)}" is not an ElevenLabs speech model the studio knows`,
  })

/** Groups of words or phrases that sound the same: two or more each. */
const soundAlikeGroups = z.array(
  z
    .array(
      z
        .string()
        .regex(
          SOUND_ALIKE_WORD,
          'expected a word or phrase: words parted by one space, no commas, a letter or digit in each',
        ),
    )
    .min(2),
)

/** A path that differs per part, so it must contain `{part}`. */
const partPath = z.string().refine((path) => path.includes('{part}'), {
  error: 'must contain {part}, or every part would share one file',
})

const PartSchema = z.object({
  id: z
    .string()
    .regex(
      /^[A-Za-z0-9][A-Za-z0-9_-]*$/,
      'use letters, digits, - and _ only (it is used in paths)',
    ),
  title: z.string().min(1),
})

/** Each stage's model of one provider. */
const stagesOf = (model: typeof recordingModel | typeof elevenModel, provider: string) =>
  z
    .object({
      audition: model.meta({
        title: 'Audition',
        description: `The ${provider} model used for auditions.`,
      }),
      draft: model.meta({
        title: 'Draft',
        description: `The ${provider} model used for draft takes.`,
      }),
      final: model.meta({
        title: 'Final',
        description: `The ${provider} model used for final takes.`,
      }),
    })
    .prefault({})
    .meta({ title: provider, description: `The ${provider} model of each stage.` })

const NarrationSchema = z
  .object({
    /** The game's lists: each part's dialog, per language. */
    from: z
      .object({
        part: partPath.meta({ title: 'Dialog', description: "Each part's dialog, per language." }),
      })
      .meta({
        title: 'Lists from the game',
        description: 'The lists the game writes for narration.',
      }),
    /** Each stage's model, per provider: Fish's, and ElevenLabs' for an ElevenLabs voice. */
    models: z
      .object({
        fish: stagesOf(recordingModel, 'Fish Audio'),
        elevenlabs: stagesOf(elevenModel, 'ElevenLabs'),
      })
      .prefault({})
      .meta({ title: 'Models', description: 'The models each stage of narration records with.' }),
    output: z
      .object({
        codec: z
          .literal('mp3')
          .default('mp3')
          .meta({ title: 'Codec', description: 'The audio format of each clip.' }),
        bitrate: z.string().default('64k').meta({
          title: 'Bitrate',
          description: 'How many bits a second each clip is encoded at.',
        }),
        channels: z
          .union([z.literal(1), z.literal(2)])
          .default(1)
          .meta({ title: 'Channels', description: 'Mono (1) or stereo (2).' }),
        /** Loudness each new clip is levelled to (integrated LUFS, as RetroQuest's level.py). */
        lufs: z.number().min(-70).max(0).nullable().default(null).meta({
          title: 'Loudness',
          description: 'The loudness every clip is evened out to, in LUFS.',
        }),
      })
      .prefault({})
      .meta({ title: 'Output', description: 'What the clips the studio makes are like.' }),
    /** How takes are made and checked. */
    generate: z
      .object({
        /** Fish's voice settings. */
        fish: z
          .object({
            temperature: z.number().min(0).max(1).default(0.7).meta({
              title: 'Temperature',
              description: 'How much each take varies: higher is livelier, lower is steadier.',
            }),
            topP: z.number().min(0).max(1).default(0.7).meta({
              title: 'Top P',
              description:
                'How widely a take picks its sounds: lower keeps to the most likely ones.',
            }),
            speed: z.number().positive().default(1).meta({
              title: 'Speed',
              description: 'How fast the voice speaks; 1 is its natural pace.',
            }),
          })
          .prefault({})
          .meta({ title: 'Fish Audio', description: "Fish Audio's voice settings." }),
        /** The voice settings every ElevenLabs voice speaks with, saved from the Models panel. */
        elevenlabs: z
          .object({
            // Eleven v3 takes only these three (Creative, Natural, Robust).
            stability: z
              .union([z.literal(0), z.literal(0.5), z.literal(1)])
              .default(ELEVEN_TTS.stability)
              .meta({
                title: 'Stability',
                description: 'How steady the voice is: 0 is creative, 0.5 natural and 1 robust.',
              }),
            similarityBoost: z.number().min(0).max(1).default(ELEVEN_TTS.similarityBoost).meta({
              title: 'Similarity boost',
              description: "How closely each take keeps to the voice's own sound.",
            }),
            style: z
              .number()
              .min(0)
              .max(1)
              .default(ELEVEN_TTS.style)
              .meta({ title: 'Style', description: "How much the voice's style is exaggerated." }),
          })
          .prefault({})
          .meta({
            title: 'ElevenLabs',
            description: 'The voice settings every ElevenLabs voice speaks with.',
          }),
        minHeard: z.number().min(0).max(1).default(0.9).meta({
          title: 'Words heard',
          description: "The share of a line's words Whisper must hear for a take to pass.",
        }),
        minAlike: z.number().min(0).max(1).default(0.55).meta({
          title: 'Voice alike',
          description: "How alike a take must sound to the character's cast voice to pass.",
        }),
        paceLimit: z.number().min(1).default(1.5).meta({
          title: 'Pace',
          description:
            'How many times slower or faster than the character usually speaks a take may be and still pass.',
        }),
        takes: z.number().int().min(1).default(3).meta({
          title: 'Takes',
          description: 'How many takes of a line are tried before the best is kept.',
        }),
        // At least 100, so the built-in audition phrase always fits in one take.
        chunkLimit: z.number().int().min(MIN_CHUNK).default(400).meta({
          title: 'Longest piece',
          description: 'The most characters sent in one request.',
        }),
        parallel: z.number().int().min(1).default(4).meta({
          title: 'Requests at once',
          description: 'How many requests run at the same time.',
        }),
        /**
         * How takes are checked: mlx-whisper (Apple silicon, through uv), or none (one take each,
         * word timings spread evenly).
         */
        transcriber: z.enum(['mlx-whisper', 'none']).default('mlx-whisper').meta({
          title: 'Transcriber',
          description: 'What checks each take: Whisper, or none, which makes one unchecked take.',
        }),
        whisperModel: z.string().min(1).default('mlx-community/whisper-large-v3-turbo').meta({
          title: 'Whisper model',
          description: 'The Whisper model that checks each take.',
        }),
        /**
         * The game's own words that sound the same ("Lyria" and "Liria"), by language, a group
         * each, added to the built-in ones (English): Whisper writing one for another still
         * counts as heard.
         */
        soundAlike: z.record(z.string(), soundAlikeGroups).default({}).meta({
          title: 'Words that sound the same',
          description:
            'Word pairs a transcript may confuse, per language, so a take is not failed for them.',
        }),
        /**
         * The speakers (cast ids) whose lines follow their scene's cue unless they have a cue of
         * their own; the others keep their own cue or their style. Edited by hand in this file.
         */
        sceneCueSpeakers: z.array(z.string().min(1)).default(['narrator']).meta({
          title: 'Scene cue speakers',
          description: "The speakers whose lines follow their scene's cue.",
        }),
      })
      .prefault({})
      .meta({ title: 'Making takes', description: 'How takes are made and checked.' }),
    audition: z
      .object({
        /**
         * The standard audition phrase, by language. The source language without one has the
         * built-in one (`standardPhrase`); another language without one has none.
         */
        phrase: z.record(z.string(), z.string().min(1)).default({}).meta({
          title: 'Audition phrase',
          description: 'The phrase every voice is auditioned with, per language.',
        }),
        candidatesPerRound: z.number().int().min(1).default(5).meta({
          title: 'Voices per round',
          description: 'How many voices an audition round brings in.',
        }),
        /** The language the voice library is searched in for the source language's voices. */
        searchLanguage: z.string().default('en').meta({
          title: 'Search language',
          description:
            "The language the voice library is searched in for the first language's voices.",
        }),
      })
      .prefault({})
      .meta({ title: 'Audition', description: 'How voices are auditioned.' }),
    /** The folder of a part's clips, per language. */
    clips: partPath.meta({
      title: 'Clips folder',
      description: "The folder of each part's recorded lines, per language.",
    }),
    /** That folder's manifest, which the game reads. */
    manifest: partPath.meta({
      title: 'Manifest',
      description: 'The list in the clips folder that the game reads.',
    }),
  })
  .superRefine((narration, context) => {
    const limit = narration.generate.chunkLimit
    // A wrong limit is reported on its own; measuring against it would only add noise.
    if (!Number.isInteger(limit) || limit < MIN_CHUNK) return
    for (const [language, phrase] of Object.entries(narration.audition.phrase)) {
      const tooLong = phraseProblem(phrase, limit)
      if (tooLong) {
        context.addIssue({
          code: 'custom',
          path: ['audition', 'phrase', language],
          message: tooLong,
        })
      }
    }
  })

/** A music path: the same in every language, so it may not contain `{language}`. */
const musicPath = z
  .string()
  .min(1)
  .refine((path) => !path.includes('{language}'), {
    error: 'must not contain {language}: music is the same in every language',
  })

/** The optional `music` section: where the game lists its tracks and where their files go. */
const MusicSchema = z.object({
  /** The game's lists: each part's loops, and the stingers of the whole game. At least one. */
  from: z
    .object({
      /** A part's loops, written by the game. */
      part: musicPath
        .refine((path) => path.includes('{part}'), {
          error: 'must contain {part}, or every part would share one file',
        })
        .optional()
        .meta({ title: 'Loops', description: "Each part's loops." }),
      /** The stingers of the whole game, written by the game. */
      shared: musicPath
        .optional()
        .meta({ title: 'Stingers', description: 'The short pieces for the whole game.' }),
    })
    .refine((from) => from.part !== undefined || from.shared !== undefined, {
      error: 'name the loops (part), the stingers (shared) or both',
    })
    .meta({ title: 'Lists from the game', description: 'The lists the game writes for music.' }),
  /** The music model new takes are made with unless a track asks for another; absent is Balanced. */
  model: z.enum(MUSIC_MODEL_IDS).optional().meta({
    title: 'Model',
    description: 'Which music model makes the takes.',
    default: DEFAULT_MUSIC_MODEL,
  }),
  /** The folder the chosen takes are written to, for the game to play. */
  clips: musicPath.meta({
    title: 'Clips folder',
    description: 'The folder the chosen takes are written to.',
  }),
  /** That folder's manifest, which the game reads. */
  manifest: musicPath.meta({
    title: 'Manifest',
    description: 'The list in the clips folder that the game reads.',
  }),
})

/** An images path: the same in every language, so it may not contain `{language}`. */
const imagesPath = z
  .string()
  .min(1)
  .refine((path) => !path.includes('{language}'), {
    error: 'must not contain {language}: images are the same in every language',
  })

/**
 * The optional `images` section: where the game lists each part's images, the model, and where the
 * chosen pictures go. The style and the studio's changes are in its edits, the chosen takes in its
 * lock, both at fixed places in the studio folder.
 */
const ImagesSchema = z.object({
  /** The game's lists. */
  from: z
    .object({
      /** A part's images, written by the game. */
      part: imagesPath
        .refine((path) => path.includes('{part}'), {
          error: 'must contain {part}, or every part would share one file',
        })
        .meta({ title: 'Images', description: "Each part's images." }),
      /** Lists of images that belong to no part, each shown on a page of its own. */
      lists: z
        .array(
          z.object({
            /** Names the list in the studio's addresses; no part has it. */
            id: z
              .string()
              .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'use lower-case letters, digits and - only'),
            /** What the game calls the list: its page's name. */
            title: z.string().min(1),
            /** The list the game writes, in the same form as a part's images. */
            file: imagesPath.refine((path) => !path.includes('{part}'), {
              error: 'must not contain {part}: the list belongs to no part',
            }),
          }),
        )
        .optional()
        .meta({
          title: 'Lists of no part',
          description: 'Lists of images that belong to no part, each on a page of its own.',
        }),
    })
    .meta({ title: 'Lists from the game', description: 'The lists the game writes for images.' }),
  /** The image model new takes are made with unless an image asks for the other; absent is FLUX.2 klein. */
  model: z.enum(IMAGE_MODEL_IDS).optional().meta({
    title: 'Model',
    description: 'Which image model makes the takes.',
    default: DEFAULT_IMAGE_MODEL,
  }),
  /** The size new takes are painted at; absent is a longer side of 1024. */
  takeSize: z
    .object({
      longSide: z.number().int().min(MIN_TAKE_LONG_SIDE).max(MAX_IMAGE_SIDE).meta({
        default: DEFAULT_TAKE_LONG_SIDE,
        title: 'Longer side',
        description:
          'The longer side of a new take, in pixels. The other side follows the shape the game lists, and both are rounded to multiples of 16.',
      }),
    })
    .meta({
      title: 'Take size',
      description:
        'How large new image takes are painted. Without it the longer side is 1024. Takes already made keep their own size.',
    })
    .optional(),
  /**
   * The game's motion renderer: a module in the project (TypeScript or JavaScript) that exports
   * `EFFECT_TYPES` and `createMotionScene`, which the studio loads to show an image moving. Read
   * only, with what it imports.
   */
  motion: z
    .string()
    .min(1)
    .refine((path) => !path.includes('{part}') && !path.includes('{language}'), {
      error: 'must not contain {part} or {language}: it is one module for the whole game',
    })
    .optional()
    .meta({
      title: 'Motion renderer',
      description: "The game's module that moves an image as the game shows it.",
    }),
  /** The folder the game's chosen images are written to, one `<id>.png` or `<id>.jpg` each. */
  clips: imagesPath.meta({
    title: 'Pictures folder',
    description: 'The folder the chosen pictures are written to.',
  }),
  /** What the game reads: `{ image: { file, width, height } }`, in the clips folder. */
  manifest: imagesPath.meta({
    title: 'Manifest',
    description: 'The list in the clips folder that the game reads.',
  }),
})

/** A meshes path: the same in every part and every language, so it has neither placeholder. */
const meshesPath = z
  .string()
  .min(1)
  .refine((path) => !path.includes('{language}') && !path.includes('{part}'), {
    error: 'must not contain {language} or {part}: meshes are for the whole game',
  })

/**
 * The optional `meshes` section: where the game lists its meshes and where the chosen ones go. The
 * studio's lock is at a fixed place in the studio folder (§8.15).
 */
const MeshesSchema = z.object({
  /** The game's list. */
  from: z
    .object({
      /** The game's one list of meshes, written by the game and read only. */
      shared: meshesPath.meta({ title: 'Meshes', description: "The game's one list of meshes." }),
    })
    .meta({ title: 'Lists from the game', description: 'The lists the game writes for meshes.' }),
  /** The folder of the chosen meshes, which the game imports. */
  clips: meshesPath.meta({
    title: 'Meshes folder',
    description: 'The folder the chosen meshes are written to.',
  }),
  /** The manifest the game reads: `{ mesh: { file, kind, height } }`. */
  manifest: meshesPath.meta({
    title: 'Manifest',
    description: 'The list in the meshes folder that the game reads.',
  }),
})

/** A sound effects path: the same in every part and every language, so it has neither placeholder. */
const effectsPath = z
  .string()
  .min(1)
  .refine((path) => !path.includes('{language}') && !path.includes('{part}'), {
    error: 'must not contain {language} or {part}: sound effects are for the whole game',
  })

/**
 * The optional `effects` section: where the game lists its sound effects, the model, and where the
 * chosen takes go. The studio's changes are in its edits, the chosen takes in its lock, both at
 * fixed places in the studio folder.
 */
const EffectsSchema = z.object({
  /** The game's list. */
  from: z
    .object({
      /** The game's one list of sound effects, written by the game and read only. */
      shared: effectsPath.meta({
        title: 'Sound effects',
        description: "The game's one list of sound effects.",
      }),
    })
    .meta({
      title: 'Lists from the game',
      description: 'The lists the game writes for sound effects.',
    }),
  /** The effects model new takes are made with unless an effect asks for the other; absent is Small SFX. */
  model: z.enum(EFFECT_MODEL_IDS).optional().meta({
    title: 'Model',
    description: "Which model makes the effects' takes.",
    default: DEFAULT_EFFECT_MODEL,
  }),
  /** The folder of the chosen effects' clips, which the game plays. */
  clips: effectsPath.meta({
    title: 'Clips folder',
    description: 'The folder the chosen takes are written to.',
  }),
  /** The manifest in the clips folder, which the game reads: `{ effect: { file, duration } }`. */
  manifest: effectsPath.meta({
    title: 'Manifest',
    description: 'The list in the clips folder that the game reads.',
  }),
})

/** A scenes path: one file per act, the same in every language. */
const scenesPath = z
  .string()
  .min(1)
  .refine((path) => path.includes('{part}') && !path.includes('{language}'), {
    error: "must contain {part} and not {language}: scenes are an act's, in every language",
  })

/**
 * The optional `scenes` section: where the game lists each part's scenes, the loudness they should
 * sit at, and each part's mix (§8.11). The kept loudness is in each part's lock, at a fixed place
 * in the studio folder.
 */
const ScenesSchema = z.object({
  /** The game's lists. */
  from: z
    .object({
      /** A part's scenes with their states and triggers, written by the game and read only. */
      part: scenesPath.meta({
        title: 'Scenes',
        description: "Each part's scenes, with their states and triggers.",
      }),
    })
    .meta({ title: 'Lists from the game', description: 'The lists the game writes for scenes.' }),
  /**
   * The loudness the game's scenes should sit at (integrated LUFS) and how far one may be off it
   * (dB). Hand-edited; the studio only reads it. Without it nothing is flagged.
   */
  output: z
    .object({
      lufs: z
        .number()
        .min(-70)
        .max(0)
        .meta({ title: 'Loudness', description: 'The loudness a scene should sit at, in LUFS.' }),
      tolerance: z
        .number()
        .min(0)
        .meta({ title: 'Tolerance', description: 'How far a scene may be off it, in dB.' }),
    })
    .optional()
    .meta({
      title: 'Scene loudness',
      description: "The loudness the game's scenes should sit at.",
    }),
  /** A part's mix, written by the studio and read by the game. */
  mix: scenesPath.meta({
    title: 'Mix',
    description: 'What plays in each scene and how loud, per part; written by the studio.',
  }),
})

/** Marks a setting that is a command line, which Settings shows across the whole card. */
const COMMAND = { contentMediaType: 'text/x-shellscript' }

/** The project file format the studio reads; any other, or none, is refused. */
export const PROJECT_VERSION = 2

/** What the studio says of a project file without `"version": 2`. */
const OLD_FORMAT =
  'This project file is in the format before version 2. Add "version": 2 and move its fields as docs/project-files.md describes.'

/** The project file, `content-studio.json`, in the consumer repository's root. */
export const ProjectSchema = z
  .object({
    $schema: z.string().optional(),
    name: z
      .string()
      .min(1)
      .meta({ title: 'Name', description: "The game's name, shown in the studio." }),
    description: z.string().default('').meta({
      title: 'Description',
      description: 'What the game is, in a sentence or two; shown on Setup.',
    }),
    /** The format's version: the studio reads version 2 only. */
    version: z
      .literal(PROJECT_VERSION, { error: OLD_FORMAT })
      .meta({ title: 'Format version', description: "The version of this file's format." }),
    /** The parts in play order. */
    parts: z
      .array(PartSchema)
      .min(1)
      .refine((parts) => new Set(parts.map((part) => part.id)).size === parts.length, {
        error: 'part ids must be unique',
      })
      .meta({ title: 'Parts', description: 'The chapters of the game, in order.' }),
    /**
     * The languages the game is narrated in, by code. The first is the source language: the one a
     * translation is shown beside.
     */
    languages: z
      .array(
        z.string().refine(knownLanguage, {
          error: (issue) => `"${String(issue.input)}" is not a language code (such as en or sv)`,
        }),
      )
      .min(1)
      .refine((languages) => new Set(languages).size === languages.length, {
        error: 'languages must be unique',
      })
      .default(['en'])
      .meta({
        title: 'Languages',
        description: 'The languages narrated; the first is the one the others are translated from.',
      }),
    /** What the game calls a part, in the studio's words ("Act", "Chapter"). */
    partLabel: z.string().min(1).default('Part').meta({
      title: 'Part label',
      description: "What the game calls a part, in the studio's words, such as Act or Chapter.",
    }),
    env: z.string().default('.env').meta({
      title: 'Env file',
      description: "The file in the game's folder that holds the API keys.",
    }),
    /**
     * The game's commands that write its lists, run in the project root only when the user presses
     * Refresh: `part` writes one part's lists of every kind, `shared` every list of no part.
     */
    refresh: z
      .object({
        part: z
          .string()
          .min(1)
          .refine((command) => command.includes('{part}'), {
            error: 'must contain {part}: the command is run for one part, given its id',
          })
          .optional()
          .meta({
            title: 'Refresh a part',
            description: "The game's command that writes a part's lists again.",
            ...COMMAND,
          }),
        shared: z
          .string()
          .min(1)
          .optional()
          .meta({
            title: 'Refresh shared lists',
            description: "The game's command that writes the lists of no part again.",
            ...COMMAND,
          }),
      })
      .optional()
      .meta({
        title: 'Commands from the game',
        description: "The game's commands that write its lists.",
      }),
    narration: NarrationSchema.meta({
      title: 'Narration',
      description: "The game's dialog and its voices.",
    }),
    music: MusicSchema.optional().meta({
      title: 'Music',
      description: "The game's loops and stingers.",
    }),
    images: ImagesSchema.optional().meta({ title: 'Images', description: "The game's pictures." }),
    meshes: MeshesSchema.optional().meta({ title: 'Meshes', description: "The game's meshes." }),
    effects: EffectsSchema.optional().meta({
      title: 'Sound effects',
      description: "The game's sound effects.",
    }),
    scenes: ScenesSchema.optional().meta({
      title: 'Scenes',
      description: "The game's scenes and their sound.",
    }),
  })
  .superRefine(({ parts, music }, context) => {
    // The music lock names the stingers' list `shared` (`stingers` inside the studio).
    if (!music) return
    parts.forEach((part, index) => {
      if (part.id === 'shared' || part.id === 'stingers') {
        context.addIssue({
          code: 'custom',
          path: ['parts', index, 'id'],
          message: `"${part.id}" names the stingers in the music lock: give the part another id`,
        })
      }
    })
  })
  .superRefine(({ parts, images }, context) => {
    const taken = new Set<string>()
    images?.from.lists?.forEach((list, index) => {
      const message = parts.some((part) => part.id === list.id)
        ? `"${list.id}" is a part’s id: give the list another`
        : taken.has(list.id)
          ? `the list id "${list.id}" is used more than once`
          : null
      taken.add(list.id)
      if (message) {
        context.addIssue({
          code: 'custom',
          path: ['images', 'from', 'lists', index, 'id'],
          message,
        })
      }
    })
  })
  .superRefine(({ languages, narration }, context) => {
    if (languages.length > 1) {
      const paths: [string[], string][] = [
        [['from', 'part'], narration.from.part],
        [['clips'], narration.clips],
        [['manifest'], narration.manifest],
      ]
      for (const [at, template] of paths) {
        if (template.includes('{language}')) continue
        context.addIssue({
          code: 'custom',
          path: ['narration', ...at],
          message:
            'must contain {language} when the project has several languages, or they would share one file',
        })
      }
    }
    const tables: [string[], Record<string, unknown>][] = [
      [['generate', 'soundAlike'], narration.generate.soundAlike],
      [['audition', 'phrase'], narration.audition.phrase],
    ]
    for (const [where, table] of tables) {
      for (const language of Object.keys(table)) {
        if (languages.includes(language)) continue
        context.addIssue({
          code: 'custom',
          path: ['narration', ...where, language],
          message: `"${language}" is not one of the project’s languages`,
        })
      }
    }
  })

/** A validated project file, with defaults filled in. */
export type Project = z.infer<typeof ProjectSchema>

/** The voice settings every ElevenLabs voice speaks with (`narration.generate.elevenlabs`). */
export type ElevenTts = Project['narration']['generate']['elevenlabs']

/** The validated `music` section of a project file. */
export type MusicConfig = z.infer<typeof MusicSchema>

/** The validated `effects` section of a project file. */
export type EffectsConfig = z.infer<typeof EffectsSchema>

/** The validated `meshes` section of a project file. */
export type MeshesConfig = z.infer<typeof MeshesSchema>

/** The validated `scenes` section of a project file. */
export type ScenesConfig = z.infer<typeof ScenesSchema>

/** The validated `images` section of a project file. */
export type ImagesConfig = z.infer<typeof ImagesSchema>

/** One part of the game (RetroQuest: an act). */
export type Part = z.infer<typeof PartSchema>

/** A path template with `{part}` replaced by the part's id and, if given, `{language}` by the language. */
export function partPathFor(template: string, partId: string, language?: string): string {
  const path = template.replaceAll('{part}', partId)
  return language === undefined ? path : path.replaceAll('{language}', language)
}

/** The language a request means: the one asked for if the project declares it, else the source language. */
export function declaredLanguage(
  project: Pick<Project, 'languages'>,
  asked: string | undefined,
): string {
  return asked !== undefined && project.languages.includes(asked) ? asked : project.languages[0]!
}

/**
 * What names a part's own files in the tool cache (its notes, what Whisper heard) in a language:
 * the part's id for the source language, which keeps the names it always had, else the id with the
 * language.
 */
export function partCacheName(
  project: Pick<Project, 'languages'>,
  partId: string,
  asked: string | undefined,
): string {
  const language = declaredLanguage(project, asked)
  return language === project.languages[0] ? partId : `${partId}\0${language}`
}

/** The groups of words that sound the same the project gives `language` (`generate.soundAlike`). */
export function soundAlikeOf(project: Pick<Project, 'narration'>, language: string): string[][] {
  return project.narration.generate.soundAlike[language] ?? []
}

/**
 * The standard audition phrase of `language`: the project's, else the built-in one for the source
 * language; null for another language without one.
 */
export function standardPhrase(
  project: Pick<Project, 'languages' | 'narration'>,
  language: string,
): string | null {
  const own = project.narration.audition.phrase[language]
  if (own !== undefined) return own
  return language === project.languages[0] ? DEFAULT_PHRASE : null
}

/** Narration's folder in the studio folder: the cast, and each part's edits and lock. */
export const NARRATION_DIR = `${STUDIO_DIR}/narration`

/** The cast: every speaker, and how words are said. */
export const CAST_FILE = `${NARRATION_DIR}/cast.json`

/**
 * A part's narration edits (its cues), lock or record of cleaned lines in `language`: `<part>.edits.json` in the source
 * language, `<part>.<language>.edits.json` in another, so adding a language renames nothing.
 */
export function narrationFile(
  project: Pick<Project, 'languages'>,
  partId: string,
  language: string,
  kind: 'edits' | 'lock' | 'cleaned',
): string {
  const suffix = language === project.languages[0] ? '' : `.${language}`
  return `${NARRATION_DIR}/${partId}${suffix}.${kind}.json`
}

/** Music's folder in the studio folder: the edits and the lock of every track. */
export const MUSIC_DIR = `${STUDIO_DIR}/music`

/** The studio's changes to the game's tracks, by track id. */
export const MUSIC_EDITS_FILE = `${MUSIC_DIR}/edits.json`

/** The words every track is made from, the studio's own. */
export const MUSIC_STYLE_FILE = `${MUSIC_DIR}/style.json`

/** The chosen take of each track, and what it was made from. */
export const MUSIC_LOCK_FILE = `${MUSIC_DIR}/lock.json`

/** Images' folder in the studio folder: the style, the edits and the lock of every image. */
export const IMAGES_DIR = `${STUDIO_DIR}/images`

/** The style every image shares, and the studio's changes to the game's images, by image id. */
export const IMAGES_EDITS_FILE = `${IMAGES_DIR}/edits.json`

/** The chosen take of each image, and what it was made from. */
export const IMAGES_LOCK_FILE = `${IMAGES_DIR}/lock.json`

/** Sound effects' folder in the studio folder: the edits and the lock of every effect. */
export const EFFECTS_DIR = `${STUDIO_DIR}/effects`

/** The studio's changes to the game's sound effects, by effect id. */
export const EFFECTS_EDITS_FILE = `${EFFECTS_DIR}/edits.json`

/** The chosen take of each sound effect, and what it was made from. */
export const EFFECTS_LOCK_FILE = `${EFFECTS_DIR}/lock.json`

/** Meshes' folder in the studio folder: the lock of every mesh. */
export const MESHES_DIR = `${STUDIO_DIR}/meshes`

/** The words a person wrote for meshes in place of the game's. */
export const MESHES_EDITS_FILE = `${MESHES_DIR}/edits.json`

/** What the game's meshes were made from, by mesh id. */
export const MESHES_LOCK_FILE = `${MESHES_DIR}/lock.json`

/** The chosen pictures of meshes, one `<id>.png` each: the studio's own, committed. */
export const MESH_PICTURES_DIR = `${MESHES_DIR}/pictures`

/** Scenes' folder in the studio folder: each part's lock. */
export const SCENES_DIR = `${STUDIO_DIR}/scenes`

/** A part's scenes lock: the loudness each of its scenes was last measured at. */
export function scenesLockFile(partId: string): string {
  return `${SCENES_DIR}/${partId}.lock.json`
}

/** Something wrong with a file the studio reads: which file, where in it, and what. */
export interface Problem {
  file: string
  path: string
  message: string
}

/**
 * The project file `file` read as JSON (`raw`), validated: the project, or what is wrong with it. A
 * file of another version, or none, is one problem at `version`, since the rest of it is in another
 * format and every other complaint would only be noise.
 */
export function parseProject(
  file: string,
  raw: unknown,
): { ok: true; project: Project } | { ok: false; problems: Problem[] } {
  const version =
    typeof raw === 'object' && raw !== null && !Array.isArray(raw)
      ? (raw as Record<string, unknown>).version
      : undefined
  if (version !== PROJECT_VERSION) {
    return { ok: false, problems: [{ file, path: 'version', message: OLD_FORMAT }] }
  }
  const parsed = ProjectSchema.safeParse(raw)
  return parsed.success
    ? { ok: true, project: parsed.data }
    : { ok: false, problems: problemsFrom(file, parsed.error) }
}

/** Zod's issues as problems in `file`, each with its JSON path written out (`parts[0].id`). */
export function problemsFrom(file: string, error: z.ZodError): Problem[] {
  return error.issues.map((issue) => ({
    file,
    path: formatPath(issue.path),
    message: plainMessage(issue, formatPath(issue.path)),
  }))
}

const typeNames: Record<string, string> = {
  string: 'text',
  number: 'a number',
  int: 'a whole number',
  boolean: 'true or false',
  array: 'a list',
  object: 'an object',
  record: 'an object',
}

/** The limit a zod "too small" or "too big" issue broke, worded as "0 or more" or "fewer than 3 items". */
function limitOf(issue: z.core.$ZodIssueTooSmall | z.core.$ZodIssueTooBig): string {
  const small = issue.code === 'too_small'
  const limit = Number(small ? issue.minimum : issue.maximum)
  const exclusive = !issue.inclusive
  const unit = issue.origin === 'string' ? ' characters' : issue.origin === 'array' ? ' items' : ''
  if (issue.origin === 'number' || issue.origin === 'int') {
    if (exclusive) return small ? `more than ${limit}` : `less than ${limit}`
    return small ? `${limit} or more` : `${limit} or less`
  }
  if (exclusive) return small ? `more than ${limit}${unit}` : `fewer than ${limit}${unit}`
  return small ? `${limit} or more${unit}` : `${limit} or fewer${unit}`
}

/**
 * The studio's own sentence for one of zod's stock complaints (wrong size, wrong type, missing),
 * leading with the JSON path. A message the schema wrote itself is returned as it is.
 */
function plainMessage(issue: z.core.$ZodIssue, path: string): string {
  const subject = path === '' ? 'the file' : path
  if (issue.code === 'too_small' || issue.code === 'too_big') {
    if (!/^Too (small|big):/.test(issue.message)) return issue.message
    return `${subject} must be ${limitOf(issue)}`
  }
  if (issue.code === 'invalid_type' && issue.message.startsWith('Invalid input:')) {
    if (issue.message.endsWith('received undefined')) return `${subject} is missing`
    const got = /received (\w+)$/.exec(issue.message)?.[1]
    const gotText =
      got === undefined || issue.expected === 'int' ? '' : ` (it is ${typeNames[got] ?? got})`
    return `${subject} must be ${typeNames[issue.expected] ?? issue.expected}${gotText}`
  }
  if (issue.code === 'invalid_value' && /^Invalid (option|input):/.test(issue.message)) {
    const values = issue.values.map((v) => JSON.stringify(v)).join(', ')
    return issue.values.length === 1
      ? `${subject} must be ${values}`
      : `${subject} must be one of ${values}`
  }
  return issue.message
}

function formatPath(path: readonly PropertyKey[]): string {
  return path
    .map((key, index) =>
      typeof key === 'number' ? `[${key}]` : index === 0 ? String(key) : `.${String(key)}`,
    )
    .join('')
}
