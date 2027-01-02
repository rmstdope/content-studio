import { describe, expect, it } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  MakeMeshTakesBody,
  meshFailure,
  meshPrompt,
  meshStatus,
  meshTimeText,
  partStates,
  takeSecondsLeft,
  type ChosenMeshState,
  type MeshStanding,
  armsMissing,
  MeshTurnBody,
} from './meshTakes'

const mesh: ChosenMeshState = {
  n: 1,
  here: true,
  inGame: true,
  fileExists: true,
  changed: false,
  anotherPicture: null,
  madeFrom: 1,
}
const standing = (of: Partial<ChosenMeshState> | null, takes = true): MeshStanding => ({
  chosen: { picture: { n: 1, here: true }, mesh: of && { ...mesh, ...of } },
  takes,
})

describe('meshStatus', () => {
  it('says the first thing that applies', () => {
    const broken = standing({ fileExists: false, changed: true, anotherPicture: 2 })
    expect(meshStatus(broken, { making: 2, failed: true })).toEqual({ kind: 'making', takes: 2 })
    expect(meshStatus(broken)).toEqual({ kind: 'missing' })
    expect(meshStatus(standing({ changed: true, anotherPicture: 2 }))).toEqual({ kind: 'changed' })
    expect(meshStatus(standing({ anotherPicture: 2 }))).toEqual({ kind: 'another-picture' })
    expect(meshStatus(standing({}), { making: 0, failed: true })).toEqual({ kind: 'in-game' })
    expect(meshStatus(standing({ inGame: false }))).toEqual({ kind: 'mesh-chosen' })
    // A robe that moves the old way: after what else is amiss, and a waiting choice before it.
    expect(meshStatus(standing({ movesOld: true }))).toEqual({ kind: 'choose-again' })
    expect(meshStatus(standing({ movesOld: true, changed: true }))).toEqual({ kind: 'changed' })
    expect(meshStatus(standing({ movesOld: true, fileExists: false }))).toEqual({ kind: 'missing' })
    const behind = { n: 1, here: true, fileExists: true, movesOld: true as const }
    expect(meshStatus(standing({ inGame: false, behind }))).toEqual({ kind: 'mesh-chosen' })
    expect(meshStatus(standing(null), { making: 0, failed: true })).toEqual({ kind: 'failed' })
    expect(meshStatus(standing(null))).toEqual({ kind: 'picture-chosen' })
    expect(meshStatus({ chosen: { picture: null, mesh: null }, takes: true })).toEqual({
      kind: 'not-chosen',
    })
    expect(meshStatus({ chosen: { picture: null, mesh: null }, takes: false })).toEqual({
      kind: 'none-yet',
    })
    expect(meshStatus({ chosen: null, takes: true })).toEqual({ kind: 'unknown' })
  })
})

describe('the parts of a take', () => {
  it('ticks the picture of a mesh from the start and marks the part running', () => {
    const parts = partStates('mesh', new Set(['mesh', 'colour', 'solid']), 'clean')
    expect(parts.map((p) => p.state)).toEqual(['done', 'done', 'done', 'now', 'todo'])
  })

  it('counts the time of the steps left, less the running one', () => {
    const figure = () => 100
    expect(takeSecondsLeft('picture', figure, new Set(), null, 0)).toBe(200)
    expect(takeSecondsLeft('picture', figure, new Set(), 'concept', 40)).toBe(160)
    expect(takeSecondsLeft('picture', figure, new Set(['concept']), 'cutout', 900)).toBe(5)
  })
})

