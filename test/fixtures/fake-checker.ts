// A stand-in for worker/check_take.py: the same requests and answers, no model. A prompt that
// mentions "fail" fails; one that mentions "garbage" gets an answer that is no JSON; otherwise
// the answer finds lettering, and calls an "egg" and "lanterns" missing if the prompt names them.
// Asked whether it can see a thing, it sees lanterns and nothing else.
// The question about the writing alone is answered with its own words.
// A prompt that mentions "dense" gets both questions cut off after the lettering; "crowded" only the
// first, the look at the writing seeing none.
for await (const line of console) {
  if (!line.trim()) continue
  const r = JSON.parse(line)
  const followUp = r.prompt.startsWith('Can you see')
  // "crammed" runs out of the card's memory, as PyTorch words it.
  // "starved" is killed by the computer, as a PC short of its own memory does it.
  if (r.prompt.includes('starved')) process.kill(process.pid, 'SIGKILL')
  if (r.prompt.includes('crammed')) {
    console.log(JSON.stringify({ id: r.id, error: 'OutOfMemoryError: CUDA out of memory.' }))
  } else if (r.prompt.includes('fail') || (followUp && r.prompt.includes('ghost'))) {
    console.log(JSON.stringify({ id: r.id, error: 'RuntimeError: no memory' }))
  } else if (r.prompt.includes('garbage')) {
    console.log(JSON.stringify({ id: r.id, text: 'I cannot tell.' }))
  } else if (followUp) {
    const text = r.prompt.includes('lanterns') ? 'Yes.' : 'No.'
    console.log(JSON.stringify({ id: r.id, text }))
  } else if (r.prompt.includes('crowded') && r.prompt.includes('"missing"')) {
    console.log(JSON.stringify({ id: r.id, text: `{"lettering": "APOTHECA",${'\n'.repeat(40)}` }))
  } else if (r.prompt.includes('crowded')) {
    console.log(JSON.stringify({ id: r.id, text: '{"lettering": false}' }))
  } else if (r.prompt.includes('dense')) {
    // Both questions: the sign is read, then line breaks until the answer is cut off.
    console.log(
      JSON.stringify({ id: r.id, text: `{"lettering": "APOTHECHIURIS${'\n'.repeat(40)}` }),
    )
  } else if (!r.prompt.includes('"missing"')) {
    const text = r.prompt.includes('smudge')
      ? 'I cannot tell.'
      : r.prompt.includes('scrawl')
        ? '{"lettering": 3, "frame": false}'
        : JSON.stringify({ lettering: r.prompt.includes('blank') ? false : 'THE INN' })
    console.log(JSON.stringify({ id: r.id, text }))
  } else if (r.prompt.includes('muddle')) {
    console.log(
      JSON.stringify({ id: r.id, text: '{"lettering": "INN", "frame": "yes", "missing": "egg"}' }),
    )
  } else {
    const text = JSON.stringify({
      lettering: 'INN',
      frame: false,
      fold: false,
      missing: [
        ...(r.prompt.includes('lanterns') ? ['lanterns'] : []),
        ...(r.prompt.includes('egg') ? ['the egg'] : []),
        ...(r.prompt.includes('twice') ? ['the egg', 'the egg'] : []),
        ...(r.prompt.includes('ghost') ? ['the ghost'] : []),
      ],
    })
    console.log(JSON.stringify({ id: r.id, text: `${text} (${r.image})` }))
  }
}
