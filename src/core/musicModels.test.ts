import { describe, expect, test } from 'bun:test'
import {
  DEFAULT_MUSIC_MODEL,
  MUSIC_MODELS,
  eachWords,
  MUSIC_GROUPS,
  canMake,
  lengthReason,
  longestFor,
  menuEntry,
  missingOnTrack,
  shortMenuLabel,
  setupShortLine,
  tooLongOnTrack,
  saveFailureHeading,
  modelLine,
  modelOfRecipe,
  musicModel,
  takePrice,
  makeTakesWords,
  takeCountEntry,
  takesButton,
  perMinuteWords,
  setupTimeLine,
  takeSeconds,
  takeTimeWords,
} from './musicModels'
import { ProjectSchema } from './project'
import { projectJson } from '../../test/helpers'

describe('the music models', () => {
  test('Balanced is the default and the recipe used before models were chosen', () => {
    expect(DEFAULT_MUSIC_MODEL).toBe('balanced')
    expect(musicModel('balanced').recipe).toBe('acestep-v15-xl-turbo+lm-4B')
  })

  test('each local model states the time measured on takes of the length it makes', () => {
    const local = MUSIC_MODELS.filter((m) => m.id !== 'eleven')
    expect(local.map((m) => [m.id, m.seconds, m.perSecond])).toEqual([
      ['balanced', 130, 0.4],
      ['quick', 65, 0.25],
      ['quickest', 38, 0.2],
      ['careful', 240, 1.35],
      ['short', 105, null],
      ['shortest', 1, null],
    ])
  })

  test('every model has its own recipe and folders', () => {
    expect(new Set(MUSIC_MODELS.map((m) => m.recipe)).size).toBe(MUSIC_MODELS.length)
    expect(MUSIC_MODELS.map((m) => m.id)).toEqual([
      'balanced',
      'quick',
      'quickest',
      'careful',
      'short',
      'shortest',
      'eleven',
    ])
    expect(musicModel('careful').folders).toEqual(['acestep-v15-xl-sft', 'acestep-5Hz-lm-4B'])
    expect(musicModel('quickest').folders).toEqual(['acestep-v15-turbo', 'acestep-5Hz-lm-1.7B'])
  })

  test('the ACE-Step models are told their steps, Careful the 50 it was judged at', () => {
    expect(MUSIC_MODELS.map((m) => [m.id, m.steps])).toEqual([
      ['balanced', 8],
      ['quick', 8],
      ['quickest', 8],
      ['careful', 50],
      ['short', null],
      ['shortest', null],
      ['eleven', null],
    ])
  })

  test('a take with no model, or with the first recipe, was made by Balanced', () => {
    expect(modelOfRecipe(undefined)?.id).toBe('balanced')
    expect(modelOfRecipe('acestep-v15-xl-sft+lm-4B')?.id).toBe('careful')
    expect(modelOfRecipe('something-else')).toBeNull()
  })

  test('a take names its model plainly, then the generator', () => {
    expect(modelLine(undefined)).toBe('Balanced · XL turbo · 4B')
    expect(modelLine('acestep-v15-turbo+lm-1.7B')).toBe('Quickest · Turbo · 1.7B')
    expect(modelLine('something-else')).toBe('something-else')
  })

  test('a menu entry says how long a take takes, and when the files are missing', () => {
    expect(menuEntry('balanced', true)).toBe('Balanced · XL turbo · 4B — about 2¼ min a take')
    expect(menuEntry('quick', true)).toBe('Quick · XL turbo · 1.7B — about 1 min a take')
    expect(menuEntry('quickest', true)).toBe('Quickest · Turbo · 1.7B — about 40 s a take')
    expect(menuEntry('careful', false)).toBe(
      'Careful · XL sft · 4B — about 4 min a take — not on this computer',
    )
  })
})

