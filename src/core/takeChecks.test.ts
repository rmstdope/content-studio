import { describe, expect, it } from 'bun:test'
import {
  chipOf,
  checkFailedLine,
  checkPrompt,
  findLine,
  findsOf,
  joinThings,
  letteringPrompt,
  parseFinding,
  seesThing,
  thingPrompt,
  withLettering,
} from './takeChecks'

describe('parseFinding', () => {
  it('reads the model’s JSON answer', () => {
    expect(
      parseFinding('{"lettering":"THE INN","frame":true,"fold":false,"missing":["the feather"]}'),
    ).toEqual({ lettering: 'THE INN', frame: true, missing: ['the feather'] })
  })

  it('finds the JSON among other words and code fences', () => {
    expect(parseFinding('Sure:\n```json\n{"lettering":true,"frame":false}\n```')).toEqual({
      lettering: true,
    })
  })

  it('reads the words "true" and "false" as booleans', () => {
    expect(
      parseFinding(
        '```json\n{"lettering": "false", "frame": "false", "fold": "false", "missing": []}\n```',
      ),
    ).toEqual({})
    expect(parseFinding('{"lettering":"true","frame":"True","fold":"false"}')).toEqual({
      lettering: true,
      frame: true,
    })
  })

  it('reads the words none, no and null as no lettering', () => {
    for (const w of ['none', 'No', 'null', 'None.']) {
      expect(parseFinding(`{"lettering":"${w}"}`)).toEqual({})
    }
  })

  it('reads no lettering, an empty string and false alike as none', () => {
    expect(parseFinding('{"lettering":null,"frame":false,"fold":false,"missing":[]}')).toEqual({})
    expect(parseFinding('{"lettering":""}')).toEqual({})
    expect(parseFinding('{"lettering":false}')).toEqual({})
  })

  it('reads lettering on several signs, answered as a list', () => {
    expect(
      parseFinding(
        '{"lettering": ["Borcha", "Deer Inn"], "frame": false, "fold": false, "missing": []}',
      ),
    ).toEqual({ lettering: 'Borcha, Deer Inn' })
  })

  it('reads a list of no lettering as none', () => {
    expect(parseFinding('{"lettering": []}')).toEqual({})
    expect(parseFinding('{"lettering": ["", "none"]}')).toEqual({})
  })

  it('reads true, false and null inside a list as they are read alone', () => {
    expect(parseFinding('{"lettering": ["INN", true]}')).toEqual({ lettering: 'INN' })
    expect(parseFinding('{"lettering": ["INN", "false", null]}')).toEqual({ lettering: 'INN' })
    expect(parseFinding('{"lettering": ["true"]}')).toEqual({ lettering: true })
    expect(parseFinding('{"lettering": [true, false]}')).toEqual({ lettering: true })
    expect(parseFinding('{"lettering": ["false"]}')).toEqual({})
    expect(parseFinding('{"lettering": [false, null]}')).toEqual({})
  })

  it('keeps a sign reading No beside other writing', () => {
    expect(parseFinding('{"lettering": ["NO", "ENTRY"]}')).toEqual({ lettering: 'NO, ENTRY' })
  })

  // One key off its shape costs that key, not the answer.
  const good = { lettering: 'INN', frame: true, fold: true, missing: ['the egg'] }
  const offShape = [
    ['lettering', { text: 'INN' }],
    ['lettering', 3],
    ['lettering', [['INN']]],
    ['frame', 'yes'],
    ['frame', 1],
    ['fold', 'maybe'],
    ['fold', []],
    ['missing', 'the egg'],
    ['missing', ['the egg', 3]],
  ] as const
  it.each(offShape)('keeps the other keys when %s is %p', (key, value) => {
    const { [key]: _left, ...others } = good
    expect(parseFinding(JSON.stringify({ ...good, [key]: value }))).toEqual(others)
  })

  it('gives null when none of the keys the caller uses could be read', () => {
    const answer = '{"lettering":"INN","frame":"yes","fold":"no","missing":"the egg"}'
    expect(parseFinding(answer, ['frame', 'fold', 'missing'])).toBeNull()
    expect(parseFinding('{"lettering":3,"frame":false}', ['lettering'])).toBeNull()
    expect(parseFinding('{"lettering":"INN","frame":"yes"}', ['lettering'])).toEqual({
      lettering: 'INN',
    })
  })

  it('counts a null beside an unreadable key as read, and takes an absent key as said', () => {
    expect(parseFinding('{"lettering":3,"frame":null}')).toEqual({})
    expect(parseFinding('{"frame":false}', ['lettering'])).toEqual({})
  })

  it('gives null for an answer that is not one', () => {
    expect(parseFinding('I cannot tell')).toBeNull()
    expect(parseFinding('{"frame":"maybe"}')).toBeNull()
    expect(parseFinding('{"missing":"the egg"}')).toBeNull()
  })
})

