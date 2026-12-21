/**
 * A stand-in for worker/voice.py in tests: the print of "<n>.wav" is [n, 1], an error for
 * "fail.wav".
 */
import { basename } from 'node:path'

for await (const line of console) {
  if (!line.trim()) continue
  const { id, path } = JSON.parse(line) as { id: string; path: string }
  const name = basename(path).replace(/\.\w+$/, '')
  if (name === 'fail') {
    console.log(JSON.stringify({ id, error: 'RuntimeError: bad audio' }))
    continue
  }
  console.log(JSON.stringify({ id, print: [Number(name) || 0, 1] }))
}