describe('the Stable Audio models', () => {
  test('are named Short and Shortest, with their own recipes and folders', () => {
    expect(modelLine('stable-audio-open-1.0')).toBe('Short · Stable Audio Open 1.0')
    expect(modelLine('stable-audio-open-small')).toBe('Shortest · Stable Audio Open Small')
    expect(musicModel('short').folders).toEqual(['stable-audio-open-1.0'])
    expect(musicModel('shortest').folders).toEqual(['stable-audio-open-small'])
  })
  test('the menus group the models under headings', () => {
    expect(MUSIC_GROUPS).toEqual([
      { heading: 'ACE-Step · any length', ids: ['balanced', 'quick', 'quickest', 'careful'] },
      { heading: 'Stable Audio · short music only', ids: ['short', 'shortest'] },
      { heading: 'ElevenLabs · in the cloud, paid', ids: ['eleven'] },
    ])
  })
  test('the longest loop is the longest piece less what a loop is made longer by', () => {
    expect(longestFor('short', 'loop')).toBe(12)
    expect(longestFor('shortest', 'loop')).toBe(0)
    expect(longestFor('short', 'stinger')).toBeNull()
    expect(longestFor('balanced', 'loop')).toBeNull()
  })
  test('every stinger can be made by every model', () => {
    for (const { id } of MUSIC_MODELS) expect(canMake(id, 'stinger', 10)).toBe(true)
  })
  test('a loop too long is refused, with the reason in the agreed words', () => {
    expect(canMake('short', 'loop', 12)).toBe(true)
    expect(canMake('short', 'loop', 13)).toBe(false)
    expect(lengthReason('short', 'loop', 90)).toBe('makes loops up to 12 s · this one is 1:30')
    expect(lengthReason('shortest', 'loop', 90)).toBe('makes no loops · this one is 1:30')
    expect(lengthReason('short', 'loop', 10)).toBeNull()
    expect(lengthReason('balanced', 'loop', 130)).toBeNull()
  })
  test('the entry shows the reason in place of the time, and the reason wins over missing', () => {
    const track = { kind: 'loop', seconds: 90 } as const
    expect(menuEntry('short', true)).toBe('Short · Stable Audio Open 1.0 — about 105 s a take')
    expect(menuEntry('shortest', true)).toBe(
      'Shortest · Stable Audio Open Small — about 1 s a take',
    )
    expect(menuEntry('short', true, track)).toBe(
      'Short · Stable Audio Open 1.0 — makes loops up to 12 s · this one is 1:30',
    )
    expect(menuEntry('short', false, track)).toBe(
      'Short · Stable Audio Open 1.0 — makes loops up to 12 s · this one is 1:30',
    )
    expect(menuEntry('short', false, { kind: 'stinger', seconds: 5 })).toBe(
      'Short · Stable Audio Open 1.0 — about 105 s a take — not on this computer',
    )
  })
  test('under a track’s menu, what the picked model cannot do', () => {
    expect(tooLongOnTrack('short', 'loop', 90)).toBe(
      'Short makes loops up to 12 s, and this one is 1:30. Pick another model for these takes.',
    )
    expect(tooLongOnTrack('shortest', 'loop', 90)).toBe(
      'Shortest makes no loops, and this one is 1:30. Pick another model for these takes.',
    )
    expect(tooLongOnTrack('short', 'loop', 10)).toBeNull()
  })
  test('each take takes about this many seconds', () => {
    expect(eachWords('short')).toBe('about 105 seconds each')
  })
  test('Setup says what a short default means, and how many loops it leaves out', () => {
    const loops = [10, 90, 100, 130]
    expect(setupShortLine('short', loops)).toBe(
      'Short makes stingers, and loops up to 12 s. 3 loops are longer: their takes will need another model, picked on their page.',
    )
    expect(setupShortLine('short', [10, 30])).toBe(
      'Short makes stingers, and loops up to 12 s. 1 loop is longer: its takes will need another model, picked on their page.',
    )
    expect(setupShortLine('short', [10])).toBe('Short makes stingers, and loops up to 12 s.')
    expect(setupShortLine('shortest', [20, 90])).toBe(
      'Shortest makes stingers, and no loops. 2 loops will need another model, picked on their page.',
    )
    expect(setupShortLine('shortest', [5])).toBe(
      'Shortest makes stingers, and no loops. 1 loop will need another model, picked on their page.',
    )
    expect(setupShortLine('shortest', [])).toBe('Shortest makes stingers, and no loops.')
    expect(setupShortLine('balanced', loops)).toBeNull()
  })
})