describe('parseFinding on an answer cut off before its object closed', () => {
  const breaks = '\n'.repeat(40)

  it('reads the lettering the model had written', () => {
    for (const answer of [
      `{"lettering": "APOTHECHIURIS"${breaks}`,
      `{"lettering": "APOTHECHIURIS",${breaks}`,
      `{"lettering": "APOTHECHIURIS${breaks}`,
      `{"lettering": "APOTHECHIURIS${'\\n'.repeat(40)}`,
      `\`\`\`json\n{\n  "lettering": "APOTHECHIURIS",${breaks}`,
    ]) {
      expect(parseFinding(answer)).toEqual({ lettering: 'APOTHECHIURIS' })
    }
  })

  it('reads lettering cut off inside a list, or after a quote or a brace of its own', () => {
    expect(parseFinding(`{"lettering": ["APOTHECA", "HERBS"${breaks}`)).toEqual({
      lettering: 'APOTHECA, HERBS',
    })
    expect(parseFinding(`{"lettering": ["APOTHECA", "HER`)).toEqual({ lettering: 'APOTHECA, HER' })
    expect(parseFinding(`{"lettering": "THE \\"OLD\\" {INN}${breaks}`)).toEqual({
      lettering: 'THE "OLD" {INN}',
    })
    expect(parseFinding(`{"lettering": "INN\\`)).toEqual({ lettering: 'INN' })
    expect(parseFinding(`{"lettering": "INN \\u00`)).toEqual({ lettering: 'INN' })
  })

  it('reads that there is writing from a cut-off true', () => {
    expect(parseFinding(`{"lettering": true,${breaks}`)).toEqual({ lettering: true })
  })

  it('gives null when no lettering was read before the cut', () => {
    for (const answer of [
      '{',
      `{"lettering":${breaks}`,
      `{"lettering": "${breaks}`,
      `{"lettering": [${breaks}`,
      `{"lettering": false,${breaks}`,
      `{"lettering": "none",${breaks}`,
      `{"frame": true,${breaks}`,
    ]) {
      expect(parseFinding(answer)).toBeNull()
    }
  })

  it('does not read a closed object that is not JSON', () => {
    expect(parseFinding('{"lettering": "INN",}')).toBeNull()
    expect(parseFinding('```json\n{"lettering": "INN",}\n```')).toBeNull()
  })
})

describe('findsOf', () => {
  it('lists the finds in the order lettering, frame, fold, missing', () => {
    expect(
      findsOf({ missing: ['the egg'], fold: true, frame: true, lettering: 'INN' }).map(
        (f) => f.kind,
      ),
    ).toEqual(['lettering', 'frame', 'fold', 'missing'])
  })

  it('lists nothing for nothing found, and no empty missing list', () => {
    expect(findsOf({})).toEqual([])
    expect(findsOf({ missing: [] })).toEqual([])
  })

  it('leaves the frame out of a take whose edges are cut off', () => {
    expect(findsOf({ frame: true, fold: true }, true)).toEqual([{ kind: 'fold' }])
  })
})

