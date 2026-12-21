// A stand-in for worker/measure_take.py: the same requests and answers, no libraries. A path with
// "fail" in it fails; one with "voice" is heard to have a voice; "slow" is 112 bpm in A minor;
// otherwise 85 bpm in D major.
for await (const line of console) {
  if (!line.trim()) continue
  const r = JSON.parse(line)
  if (r.path.includes('fail')) {
    console.log(JSON.stringify({ id: r.id, error: 'RuntimeError: no memory' }))
  } else {
    const slow = r.path.includes('slow')
    console.log(
      JSON.stringify({
        id: r.id,
        bpm: slow ? 112 : 85,
        key: slow ? 'A minor' : 'D major',
        voice: r.path.includes('voice'),
        model: r.model,
      }),
    )
  }
}
