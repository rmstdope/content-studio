// A stand-in for worker/check_take.py: the same requests and answers, no model. A prompt that
// mentions "fail" fails; one that mentions "garbage" gets an answer that is no JSON; otherwise
// the answer finds lettering and a missing "egg" if the prompt names one.
for await (const line of console) {
  if (!line.trim()) continue
  const r = JSON.parse(line)
  if (r.prompt.includes('fail')) {
    console.log(JSON.stringify({ id: r.id, error: 'RuntimeError: no memory' }))
  } else if (r.prompt.includes('garbage')) {
    console.log(JSON.stringify({ id: r.id, text: 'I cannot tell.' }))
  } else {
    const text = JSON.stringify({
      lettering: 'INN',
      frame: false,
      fold: false,
      missing: r.prompt.includes('egg') ? ['the egg'] : [],
    })
    console.log(JSON.stringify({ id: r.id, text: `${text} (${r.image}, ${r.model})` }))
  }
}