describe('Eleven Music', () => {
  test('is ElevenLabs’ model, in the cloud, with no folders and a length up to ten minutes', () => {
    expect(musicModel('eleven')).toMatchObject({
      family: 'elevenlabs',
      name: 'Eleven Music',
      generator: 'ElevenLabs, in the cloud',
      recipe: 'eleven-music-v2.5',
      folders: [],
      download: null,
      longest: 600,
    })
    expect(longestFor('eleven', 'loop')).toBe(565)
    expect(modelLine('eleven-music-v2.5')).toBe('Eleven Music · ElevenLabs, in the cloud')
  })
  test('has a menu group of its own, last', () => {
    expect(MUSIC_GROUPS.at(-1)).toEqual({
      heading: 'ElevenLabs · in the cloud, paid',
      ids: ['eleven'],
    })
  })
  test('needs a key where a local model needs its files', () => {
    expect(menuEntry('eleven', false)).toBe(
      'Eleven Music · ElevenLabs, in the cloud — about 1 min a take, $0.15 a minute of music — needs an ElevenLabs key',
    )
    expect(shortMenuLabel('eleven', false)).toBe('Eleven Music — needs an ElevenLabs key')
    expect(missingOnTrack('eleven')).toBe(
      'Eleven Music needs an ElevenLabs key. Pick another model for these takes, or see Setup for where the key goes.',
    )
  })
  test('is a model the project file may name', () => {
    expect(
      ProjectSchema.safeParse(
        projectJson({
          music: {
            from: { part: 'l/{part}.json', shared: 's.json' },
            clips: 'c',
            manifest: 'm.json',
            model: 'eleven',
          },
        }),
      ).success,
    ).toBe(true)
  })
})

describe('what a take costs', () => {
  const loop90 = { kind: 'loop', seconds: 90 } as const
  const stinger = { kind: 'stinger', seconds: 6 } as const
  test('Eleven Music charges by the minute for all it makes: a loop’s extra 35 s too', () => {
    expect(takePrice('eleven', loop90)).toBeCloseTo(0.3125)
    expect(takePrice('eleven', stinger)).toBeCloseTo(0.025)
    expect(takePrice('balanced', loop90)).toBeNull()
    expect(perMinuteWords('eleven')).toBe('$0.15 a minute')
    expect(perMinuteWords('short')).toBeNull()
  })
  test('the menus give a paid model’s price beside its time', () => {
    expect(menuEntry('eleven', true, loop90)).toBe(
      'Eleven Music · ElevenLabs, in the cloud — about 1 min and $0.31 a take',
    )
    expect(menuEntry('eleven', true)).toBe(
      'Eleven Music · ElevenLabs, in the cloud — about 1 min a take, $0.15 a minute of music',
    )
    expect(menuEntry('eleven', false, stinger)).toBe(
      'Eleven Music · ElevenLabs, in the cloud — about 1 min and $0.03 a take — needs an ElevenLabs key',
    )
    expect(shortMenuLabel('eleven', true, loop90)).toBe(
      'Eleven Music — about 1 min and $0.31 a take',
    )
    expect(menuEntry('balanced', true, loop90)).toBe(
      'Balanced · XL turbo · 4B — about 2¼ min a take',
    )
  })
  test('a loop of a minute is $0.24 a take, and two more $0.48', () => {
    const minute = { kind: 'loop', seconds: 60 } as const
    expect(shortMenuLabel('eleven', true, minute)).toBe(
      'Eleven Music — about 1 min and $0.24 a take',
    )
    expect(takesButton(makeTakesWords(2, true), 'eleven', minute, 2)).toBe(
      'Make 2 more takes · $0.48',
    )
  })
  test('a button that makes takes says what they cost, and a free one does not', () => {
    expect(takesButton('More takes', 'eleven', loop90, 2)).toBe('More takes · $0.62')
    expect(takesButton('Make 2 takes', 'eleven', stinger, 2)).toBe('Make 2 takes · $0.06')
    expect(takesButton('More takes', 'balanced', loop90, 2)).toBe('More takes')
  })
})

