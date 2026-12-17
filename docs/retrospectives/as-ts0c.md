# as-ts0c: the Axis guard stopped ordinary shell commands

## What happened

The pre-tool hook for Bash blocked two kinds of ordinary command during this bead:

1. A one-line `sed` fix to a test file followed by `bun test`, twice in a row: "Axis guard could
   not safely evaluate this call: Pattern syntax error near position 159: invalid range pattern".
   The sed expression held escaped square brackets (`\[\]`). The message said not to work around
   it and to tell the user.
2. A command posting the review, which used `$(cat <file>)`, a shell variable and a heredoc:
   "cannot determine the file paths it accesses". This one said to rewrite it with literal paths.

## Why

For the first, not established: the pattern error suggests the guard builds a pattern from the
command's text and escaped brackets break it. For the second, the guard refuses commands whose file
paths it cannot read statically, which the producer skill's own examples use
(`--append-notes "$(cat /tmp/review-<id>.md)"`).

## Cost

About 14 minutes waiting for the user to say how to go on after the first; a few extra calls after
the second.

## Prevent by

- Edit files with the editor tool, not `sed`.
- In `.cerebro/cerebro/skills/produce-bead/SKILL.md`, _The review loop_, post and note the review
  with literal paths and no `$(...)`.
- Report the pattern error to Axis Tools Support with
  `~/.copilot/logs/axis-copilot-guard/decisions.jsonl`.

## Seen before

Yes: `as-op8g`, `as-49of`, `as-3zxt`, `as-k3uf` and `as-5lyf` record the Axis guard refusing
commands (`sed` patterns, `$(...)`, shell variables), one of them the same `Pattern syntax` error
on `sed -i`.
