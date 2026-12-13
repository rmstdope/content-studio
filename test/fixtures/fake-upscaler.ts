// A stand-in for worker/upscale.py: the same requests and answers, nearest-neighbour instead of a
// model. A request whose weights are named "fail" fails; every answer counts the requests so far.
import { readFileSync, writeFileSync } from 'node:fs'

let requests = 0
for await (const line of console) {
  if (!line.trim()) continue
  const r = JSON.parse(line)
  requests++
  if (r.weights.endsWith('fail')) {
    console.log(JSON.stringify({ id: r.id, error: 'RuntimeError: no memory' }))
    continue
  }
  const source = readFileSync(r.input)
  const out = new Uint8Array(r.outWidth * r.outHeight * 3)
  for (let y = 0; y < r.outHeight; y++) {
    const sy = Math.floor((y * r.height) / r.outHeight)
    for (let x = 0; x < r.outWidth; x++) {
      const from = (sy * r.width + Math.floor((x * r.width) / r.outWidth)) * 3
      out.set(source.subarray(from, from + 3), (y * r.outWidth + x) * 3)
    }
  }
  // The first byte says which request this was, so a test can tell a kept answer from a new one.
  out[0] = requests
  writeFileSync(r.output, out)
  console.log(JSON.stringify({ id: r.id }))
}
