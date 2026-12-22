// A stand-in for worker/check_take.py: the same requests and answers, no model. A prompt that
// mentions "fail" fails; one that mentions "garbage" gets an answer that is no JSON; otherwise
// the answer finds lettering, and calls an "egg" and "lanterns" missing if the prompt names them.
// Asked whether it can see a thing, it sees lanterns and nothing else.
// The question about the writing alone is answered with its own words.
for await (const line of console) {
  if (!line.trim()) continue
  const r = JSON.parse(line)
  if (r.prompt.includes('fail')) {
    console.log(JSON.stringify({ id: r.id, error: 'RuntimeError: no memory' }))
  } else if (r.prompt.includes('garbage')) {
    console.log(JSON.stringify({ id: r.id, text: 'I cannot tell.' }))
  } else if (r.prompt.startsWith('Can you see')) {
    const text = r.prompt.includes('lanterns') ? 'Yes.' : 'No.'
    console.log(JSON.stringify({ id: r.id, text }))
  } else if (!r.prompt.includes('"missing"')) {
    const text = r.prompt.includes('smudge')
      ? 'I cannot tell.'
      : JSON.stringify({ lettering: r.prompt.includes('blank') ? false : 'THE INN' })
    console.log(JSON.stringify({ id: r.id, text }))
  } else {
    const text = JSON.stringify({
      lettering: 'INN',
      frame: false,
      fold: false,
      missing: [
        ...(r.prompt.includes('lanterns') ? ['lanterns'] : []),
        ...(r.prompt.includes('egg') ? ['the egg'] : []),
      ],
    })
    console.log(JSON.stringify({ id: r.id, text: `${text} (${r.image}, ${r.model})` }))
  }
}