describe('the count menu and the make button', () => {
  const loop90 = { kind: 'loop', seconds: 90 } as const
  test('a count entry says the count, singular for one, and the total on a paid model', () => {
    expect(takeCountEntry(1, 'balanced', loop90)).toBe('1 take')
    expect(takeCountEntry(6, 'balanced', loop90)).toBe('6 takes')
    expect(takeCountEntry(1, 'eleven', loop90)).toBe('1 take · $0.31')
    expect(takeCountEntry(3, 'eleven', loop90)).toBe('3 takes · $0.93')
    expect(takeCountEntry(6, 'eleven', loop90)).toBe('6 takes · $1.86')
  })
  test('the make button names the count, first batch or later', () => {
    expect(makeTakesWords(3, false)).toBe('Make 3 takes')
    expect(makeTakesWords(1, false)).toBe('Make 1 take')
    expect(makeTakesWords(3, true)).toBe('Make 3 more takes')
    expect(makeTakesWords(1, true)).toBe('Make 1 more take')
    expect(takesButton(makeTakesWords(3, true), 'eleven', loop90, 3)).toBe(
      'Make 3 more takes · $0.93',
    )
  })
})

describe('the words around the menus', () => {
  test('how long each take takes, for the empty state', () => {
    expect(eachWords('balanced')).toBe('about 2¼ minutes each')
    expect(eachWords('quick')).toBe('about 1 minute each')
    expect(eachWords('quickest')).toBe('about 40 seconds each')
    expect(eachWords('shortest')).toBe('about 1 second each')
    expect(eachWords('eleven')).toBe('about 1 minute each')
  })
  test('a model missing here, under a track’s menu', () => {
    expect(missingOnTrack('careful')).toBe(
      "Careful isn't on this computer. Pick another model for these takes, or see Setup for how to download it.",
    )
  })
  test('a failed save names the model picked', () => {
    expect(saveFailureHeading('quick')).toBe('Quick could not be saved as the music model.')
  })
})

describe('music.model in the project file', () => {
  const music = {
    from: { part: 'l/{part}.json', shared: 's.json' },
    clips: 'c',
    manifest: 'm.json',
  }
  test('accepts a known model, and none', () => {
    const known = projectJson({ music: { ...music, model: 'careful' } })
    expect(ProjectSchema.safeParse(known).success).toBe(true)
    expect(ProjectSchema.safeParse(projectJson({ music })).success).toBe(true)
  })
  test('accepts the Stable Audio models', () => {
    for (const model of ['short', 'shortest']) {
      expect(ProjectSchema.safeParse(projectJson({ music: { ...music, model } })).success).toBe(
        true,
      )
    }
  })
  test('refuses an unknown one, naming where', () => {
    const result = ProjectSchema.safeParse(projectJson({ music: { ...music, model: 'huge' } }))
    expect(result.success).toBe(false)
    expect(result.error?.issues[0]?.path).toEqual(['music', 'model'])
  })
})

describe('the closed menu’s short label', () => {
  const loop90 = { kind: 'loop', seconds: 90 } as const
  test('the plain name and the time', () => {
    expect(shortMenuLabel('balanced', true)).toBe('Balanced — about 2¼ min a take')
    expect(shortMenuLabel('careful', true)).toBe('Careful — about 4 min a take')
    expect(shortMenuLabel('quick', true)).toBe('Quick — about 1 min a take')
    expect(shortMenuLabel('short', true)).toBe('Short — about 105 s a take')
  })
  test('a missing model says so in place of the time', () => {
    expect(shortMenuLabel('careful', false)).toBe('Careful — not on this computer')
  })
  test('a model too short for the track says what it makes, without the length, and wins', () => {
    expect(shortMenuLabel('short', true, loop90)).toBe('Short — makes loops up to 12 s')
    expect(shortMenuLabel('short', false, loop90)).toBe('Short — makes loops up to 12 s')
    expect(shortMenuLabel('shortest', true, loop90)).toBe('Shortest — makes no loops')
    expect(shortMenuLabel('short', true, { kind: 'stinger', seconds: 5 })).toBe(
      'Short — about 105 s a take',
    )
  })
})

