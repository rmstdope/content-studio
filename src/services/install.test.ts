import { describe, expect, it } from 'bun:test'
import { installFfmpeg } from './install'

describe('installFfmpeg', () => {
  it('gives the command of the computer the studio runs on', () => {
    expect(installFfmpeg()).toBe(
      process.platform === 'linux' ? 'sudo apt install ffmpeg' : 'brew install ffmpeg',
    )
  })
})