describe('the words', () => {
  it('writes times as the pages do', () => {
    expect(meshTimeText(80)).toBe('1 min 20 s')
    expect(meshTimeText(240)).toBe('4 min')
    expect(meshTimeText(42)).toBe('40 s')
  })

  it('says why a take could not be made', () => {
    expect(meshFailure('mesh', 'solid', 'Blender closed before it was done.')).toBe(
      'Cleaning it up stopped: Blender closed before it was done.',
    )
    expect(meshFailure('picture', 'concept', 'RuntimeError: [metal] Out of memory')).toBe(
      'The picture model ran out of memory.',
    )
    expect(meshFailure('mesh', 'clean', 'RuntimeError: [metal] Out of memory')).toBe(
      'The picture model ran out of memory.',
    )
  })

  it('frames the game’s words by kind', () => {
    expect(meshPrompt('A guard.', 'humanoid')).toStartWith('A guard. The whole body')
    // An "A-pose" alone was drawn with the arms hanging, and no skeleton fits such a mesh.
    expect(meshPrompt('A guard.', 'humanoid')).toContain(
      'both arms stretched down and out to the sides, away from the body',
    )
    // With the arms held out the head was drawn blank, as a mannequin's, unless a face is asked for.
    expect(meshPrompt('A guard.', 'humanoid')).toContain('a face with eyes, a nose and a mouth')
    expect(meshPrompt('A barrel.', 'prop')).not.toContain('face')
    expect(meshPrompt('A wolf.', 'creature')).not.toContain('face')
  })
})

describe('MakeMeshTakesBody', () => {
  it('allows ten pictures and four meshes at once', () => {
    expect(MakeMeshTakesBody.safeParse({ stage: 'picture', count: 10 }).success).toBe(true)
    expect(MakeMeshTakesBody.safeParse({ stage: 'mesh', count: 5 }).success).toBe(false)
  })
})

describe('a request for takes made from a take', () => {
  const like = { take: 3, closeness: 'similar' }
  const change = { take: 3, instruction: 'Make the lock dark iron' }
  const area = { x: 0.4, y: 0.4, width: 0.1, height: 0.1 }

  it('takes one way of one picture take', () => {
    expect(MakeMeshTakesBody.safeParse({ stage: 'picture', count: 4, like }).success).toBe(true)
    expect(
      MakeMeshTakesBody.safeParse({ stage: 'picture', count: 4, change: { ...change, area } })
        .success,
    ).toBe(true)
  })

  it('refuses both ways, a mesh made from a take and words that say nothing', () => {
    for (const body of [
      { stage: 'picture', count: 1, like, change },
      { stage: 'mesh', count: 1, like },
      { stage: 'picture', count: 1, change: { take: 3, instruction: '  ' } },
    ]) {
      expect(MakeMeshTakesBody.safeParse(body).success).toBe(false)
    }
  })
})

describe('a request to adjust a take', () => {
  const adjust = {
    take: 3,
    height: 0.8,
    detail: 'high',
    texture: 1024,
    colour: 'own',
    facing: 'left',
  }

  it('asks one mesh take of one take, with all five settings', () => {
    const ask = (body: object) => MakeMeshTakesBody.safeParse(body).success
    expect(ask({ stage: 'mesh', count: 1, adjust })).toBe(true)
    expect(ask({ stage: 'mesh', count: 2, adjust })).toBe(false)
    expect(ask({ stage: 'picture', count: 1, adjust })).toBe(false)
    expect(ask({ stage: 'mesh', count: 1, adjust: { ...adjust, height: 0 } })).toBe(false)
    expect(ask({ stage: 'mesh', count: 1, adjust: { ...adjust, facing: 'up' } })).toBe(false)
    expect(ask({ stage: 'mesh', count: 1, adjust: { ...adjust, texture: 2048 } })).toBe(false)
  })
})

describe('a mesh no skeleton fits', () => {
  // The sentence is the rig step's, so this holds the two together.
  const script = readFileSync(join(import.meta.dir, '../../blender/rig_humanoid.py'), 'utf8')
  const sentence = /said = "(One of its %s [^"]+)"/.exec(script)![1]!

  it('is told by which part could not be found', () => {
    expect(armsMissing(sentence.replace('%s', 'arms'))).toBe(true)
    expect(armsMissing(sentence.replace('%s', 'feet'))).toBe(false)
  })

  it('is turned only a way that changes something', () => {
    expect(MeshTurnBody.safeParse({ n: 1, facing: 'away' }).success).toBe(true)
    expect(MeshTurnBody.safeParse({ n: 1, facing: 'towards' }).success).toBe(false)
  })
})
