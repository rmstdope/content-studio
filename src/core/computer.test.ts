import { describe, expect, it } from 'bun:test'
import { cardsSentence, computerKind, installCommand, parseCards } from './computer'

describe('computerKind', () => {
  it('tells a Mac with Apple silicon, a Linux PC and the rest apart', () => {
    expect(computerKind('darwin', 'arm64')).toBe('mac')
    expect(computerKind('linux', 'x64')).toBe('linux')
    expect(computerKind('darwin', 'x64')).toBe('other')
    expect(computerKind('win32', 'x64')).toBe('other')
  })
})

describe('installCommand', () => {
  it('gives brew on a Mac and Ubuntu commands on Linux', () => {
    expect(installCommand('ffmpeg', 'mac')).toBe('brew install ffmpeg')
    expect(installCommand('uv', 'mac')).toBe('brew install uv')
    expect(installCommand('uv', 'other')).toBe('brew install uv')
    expect(installCommand('ffmpeg', 'linux')).toBe('sudo apt install ffmpeg')
    expect(installCommand('uv', 'linux')).toBe('curl -LsSf https://astral.sh/uv/install.sh | sh')
  })
})

describe('the NVIDIA cards', () => {
  const two = 'NVIDIA GeForce RTX 5060 Ti, 16311\nNVIDIA GeForce RTX 5060 Ti, 16311\n'

  it('reads one card to a line of nvidia-smi', () => {
    expect(parseCards(two)).toEqual([
      { name: 'GeForce RTX 5060 Ti', memoryMiB: 16311 },
      { name: 'GeForce RTX 5060 Ti', memoryMiB: 16311 },
    ])
  })

  it('reads no card from anything else', () => {
    expect(parseCards('')).toEqual([])
    expect(parseCards('No devices were found\n')).toEqual([])
    expect(parseCards('NVIDIA GeForce RTX 3090, [N/A]\n')).toEqual([])
  })

  it('says how many there are, their name and their memory', () => {
    expect(cardsSentence(parseCards(two))).toBe('2 × GeForce RTX 5060 Ti, 16 GB each.')
    expect(cardsSentence(parseCards(two).slice(0, 1))).toBe('GeForce RTX 5060 Ti, 16 GB.')
    expect(
      cardsSentence([
        ...parseCards(two).slice(0, 1),
        { name: 'GeForce RTX 3090', memoryMiB: 24576 },
      ]),
    ).toBe('GeForce RTX 5060 Ti, 16 GB and GeForce RTX 3090, 24 GB.')
  })
})
