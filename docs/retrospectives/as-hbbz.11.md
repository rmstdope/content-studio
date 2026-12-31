# as-hbbz.11 — the content-exclusion guard refused shell commands it could not parse

## What happened

Twice the Axis guard's hook refused a whole command: first a `sed` edit whose pattern held `\/\*\*`
("recursive wildcards must form a single path component"), then one command of several heredocs
writing new source files ("Unsupported or malformed shell syntax"). Neither was a refusal of a file.
A third, earlier, refusal came from a `cd` joined with `||`. The guard's message says not to work
around it, so each of the first two stopped the build for a question to the navigator.

## Why

The guard reads the command text to find the files it touches, and gives up on text it cannot read.

## Cost

Two questions that waited for a person, and one retry that could not have succeeded.

## Prevent by

A line in the producer's skill or the root `CLAUDE.md`: write and edit files with the Write and Edit
tools, never with `sed -i` or heredocs, and give each shell command literal paths and one `cd`.

## Seen before

Often: `as-k3uf.md` (`$(...)` and loops), `as-op8g.md` (shell variables), `as-qbbd.4.md` and
others. New here: heredocs and a `**` inside a `sed` pattern.