describe('how long a take of a track takes', () => {
  const follows = ['balanced', 'quick', 'quickest', 'careful'] as const
  const loop = (seconds: number) => ({ kind: 'loop', seconds }) as const
  const stinger = { kind: 'stinger', seconds: 5 } as const

  test('grows with the length for ACE-Step, and a stinger takes much less', () => {
    for (const id of follows) {
      expect(takeSeconds(id, loop(60))).toBe(musicModel(id).seconds)
      expect(takeSeconds(id, loop(80))).toBeGreaterThan(takeSeconds(id, loop(60)))
      expect(takeSeconds(id, stinger)).toBeLessThan(takeSeconds(id, loop(60)))
      expect(takeSeconds(id, stinger)).toBeGreaterThan(0)
    }
  })

  test('with no track it is the time for a loop that plays 1:00', () => {
    for (const id of follows) expect(takeSeconds(id)).toBe(takeSeconds(id, loop(60)))
  })

  test('Short, Shortest and Eleven Music take the same whatever the length', () => {
    for (const id of ['short', 'shortest', 'eleven'] as const) {
      for (const track of [loop(12), loop(180), stinger]) {
        expect(takeSeconds(id, track)).toBe(musicModel(id).seconds)
      }
    }
  })

  test('a stated time is in 5 s steps, then quarter minutes, then whole minutes', () => {
    expect([1, 8, 52, 57, 58].map(takeTimeWords)).toEqual(['5 s', '10 s', '50 s', '55 s', '1 min'])
    expect([60, 75, 105, 195, 236, 292].map(takeTimeWords)).toEqual([
      '1 min',
      '1¼ min',
      '1¾ min',
      '3¼ min',
      '4 min',
      '4¾ min',
    ])
    expect([293, 300, 329, 330, 420].map(takeTimeWords)).toEqual([
      '5 min',
      '5 min',
      '5 min',
      '6 min',
      '7 min',
    ])
  })

  test('the menus and the empty track state the time for this track', () => {
    for (const id of follows) {
      const words = takeTimeWords(takeSeconds(id, loop(180)))
      expect(menuEntry(id, true, loop(180))).toEndWith(`— about ${words} a take`)
      expect(shortMenuLabel(id, true, loop(180))).toEndWith(`— about ${words} a take`)
      expect(eachWords(id, loop(180))).toBe(
        `about ${words
          .replace(/ s$/, ' seconds')
          .replace(/^1 min$/, '1 minute')
          .replace(/ min$/, ' minutes')} each`,
      )
    }
    expect(menuEntry('short', true, stinger)).toEndWith('about 105 s a take')
    expect(eachWords('careful', loop(180))).toBe('about 7 minutes each')
    expect(eachWords('balanced', stinger)).toBe('about 1½ minutes each')
  })

  test('Setup says whose time it states, only for the models that follow the length', () => {
    for (const id of follows) {
      expect(setupTimeLine(id)).toBe(
        'Times are for a loop that plays 1:00. A longer one takes longer.',
      )
    }
    for (const id of ['short', 'shortest', 'eleven'] as const) expect(setupTimeLine(id)).toBeNull()
  })
})

describe('a PC’s menu words', () => {
  const time = { seconds: 100, perSecond: 0.5 }
  const loop = { kind: 'loop' as const, seconds: 60 }

  test('state the time measured there', () => {
    expect(takeSeconds('balanced', loop, time)).toBe(100)
    expect(takeSeconds('balanced', { kind: 'loop', seconds: 80 }, time)).toBe(110)
    expect(menuEntry('balanced', true, loop, { time })).toBe(
      'Balanced · XL turbo · 4B — about 1¾ min a take',
    )
    expect(eachWords('balanced', loop, time)).toBe('about 1¾ minutes each')
  })

  test('say a model waits for the card, whether or not it is downloaded', () => {
    const here = { noCard: true as const }
    expect(menuEntry('careful', false, loop, here)).toBe(
      'Careful · XL sft · 4B — about 4 min a take — needs the NVIDIA card',
    )
    expect(shortMenuLabel('careful', true, loop, here)).toBe('Careful — needs the NVIDIA card')
  })
})

describe('a music model on a PC without git', () => {
  const loop = { kind: 'loop' as const, seconds: 60 }

  test('is marked in the open and the closed menu', () => {
    expect(menuEntry('balanced', true, loop, { noGit: true })).toEndWith(' — needs git')
    expect(shortMenuLabel('balanced', true, loop, { noGit: true })).toBe('Balanced — needs git')
  })
})
