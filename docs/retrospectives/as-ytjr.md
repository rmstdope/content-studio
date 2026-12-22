# as-ytjr: the picture stayed the old one after Keep the edges, and an agreed state was left out

## What happened

PR #910 passed its tests and review and failed verification. After **Keep the edges** the caption
changed and the picture did not, until a reload. The agreed state _Making it again_ was missing:
the review raised it (point 3) and the producer answered "not changed, left for the navigator".

## Why

The game picture's address (`gameSource`, `gameState`, the patches view's `lookKey`) carried the
look, but not whether the take's worn edges were cut, so the browser kept what it had. The
component tests answered the press but never compared the `src` before and after, and the
validation in the plan (`bun run dev`, the game's picture changes) has no record of being run.

## Cost

A failed verification at P0 and a second pull request.

## Prevent by

- `produce-bead`, _Validation_: a human check the plan lists is recorded in the pull request body
  as done, with what was seen, or the pull request is not handed over.
- `produce-bead`, _The review loop_: a finding that an agreed state is missing is fixed or parked
  (`producer-park … ux`), never answered "left for the navigator".
- In this repository, a change that rewrites a picture in place gets a test that its address
  changes.

## Seen before

Not established.