describe('the words', () => {
  it('writes the chips', () => {
    expect(
      findsOf({ lettering: true, frame: true, fold: true, missing: ['a', 'b'] }).map(chipOf),
    ).toEqual(['lettering', 'frame', 'fold', 'missing 2'])
  })

  it('writes the lines', () => {
    const lines = findsOf({
      lettering: 'THE INN',
      frame: true,
      fold: true,
      missing: ['the egg', 'the feather', 'the rafter'],
    }).map(findLine)
    expect(lines).toEqual([
      'Lettering: “THE INN”.',
      'A frame or border round the picture.',
      'A fold down the middle, like an open book.',
      'Missing from the description: the egg, the feather and the rafter.',
    ])
    expect(findLine({ kind: 'lettering', text: null })).toBe('Lettering on the picture.')
    expect(findLine({ kind: 'missing', things: ['the feather'] })).toBe(
      'Missing from the description: the feather.',
    )
  })

  it('joins with commas and "and"', () => {
    expect(joinThings(['a'])).toBe('a')
    expect(joinThings(['a', 'b'])).toBe('a and b')
    expect(joinThings(['a', 'b', 'c'])).toBe('a, b and c')
  })

  it('writes a failed check in one sentence', () => {
    expect(checkFailedLine('the checking model stopped with exit code 1')).toBe(
      'This take couldn’t be checked: the checking model stopped with exit code 1.',
    )
    expect(checkFailedLine('it ran out of memory.')).toBe(
      'This take couldn’t be checked: it ran out of memory.',
    )
  })
})

describe('checkPrompt', () => {
  it('carries the description and asks for JSON', () => {
    const prompt = checkPrompt('An inn with an egg on the table')
    expect(prompt).toContain('An inn with an egg on the table')
    expect(prompt).toContain('"missing"')
  })
})

describe('letteringPrompt', () => {
  it('asks about writing alone, garbled writing included', () => {
    const prompt = letteringPrompt('  An inn with a stag on the sign  ')
    expect(prompt).toContain('"""An inn with a stag on the sign"""')
    expect(prompt).toContain('marks that look like writing')
    expect(prompt).not.toContain('"missing"')
  })
})

describe('withLettering', () => {
  it('takes the lettering from the look at the writing and the rest from the first', () => {
    expect(withLettering({ frame: true, missing: ['the egg'] }, { lettering: true })).toEqual({
      frame: true,
      missing: ['the egg'],
      lettering: true,
    })
    expect(withLettering({ lettering: 'INN', fold: true }, { lettering: 'THE INN' })).toEqual({
      fold: true,
      lettering: 'THE INN',
    })
  })

  it('marks no lettering when the second look sees none', () => {
    expect(withLettering({ lettering: 'INN', frame: true }, {})).toEqual({ frame: true })
  })
})

describe('withLettering after a first answer that was cut off', () => {
  it('keeps its lettering when the second look sees none, and not otherwise', () => {
    expect(withLettering({ lettering: 'INN' }, {}, true)).toEqual({ lettering: 'INN' })
    expect(withLettering({ lettering: 'INN' }, { lettering: 'THE INN' }, true)).toEqual({
      lettering: 'THE INN',
    })
    expect(withLettering({}, {}, true)).toEqual({})
  })
})

describe('asking about one missing thing', () => {
  it('asks whether the thing can be seen', () => {
    expect(thingPrompt('lanterns')).toBe(
      'Can you see lanterns in this picture? Answer with one word, yes or no.',
    )
  })

  it('takes only a yes as seeing it, so an unclear answer keeps the mark', () => {
    for (const yes of ['Yes', 'yes.', ' **Yes**, there are.']) expect(seesThing(yes)).toBe(true)
    for (const no of ['No.', '', 'Yesterday', 'I cannot tell.', 'no, yes'])
      expect(seesThing(no)).toBe(false)
  })
})
