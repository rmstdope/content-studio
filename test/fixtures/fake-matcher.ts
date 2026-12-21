// A stand-in for worker/match_take.py: the same requests and answers, no libraries. A path with
// "fail" in it fails; "close" scores 0.45; otherwise 0.2.
for await (const line of console) {
  if (!line.trim()) continue
  const r = JSON.parse(line)
  if (r.path.includes('fail')) {
    console.log(JSON.stringify({ id: r.id, error: 'RuntimeError: no memory' }))
  } else {
    console.log(JSON.stringify({ id: r.id, score: r.path.includes('close') ? 0.45 : 0.2 }))
  }
}
