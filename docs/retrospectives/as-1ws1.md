# as-1ws1: one test failed once in `bun run check`, and its name was lost

## What happened

One `bun run check` ended with 9413 pass, 1 fail. The output was filtered to the counts, so the
failing test was never named. The next two full runs of the same tree passed (9414, 0 fail).

## Why

Not established.

## Cost

Two extra runs of the tests, and a flaky test left unidentified.

## Prevent by

`skills/produce-bead/SKILL.md` _Building_: send the gate's whole output to a file and filter the
file, never the live stream, so a one-off failure can still be read.

## Seen before

Not established.
