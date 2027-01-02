# as-whwl: an image rule tuned on the bead's own subject made props worse

## What happened

The cut-out was rewritten to keep a white apron, and checked on four generated innkeeper pictures
and two real meshes, all good, with `bun run check` green. The cold review then ran the old and new
cut on the concept pictures of a checked-out game and found four of six props keeping large patches
of floor shadow (up to 16% more subject). Two further review rounds found softened and outlined
cases of the same trade between shadow and white clothing.

## Why

The synthetic tests had one flat, hard-edged shadow directly under the subject, and the only real
pictures tried were of the subject the bead is about.

## Cost

Three extra review rounds and four fix commits on the pull request.

## Prevent by

A step in `worker/mesh/README.md`: a change to `cut_out.py` is compared old against new on real
concept pictures of every kind (prop, creature, humanoid) before the pull request, looking for both
area gained and area lost.

## Seen before

Nothing like it found.
